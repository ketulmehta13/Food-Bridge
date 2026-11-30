import rateLimit from 'express-rate-limit';
import { createUploadMiddleware } from './upload.middleware.js';

// Upload + rate-limit middlewares for NGO routes. Owner: Ketul.

const MB = 1024 * 1024;

/** Distribution photo: field "photo", exactly one jpeg/png/webp up to 5 MB. */
export const distributionPhotoUpload = createUploadMiddleware({
  field: 'photo',
  maxFiles: 1,
  maxFileSizeBytes: 5 * MB,
  allowedTypes: ['jpeg', 'png', 'webp'],
});

/** At most 20 photo uploads per NGO per hour (each one costs storage). Use after loadCurrentUser. */
export const ngoPhotoUploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => `ngo-photo:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { success: false, statusCode: 429, message: 'Too many uploads, please try again later' },
});
