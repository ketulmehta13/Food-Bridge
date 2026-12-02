import mongoose from 'mongoose';
import { Donation, toPublicPhoto } from '../models/Donation.js';
import { ClaimHistory } from '../models/ClaimHistory.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { toPoint } from '../utils/geo.js';
import { paginate } from '../utils/queryBuilder.js';
import { getOtpStatus } from './pickupOtp.service.js';
import * as donationEvents from './donationEvents.service.js';
import { DONATION_STATUS, DONATION_LIMITS } from '../constants/index.js';

// Donor business logic. Owner: Jay. Functions take plain arguments (never req/res),
// so routes, socket handlers and jobs can all call them.

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const CLOCK_SKEW_MS = 2 * MINUTE_MS;

/** Statuses in which the donor may see who claimed the food. */
const CLAIMER_VISIBLE = new Set([
  DONATION_STATUS.CLAIMED,
  DONATION_STATUS.PICKED_UP,
  DONATION_STATUS.DISTRIBUTED,
]);

/** Fields returned by the "my donations" list (summary only). Shared with the donor summary. */
export const LIST_FIELDS = {
  items: 1,
  totalServings: 1,
  estimatedWeightKg: 1,
  foodType: 1,
  category: 1,
  bestBefore: 1,
  pickupWindow: 1,
  status: 1,
  'address.city': 1,
  photos: { $slice: 1 },
  createdAt: 1,
  parentDonation: 1, // set on a part given to an NGO through a part request
};

const timelineError = (field, message) => ({ location: 'body', field, message });

/** A list row (lean, LIST_FIELDS): replace the photos slice with a public coverPhoto. */
export const toListItem = ({ photos, ...rest }) => ({
  ...rest,
  coverPhoto: photos?.[0] ? toPublicPhoto(photos[0]) : null,
});

// Whitelisted copies of validated nested input (never spread client objects into the DB).
// Exported for donor.edit.service.js.
export const toItems = (items) => items.map(({ name, quantity, unit }) => ({ name, quantity, unit }));
export const toPickupWindow = ({ start, end }) => ({ start, end });
export const toAddress = ({ line1, city, state, pincode }) => ({ line1, city, state, pincode });

/**
 * Check every donation time rule against the server clock (CLAUDE.md section 6).
 * Pure: no DB access. Collects all violations and throws them together.
 *
 * @param {{ preparedAt: Date, bestBefore: Date, pickupWindow: { start: Date, end: Date } }} t
 * @param {Date} [now=new Date()] injected for tests; production always uses the server clock
 * @throws {ApiError} 400 with errors[] = [{ location, field, message }]
 */
export const validateDonationTimeline = ({ preparedAt, bestBefore, pickupWindow }, now = new Date()) => {
  const errors = [];
  const nowMs = now.getTime();
  const prepared = preparedAt.getTime();
  const best = bestBefore.getTime();
  const start = pickupWindow.start.getTime();
  const end = pickupWindow.end.getTime();

  if (prepared > nowMs + CLOCK_SKEW_MS) {
    errors.push(timelineError('preparedAt', 'Prepared time cannot be in the future'));
  }
  if (best <= nowMs + DONATION_LIMITS.MIN_MINUTES_BEFORE_EXPIRY * MINUTE_MS) {
    errors.push(
      timelineError(
        'bestBefore',
        `Best-before must be more than ${DONATION_LIMITS.MIN_MINUTES_BEFORE_EXPIRY} minutes from now`
      )
    );
  }
  if (best <= prepared) {
    errors.push(timelineError('bestBefore', 'Best-before must be after the prepared time'));
  } else if (best - prepared > DONATION_LIMITS.MAX_SHELF_LIFE_HOURS * HOUR_MS) {
    errors.push(
      timelineError(
        'bestBefore',
        `Best-before must be within ${DONATION_LIMITS.MAX_SHELF_LIFE_HOURS} hours of the prepared time`
      )
    );
  }
  if (start >= end) {
    errors.push(timelineError('pickupWindow.start', 'Pickup start must be before pickup end'));
  }
  if (end > best) {
    errors.push(timelineError('pickupWindow.end', 'Pickup must end by the best-before time'));
  }
  if (end <= nowMs) {
    errors.push(timelineError('pickupWindow.end', 'Pickup end must be in the future'));
  }

  if (errors.length) throw ApiError.badRequest('Invalid donation timeline', errors);
};

