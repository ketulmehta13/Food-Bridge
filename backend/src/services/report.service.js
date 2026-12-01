import mongoose from 'mongoose';
import { Report } from '../models/Report.js';
import { Donation } from '../models/Donation.js';
import { ClaimHistory } from '../models/ClaimHistory.js';
import { User } from '../models/User.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { distanceKm } from '../utils/geo.js';
import { paginate } from '../utils/queryBuilder.js';
import { uploadImage, deleteFile } from './storage.service.js';
import { notifyMany } from './notification.service.js';
import { getDonationForNgo } from './ngoDonations.service.js';
import { emitToAdmins } from '../sockets/emitter.js';
import {
  ROLES,
  USER_TYPES,
  REPORT_STATUS,
  REPORT_TARGET_TYPES as T,
  NOTIFICATION_TYPES,
  SOCKET_EVENTS,
} from '../constants/index.js';

// Reports by donors and NGOs about a donation or another user. Owner: Jay.
// Only accounts that were involved with the donation can report; anything else gets the
// same 404 as a missing donation, so a report never reveals whether something exists.

const NOT_FOUND = "Not found, or you can't report this";
const DEFAULT_SERVICE_RADIUS_KM = 10; // User model default for NGOs
const FINAL_STATUSES = new Set([REPORT_STATUS.RESOLVED, REPORT_STATUS.DISMISSED]);

/** "NO_SHOW" -> "No show". */
const reasonLabel = (reason) => reason.charAt(0) + reason.slice(1).toLowerCase().replace(/_/g, ' ');

/** Folder for a report's evidence photo: foodbridge/<NODE_ENV>/reports/<reportId>. */
export const reportEvidenceFolder = (reportId) => `foodbridge/${env.NODE_ENV}/reports/${reportId}`;

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

/** Is (or was) this NGO the claimer of the donation? Current claim or any claim history entry. */
const isOrWasClaimer = async (donation, ngoId) =>
  sameId(donation.claimedBy, ngoId) || Boolean(await ClaimHistory.exists({ donation: donation._id, ngo: ngoId }));

/**
 * Could this NGO see the donation in its feed right now? It must be claimable
 * (Ketul's getDonationForNgo, read-only) AND within the NGO's own service radius.
 */
const ngoCanSee = async (donation, ngoId) => {
  try {
    await getDonationForNgo(ngoId, donation._id);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 404) return false;
    throw err;
  }
  const ngo = await User.findById(ngoId).select('location ngoProfile.serviceRadiusKm').lean();
  const km = distanceKm(ngo?.location, donation.location);
  return km !== null && km <= (ngo.ngoProfile?.serviceRadiusKm ?? DEFAULT_SERVICE_RADIUS_KM);
};

/**
 * Check the reporter may report this target and work out who is being reported.
 * @returns {Promise<{ donation: object, targetId: string, targetUser: string }>}
 * @throws {ApiError} 400 own donation / yourself; 404 not involved or missing
 */
const resolveTarget = async (reporter, { targetType, donationId, targetUserId }) => {
  if (targetType === T.DONATION && reporter.userType === USER_TYPES.DONOR) {
    throw ApiError.badRequest('Donors can report the NGO that claimed their food, not a donation');
  }
  if (targetType === T.USER && sameId(targetUserId, reporter.id)) {
    throw ApiError.badRequest('You cannot report yourself');
  }

  const donation = await Donation.findById(donationId).select('donor claimedBy location').lean();
  if (!donation) throw ApiError.notFound(NOT_FOUND);

  if (targetType === T.DONATION) {
    const allowed = (await isOrWasClaimer(donation, reporter.id)) || (await ngoCanSee(donation, reporter.id));
    if (!allowed) throw ApiError.notFound(NOT_FOUND);
    return { donation, targetId: donation._id, targetUser: donation.donor };
  }

  // USER reports
  let allowed;
  if (reporter.userType === USER_TYPES.DONOR) {
    // My own donation, and the target claims (or claimed) it.
    allowed = sameId(donation.donor, reporter.id) && (await isOrWasClaimer(donation, targetUserId));
  } else {
    // I claim (or claimed) it, and the target is its donor.
    allowed = sameId(donation.donor, targetUserId) && (await isOrWasClaimer(donation, reporter.id));
  }
  if (!allowed) throw ApiError.notFound(NOT_FOUND);
  return { donation, targetId: targetUserId, targetUser: targetUserId };
};

/** Tell every active admin (in-app + live). Never throws: a failed alert can't fail the report. */
const alertAdmins = async (report) => {
  try {
    const admins = await User.find({ role: ROLES.ADMIN, isActive: true }).select('_id').lean();
    const label = reasonLabel(report.reason);
    await notifyMany(
      admins.map((a) => a._id),
      {
        type: NOTIFICATION_TYPES.REPORT_NEW,
        title: `New report: ${label}`,
        message: `A ${report.reporterType.toLowerCase()} reported a ${report.targetType.toLowerCase()} (${label}).`,
        data: { reportId: report._id, donationId: report.donation },
      }
    );
    // Live event for the admin queue: ids and categories only, no text or personal data.
    emitToAdmins(SOCKET_EVENTS.REPORT_NEW, {
      id: String(report._id),
      targetType: report.targetType,
      reason: report.reason,
      createdAt: report.createdAt,
    });
  } catch (err) {
    console.error(`report.alertAdmins failed: ${err.message}`);
  }
};

