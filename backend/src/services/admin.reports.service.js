import mongoose from 'mongoose';
import { Report } from '../models/Report.js';
import { Donation, toPublicPhoto } from '../models/Donation.js';
import { ClaimHistory } from '../models/ClaimHistory.js';
import { User } from '../models/User.js';
import { AuditLog } from '../models/AuditLog.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/queryBuilder.js';
import { notify } from './notification.service.js';
import { suspendUser } from './admin.users.service.js';
import { logAdminAction } from './auditLog.service.js';
import { REPORT_RESOLUTION_ACTIONS as A } from '../validators/admin.reports.validators.js';
import { REPORT_STATUS as RS, AUDIT_ACTIONS, NOTIFICATION_TYPES } from '../constants/index.js';

// Admin review queue for reports. Owner: Jay. Plain arguments only (no req/res).
// Status changes are single conditional updates (expected status in the filter), so two
// admins acting at once can never both succeed.

const STILL_OPEN = [RS.OPEN, RS.IN_REVIEW];
const OTHER_REPORTS_SHOWN = 5;

const itemsSummary = (donation) =>
  (donation?.items ?? []).map((i) => i.name).slice(0, 3).join(', ') || null;

/** Public display name of a user: NGO org name or donor business name, else the person's name. */
const displayName = (user) =>
  user ? user.ngoProfile?.orgName || user.donorProfile?.businessName || user.name : null;

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

/**
 * Reports for the admin queue with a short target summary, plus counts per status
 * (counts follow the reason/type filters, not the status filter, so every tab shows a number).
 * @param {{ page, limit, status?, reason?, targetType?, sort: 'newest'|'oldest' }} query validated query
 * @returns {Promise<{ items: object[], pagination: object, countsByStatus: Record<string, number> }>}
 */
