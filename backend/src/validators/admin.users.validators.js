import { z } from 'zod';
import { objectId, paginationQuery, trimmedString } from './common.validators.js';
import { USER_TYPES, VERIFICATION_STATUS } from '../constants/index.js';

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
