import mongoose from 'mongoose';
import { ClaimRequest } from '../models/ClaimRequest.js';
import { Donation } from '../models/Donation.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/queryBuilder.js';
import { emitToUser } from '../sockets/emitter.js';
import { notify } from './notification.service.js';
import { transitionDonation, logClaimAction } from './donationStatus.service.js';
import * as donationEvents from './donationEvents.service.js';
import {
  DONATION_STATUS,
  CLAIM_ACTIONS,
  CLAIM_REQUEST_STATUS,
  CLAIM_REQUEST_LIMITS,
  NGO_LIMITS,
  USER_TYPES,
  VERIFICATION_STATUS,
  NOTIFICATION_TYPES as T,
  SOCKET_EVENTS as E,
} from '../constants/index.js';

// Partial claims. Owner: Jay (built for both sides, agreed with Ketul).
// An NGO asks for PART of an AVAILABLE donation (e.g. 2 of 10 pizzas). The donor approves or
// rejects it; a donor who ticked "autoApprovePartial" when posting approves every fitting
// request at once. On approval, in ONE transaction:
//   - the original donation keeps the rest (items, servings and kg reduced), and
//   - a new donation with the requested part is created, already CLAIMED by the NGO
//     (parentDonation points to the original). It then follows the normal flow:
//     pickup OTP, pickup, distribution, impact.
// A request for everything that is left claims the original itself (normal status change).

const S = DONATION_STATUS;
const R = CLAIM_REQUEST_STATUS;

/** How many requests one NGO may have waiting at once, and one donation may receive. */
export const CLAIM_REQUEST_CAPS = Object.freeze({ PENDING_PER_NGO: 5, PENDING_PER_DONATION: 20 });

const EPSILON = 0.005; // quantities have at most 2 decimals
const round2 = (n) => Math.round(n * 100) / 100;
const notFound = () => ApiError.notFound('Request not found');
const donationNotFound = () => ApiError.notFound('Donation not found');

/** "2 plate Pizza, 2 bowl Soup" */
const describeItems = (items) =>
  items.map((i) => `${i.quantity} ${i.unit.toLowerCase()} ${i.name}`).slice(0, 4).join(', ') +
  (items.length > 4 ? ` and ${items.length - 4} more` : '');

const isCollectable = (donation, now) =>
  donation.status === S.AVAILABLE && donation.bestBefore > now && donation.pickupWindow?.end > now;

/** A business reason the request can no longer be approved: it is closed with this reason. */
class Closed extends Error {
  constructor(reason, status = R.REJECTED) {
    super(reason);
    this.status = status;
  }
}

/**
 * Check requested items against a donation's current items.
 * @param {Array<{ name, quantity, unit }>} donationItems
 * @param {Array<{ index, quantity, name?, unit? }>} requested  name/unit (when given) must still match
 * @returns {{ ok: true, takesAll: boolean, remaining: Array<{ oldIndex, name, unit, quantity }> }
 *   | { ok: false, reason: string }}
 */
export const applyRequestedItems = (donationItems, requested) => {
  const taken = new Map();
  for (const r of requested) {
    const item = donationItems[r.index];
    if (!item) return { ok: false, reason: 'An item you asked for is no longer in this donation' };
    if ((r.name && r.name !== item.name) || (r.unit && r.unit !== item.unit)) {
      return { ok: false, reason: 'The donation\'s items have changed' };
    }
    if (taken.has(r.index)) return { ok: false, reason: 'Each item can be asked for only once' };
    if (r.quantity > item.quantity + EPSILON) {
      return { ok: false, reason: `Only ${item.quantity} ${item.unit} of ${item.name} left` };
    }
    taken.set(r.index, r.quantity);
  }
  const remaining = [];
  donationItems.forEach((item, oldIndex) => {
    const left = round2(item.quantity - (taken.get(oldIndex) ?? 0));
    if (left >= 0.01) remaining.push({ oldIndex, name: item.name, unit: item.unit, quantity: left });
  });
  return { ok: true, takesAll: remaining.length === 0, remaining };
};

/**
 * Split servings and kg in proportion to the share of food taken (the average share per item),
 * so the two parts always add up to the original. The requested part gets at least 1 serving
 * and the rest keeps at least 1.
 */
