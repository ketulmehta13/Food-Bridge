import mongoose from 'mongoose';
import { Donation } from '../models/Donation.js';
import { ApiError } from '../utils/ApiError.js';
import { generateOtp, hashOtp, verifyOtp } from '../utils/otp.js';
import { DONATION_STATUS, DONATION_LIMITS, CLAIM_ACTIONS } from '../constants/index.js';
import { transitionDonation, logClaimAction } from './donationStatus.service.js';
import { pickupOtpSchema } from '../validators/common.validators.js';
import * as donationEvents from './donationEvents.service.js';

// Pickup OTP rules, shared by the donor side (generate) and the NGO side (verify).
// The plain OTP is returned once to the donor and never stored or logged; the DB keeps
// only its SHA-256 hash. Never log the OTP or its hash.

export { pickupOtpSchema };

/** Minimum seconds between two OTP generations for the same donation. */
export const OTP_REGENERATE_COOLDOWN_SECONDS = 30;

const MAX_ATTEMPTS = DONATION_LIMITS.MAX_OTP_ATTEMPTS;
const S = DONATION_STATUS;

const notFound = () => ApiError.notFound('Donation not found');

/**
 * Public OTP state for the donor's detail view (only meaningful while CLAIMED).
 * Uses otpGeneratedAt / otpAttempts, never the hash.
 * @param {{ otpGeneratedAt?: Date, otpAttempts?: number }} doc
 * @returns {{ generated: boolean, generatedAt: Date|null, attemptsUsed: number, attemptsLeft: number, locked: boolean }}
 */
export const getOtpStatus = (doc) => {
  const attemptsUsed = doc.otpAttempts ?? 0;
  return {
    generated: Boolean(doc.otpGeneratedAt),
    generatedAt: doc.otpGeneratedAt ?? null,
    attemptsUsed,
    attemptsLeft: Math.max(0, MAX_ATTEMPTS - attemptsUsed),
    locked: attemptsUsed >= MAX_ATTEMPTS,
  };
};

/**
 * Donor generates (or regenerates) the pickup OTP for their own CLAIMED donation.
 * One atomic update stores the new hash, resets attempts and enforces a cooldown.
 * Regenerating replaces the hash, so the previous OTP stops working immediately.
 *
 * @param {string} donorId
 * @param {string} donationId
 * @returns {Promise<{ otp: string, generatedAt: Date, maxAttempts: number }>} the plain OTP, once
 * @throws {ApiError} 404 missing / not mine; 409 not CLAIMED; 429 cooldown
 */
export const generatePickupOtp = async (donorId, donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw notFound();

  const otp = generateOtp();
  const now = new Date();
  const cooldownEdge = new Date(now.getTime() - OTP_REGENERATE_COOLDOWN_SECONDS * 1000);

  const updated = await Donation.findOneAndUpdate(
    {
      _id: donationId,
      donor: donorId,
      status: S.CLAIMED,
      $or: [
        { otpGeneratedAt: { $exists: false } },
        { otpGeneratedAt: null },
        { otpGeneratedAt: { $lte: cooldownEdge } },
      ],
    },
    { $set: { pickupOtpHash: hashOtp(otp), otpGeneratedAt: now, otpAttempts: 0 } },
    { returnDocument: 'after', projection: { otpGeneratedAt: 1 } }
  );
  if (updated) return { otp, generatedAt: updated.otpGeneratedAt, maxAttempts: MAX_ATTEMPTS };

  const current = await Donation.findOne({ _id: donationId, donor: donorId })
    .select('status otpGeneratedAt')
    .lean();
  if (!current) throw notFound();
  if (current.status !== S.CLAIMED) {
    throw ApiError.conflict('OTP can only be generated after an NGO claims the donation');
  }
  const elapsedMs = now.getTime() - new Date(current.otpGeneratedAt).getTime();
  const secondsLeft = Math.max(1, Math.ceil(OTP_REGENERATE_COOLDOWN_SECONDS - elapsedMs / 1000));
  throw new ApiError(429, `Please wait ${secondsLeft} seconds before generating a new OTP`, [
    { location: 'body', field: 'retryAfterSeconds', message: String(secondsLeft) },
  ]);
};

