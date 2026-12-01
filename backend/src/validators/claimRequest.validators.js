import { z } from 'zod';
import { CLAIM_REQUEST_STATUS, DONATION_LIMITS } from '../constants/index.js';
import { objectId, paginationQuery, trimmedString } from './common.validators.js';

// Request schemas for partial claims (NGO asks for part of a donation; donor answers). Owner: Jay.

/** At most 2 decimals, e.g. 2, 0.5, 1.25 (float noise from JSON is tolerated). */
const twoDecimals = (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

const requestedItem = z.strictObject({
  index: z.number().int().min(0).max(DONATION_LIMITS.MAX_ITEMS - 1),
  quantity: z.number().positive().max(10000).refine(twoDecimals, { error: 'Use at most 2 decimals' }),
});

/** Body of POST /api/ngo/donations/:id/requests: which items, and how much of each. */
export const createClaimRequestBody = z.strictObject({
  items: z
    .array(requestedItem)
    .min(1)
    .max(DONATION_LIMITS.MAX_ITEMS)
    .refine((items) => new Set(items.map((i) => i.index)).size === items.length, {
      error: 'Each item can be asked for only once',
    }),
});

/** Body of PATCH /api/donor/requests/:id/reject. The reason is optional and shown to the NGO. */
export const rejectClaimRequestBody = z.strictObject({
  reason: trimmedString(300, { min: 3 }).optional(),
});

/** Query of GET /api/ngo/requests. */
export const myClaimRequestsQuery = paginationQuery.extend({
  status: z.enum(Object.values(CLAIM_REQUEST_STATUS)).optional(),
  donationId: objectId.optional(),
});
