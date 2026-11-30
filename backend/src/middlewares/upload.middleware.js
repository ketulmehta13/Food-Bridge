import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';
import { DONATION_LIMITS } from '../constants/index.js';

// Generic, safe multipart upload middleware. Shared by donor photos and NGO documents.
// Files are kept in memory, then each file's real type is detected from its first bytes
// (magic bytes); the client's mimetype and filename are never trusted.

const MB = 1024 * 1024;

const startsWith = (buf, bytes, offset = 0) =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

/** Known file signatures. Enable the ones a route accepts via `allowedTypes`. */
export const FILE_SIGNATURES = Object.freeze({
  jpeg: (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  png: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  webp: (b) => startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8),
  pdf: (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]), // "%PDF-" (not enabled for photos)
});

/** Detect a file's type from its bytes, limited to `allowedTypes`. Returns the type or null. */
export const detectFileType = (buffer, allowedTypes) =>
  allowedTypes.find((type) => FILE_SIGNATURES[type]?.(buffer)) ?? null;

// Multer error code -> our API error.
const MULTER_ERRORS = {
  LIMIT_FILE_SIZE: (max) => new ApiError(413, `Each file must be at most ${Math.round(max / MB)} MB`),
  LIMIT_FILE_COUNT: () => ApiError.badRequest('Too many files'),
  LIMIT_UNEXPECTED_FILE: () => ApiError.badRequest('Unexpected file field'),
  LIMIT_FIELD_COUNT: () => ApiError.badRequest('Only file fields are allowed'),
  LIMIT_FIELD_KEY: () => ApiError.badRequest('Field name too long'),
  LIMIT_FIELD_VALUE: () => ApiError.badRequest('Field value too long'),
  LIMIT_PART_COUNT: () => ApiError.badRequest('Too many parts'),
};

/**
 * Build an upload middleware for one file field.
 * - 415 unless multipart/form-data; 400 no files / wrong field / text fields / too many files /
 *   unknown file type; 413 file too large.
 * - On success: req.files = [{ buffer, size, detectedType, ... }].
 *
 * @param {object} opts
 * @param {string} opts.field              form field name, e.g. "photos"
 * @param {number} opts.maxFiles           max files per request
 * @param {number} opts.maxFileSizeBytes   max size of each file
 * @param {string[]} opts.allowedTypes     keys of FILE_SIGNATURES, e.g. ['jpeg','png','webp']
 * @example
 * // NGO registration certificate (PDF or image), one file, 10 MB:
 * const certificateUpload = createUploadMiddleware({
 *   field: 'certificate', maxFiles: 1, maxFileSizeBytes: 10 * MB,
 *   allowedTypes: ['pdf', 'jpeg', 'png'],
 * });
 */
export const createUploadMiddleware = ({ field, maxFiles, maxFileSizeBytes, allowedTypes }) => {
  for (const type of allowedTypes) {
    if (!FILE_SIGNATURES[type]) throw new Error(`createUploadMiddleware: unknown type "${type}"`);
  }

  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxFileSizeBytes, files: maxFiles, fields: 0, parts: maxFiles },
  }).array(field, maxFiles);

  return (req, res, next) => {
    if (!req.is('multipart/form-data')) {
      return next(new ApiError(415, 'Content-Type must be multipart/form-data'));
    }

    parse(req, res, (err) => {
      if (err) {
        const toApiError = MULTER_ERRORS[err.code];
        if (toApiError) return next(toApiError(maxFileSizeBytes));
        return next(ApiError.badRequest('Malformed multipart request'));
      }

      const files = req.files ?? [];
      if (files.length === 0) {
        return next(ApiError.badRequest(`Attach at least one file in the "${field}" field`));
      }

      const errors = [];
      files.forEach((file, index) => {
        file.detectedType = detectFileType(file.buffer, allowedTypes);
        if (!file.detectedType) {
          errors.push({
            location: 'body',
            field: `${field}.${index}`,
            message: `Unsupported file type. Allowed: ${allowedTypes.join(', ')}`,
          });
        }
      });
      if (errors.length) return next(ApiError.badRequest('Invalid file', errors));

      next();
    });
  };
};

/** Food photos: field "photos", up to MAX_PHOTOS files of 5 MB, jpeg/png/webp. */
export const donationPhotosUpload = createUploadMiddleware({
  field: 'photos',
  maxFiles: DONATION_LIMITS.MAX_PHOTOS,
  maxFileSizeBytes: 5 * MB,
  allowedTypes: ['jpeg', 'png', 'webp'],
});
