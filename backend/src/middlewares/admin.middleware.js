import rateLimit from 'express-rate-limit';
import { protect, authorize } from './auth.middleware.js';
import { loadCurrentUser } from './currentUser.middleware.js';
import { csrfGuard } from './csrf.middleware.js';
import { ROLES } from '../constants/index.js';

// Admin guard chain. Owner: Ketul. Shared: every /api/admin router starts with
//   router.use(adminOnly);
// logged in -> role ADMIN -> still active in the DB -> CSRF header on writes.
export const adminOnly = [protect, authorize(ROLES.ADMIN), loadCurrentUser, csrfGuard];

export const ADMIN_RATE_LIMITS = Object.freeze({
  WRITE: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 120 }), // admin actions / 15 min
});

/**
 * Admin write actions (verify, suspend, resolve, ...), per admin. Shared by every admin
 * router; put it on each PATCH/POST/DELETE route. Key: admin-write:<userId> (resetKey in tests).
 */
export const adminWriteLimiter = rateLimit({
  ...ADMIN_RATE_LIMITS.WRITE,
  keyGenerator: (req) => `admin-write:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, statusCode: 429, message: 'Too many admin actions, please wait a few minutes' },
});
