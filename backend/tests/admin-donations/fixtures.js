import { createUser } from '../helpers/factories.js';
import { ROLES, USER_TYPES, VERIFICATION_STATUS } from '../../src/constants/index.js';

// Shared setup for the admin donations / overview / analytics tests.

/** Admins, donors and NGOs used across the admin-donations tests. */
export const createCast = async () => {
  const [admin, admin2, suspendedAdmin, donor, donor2, ngo, ngo2, pendingNgo, suspendedDonor] = await Promise.all([
    createUser(ROLES.ADMIN),
    createUser(ROLES.ADMIN),
    createUser(ROLES.ADMIN, { isActive: false }),
    createUser(USER_TYPES.DONOR, { phone: '9500000001', donorProfile: { donorCategory: 'RESTAURANT', businessName: 'Spice Hub' } }),
    createUser(USER_TYPES.DONOR, { donorProfile: { donorCategory: 'HOTEL', businessName: 'Hotel Two' } }),
    createUser(USER_TYPES.NGO, { phone: '9500000002' }),
    createUser(USER_TYPES.NGO),
    createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING }),
    createUser(USER_TYPES.DONOR, { isActive: false }),
  ]);
  return { admin, admin2, suspendedAdmin, donor, donor2, ngo, ngo2, pendingNgo, suspendedDonor };
};

/** Set timestamps directly (bypasses Mongoose's automatic createdAt), for fixed-date fixtures. */
export const backdate = (Model, id, fields) => Model.collection.updateOne({ _id: id }, { $set: fields });

/** Every key anywhere in a JSON value (for deep leak scans). */
export const keysIn = (v, out = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => keysIn(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysIn(x, out); }
  return out;
};

/** Keys that must never appear in any admin response. */
export const FORBIDDEN_KEYS = ['pickupOtpHash', 'otpAttempts', 'password', 'refreshTokenHash', 'publicId'];
