import rateLimit from 'express-rate-limit';
import { createUploadMiddleware } from './upload.middleware.js';
import { NGO_LIMITS } from '../constants/index.js';

// Upload + rate-limit middlewares for NGO routes. Owner: Ketul.

const MB = 1024 * 1024;

/** Distribution photo: field "photo", exactly one jpeg/png/webp up to 5 MB. */
export const distributionPhotoUpload = createUploadMiddleware({
  field: 'photo',
  maxFiles: 1,
  maxFileSizeBytes: 5 * MB,
  allowedTypes: ['jpeg', 'png', 'webp'],
});

/** Verification document: field "document", exactly one pdf/jpeg/png up to 10 MB. */
export const verificationDocumentUpload = createUploadMiddleware({
  field: 'document',
  maxFiles: 1,
  maxFileSizeBytes: NGO_LIMITS.MAX_DOCUMENT_MB * MB,
  allowedTypes: ['pdf', 'jpeg', 'png'],
});

/** At most 20 file uploads per NGO per hour (each one costs storage). Use after loadCurrentUser. */
export const ngoUploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => `ngo-upload:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { success: false, statusCode: 429, message: 'Too many uploads, please try again later' },
});