/**
 * Create a donation for a donor. Only whitelisted fields are copied from input;
 * donor, status and all lifecycle fields are set by the server.
 *
 * @param {string} donorId logged-in donor's id
 * @param {object} input   validated body (createDonationBody)
 * @returns {Promise<object>} the saved donation (toJSON, no OTP fields)
 */
export const createDonation = async (donorId, input) => {
  const donor = await User.findById(donorId).select('name phone').lean();
  if (!donor) throw ApiError.unauthorized('User no longer exists');

  validateDonationTimeline(input);

  const donation = await Donation.create({
    donor: donorId,
    items: toItems(input.items),
    totalServings: input.totalServings,
    estimatedWeightKg: input.estimatedWeightKg,
    foodType: input.foodType,
    category: input.category,
    preparedAt: input.preparedAt,
    bestBefore: input.bestBefore,
    pickupWindow: toPickupWindow(input.pickupWindow),
    location: toPoint(input.location.lat, input.location.lng),
    address: toAddress(input.address),
    contactPhone: input.contactPhone ?? donor.phone,
    safetyChecklist: {
      preparedHygienically: input.safetyChecklist.preparedHygienically,
      storedAtSafeTemperature: input.safetyChecklist.storedAtSafeTemperature,
      packedAndCovered: input.safetyChecklist.packedAndCovered,
      notSpoiled: input.safetyChecklist.notSpoiled,
    },
    allergenInfo: input.allergenInfo,
    notes: input.notes,
    autoApprovePartial: input.autoApprovePartial ?? false,
    status: DONATION_STATUS.AVAILABLE,
  });

  // Alert nearby NGOs (never throws; a failed alert does not fail the post).
  await donationEvents.created(donation);

  return donation.toJSON();
};

/**
 * List the donor's own donations (summary fields only), newest first by default.
 *
 * @param {string} donorId
 * @param {{ page: number, limit: number, status?: string, sort: string }} query validated query
 * @returns {Promise<{ items: object[], pagination: object }>}
 */
export const listMyDonations = async (donorId, { page, limit, status, sort }) => {
  const filter = { donor: donorId };
  if (status) filter.status = status;

  const result = await paginate(Donation, filter, {
    page,
    limit,
    sort,
    allowedSort: ['createdAt', 'bestBefore'],
    select: LIST_FIELDS,
  });

  return { items: result.items.map(toListItem), pagination: result.pagination };
};

/**
 * One of the donor's own donations with the claimer's contact (only once claimed)
 * and the claim history timeline. Missing and not-yours both return 404.
 * The claimer's _id is included only while the donor can already see that NGO, so the
 * donor can report it (Task 5). Past claimers stay hidden.
 *
 * @param {string} donorId
 * @param {string} donationId
 * @returns {Promise<{ donation: object, history: Array<{ action, reason, at }>,
 *   pickupOtp: object|null }>} pickupOtp = getOtpStatus(...) while CLAIMED, else null
 */
export const getMyDonation = async (donorId, donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw ApiError.notFound('Donation not found');

  const donation = await Donation.findOne({ _id: donationId, donor: donorId });
  if (!donation) throw ApiError.notFound('Donation not found');

  const showClaimer = CLAIMER_VISIBLE.has(donation.status) && donation.claimedBy;
  const [, history, parts] = await Promise.all([
    showClaimer
      ? donation.populate({ path: 'claimedBy', select: 'name phone ngoProfile.orgName' })
      : null,
    ClaimHistory.find({ donation: donation._id })
      .select('action reason at -_id')
      .sort({ at: 1, _id: 1 })
      .lean(),
    // Parts given to NGOs through approved part requests (newest first).
    Donation.find({ parentDonation: donation._id, donor: donorId })
      .select('items totalServings status claimedAt')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  ]);

  const claimer = showClaimer ? donation.claimedBy : null;
  // OTP state (attempts are read here, before toJSON removes the raw field).
  const pickupOtp = donation.status === DONATION_STATUS.CLAIMED ? getOtpStatus(donation) : null;
  const json = donation.toJSON();
  json.claimedBy = claimer?.name
    ? {
        _id: String(claimer._id),
        name: claimer.name,
        phone: claimer.phone ?? null,
        orgName: claimer.ngoProfile?.orgName ?? null,
      }
    : null;

  return { donation: json, history, pickupOtp, parts };
};
