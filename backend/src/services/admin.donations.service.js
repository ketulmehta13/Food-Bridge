import mongoose from 'mongoose';
import { Donation, toPublicPhoto } from '../models/Donation.js';
import { ClaimHistory } from '../models/ClaimHistory.js';
import { User } from '../models/User.js';
import { Report } from '../models/Report.js';
import { AuditLog } from '../models/AuditLog.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/queryBuilder.js';
import { transitionDonation, logClaimAction } from './donationStatus.service.js';
import { logAdminAction } from './auditLog.service.js';
import * as donationEvents from './donationEvents.service.js';
import { istDayFromKey, istDayStart } from './adminAnalytics.service.js';
import { getLastMonthlyRun } from './monthlyImpact.service.js';
import {
  AUDIT_ACTIONS,
  CLAIM_ACTIONS,
  DONATION_STATUS as S,
  REPORT_STATUS,
  ROLES,
  USER_TYPES,
  VERIFICATION_STATUS,
} from '../constants/index.js';

// Admin overview, donations monitor and moderation. Owner: Jay. Plain arguments only.
// Every response is built from allow-lists: never OTP data, passwords, tokens or storage ids.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const EXPIRING_WITHIN_MS = 2 * HOUR_MS;
const round2 = (n) => Math.round(n * 100) / 100;

const itemsSummary = (items = []) => items.map((i) => i.name).slice(0, 3).join(', ') || 'Food';

/** Regex-safe text: ".*" or "(a+)+" are searched for literally. */
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Short, safe summary of an audit entry's meta for lists (no huge or nested values). */
const shortMeta = (meta) => {
  if (!meta || typeof meta !== 'object') return null;
  const pick = {};
  for (const key of ['reason', 'action', 'previousStatus', 'decision']) {
    if (typeof meta[key] === 'string') pick[key] = meta[key].length > 120 ? `${meta[key].slice(0, 117)}...` : meta[key];
  }
  return Object.keys(pick).length ? pick : null;
};

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

/**
 * Numbers for the admin dashboard (incl. the last monthly leaderboard run, task 14).
 * "today" is the current calendar day in India time (Asia/Kolkata).
 * @param {Date} [now] for tests
 */
export const getOverview = async (now = new Date()) => {
  const todayStart = istDayStart(now);
  const soon = new Date(now.getTime() + EXPIRING_WITHIN_MS);
  const expiringFilter = { status: S.AVAILABLE, bestBefore: { $gt: now, $lte: soon } };

  const [pendingVerifications, openReports, statusCounts, expiringCount, expiringSoonest, today, suspendedUsers, audit, lastMonthlyRun] =
    await Promise.all([
      User.countDocuments({ role: ROLES.USER, userType: USER_TYPES.NGO, verificationStatus: VERIFICATION_STATUS.PENDING }),
      Report.countDocuments({ status: { $in: [REPORT_STATUS.OPEN, REPORT_STATUS.IN_REVIEW] } }),
      Donation.aggregate([
        { $match: { status: { $in: [S.AVAILABLE, S.CLAIMED, S.PICKED_UP] } } },
        { $group: { _id: '$status', n: { $sum: 1 } } },
      ]),
      Donation.countDocuments(expiringFilter),
      Donation.find(expiringFilter)
        .select('items address.city bestBefore')
        .sort({ bestBefore: 1 })
        .limit(5)
        .lean(),
      Donation.aggregate([
        { $match: { status: S.DISTRIBUTED, distributedAt: { $gte: todayStart, $lte: now } } },
        { $group: { _id: null, meals: { $sum: '$totalServings' }, kg: { $sum: '$estimatedWeightKg' }, n: { $sum: 1 } } },
      ]),
      User.countDocuments({ role: ROLES.USER, isActive: false }),
      AuditLog.find()
        .select('action entity entityId actor meta at')
        .populate({ path: 'actor', select: 'name' })
        .sort({ at: -1, _id: -1 })
        .limit(10)
        .lean(),
      getLastMonthlyRun(),
    ]);

  const counts = Object.fromEntries(statusCounts.map((c) => [c._id, c.n]));
  return {
    pendingVerifications,
    openReports,
    donations: {
      available: counts[S.AVAILABLE] ?? 0,
      claimed: counts[S.CLAIMED] ?? 0,
      pickedUp: counts[S.PICKED_UP] ?? 0,
    },
    expiringUnclaimed: {
      count: expiringCount,
      soonest: expiringSoonest.map((d) => ({
        _id: d._id,
        summary: itemsSummary(d.items),
        city: d.address?.city ?? null,
        bestBefore: d.bestBefore,
      })),
    },
    today: {
      meals: today[0]?.meals ?? 0,
      kg: round2(today[0]?.kg ?? 0),
      distributedCount: today[0]?.n ?? 0,
      since: todayStart,
    },
    suspendedUsers,
    lastMonthlyRun,
    recentAudit: audit.map((a) => ({
      _id: a._id,
      action: a.action,
      entity: a.entity,
      entityId: a.entityId,
      actor: a.actor ? a.actor.name : 'System',
      at: a.at,
      meta: shortMeta(a.meta),
    })),
  };
};

