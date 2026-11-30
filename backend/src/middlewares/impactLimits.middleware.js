import { rateLimit, MemoryStore } from 'express-rate-limit';

// Rate limit for the PUBLIC impact endpoints (no login, so keyed by IP; behind proxies
// app.js sets "trust proxy" so req.ip is the visitor's real IP). Stays ON in tests.

export const PUBLIC_IMPACT_LIMIT = Object.freeze({ windowMs: 60 * 1000, limit: 60 }); // 60 / minute / IP

const store = new MemoryStore();

/** Shared by GET /api/impact/global and /leaderboard. */
export const publicImpactLimiter = rateLimit({
  ...PUBLIC_IMPACT_LIMIT,
  store,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, statusCode: 429, message: 'Too many requests, please try again later' },
});

/** Test seam: clear all counters. */
export const resetPublicImpactLimiter = () => store.resetAll();
