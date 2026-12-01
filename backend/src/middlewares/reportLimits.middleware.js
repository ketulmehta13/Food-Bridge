import rateLimit from 'express-rate-limit';
import { createUploadMiddleware } from './upload.middleware.js';

// Limits and upload settings for /api/reports. Owner: Jay.

/** Reports (and evidence uploads) per user per window. Stays ON in tests to prove the 429. */
export const REPORT_RATE_LIMIT = Object.freeze({ windowMs: 60 * 60 * 1000, limit: 5 });

/**
 * 5 report requests per hour per user (keyed by user id, not IP).
 * Reset in tests with reportLimiter.resetKey(`report:${userId}`).
 */
export const reportLimiter = rateLimit({
  ...REPORT_RATE_LIMIT,
  keyGenerator: (req) => `report:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    success: false,
    statusCode: 429,
    message: 'You have sent several reports in a short time. Please try again later.',
  },
});

export const REPORT_EVIDENCE = Object.freeze({ FIELD: 'evidence', MAX_MB: 5 });

/** One evidence photo (jpeg/png/webp checked by magic bytes, max 5 MB). */
export const reportEvidenceUpload = createUploadMiddleware({
  field: REPORT_EVIDENCE.FIELD,
  maxFiles: 1,
  maxFileSizeBytes: REPORT_EVIDENCE.MAX_MB * 1024 * 1024,
  allowedTypes: ['jpeg', 'png', 'webp'],
});
