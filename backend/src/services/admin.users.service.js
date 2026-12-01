import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/queryBuilder.js';
import { logAdminAction } from './auditLog.service.js';
import { notify } from './notification.service.js';
import { emitToUser } from '../sockets/emitter.js';
import { sendEmail, isEmailEnabled } from '../utils/email.js';
import {
  ROLES,
  USER_TYPES,
  VERIFICATION_STATUS,
  AUDIT_ACTIONS,
  NOTIFICATION_TYPES,
  SOCKET_EVENTS,
} from '../constants/index.js';

// Admin: NGO verification (task 3) and users list, suspend / restore (task 7). Owner: Ketul.

const V = VERIFICATION_STATUS;

/** Fields an admin needs to review an NGO (never password / tokens / storage ids). */
const REVIEW_FIELDS = {
  name: 1,
  email: 1,
  phone: 1,
  userType: 1,
  verificationStatus: 1,
  rejectionReason: 1,
  verifiedAt: 1,
  isActive: 1,
  address: 1,
  location: 1,
  createdAt: 1,
  'ngoProfile.orgName': 1,
  'ngoProfile.registrationNumber': 1,
  'ngoProfile.contactPerson': 1,
  'ngoProfile.serviceRadiusKm': 1,
  'ngoProfile.capacityMealsPerDay': 1,
  'ngoProfile.documents._id': 1,
  'ngoProfile.documents.name': 1,
  'ngoProfile.documents.docType': 1,
  'ngoProfile.documents.fileType': 1,
  'ngoProfile.documents.url': 1,
  'ngoProfile.documents.uploadedAt': 1,
};

/**
 * NGOs in a verification status, oldest first (first come, first reviewed).
 * @param {{ page, limit, status, userType }} query validated query
 */
export const listVerifications = async ({ page, limit, status, userType }) => {
  const filter = { role: ROLES.USER, userType, verificationStatus: status };
  return paginate(User, filter, {
    page,
    limit,
    sort: 'createdAt',
    allowedSort: ['createdAt'],
    select: REVIEW_FIELDS,
  });
};

/** Allowed decisions: approve from PENDING / REJECTED, reject from PENDING / VERIFIED. */
const FROM = Object.freeze({
  APPROVE: [V.PENDING, V.REJECTED],
  REJECT: [V.PENDING, V.VERIFIED],
});

/**
 * Approve or reject an NGO. One transaction: the user update + the audit log entry.
 * Afterwards the NGO gets a notification (in-app + email) and the live verification:updated event.
 *
 * @param {string} adminId
 * @param {string} userId
 * @param {{ decision: 'APPROVE'|'REJECT', remarks?: string }} input validated body
 * @returns {Promise<{ user: object }>}
 * @throws {ApiError} 404 not an NGO / missing; 409 already in that state
 */
export const verifyNgo = async (adminId, userId, { decision, remarks }) => {
  const approve = decision === 'APPROVE';
  const to = approve ? V.VERIFIED : V.REJECTED;
  let updated;

  await mongoose.connection.transaction(async (session) => {
    const update = approve
      ? { $set: { verificationStatus: to, verifiedAt: new Date() }, $unset: { rejectionReason: 1 } }
      : { $set: { verificationStatus: to, rejectionReason: remarks }, $unset: { verifiedAt: 1 } };

    // The current status is part of the filter, so two admins can't both decide.
    updated = await User.findOneAndUpdate(
      { _id: userId, role: ROLES.USER, userType: USER_TYPES.NGO, verificationStatus: { $in: FROM[decision] } },
      update,
      { returnDocument: 'after', session }
    );

    if (!updated) {
      const current = await User.findOne({ _id: userId, role: ROLES.USER, userType: USER_TYPES.NGO })
        .select('verificationStatus')
        .session(session)
        .lean();
      if (!current) throw ApiError.notFound('NGO not found');
      throw ApiError.conflict(`This NGO is already ${current.verificationStatus}`);
    }

    await logAdminAction({
      actor: adminId,
      action: approve ? AUDIT_ACTIONS.NGO_VERIFIED : AUDIT_ACTIONS.NGO_REJECTED,
      entity: 'User',
      entityId: userId,
      meta: { ...(remarks && { remarks }) },
      session,
    });
  });

  // After the commit: tell the NGO (never throws).
  await notify(
    userId,
    {
      type: NOTIFICATION_TYPES.VERIFICATION_UPDATED,
      title: approve ? 'Your NGO is verified' : 'Your NGO verification was rejected',
      message: approve
        ? 'An admin verified your NGO. You can now claim food donations.'
        : `An admin rejected your verification. Reason: ${remarks}. Please update your details or documents.`,
    },
    { email: true }
  );
  emitToUser(userId, SOCKET_EVENTS.VERIFICATION_UPDATED, {
    status: to,
    rejectionReason: approve ? null : remarks,
  });

  return { user: updated };
};

// ---------------------------------------------------------------------------
// Users: list, suspend / restore (task 7)
// suspendUser / restoreUser are the ONLY way to change isActive. Shared contract:
//   Jay's report review (task 6) and the no-show strikes (task 8) call them.
// ---------------------------------------------------------------------------