export const splitTotals = (donation, requested) => {
  const share =
    requested.reduce((sum, r) => sum + r.quantity / donation.items[r.index].quantity, 0) /
    donation.items.length;
  const servings = Math.min(
    donation.totalServings - 1,
    Math.max(1, Math.round(donation.totalServings * share))
  );
  const kg = Math.min(
    round2(donation.estimatedWeightKg - 0.01),
    Math.max(0.01, round2(donation.estimatedWeightKg * share))
  );
  return {
    part: { totalServings: servings, estimatedWeightKg: kg },
    rest: {
      totalServings: donation.totalServings - servings,
      estimatedWeightKg: round2(donation.estimatedWeightKg - kg),
    },
  };
};

const canBeSplit = (donation) => donation.totalServings >= 2 && donation.estimatedWeightKg >= 0.02;

/** The NGO's view of its own request (no donor details). */
const toNgoView = (r) => ({
  _id: r._id,
  donation: r.donation,
  status: r.status,
  items: r.items.map(({ name, unit, quantity }) => ({ name, unit, quantity })),
  expiresAt: r.expiresAt,
  autoApproved: Boolean(r.autoApproved),
  decidedAt: r.decidedAt ?? null,
  reason: r.reason ?? null,
  // Only once approved: the donation the NGO now holds (the new part, or the original).
  resultDonation: r.status === R.APPROVED ? (r.resultDonation ?? null) : null,
  createdAt: r.createdAt,
});

/** The donor's view of a request: the requesting NGO's organisation name only. */
const toDonorView = (r) => ({
  _id: r._id,
  status: r.status,
  items: r.items.map(({ index, name, unit, quantity }) => ({ index, name, unit, quantity })),
  expiresAt: r.expiresAt,
  autoApproved: Boolean(r.autoApproved),
  decidedAt: r.decidedAt ?? null,
  reason: r.reason ?? null,
  resultDonation: r.resultDonation ?? null,
  ngo: { name: r.ngo?.ngoProfile?.orgName || r.ngo?.name || 'NGO' },
  createdAt: r.createdAt,
});

const ANSWER_TEXT = {
  [R.APPROVED]: 'Your request was approved',
  [R.REJECTED]: 'Your request was not accepted',
  [R.EXPIRED]: 'Your request expired',
};

/** Tell the NGO its request was answered (in-app + live). Never throws. */
const tellNgo = async (request, { donationId } = {}) => {
  try {
    const what = describeItems(request.items);
    const message =
      request.status === R.APPROVED
        ? `You can now collect ${what}. Open the donation for the pickup address.`
        : request.status === R.EXPIRED
          ? `The donor did not answer your request for ${what} in time.`
          : `Your request for ${what} was not accepted.${request.reason ? ` Reason: ${request.reason}` : ''}`;
    await notify(request.ngo, {
      type: T.CLAIM_REQUEST_ANSWERED,
      title: ANSWER_TEXT[request.status] ?? 'Request updated',
      message,
      data: { donationId: donationId ?? request.donation },
    });
    emitToUser(request.ngo, E.CLAIM_REQUEST_UPDATED, {
      id: String(request._id),
      donationId: String(request.donation),
      status: request.status,
      resultDonation: request.status === R.APPROVED ? String(request.resultDonation) : null,
    });
  } catch (err) {
    console.error(`claimRequest.tellNgo failed: ${err.message}`);
  }
};

/** Live update for the donor's open page. Never throws. */
const tellDonor = (request) => {
  try {
    emitToUser(request.donor, E.CLAIM_REQUEST_UPDATED, {
      id: String(request._id),
      donationId: String(request.donation),
      status: request.status,
    });
  } catch (err) {
    console.error(`claimRequest.tellDonor failed: ${err.message}`);
  }
};

/** Is this NGO allowed to hold another claim? Returns a reason when not. */
const ngoBlockReason = async (ngoId, session) => {
  const [ngo, active] = await Promise.all([
    User.findById(ngoId).select('userType isActive verificationStatus').session(session ?? null).lean(),
    Donation.countDocuments({ claimedBy: ngoId, status: S.CLAIMED }).session(session ?? null),
  ]);
  if (!ngo || ngo.userType !== USER_TYPES.NGO || !ngo.isActive || ngo.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    return 'This NGO can no longer claim food';
  }
  if (active >= NGO_LIMITS.MAX_ACTIVE_CLAIMS) {
    return `The NGO already has ${active} active claims (the limit is ${NGO_LIMITS.MAX_ACTIVE_CLAIMS})`;
  }
  return null;
};

