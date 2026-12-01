import rateLimit from 'express-rate-limit';

// Per-NGO limit on part requests (keyed by user id, not IP). Owner: Jay. Use after protect.
// Stays ON in tests (like the donor limiters) so the 429 can be proven.

export const CLAIM_REQUEST_RATE_LIMIT = Object.freeze({ windowMs: 60 * 60 * 1000, limit: 30 }); // 30 / hour

/** Limits how many part requests one NGO can send per window. */
export const claimRequestLimiter = rateLimit({
  ...CLAIM_REQUEST_RATE_LIMIT,
  keyGenerator: (req) => `claim-request:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, statusCode: 429, message: 'Too many requests, please try again later' },
});