/** Fields shown in the admin users list. */
const LIST_FIELDS = {
  name: 1,
  email: 1,
  phone: 1,
  role: 1,
  userType: 1,
  verificationStatus: 1,
  isActive: 1,
  suspendedAt: 1,
  suspensionReason: 1,
  suspendedBy: 1,
  strikes: 1,
  lastStrikeAt: 1,
  lastLoginAt: 1,
  createdAt: 1,
  'ngoProfile.orgName': 1,
  'donorProfile.businessName': 1,
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Every user, newest first, with optional filters.
 * @param {{ page, limit, type?: 'DONOR'|'NGO'|'ADMIN', status?: 'ACTIVE'|'SUSPENDED', verificationStatus?, q? }} query
 */
export const listUsers = async ({ page, limit, type, status, verificationStatus, q }) => {
  const filter = {};
  if (type === ROLES.ADMIN) filter.role = ROLES.ADMIN;
  else if (type) Object.assign(filter, { role: ROLES.USER, userType: type });
  if (status) filter.isActive = status === 'ACTIVE';
  if (verificationStatus) filter.verificationStatus = verificationStatus;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { 'ngoProfile.orgName': rx }, { 'donorProfile.businessName': rx }];
  }
  return paginate(User, filter, {
    page,
    limit,
    sort: '-createdAt',
    allowedSort: ['createdAt'],
    select: LIST_FIELDS,
  });
};

/** Why a suspend / restore matched nothing: 404 unknown, 403 admin account, 409 already in that state. */
const whyNot = async (userId, session) => {
  const user = await User.findById(userId).select('role isActive').session(session).lean();
  if (!user) return ApiError.notFound('User not found');
  if (user.role === ROLES.ADMIN) return ApiError.forbidden('Admin accounts cannot be suspended');
  return ApiError.conflict(`This user is already ${user.isActive ? 'active' : 'suspended'}`);
};

/** Email a suspended user directly (the shared notifier only emails active accounts). Never throws. */
const emailSuspended = async (userId, { title, message }) => {
  if (!isEmailEnabled()) return;
  try {
    const user = await User.findById(userId).select('email').lean();
    if (user) await sendEmail({ to: user.email, subject: `FoodBridge: ${title}`, text: message });
  } catch (err) {
    console.error(`Suspension email failed: ${err.message}`);
  }
};

/**
 * Suspend a donor or NGO. One transaction: isActive=false + reason, refresh token cleared
 * (no new access tokens), audit log entry. The user is blocked on their next request
 * (loadCurrentUser checks isActive). Afterwards: in-app notification + email.
 *
 * @param {string} userId
 * @param {{ actor?: string|null, reason: string }} opts actor = admin id; omit / null = the system (auto-suspend)
 * @returns {Promise<{ user: object }>}
 * @throws {ApiError} 400 no reason; 404 unknown; 403 admin account; 409 already suspended
 */
export const suspendUser = async (userId, { actor = null, reason } = {}) => {
  if (!reason || !String(reason).trim()) throw ApiError.badRequest('A reason is required to suspend a user');
  let updated;

  await mongoose.connection.transaction(async (session) => {
    const set = { isActive: false, suspendedAt: new Date(), suspensionReason: reason };
    const unset = { refreshTokenHash: 1 };
    if (actor) set.suspendedBy = actor;
    else unset.suspendedBy = 1;

    // isActive is part of the filter, so two admins can't both suspend (and log twice).
    updated = await User.findOneAndUpdate(
      { _id: userId, role: ROLES.USER, isActive: true },
      { $set: set, $unset: unset },
      { returnDocument: 'after', session }
    );
    if (!updated) throw await whyNot(userId, session);

    await logAdminAction({
      actor: actor ?? undefined,
      action: AUDIT_ACTIONS.USER_SUSPENDED,
      entity: 'User',
      entityId: userId,
      meta: { reason },
      session,
    });
  });

  const payload = {
    type: NOTIFICATION_TYPES.ACCOUNT_SUSPENDED,
    title: 'Your account has been suspended',
    message: `Your FoodBridge account has been suspended. Reason: ${reason}. Contact support if you think this is a mistake.`,
  };
  await notify(userId, payload);
  await emailSuspended(userId, payload);

  return { user: updated };
};

/**
 * Restore a suspended donor or NGO. One transaction: isActive=true, suspension fields and strikes cleared,
 * audit log entry. Afterwards: in-app notification + email. They log in again as normal.
 *
 * @param {string} userId
 * @param {{ actor?: string|null, reason?: string }} [opts]
 * @returns {Promise<{ user: object }>}
 * @throws {ApiError} 404 unknown; 403 admin account; 409 already active
 */
export const restoreUser = async (userId, { actor = null, reason } = {}) => {
  let updated;

  await mongoose.connection.transaction(async (session) => {
    updated = await User.findOneAndUpdate(
      { _id: userId, role: ROLES.USER, isActive: false },
      // Strikes start again from 0, so one more no-show does not suspend the NGO straight away.
      { $set: { isActive: true, strikes: 0 }, $unset: { suspendedAt: 1, suspensionReason: 1, suspendedBy: 1, lastStrikeAt: 1 } },
      { returnDocument: 'after', session }
    );
    if (!updated) throw await whyNot(userId, session);

    await logAdminAction({
      actor: actor ?? undefined,
      action: AUDIT_ACTIONS.USER_RESTORED,
      entity: 'User',
      entityId: userId,
      meta: { ...(reason && { reason }) },
      session,
    });
  });

  await notify(
    userId,
    {
      type: NOTIFICATION_TYPES.ACCOUNT_RESTORED,
      title: 'Your account has been restored',
      message: 'An admin restored your FoodBridge account. You can log in and use it again.',
    },
    { email: true }
  );

  return { user: updated };
};
