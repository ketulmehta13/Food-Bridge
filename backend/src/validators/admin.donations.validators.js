import { z } from 'zod';
import { objectId, paginationFields, trimmedString } from './common.validators.js';
import { DONATION_STATUS } from '../constants/index.js';

// Request schemas for the admin overview, donations monitor and analytics. Owner: Jay.

const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 366;
export const ANALYTICS_RANGES = Object.freeze(['30d', '90d', '12m']);
export const CANCEL_REASON = Object.freeze({ MIN: 10, MAX: 500 });

/** A calendar day "YYYY-MM-DD" (an India-time day; the service turns it into a time range). */
const day = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Use a date like 2026-12-01')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Not a real date');

/** Query of GET /api/admin/donations. Strict: unknown keys and operators -> 400. */
export const listDonationsQuery = z
  .strictObject({
    ...paginationFields,
    status: z.enum(Object.values(DONATION_STATUS)).optional(),
    city: trimmedString(60, { min: 2 }).optional(),
    from: day.optional(),
    to: day.optional(),
    q: trimmedString(50, { min: 2 }).optional(),
    donorId: objectId.optional(),
    ngoId: objectId.optional(),
    sort: z.enum(['newest', 'oldest', 'bestBefore']).default('newest'),
  })
  .superRefine((q, ctx) => {
    if (q.from && q.to) {
      const span = (Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`)) / DAY_MS;
      if (span < 0) ctx.addIssue({ code: 'custom', path: ['to'], message: '"to" must be on or after "from"' });
      else if (span + 1 > MAX_RANGE_DAYS) {
        ctx.addIssue({ code: 'custom', path: ['to'], message: `The date range can be at most ${MAX_RANGE_DAYS} days` });
      }
    }
  });

/** Body of PATCH /api/admin/donations/:id/cancel. */
export const adminCancelBody = z.strictObject({
  reason: trimmedString(CANCEL_REASON.MAX, { min: CANCEL_REASON.MIN }),
});

/** Query of GET /api/admin/analytics. */
export const analyticsQuery = z.strictObject({
  range: z.enum(ANALYTICS_RANGES).default('30d'),
});