// ---------------------------------------------------------------------------
// Donations monitor
// ---------------------------------------------------------------------------

const SORTS = { newest: '-createdAt', oldest: 'createdAt', bestBefore: 'bestBefore' };

/**
 * Every donation, filtered. Strings reach Mongo only as escaped, anchored-free regexes or
 * exact values; dates are India-time days (from = start of day, to = end of day).
 * @param {object} query validated query
 */
export const listDonations = async ({ page, limit, status, city, from, to, q, donorId, ngoId, sort }) => {
  const filter = {};
  if (status) filter.status = status;
  if (city) filter['address.city'] = { $regex: `^${escapeRegex(city)}$`, $options: 'i' };
  if (q) filter['items.name'] = { $regex: escapeRegex(q), $options: 'i' };
  if (donorId) filter.donor = donorId;
  if (ngoId) filter.claimedBy = ngoId;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = istDayFromKey(from);
    if (to) filter.createdAt.$lt = new Date(istDayFromKey(to).getTime() + DAY_MS);
  }

  const result = await paginate(Donation, filter, {
    page,
    limit,
    sort: SORTS[sort],
    allowedSort: ['createdAt', 'bestBefore'],
    select: 'items totalServings estimatedWeightKg foodType status address.city photos bestBefore pickupWindow createdAt claimedAt pickedUpAt distributedAt cancelledAt expiredAt donor claimedBy',
    populate: [
      { path: 'donor', select: 'name donorProfile.businessName' },
      { path: 'claimedBy', select: 'name ngoProfile.orgName' },
    ],
  });

  return {
    items: result.items.map((d) => ({
      _id: d._id,
      summary: itemsSummary(d.items),
      totalServings: d.totalServings,
      estimatedWeightKg: d.estimatedWeightKg,
      foodType: d.foodType,
      status: d.status,
      city: d.address?.city ?? null,
      photo: d.photos?.[0] ? toPublicPhoto(d.photos[0]) : null,
      donor: d.donor ? { _id: d.donor._id, name: d.donor.name, businessName: d.donor.donorProfile?.businessName ?? null } : null,
      claimedBy: d.claimedBy ? { _id: d.claimedBy._id, orgName: d.claimedBy.ngoProfile?.orgName ?? d.claimedBy.name } : null,
      times: {
        createdAt: d.createdAt,
        bestBefore: d.bestBefore,
        pickupWindow: d.pickupWindow ? { start: d.pickupWindow.start, end: d.pickupWindow.end } : null,
        claimedAt: d.claimedAt ?? null,
        pickedUpAt: d.pickedUpAt ?? null,
        distributedAt: d.distributedAt ?? null,
        cancelledAt: d.cancelledAt ?? null,
        expiredAt: d.expiredAt ?? null,
      },
    })),
    pagination: result.pagination,
  };
};

/**
 * One donation with everything an admin needs to moderate it.
 * @throws {ApiError} 404 unknown donation
 */
