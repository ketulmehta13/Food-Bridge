import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { paginate } from '../utils/queryBuilder.js';
import { logAdminAction } from './auditLog.service.js';
import { notify } from './notification.service.js';
import { emitToUser } from '../sockets/emitter.js';
import {
  ROLES,
  USER_TYPES,
  VERIFICATION_STATUS,
  AUDIT_ACTIONS,
  NOTIFICATION_TYPES,
  SOCKET_EVENTS,
} from '../constants/index.js';

// Admin: NGO verification (task 3). Owner: Ketul.
// Users (suspend / restore, task 7) will be added to this same module.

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
