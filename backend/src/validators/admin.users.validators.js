import { z } from 'zod';
import { objectId, paginationQuery, trimmedString } from './common.validators.js';
import { ROLES, USER_TYPES, VERIFICATION_STATUS } from '../constants/index.js';

// Request schemas for the admin users module (/api/admin/verifications, /api/admin/users/*).
// Owner: Ketul.

/** Query of GET /api/admin/verifications. Default: NGOs waiting for review. */
export const verificationsQuery = paginationQuery.extend({
  status: z.enum(Object.values(VERIFICATION_STATUS)).default(VERIFICATION_STATUS.PENDING),
  userType: z.enum([USER_TYPES.NGO]).default(USER_TYPES.NGO),
});

/** Params of /api/admin/users/:id/... */
export const userIdParam = z.strictObject({ id: objectId });

/** Body of PATCH /api/admin/users/:id/verify. Remarks are required to reject. */
export const verifyUserBody = z
  .strictObject({
    decision: z.enum(['APPROVE', 'REJECT']),
    remarks: trimmedString(500, { min: 5 }).optional(),
  })
  .refine((b) => b.decision !== 'REJECT' || Boolean(b.remarks), {
    path: ['remarks'],
    message: 'Remarks are required when rejecting (at least 5 characters)',
  });

/** Query of GET /api/admin/users. All filters optional; q searches name, email and organisation. */
export const usersQuery = paginationQuery.extend({
  type: z.enum([USER_TYPES.DONOR, USER_TYPES.NGO, ROLES.ADMIN]).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  verificationStatus: z.enum(Object.values(VERIFICATION_STATUS)).optional(),
  q: trimmedString(100).optional(),
});

/** Body of PATCH /api/admin/users/:id/suspend. The reason is shown to the user. */
export const suspendUserBody = z.strictObject({ reason: trimmedString(500, { min: 5 }) });

/** Body of PATCH /api/admin/users/:id/restore. Optional note for the audit log. */
export const restoreUserBody = z.strictObject({ reason: trimmedString(500, { min: 5 }).optional() });