/**
 * An NGO asks for part of an AVAILABLE donation. If the donor allowed automatic approval,
 * the request is approved at once (same rules as a manual approval).
 *
 * @param {string} ngoId
 * @param {string} donationId
 * @param {Array<{ index: number, quantity: number }>} items validated: unique indexes, 2 decimals max
 * @returns {Promise<{ request: object }>} the NGO's view (status PENDING, or APPROVED when automatic)
 * @throws {ApiError} 404 missing; 400 bad items / asks for everything; 409 not available, too small
 *   to split, an open request already exists, too many open requests or claims
 */
export const createClaimRequest = async (ngoId, donationId, items) => {
  if (!mongoose.isValidObjectId(donationId)) throw donationNotFound();
  const now = new Date();

  const donation = await Donation.findById(donationId)
    .select('donor status items totalServings estimatedWeightKg bestBefore pickupWindow autoApprovePartial')
    .lean();
  if (!donation) throw donationNotFound();
  if (!isCollectable(donation, now)) throw ApiError.conflict('This donation is no longer available');

  const check = applyRequestedItems(donation.items, items);
  if (!check.ok) throw ApiError.badRequest(check.reason, [{ location: 'body', field: 'items', message: check.reason }]);
  if (check.takesAll) {
    const message = 'You asked for all of the food. Use "Claim" to take everything.';
    throw ApiError.badRequest(message, [{ location: 'body', field: 'items', message }]);
  }
  if (!canBeSplit(donation)) {
    throw ApiError.conflict('This donation is too small to split. Claim all of it instead.');
  }

  const blocked = await ngoBlockReason(ngoId);
  if (blocked) throw ApiError.conflict(blocked.replace('The NGO already has', 'You already have'));

  const [mine, forDonation] = await Promise.all([
    ClaimRequest.countDocuments({ ngo: ngoId, status: R.PENDING }),
    ClaimRequest.countDocuments({ donation: donationId, status: R.PENDING }),
  ]);
  if (mine >= CLAIM_REQUEST_CAPS.PENDING_PER_NGO) {
    throw ApiError.conflict(`You already have ${mine} open requests. Wait for an answer or withdraw one.`);
  }
  if (forDonation >= CLAIM_REQUEST_CAPS.PENDING_PER_DONATION) {
    throw ApiError.conflict('This donation has too many open requests right now. Try again later.');
  }

  const expiresAt = new Date(
    Math.min(
      now.getTime() + CLAIM_REQUEST_LIMITS.EXPIRES_MINUTES * 60 * 1000,
      donation.pickupWindow.end.getTime(),
      donation.bestBefore.getTime()
    )
  );

  let request;
  try {
    request = await ClaimRequest.create({
      donation: donationId,
      donor: donation.donor,
      ngo: ngoId,
      items: items.map(({ index, quantity }) => ({
        index,
        name: donation.items[index].name,
        unit: donation.items[index].unit,
        quantity,
      })),
      expiresAt,
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw ApiError.conflict('You already have an open request for this donation');
    }
    throw err;
  }

  // The donation may have been claimed / cancelled between the check and the insert, after
  // the close-out ran. Close this request instead of leaving it open.
  const still = await Donation.findById(donationId).select('status bestBefore pickupWindow').lean();
  if (!still || !isCollectable(still, new Date())) {
    await ClaimRequest.updateOne(
      { _id: request._id, status: R.PENDING },
      { $set: { status: R.REJECTED, decidedAt: new Date(), reason: 'The donation is no longer available' } }
    );
    throw ApiError.conflict('This donation is no longer available');
  }

  if (donation.autoApprovePartial) {
    const approved = await decide(donation.donor, request._id, { auto: true });
    return { request: toNgoView(approved) };
  }

  try {
    const ngo = await User.findById(ngoId).select('name ngoProfile.orgName').lean();
    await notify(donation.donor, {
      type: T.CLAIM_REQUEST_NEW,
      title: 'An NGO asks for part of your food',
      message: `${ngo?.ngoProfile?.orgName || ngo?.name || 'An NGO'} asks for ${describeItems(request.items)}. Approve or reject it within ${CLAIM_REQUEST_LIMITS.EXPIRES_MINUTES} minutes.`,
      data: { donationId },
    });
    emitToUser(donation.donor, E.CLAIM_REQUEST_NEW, { id: String(request._id), donationId: String(donationId) });
  } catch (err) {
    console.error(`claimRequest.created alert failed: ${err.message}`);
  }

  return { request: toNgoView(request.toObject()) };
};

/**
 * Re-point (or close) the other open requests of a donation after part of it was given away.
 * Runs inside the approval transaction. Returns the requests it closed.
 */
const refitOtherRequests = async (donationId, approvedId, remaining, session) => {
  const others = await ClaimRequest.find({ donation: donationId, status: R.PENDING, _id: { $ne: approvedId } })
    .session(session)
    .lean();
  const closed = [];
  for (const other of others) {
    const fitted = [];
    let fits = true;
    for (const it of other.items) {
      const pos = remaining.findIndex((x) => x.oldIndex === it.index);
      const left = remaining[pos];
      if (!left || left.name !== it.name || left.unit !== it.unit || it.quantity > left.quantity + EPSILON) {
        fits = false;
        break;
      }
      fitted.push({ index: pos, name: it.name, unit: it.unit, quantity: it.quantity });
    }
    if (fits) {
      await ClaimRequest.updateOne({ _id: other._id, status: R.PENDING }, { $set: { items: fitted } }, { session });
    } else {
      const reason = 'Not enough food is left after another request was approved';
      const res = await ClaimRequest.updateOne(
        { _id: other._id, status: R.PENDING },
        { $set: { status: R.REJECTED, decidedAt: new Date(), reason } },
        { session }
      );
      if (res.modifiedCount) closed.push({ ...other, status: R.REJECTED, reason });
    }
  }
  return closed;
};

/**
 * Approve a request: the whole approval is one transaction (request -> APPROVED, donation split
 * or claimed, claim history, other open requests re-pointed). If the request can no longer be
 * approved (donation gone, not enough left, NGO at its claim limit...), it is closed with the
 * reason and a 409 is thrown.
 */
const decide = async (donorId, requestId, { auto = false } = {}) => {
  let result; // { request, resultDonation, takesAll, closedOthers }
  let closedWith; // { request, message } when the request had to be closed instead

  await mongoose.connection.transaction(async (session) => {
    result = undefined;
    closedWith = undefined;
    const now = new Date();

    const request = await ClaimRequest.findOne({ _id: requestId, donor: donorId }).session(session);
    if (!request) throw notFound();
    if (request.status !== R.PENDING) throw ApiError.conflict(`This request is already ${request.status}`);

    try {
      if (request.expiresAt <= now) throw new Closed('The request expired', R.EXPIRED);

      const parent = await Donation.findOne({ _id: request.donation, donor: donorId }).session(session);
      if (!parent || !isCollectable(parent, now)) throw new Closed('The donation is no longer available');

      const check = applyRequestedItems(parent.items, request.items);
      if (!check.ok) throw new Closed(check.reason);

      const blocked = await ngoBlockReason(request.ngo, session);
      if (blocked) throw new Closed(blocked);

      let resultDonation;
      if (check.takesAll) {
        // Everything that is left: claim the original (normal status change).
        resultDonation = await transitionDonation({
          donationId: parent._id,
          from: [S.AVAILABLE],
          to: S.CLAIMED,
          extraFilter: { donor: donorId, updatedAt: parent.updatedAt },
          set: { claimedBy: request.ngo, claimedAt: now, otpAttempts: 0 },
          session,
        });
      } else {
        if (!canBeSplit(parent)) throw new Closed('The donation is too small to split');
        const { part, rest } = splitTotals(parent, request.items);

        const updatedParent = await Donation.findOneAndUpdate(
          { _id: parent._id, donor: donorId, status: S.AVAILABLE, updatedAt: parent.updatedAt },
          {
            $set: {
              items: check.remaining.map(({ name, unit, quantity }) => ({ name, unit, quantity })),
              totalServings: rest.totalServings,
              estimatedWeightKg: rest.estimatedWeightKg,
            },
          },
          { returnDocument: 'after', runValidators: true, session }
        );
        if (!updatedParent) throw ApiError.conflict('The donation changed, please try again');

        [resultDonation] = await Donation.create(
          [
            {
              donor: parent.donor,
              parentDonation: parent._id,
              items: request.items.map(({ name, unit, quantity }) => ({ name, unit, quantity })),
              totalServings: part.totalServings,
              estimatedWeightKg: part.estimatedWeightKg,
              foodType: parent.foodType,
              category: parent.category,
              preparedAt: parent.preparedAt,
              bestBefore: parent.bestBefore,
              pickupWindow: { start: parent.pickupWindow.start, end: parent.pickupWindow.end },
              location: { type: 'Point', coordinates: [...parent.location.coordinates] },
              address: parent.address?.toObject ? parent.address.toObject() : parent.address,
              contactPhone: parent.contactPhone,
              photos: (parent.photos ?? []).map(({ url, publicId }) => ({ url, publicId })),
              safetyChecklist: parent.safetyChecklist?.toObject
                ? parent.safetyChecklist.toObject()
                : parent.safetyChecklist,
              allergenInfo: parent.allergenInfo,
              notes: parent.notes,
              status: S.CLAIMED,
              claimedBy: request.ngo,
              claimedAt: now,
              otpAttempts: 0,
            },
          ],
          { session }
        );
      }

      await logClaimAction({
        donation: resultDonation._id,
        ngo: request.ngo,
        actor: auto ? undefined : donorId,
        action: CLAIM_ACTIONS.CLAIMED,
        reason: auto ? 'Part request approved automatically' : 'Part request approved by the donor',
        session,
      });

      request.status = R.APPROVED;
      request.decidedAt = now;
      request.autoApproved = auto;
      request.resultDonation = resultDonation._id;
      await request.save({ session });

      const closedOthers = check.takesAll
        ? []
        : await refitOtherRequests(parent._id, request._id, check.remaining, session);

      result = { request, resultDonation, takesAll: check.takesAll, closedOthers };
    } catch (err) {
      if (!(err instanceof Closed)) throw err;
      request.status = err.status;
      request.decidedAt = now;
      request.reason = err.message;
      await request.save({ session });
      closedWith = { request, message: err.message };
    }
  });

  if (closedWith) {
    await tellNgo(closedWith.request);
    tellDonor(closedWith.request);
    throw ApiError.conflict(`This request can no longer be approved: ${closedWith.message}`);
  }

  const { request, resultDonation, takesAll, closedOthers } = result;
  await tellNgo(request, { donationId: resultDonation._id });
  tellDonor(request);
  for (const other of closedOthers) await tellNgo(other);

  if (takesAll || auto) {
    // Tells the donor (they did not act when it was automatic), clears other feeds and
    // closes the remaining open requests when the original was claimed whole.
    await donationEvents.claimed(resultDonation);
  } else {
    emitToUser(resultDonation.donor, E.DONATION_CLAIMED, {
      id: String(resultDonation._id),
      status: resultDonation.status,
    });
  }

  return request.toObject();
};

/**
 * The donor approves a request for part of their donation.
 * @param {string} donorId
 * @param {string} requestId
 * @returns {Promise<{ request: object }>} donor's view; request.resultDonation is the NGO's donation
 * @throws {ApiError} 404 missing / not yours; 409 already answered, or can no longer be approved
 *   (the request is then closed with the reason)
 */
export const approveClaimRequest = async (donorId, requestId) => {
  if (!mongoose.isValidObjectId(requestId)) throw notFound();
  const request = await decide(donorId, requestId);
  const ngo = await User.findById(request.ngo).select('name ngoProfile.orgName').lean();
  return { request: toDonorView({ ...request, ngo }) };
};

/**
 * The donor rejects a request.
 * @param {string} donorId
 * @param {string} requestId
 * @param {string} [reason]
 * @returns {Promise<{ request: object }>}
 * @throws {ApiError} 404 missing / not yours; 409 already answered
 */
export const rejectClaimRequest = async (donorId, requestId, reason) => {
  if (!mongoose.isValidObjectId(requestId)) throw notFound();
  const request = await ClaimRequest.findOneAndUpdate(
    { _id: requestId, donor: donorId, status: R.PENDING },
    { $set: { status: R.REJECTED, decidedAt: new Date(), ...(reason && { reason }) } },
    { returnDocument: 'after' }
  )
    .populate('ngo', 'name ngoProfile.orgName')
    .lean();
  if (!request) {
    const current = await ClaimRequest.findOne({ _id: requestId, donor: donorId }).select('status').lean();
    if (!current) throw notFound();
    throw ApiError.conflict(`This request is already ${current.status}`);
  }
  await tellNgo({ ...request, ngo: request.ngo._id });
  tellDonor(request);
  return { request: toDonorView(request) };
};

/**
 * The NGO withdraws its own open request.
 * @param {string} ngoId
 * @param {string} requestId
 * @returns {Promise<{ request: object }>}
 * @throws {ApiError} 404 missing / not yours; 409 already answered
 */
export const withdrawClaimRequest = async (ngoId, requestId) => {
  if (!mongoose.isValidObjectId(requestId)) throw notFound();
  const request = await ClaimRequest.findOneAndUpdate(
    { _id: requestId, ngo: ngoId, status: R.PENDING },
    { $set: { status: R.WITHDRAWN, decidedAt: new Date() } },
    { returnDocument: 'after' }
  ).lean();
  if (!request) {
    const current = await ClaimRequest.findOne({ _id: requestId, ngo: ngoId }).select('status').lean();
    if (!current) throw notFound();
    throw ApiError.conflict(`This request is already ${current.status}`);
  }
  tellDonor(request);
  return { request: toNgoView(request) };
};

/**
 * Requests for one of the donor's donations (open first, then newest). At most 50.
 * @param {string} donorId
 * @param {string} donationId
 * @returns {Promise<{ items: object[] }>}
 * @throws {ApiError} 404 donation missing / not yours
 */
export const listRequestsForDonor = async (donorId, donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw donationNotFound();
  const owned = await Donation.exists({ _id: donationId, donor: donorId });
  if (!owned) throw donationNotFound();

  const rows = await ClaimRequest.find({ donation: donationId, donor: donorId })
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('ngo', 'name ngoProfile.orgName')
    .lean();
  const open = rows.filter((r) => r.status === R.PENDING).reverse(); // oldest open first
  const done = rows.filter((r) => r.status !== R.PENDING);
  return { items: [...open, ...done].map(toDonorView) };
};

/**
 * The NGO's own requests, newest first.
 * @param {string} ngoId
 * @param {{ page: number, limit: number, status?: string, donationId?: string }} query validated
 * @returns {Promise<{ items: object[], pagination: object }>}
 */
export const listMyRequests = async (ngoId, { page, limit, status, donationId }) => {
  const filter = { ngo: ngoId };
  if (status) filter.status = status;
  if (donationId) filter.donation = donationId;
  const result = await paginate(ClaimRequest, filter, {
    page,
    limit,
    sort: '-createdAt',
    allowedSort: ['createdAt'],
  });
  return { items: result.items.map(toNgoView), pagination: result.pagination };
};

/**
 * Close every open request of a donation (it was claimed whole, cancelled, expired, or its
 * items were edited). Tells each NGO. Never throws.
 * @param {string} donationId
 * @param {string} reason shown to the NGO
 * @returns {Promise<number>} how many were closed
 */
export const closePendingRequests = async (donationId, reason) => {
  try {
    const open = await ClaimRequest.find({ donation: donationId, status: R.PENDING }).lean();
    let closed = 0;
    for (const r of open) {
      const res = await ClaimRequest.updateOne(
        { _id: r._id, status: R.PENDING },
        { $set: { status: R.REJECTED, decidedAt: new Date(), reason } }
      );
      if (!res.modifiedCount) continue;
      closed += 1;
      const done = { ...r, status: R.REJECTED, reason };
      await tellNgo(done);
      tellDonor(done);
    }
    return closed;
  } catch (err) {
    console.error(`closePendingRequests(${donationId}) failed: ${err.message}`);
    return 0;
  }
};

/**
 * Expire open requests the donor did not answer in time (run by the expiry job).
 * @param {{ now?: Date, limit?: number }} [opts]
 * @returns {Promise<number>} how many expired
 */
export const expireClaimRequests = async ({ now = new Date(), limit = 500 } = {}) => {
  const due = await ClaimRequest.find({ status: R.PENDING, expiresAt: { $lte: now } })
    .sort({ expiresAt: 1 })
    .limit(limit)
    .lean();
  let expired = 0;
  for (const r of due) {
    const res = await ClaimRequest.updateOne(
      { _id: r._id, status: R.PENDING, expiresAt: { $lte: now } },
      { $set: { status: R.EXPIRED, decidedAt: now, reason: 'The donor did not answer in time' } }
    );
    if (!res.modifiedCount) continue;
    expired += 1;
    const done = { ...r, status: R.EXPIRED };
    await tellNgo(done);
    tellDonor(done);
  }
  return expired;
};