/**
 * NGO enters the OTP at pickup. Counts the attempt first (atomically), then checks the OTP,
 * then moves CLAIMED -> PICKED_UP in a transaction with a ClaimHistory entry.
 * For the NGO verify-pickup route; the caller validates `otp` with pickupOtpSchema.
 *
 * @param {object} args
 * @param {string} args.donationId
 * @param {string} args.ngoId   the logged-in NGO (must be the claimer)
 * @param {string} args.otp     6-digit string
 * @returns {Promise<object>} the updated donation (toJSON: no hash, no attempts)
 * @throws {ApiError} 404 not found / not claimed by this NGO (no attempt counted);
 *   409 not CLAIMED, no OTP yet, or changed meanwhile; 423 attempts used up;
 *   400 wrong OTP (errors[0].attemptsLeft)
 */
export const verifyPickupOtp = async ({ donationId, ngoId, otp }) => {
  if (!mongoose.isValidObjectId(donationId) || !mongoose.isValidObjectId(ngoId)) throw notFound();

  // Step A: count this attempt before checking the OTP, so guesses can never exceed the limit.
  const doc = await Donation.findOneAndUpdate(
    {
      _id: donationId,
      claimedBy: ngoId,
      status: S.CLAIMED,
      pickupOtpHash: { $exists: true },
      otpAttempts: { $lt: MAX_ATTEMPTS },
    },
    { $inc: { otpAttempts: 1 } },
    // Explicit inclusion also returns pickupOtpHash (select: false in the schema).
    { returnDocument: 'after', projection: { pickupOtpHash: 1, otpAttempts: 1 } }
  );

  if (!doc) {
    const current = await Donation.findOne({ _id: donationId, claimedBy: ngoId })
      .select('status otpAttempts +pickupOtpHash')
      .lean();
    if (!current) throw notFound(); // missing or claimed by someone else: nothing counted
    if (current.status !== S.CLAIMED) throw ApiError.conflict(`Donation is ${current.status}`);
    if (!current.pickupOtpHash) throw ApiError.conflict('Ask the donor to generate the pickup OTP');
    throw new ApiError(423, 'Too many wrong attempts. Ask the donor to generate a new OTP');
  }

  // Step B: check the OTP (timing-safe).
  if (!verifyOtp(otp, doc.pickupOtpHash)) {
    const attemptsLeft = Math.max(0, MAX_ATTEMPTS - doc.otpAttempts);
    throw ApiError.badRequest('Incorrect OTP', [
      { location: 'body', field: 'otp', message: 'Incorrect OTP', attemptsLeft },
    ]);
  }

  // Step C: confirm the pickup. The hash in the filter means a regenerated OTP wins.
  const checkedHash = doc.pickupOtpHash;
  let pickedUp;
  try {
    await mongoose.connection.transaction(async (session) => {
      pickedUp = await transitionDonation({
        donationId,
        from: [S.CLAIMED],
        to: S.PICKED_UP,
        extraFilter: { claimedBy: ngoId, pickupOtpHash: checkedHash },
        set: { pickedUpAt: new Date() },
        unset: ['pickupOtpHash', 'otpGeneratedAt'],
        session,
      });
      await logClaimAction({
        donation: donationId,
        ngo: ngoId,
        actor: ngoId,
        action: CLAIM_ACTIONS.PICKED_UP,
        session,
      });
    });
  } catch (err) {
    // Step A proved this NGO is the claimer, so any 404/409 here means the donation
    // changed meanwhile (already picked up by a parallel request, or OTP regenerated).
    if (err instanceof ApiError && (err.statusCode === 404 || err.statusCode === 409)) {
      throw ApiError.conflict('Donation changed (already picked up or OTP regenerated)');
    }
    throw err;
  }

  // After commit: tell the donor (donation:pickedUp). Never throws.
  await donationEvents.pickedUp(pickedUp);

  return pickedUp.toJSON();
};
