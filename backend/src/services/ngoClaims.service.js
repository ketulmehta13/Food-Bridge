import mongoose from 'mongoose';
import { Donation, toPublicPhoto } from '../models/Donation.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/queryBuilder.js';
import { transitionDonation, logClaimAction } from './donationStatus.service.js';
import { getDonationForNgo, cancelledBy } from './ngoDonations.service.js';
import { verifyPickupOtp } from './pickupOtp.service.js';
import * as donationEvents from './donationEvents.service.js';
import { DONATION_STATUS, CLAIM_ACTIONS, NGO_LIMITS } from '../constants/index.js';

// NGO claims: claim, release and list. Owner: Ketul.
// All status changes go through transitionDonation() (the shared status service), so
// exactly one of several NGOs clicking "Claim" at the same moment can win.

const S = DONATION_STATUS;
const notFound = () => ApiError.notFound('Donation not found');

/** Fields returned for each item of "my claims" (the NGO may see the full address). */
const CLAIM_LIST_FIELDS = {
  items: 1,
  totalServings: 1,
  estimatedWeightKg: 1,
  foodType: 1,
  category: 1,
  bestBefore: 1,
  pickupWindow: 1,
  status: 1,
  address: 1,
  contactPhone: 1,
  claimedAt: 1,
  pickedUpAt: 1,
  distributedAt: 1,
  cancelledAt: 1,
  cancelReason: 1,
  cancelledByAdmin: 1, // only turned into cancelledBy below; the id is never returned
  otpGeneratedAt: 1,
  beneficiariesCount: 1,
  photos: { $slice: 1 },
  donor: 1,
};

/**
 * Claim an available donation for an NGO (first one wins).
 * Rules: still within its pickup window and before best-before; at most
 * NGO_LIMITS.MAX_ACTIVE_CLAIMS donations CLAIMED by this NGO at once.
 * The caller (route) already checked that the NGO is verified.
 *
 * @param {string} ngoId
 * @param {string} donationId
 * @returns {Promise<{ donation: object }>} the NGO's view, now with pickup details
 * @throws {ApiError} 404 missing; 409 taken by another NGO, already yours, past pickup time,
 *                    or too many active claims
 */
export const claimDonation = async (ngoId, donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw notFound();

  const active = await Donation.countDocuments({ claimedBy: ngoId, status: S.CLAIMED });
  if (active >= NGO_LIMITS.MAX_ACTIVE_CLAIMS) {
    throw ApiError.conflict(
      `You already have ${active} active claims. Pick up or release one before claiming more.`
    );
  }

  const now = new Date();
  let claimed;
  try {
    await mongoose.connection.transaction(async (session) => {
      claimed = await transitionDonation({
        donationId,
        from: [S.AVAILABLE],
        to: S.CLAIMED,
        // Still collectable right now (no expiry job has to run first).
        extraFilter: { bestBefore: { $gt: now }, 'pickupWindow.end': { $gt: now } },
        set: { claimedBy: ngoId, claimedAt: now, otpAttempts: 0 },
        session,
      });
      await logClaimAction({
        donation: donationId,
        ngo: ngoId,
        actor: ngoId,
        action: CLAIM_ACTIONS.CLAIMED,
        session,
      });
    });
  } catch (err) {
    if (err instanceof ApiError) throw await explainClaimFailure(ngoId, donationId, err);
    throw err;
  }

  // After the commit: tell the donor and remove the food from other NGOs' live feeds.
  // Never throws (a failed alert must not fail the claim).
  await donationEvents.claimed(claimed);

  return getDonationForNgo(ngoId, donationId);
};

/** Turn a failed claim into a message the NGO understands. */
const explainClaimFailure = async (ngoId, donationId, err) => {
  const current = await Donation.findById(donationId).select('status claimedBy').lean();
  if (!current) return notFound();
  if (current.status === S.CLAIMED && current.claimedBy?.toString() === String(ngoId)) {
    return ApiError.conflict('You have already claimed this donation');
  }
  if (current.status === S.CLAIMED) {
    return ApiError.conflict('Sorry, another NGO has just claimed this donation');
  }
  if (current.status === S.AVAILABLE) {
    // Only the time conditions can have failed.
    return ApiError.conflict('The pickup time for this donation has passed');
  }
  return err.statusCode === 404 ? notFound() : ApiError.conflict(`This donation is ${current.status}`);
};

