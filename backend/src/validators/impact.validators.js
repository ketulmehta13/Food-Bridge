import { z } from 'zod';
import { USER_TYPES } from '../constants/index.js';
import { currentImpactMonth } from '../services/impact.service.js';

// Request schemas for /api/impact/*.

/** Earliest month the leaderboard can be asked for. */
export const FIRST_IMPACT_MONTH = '2025-01';

const monthParam = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM')
  .refine((m) => m >= FIRST_IMPACT_MONTH, `Month cannot be before ${FIRST_IMPACT_MONTH}`)
  .refine((m) => m <= currentImpactMonth(), 'Month cannot be in the future');

/** Query of GET /api/impact/leaderboard. Unknown keys (e.g. "type[$ne]") -> 400. */
export const leaderboardQuery = z.strictObject({
  month: monthParam.optional().transform((m) => m ?? currentImpactMonth()),
  type: z.enum([USER_TYPES.DONOR, USER_TYPES.NGO]),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});
