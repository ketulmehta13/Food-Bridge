import rateLimit from 'express-rate-limit';

/**
 * Per-donor rate limits. Keyed by the logged-in user's id (not the IP), so one donor
 * cannot flood the API from many IPs and donors behind one IP don't block each other.
 * Use after protect/loadCurrentUser. Unlike the global limiters these stay ON in tests,
 * so tests can prove the 429; reset between tests with limiter.resetKey(userId).
 */
export const DONOR_RATE_LIMITS = Object.freeze({
  CREATE_DONATION: Object.freeze({ windowMs: 60 * 60 * 1000, limit: 20 }), // 20 posts / hour
  PHOTO_UPLOAD: Object.freeze({ windowMs: 60 * 60 * 1000, limit: 30 }), // 30 uploads / hour
  OTP_GENERATE: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 10 }), // 10 OTPs / 15 min
  WRITE: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 120 }), // other writes / 15 min
});

const perUserLimiter = ({ windowMs, limit }) =>
  rateLimit({
    windowMs,
    limit,
    keyGenerator: (req) => `user:${req.user.id}`,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      success: false,
      statusCode: 429,
      message: 'Too many requests, please try again later',
    },
  });

/** Limits how many donations one donor can post per window. */
export const createDonationLimiter = perUserLimiter(DONOR_RATE_LIMITS.CREATE_DONATION);

/** Limits how many photo upload requests one donor can make per window. */
export const photoUploadLimiter = perUserLimiter(DONOR_RATE_LIMITS.PHOTO_UPLOAD);

/** Limits how many pickup OTPs one donor can generate per window. */
export const otpLimiter = perUserLimiter(DONOR_RATE_LIMITS.OTP_GENERATE);

/**
 * General per-user limit for writes without their own limiter (edit, cancel, photo delete,
 * notification updates). Keyed by user id, so it works behind shared IPs.
 */
export const writeLimiter = perUserLimiter(DONOR_RATE_LIMITS.WRITE);