/**
 * Give a claimed donation back so other NGOs can claim it. Only the claiming NGO,
 * only before pickup. Clears the claim and any pickup OTP.
 *
 * @param {string} ngoId
 * @param {string} donationId
 * @param {string} [reason] optional, stored in the claim history
 * @returns {Promise<{ released: true }>}
 * @throws {ApiError} 404 missing or not claimed by this NGO; 409 already picked up etc.
 */
export const releaseClaim = async (ngoId, donationId, reason) => {
  let released;
  await mongoose.connection.transaction(async (session) => {
    released = await transitionDonation({
      donationId,
      from: [S.CLAIMED],
      to: S.AVAILABLE,
      extraFilter: { claimedBy: ngoId },
      set: { otpAttempts: 0 },
      unset: ['claimedBy', 'claimedAt', 'pickupOtpHash', 'otpGeneratedAt'],
      session,
    });
    await logClaimAction({
      donation: donationId,
      ngo: ngoId,
      actor: ngoId,
      action: CLAIM_ACTIONS.UNCLAIMED,
      reason,
      session,
    });
  });

  // After the commit: tell the donor, re-announce the food to nearby NGOs. Never throws.
  await donationEvents.released(released, { ngoId, reason });

  return { released: true };
};

/**
 * The NGO's claims, newest first, plus a count per status (for tabs / dashboard).
 *
 * @param {string} ngoId
 * @param {{ page: number, limit: number, status?: string }} query validated query
 * @returns {Promise<{ items: object[], pagination: object, counts: Record<string, number>, totals: { peopleFed: number } }>}
 */
export const listMyClaims = async (ngoId, { page, limit, status }) => {
  const filter = { claimedBy: ngoId };
  if (status) filter.status = status;

  const [result, countRows] = await Promise.all([
    paginate(Donation, filter, {
      page,
      limit,
      sort: '-claimedAt',
      allowedSort: ['claimedAt'],
      select: CLAIM_LIST_FIELDS,
      populate: { path: 'donor', select: 'name donorProfile.businessName' },
    }),
    Donation.aggregate([
      { $match: { claimedBy: new mongoose.Types.ObjectId(String(ngoId)) } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          peopleFed: { $sum: { $ifNull: ['$beneficiariesCount', 0] } },
        },
      },
    ]),
  ]);

  const items = result.items.map(({ photos, donor, otpGeneratedAt, cancelledByAdmin, ...rest }) => ({
    ...rest,
    cancelledBy: cancelledBy({ status: rest.status, cancelledByAdmin }),
    coverPhoto: photos?.[0] ? toPublicPhoto(photos[0]) : null,
    donorName: donor?.donorProfile?.businessName || donor?.name || 'Donor',
    pickupOtpReady: rest.status === S.CLAIMED && Boolean(otpGeneratedAt),
  }));
  const counts = Object.fromEntries(countRows.map((row) => [row._id, row.count]));
  const totals = { peopleFed: countRows.reduce((sum, row) => sum + row.peopleFed, 0) };

  return { items, pagination: result.pagination, counts, totals };
};

/**
 * Confirm the pickup with the 6-digit OTP the donor gives at handover.
 * Uses the shared verifyPickupOtp() (attempt limit, timing-safe check, CLAIMED -> PICKED_UP
 * in a transaction, history entry, donor notification).
 *
 * @param {string} ngoId
 * @param {string} donationId
 * @param {string} otp 6 digits (validated by the route)
 * @returns {Promise<{ donation: object }>} the NGO's view, now PICKED_UP
 * @throws {ApiError} 400 wrong OTP (errors[0].attemptsLeft); 404 not claimed by this NGO;
 *                    409 no OTP yet / not CLAIMED; 423 too many wrong attempts
 */
export const confirmPickup = async (ngoId, donationId, otp) => {
  await verifyPickupOtp({ donationId, ngoId, otp });
  return getDonationForNgo(ngoId, donationId);
};