/**
 * File a report. Only whitelisted fields are copied; status, reporter and resolution are set here.
 * @param {{ id: string, userType: 'DONOR'|'NGO' }} reporter the logged-in user
 * @param {{ targetType, donationId, targetUserId?, reason, description }} body validated body
 * @returns {Promise<object>} the saved report (toJSON)
 * @throws {ApiError} 400 / 404 (see resolveTarget); 409 an open report for this target exists
 */
export const createReport = async (reporter, body) => {
  const { donation, targetId, targetUser } = await resolveTarget(reporter, body);

  let report;
  try {
    report = await Report.create({
      reporter: reporter.id,
      reporterType: reporter.userType,
      targetType: body.targetType,
      targetId,
      donation: donation._id,
      targetUser,
      reason: body.reason,
      description: body.description,
    });
  } catch (err) {
    // The partial unique index allows one open report per reporter per target, also under races.
    if (err?.code === 11000) throw ApiError.conflict('You have already reported this');
    throw err;
  }

  await alertAdmins(report);
  return report.toJSON();
};

/**
 * Can this reporter add evidence to this report? (Runs BEFORE the upload is read.)
 * @throws {ApiError} 404 missing / not mine; 409 not open any more or already has a photo
 */
export const assertEvidenceAllowed = async (reporterId, reportId) => {
  if (!mongoose.isValidObjectId(reportId)) throw ApiError.notFound('Report not found');
  const report = await Report.findOne({ _id: reportId, reporter: reporterId }).select('status evidence').lean();
  if (!report) throw ApiError.notFound('Report not found');
  if (report.status !== REPORT_STATUS.OPEN) throw ApiError.conflict('Evidence can only be added while the report is open');
  if (report.evidence) throw ApiError.conflict('This report already has a photo');
};

/**
 * Upload one evidence photo and attach it, atomically, only if the report is still open and
 * has none. If attaching fails, the uploaded file is deleted again.
 * @param {string} reporterId
 * @param {string} reportId
 * @param {{ buffer: Buffer }} file already type-checked by the upload middleware
 * @returns {Promise<object>} the updated report (toJSON)
 * @throws {ApiError} 404; 409; 502 storage failure (nothing saved)
 */
export const addReportEvidence = async (reporterId, reportId, file) => {
  const uploaded = await uploadImage(file.buffer, { folder: reportEvidenceFolder(reportId) });

  const removeUploaded = () =>
    deleteFile(uploaded.publicId).catch((err) => console.error(`report evidence cleanup failed: ${err.message}`));

  let updated;
  try {
    updated = await Report.findOneAndUpdate(
      { _id: reportId, reporter: reporterId, status: REPORT_STATUS.OPEN, evidence: { $exists: false } },
      { $set: { evidence: { url: uploaded.url, publicId: uploaded.publicId } } },
      { returnDocument: 'after' }
    );
  } catch (err) {
    await removeUploaded();
    throw err;
  }
  if (!updated) {
    await removeUploaded();
    throw ApiError.conflict('This report already has a photo or is no longer open');
  }
  return updated.toJSON();
};

/** "Veg biryani, Rotis" from a populated donation (first 3 item names). */
const donationSummary = (donation) =>
  (donation?.items ?? []).map((i) => i.name).slice(0, 3).join(', ') || null;

/**
 * The reporter's own reports, newest first. The filter is always { reporter: me }.
 * @param {string} reporterId
 * @param {{ page: number, limit: number, status?: string }} query validated query
 * @returns {Promise<{ items: object[], pagination: object }>}
 */
export const listMyReports = async (reporterId, { page, limit, status }) => {
  const filter = { reporter: reporterId, ...(status && { status }) };
  const { items, pagination } = await paginate(Report, filter, {
    page,
    limit,
    sort: '-createdAt',
    allowedSort: ['createdAt'],
    select: 'targetType reason description status resolution.note resolution.at donation evidence.url createdAt updatedAt',
    populate: { path: 'donation', select: 'items.name' },
  });

  return {
    items: items.map((r) => ({
      _id: r._id,
      targetType: r.targetType,
      reason: r.reason,
      description: r.description,
      status: r.status,
      donation: r.donation ? { _id: r.donation._id, summary: donationSummary(r.donation) } : null,
      hasEvidence: Boolean(r.evidence?.url),
      resolution:
        FINAL_STATUSES.has(r.status) && r.resolution
          ? { note: r.resolution.note ?? null, at: r.resolution.at ?? null }
          : null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    pagination,
  };
};