export const getDonationDetail = async (donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw ApiError.notFound('Donation not found');
  const d = await Donation.findById(donationId)
    .select('-pickupOtpHash -otpAttempts -otpGeneratedAt +cancelledByAdmin')
    .populate({ path: 'donor', select: 'name email phone isActive donorProfile.businessName donorProfile.donorCategory' })
    .populate({ path: 'claimedBy', select: 'name email phone isActive strikes ngoProfile.orgName' })
    .populate({ path: 'cancelledByAdmin', select: 'name' })
    .lean();
  if (!d) throw ApiError.notFound('Donation not found');

  const [history, reports, audit] = await Promise.all([
    ClaimHistory.find({ donation: d._id })
      .select('action reason at ngo actor -_id')
      .populate({ path: 'ngo', select: 'name ngoProfile.orgName' })
      .sort({ at: 1, _id: 1 })
      .lean(),
    Report.find({ donation: d._id }).select('reason status targetType createdAt').sort({ createdAt: -1 }).limit(20).lean(),
    AuditLog.find({ entity: 'Donation', entityId: d._id })
      .select('action actor meta at')
      .populate({ path: 'actor', select: 'name' })
      .sort({ at: 1 })
      .lean(),
  ]);

  return {
    _id: d._id,
    status: d.status,
    items: (d.items ?? []).map(({ name, quantity, unit }) => ({ name, quantity, unit })),
    summary: itemsSummary(d.items),
    totalServings: d.totalServings,
    estimatedWeightKg: d.estimatedWeightKg,
    foodType: d.foodType,
    category: d.category,
    preparedAt: d.preparedAt,
    bestBefore: d.bestBefore,
    pickupWindow: d.pickupWindow ? { start: d.pickupWindow.start, end: d.pickupWindow.end } : null,
    location: d.location ? { lat: d.location.coordinates[1], lng: d.location.coordinates[0] } : null,
    address: d.address ?? null,
    contactPhone: d.contactPhone ?? null,
    safetyChecklist: d.safetyChecklist ?? null,
    allergenInfo: d.allergenInfo ?? null,
    notes: d.notes ?? null,
    photos: (d.photos ?? []).map(toPublicPhoto),
    times: {
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      claimedAt: d.claimedAt ?? null,
      pickedUpAt: d.pickedUpAt ?? null,
      distributedAt: d.distributedAt ?? null,
      cancelledAt: d.cancelledAt ?? null,
      expiredAt: d.expiredAt ?? null,
    },
    cancellation:
      d.status === S.CANCELLED
        ? { reason: d.cancelReason ?? null, byAdmin: d.cancelledByAdmin ? { _id: d.cancelledByAdmin._id, name: d.cancelledByAdmin.name } : null }
        : null,
    donor: d.donor
      ? {
          _id: d.donor._id,
          name: d.donor.name,
          businessName: d.donor.donorProfile?.businessName ?? null,
          category: d.donor.donorProfile?.donorCategory ?? null,
          email: d.donor.email,
          phone: d.donor.phone ?? null,
          isActive: d.donor.isActive,
        }
      : null,
    ngo: d.claimedBy
      ? {
          _id: d.claimedBy._id,
          name: d.claimedBy.name,
          orgName: d.claimedBy.ngoProfile?.orgName ?? null,
          email: d.claimedBy.email,
          phone: d.claimedBy.phone ?? null,
          strikes: d.claimedBy.strikes ?? 0,
          isActive: d.claimedBy.isActive,
        }
      : null,
    distribution:
      d.distributedAt || d.beneficiariesCount
        ? {
            beneficiariesCount: d.beneficiariesCount ?? null,
            note: d.distributionNote ?? null,
            photo: d.distributionPhoto?.url ? { url: d.distributionPhoto.url } : null,
          }
        : null,
    claimHistory: history.map((h) => ({
      action: h.action,
      reason: h.reason ?? null,
      at: h.at,
      ngo: h.ngo ? { _id: h.ngo._id, name: h.ngo.ngoProfile?.orgName ?? h.ngo.name } : null,
    })),
    reports: reports.map((r) => ({ _id: r._id, reason: r.reason, status: r.status, targetType: r.targetType, createdAt: r.createdAt })),
    audit: audit.map((a) => ({ action: a.action, at: a.at, actor: a.actor ? a.actor.name : 'System', meta: shortMeta(a.meta) })),
  };
};

// ---------------------------------------------------------------------------
// Moderation
// ---------------------------------------------------------------------------

/**
 * Remove a donation (AVAILABLE or CLAIMED -> CANCELLED) in ONE transaction: the status change,
 * a CANCELLED_BY_ADMIN claim-history entry (when it was claimed) and the audit entry.
 * After commit: the donor, the claiming NGO and nearby feeds are told (the admin is not named).
 *
 * @param {string} adminId
 * @param {string} donationId
 * @param {string} reason validated, 10..500 chars
 * @returns {Promise<object>} the donation detail after the change
 * @throws {ApiError} 404 unknown; 409 PICKED_UP / DISTRIBUTED / EXPIRED / CANCELLED
 */
export const adminCancelDonation = async (adminId, donationId, reason) => {
  let before;
  await mongoose.connection.transaction(async (session) => {
    before = await transitionDonation({
      donationId,
      from: [S.AVAILABLE, S.CLAIMED],
      to: S.CANCELLED,
      set: { cancelReason: reason, cancelledAt: new Date(), cancelledByAdmin: adminId, otpAttempts: 0 },
      unset: ['pickupOtpHash', 'otpGeneratedAt'],
      returnDocument: 'before',
      session,
    });
    if (before.status === S.CLAIMED) {
      await logClaimAction({
        donation: before._id,
        ngo: before.claimedBy,
        actor: adminId,
        action: CLAIM_ACTIONS.CANCELLED_BY_ADMIN,
        reason,
        session,
      });
    }
    await logAdminAction({
      actor: adminId,
      action: AUDIT_ACTIONS.DONATION_CANCELLED_BY_ADMIN,
      entity: 'Donation',
      entityId: before._id,
      meta: { reason, previousStatus: before.status },
      session,
    });
  });

  await donationEvents.cancelled(before, {
    previousStatus: before.status,
    claimedBy: before.claimedBy,
    reason,
    byAdmin: true,
  });

  return getDonationDetail(donationId);
};