export const listReports = async ({ page, limit, status, reason, targetType, sort }) => {
  const base = { ...(reason && { reason }), ...(targetType && { targetType }) };
  const filter = { ...base, ...(status && { status }) };

  const [result, counts] = await Promise.all([
    paginate(Report, filter, {
      page,
      limit,
      sort: sort === 'oldest' ? 'createdAt' : '-createdAt',
      allowedSort: ['createdAt'],
      select: 'reporter reporterType targetType targetUser donation reason status evidence.url createdAt',
      populate: [
        { path: 'reporter', select: 'name userType' },
        { path: 'targetUser', select: 'name userType ngoProfile.orgName donorProfile.businessName' },
        { path: 'donation', select: 'items.name' },
      ],
    }),
    Report.aggregate([{ $match: base }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);

  const countsByStatus = Object.fromEntries(Object.values(RS).map((s) => [s, 0]));
  for (const c of counts) countsByStatus[c._id] = c.n;

  return {
    items: result.items.map((r) => ({
      _id: r._id,
      reason: r.reason,
      targetType: r.targetType,
      status: r.status,
      createdAt: r.createdAt,
      hasEvidence: Boolean(r.evidence?.url),
      reporter: r.reporter ? { name: r.reporter.name, userType: r.reporter.userType } : null,
      target: {
        name: displayName(r.targetUser),
        userType: r.targetUser?.userType ?? null,
        donationSummary: itemsSummary(r.donation),
      },
    })),
    pagination: result.pagination,
    countsByStatus,
  };
};

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

const PERSON_FIELDS = 'name email phone userType';
const TARGET_FIELDS = `${PERSON_FIELDS} isActive strikes verificationStatus ngoProfile.orgName donorProfile.businessName`;

const toPerson = (u) => (u ? { _id: u._id, name: u.name, email: u.email, phone: u.phone ?? null, userType: u.userType } : null);

/**
 * Everything an admin needs to decide on one report. Built from allow-lists only:
 * never passwords, tokens, OTP data or storage ids.
 * @param {string} reportId
 * @throws {ApiError} 404 unknown report
 */
export const getReportDetail = async (reportId) => {
  const report = await Report.findById(reportId)
    .populate({ path: 'reporter', select: PERSON_FIELDS })
    .populate({ path: 'targetUser', select: TARGET_FIELDS })
    .populate({ path: 'resolution.by', select: 'name' })
    .lean();
  if (!report) throw ApiError.notFound('Report not found');

  const donationId = report.donation;
  const [donation, history, others, othersCount, audit] = await Promise.all([
    Donation.findById(donationId)
      .select('items totalServings estimatedWeightKg status preparedAt bestBefore pickupWindow address.city photos claimedBy claimedAt pickedUpAt distributedAt cancelledAt expiredAt createdAt')
      .populate({ path: 'claimedBy', select: 'name ngoProfile.orgName' })
      .lean(),
    ClaimHistory.find({ donation: donationId })
      .select('action reason at ngo -_id')
      .populate({ path: 'ngo', select: 'name ngoProfile.orgName' })
      .sort({ at: 1, _id: 1 })
      .lean(),
    Report.find({ targetType: report.targetType, targetId: report.targetId, _id: { $ne: report._id } })
      .select('reason status createdAt reporterType')
      .sort({ createdAt: -1 })
      .limit(OTHER_REPORTS_SHOWN)
      .lean(),
    Report.countDocuments({ targetType: report.targetType, targetId: report.targetId, _id: { $ne: report._id } }),
    AuditLog.find({ entity: 'Report', entityId: report._id })
      .select('action actor meta at')
      .populate({ path: 'actor', select: 'name' })
      .sort({ at: 1 })
      .lean(),
  ]);

  const target = report.targetUser;
  return {
    _id: report._id,
    reason: report.reason,
    targetType: report.targetType,
    status: report.status,
    description: report.description,
    evidenceUrl: report.evidence?.url ?? null,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    reporter: toPerson(report.reporter),
    targetUser: target
      ? {
          ...toPerson(target),
          displayName: displayName(target),
          isActive: target.isActive,
          strikes: target.strikes ?? 0,
          verificationStatus: target.verificationStatus,
        }
      : null,
    donation: donation
      ? {
          _id: donation._id,
          summary: itemsSummary(donation),
          items: (donation.items ?? []).map(({ name, quantity, unit }) => ({ name, quantity, unit })),
          totalServings: donation.totalServings,
          estimatedWeightKg: donation.estimatedWeightKg,
          status: donation.status,
          city: donation.address?.city ?? null,
          times: {
            createdAt: donation.createdAt,
            preparedAt: donation.preparedAt,
            bestBefore: donation.bestBefore,
            pickupWindow: donation.pickupWindow
              ? { start: donation.pickupWindow.start, end: donation.pickupWindow.end }
              : null,
            claimedAt: donation.claimedAt ?? null,
            pickedUpAt: donation.pickedUpAt ?? null,
            distributedAt: donation.distributedAt ?? null,
            cancelledAt: donation.cancelledAt ?? null,
            expiredAt: donation.expiredAt ?? null,
          },
          photos: (donation.photos ?? []).map(toPublicPhoto),
          claimedBy: donation.claimedBy
            ? { _id: donation.claimedBy._id, name: displayName(donation.claimedBy) }
            : null,
          claimHistory: history.map((h) => ({
            action: h.action,
            reason: h.reason ?? null,
            at: h.at,
            ngo: h.ngo ? { _id: h.ngo._id, name: displayName(h.ngo) } : null,
          })),
        }
      : null,
    resolution: report.resolution
      ? {
          note: report.resolution.note ?? null,
          action: report.resolution.action ?? null,
          at: report.resolution.at ?? null,
          alreadySuspended: Boolean(report.resolution.alreadySuspended),
          by: report.resolution.by ? { _id: report.resolution.by._id, name: report.resolution.by.name } : null,
        }
      : null,
    otherReports: { count: othersCount, latest: others },
    audit: audit.map((a) => ({
      action: a.action,
      at: a.at,
      actor: a.actor ? { _id: a.actor._id, name: a.actor.name } : null,
      meta: a.meta ?? null,
    })),
  };
};

// ---------------------------------------------------------------------------
// State changes
// ---------------------------------------------------------------------------

/** After a conditional update matched nothing: 404 if the report is missing, else 409 with its status. */
const notChanged = async (reportId, session) => {
  const current = await Report.findById(reportId).select('status').session(session ?? null).lean();
  if (!current) return ApiError.notFound('Report not found');
  return ApiError.conflict(`This report was already handled (now ${current.status})`, [
    { location: 'body', field: 'status', message: current.status },
  ]);
};

/** Never throws: a failed notification must not fail the admin action. */
const notifyQuietly = async (userId, payload) => {
  try {
    await notify(userId, payload);
  } catch (err) {
    console.error(`admin.reports notify failed: ${err.message}`);
  }
};

/**
 * OPEN -> IN_REVIEW.
 * @throws {ApiError} 404 unknown; 409 not OPEN any more
 */
export const startReview = async (adminId, reportId) => {
  const updated = await Report.findOneAndUpdate(
    { _id: reportId, status: RS.OPEN },
    { $set: { status: RS.IN_REVIEW } },
    { returnDocument: 'after' }
  );
  if (!updated) throw await notChanged(reportId);
  return updated.toJSON();
};

/**
 * Close a report (RESOLVED or DISMISSED) and write the audit entry in ONE transaction.
 * Only OPEN / IN_REVIEW reports can be closed (the expected status is in the filter).
 */
const closeReport = async ({ adminId, reportId, to, note, action, extra = {} }) => {
  let updated;
  await mongoose.connection.transaction(async (session) => {
    updated = await Report.findOneAndUpdate(
      { _id: reportId, status: { $in: STILL_OPEN } },
      { $set: { status: to, resolution: { note, action, by: adminId, at: new Date(), ...extra } } },
      { returnDocument: 'after', session }
    );
    if (!updated) throw await notChanged(reportId, session);
    await logAdminAction({
      actor: adminId,
      action: to === RS.RESOLVED ? AUDIT_ACTIONS.REPORT_RESOLVED : AUDIT_ACTIONS.REPORT_DISMISSED,
      entity: 'Report',
      entityId: updated._id,
      meta: { action, targetUser: String(updated.targetUser), ...extra },
      session,
    });
  });
  return updated;
};

const tellReporter = (report, outcome, note) =>
  notifyQuietly(report.reporter, {
    type: NOTIFICATION_TYPES.REPORT_UPDATED,
    title: `Your report was reviewed: ${outcome}`,
    message: `Note from the FoodBridge team: ${note}`,
  });

/**
 * Resolve a report and optionally act on the reported user: report.targetUser (USER reports:
 * the reported user; DONATION reports: the donation's donor).
 * SUSPEND_USER runs Ketul's suspendUser() FIRST (own transaction + audit). "Already suspended"
 * is fine (recorded in the resolution); any other failure stops here and the report is unchanged.
 * WARN_USER notifies the target with the admin's note only (never the reporter or report text).
 *
 * @param {string} adminId
 * @param {string} reportId
 * @param {{ note: string, action: 'NONE'|'WARN_USER'|'SUSPEND_USER' }} body validated body
 * @returns {Promise<object>} the resolved report (toJSON)
 * @throws {ApiError} 404; 409 already handled; errors from suspendUser other than "already suspended"
 */
export const resolveReport = async (adminId, reportId, { note, action }) => {
  // Check first, so a report that's already closed never suspends anyone.
  const current = await Report.findById(reportId).select('status targetUser').lean();
  if (!current) throw ApiError.notFound('Report not found');
  if (!STILL_OPEN.includes(current.status)) throw await notChanged(reportId);

  const extra = {};
  if (action === A.SUSPEND_USER) {
    try {
      await suspendUser(String(current.targetUser), { actor: adminId, reason: `Report ${reportId}: ${note}` });
    } catch (err) {
      const alreadySuspended =
        err instanceof ApiError && err.statusCode === 409 && /already suspended/i.test(err.message);
      if (!alreadySuspended) throw err;
      extra.alreadySuspended = true;
    }
  }

  const updated = await closeReport({ adminId, reportId, to: RS.RESOLVED, note, action, extra });

  if (action === A.WARN_USER) {
    await notifyQuietly(updated.targetUser, {
      type: NOTIFICATION_TYPES.GENERAL,
      title: 'Warning from FoodBridge',
      message: note,
    });
  }
  await tellReporter(updated, 'resolved', note);
  return updated.toJSON();
};

/**
 * Dismiss a report (no action on anyone).
 * @throws {ApiError} 404; 409 already handled
 */
export const dismissReport = async (adminId, reportId, { note }) => {
  const updated = await closeReport({ adminId, reportId, to: RS.DISMISSED, note, action: A.NONE });
  await tellReporter(updated, 'dismissed', note);
  return updated.toJSON();
};

