import { v2 as cloudinary } from 'cloudinary';
import { env } from './env.js';
import { ApiError } from '../utils/ApiError.js';

// Cloudinary SDK setup. Shared by donor photos and NGO documents.
// Importing this file never fails: the app and tests run without keys, and only an
// actual upload/delete without keys returns a clear 500.

let configured = false;

/** True when all three CLOUDINARY_* variables are set. */
export const isStorageConfigured = () =>
  Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);

/**
 * The configured Cloudinary v2 SDK.
 * @throws {ApiError} 500 when the CLOUDINARY_* variables are missing
 */
export const getCloudinary = () => {
  if (!isStorageConfigured()) {
    throw new ApiError(500, 'Image storage is not configured');
  }
  if (!configured) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }
  return cloudinary;
};
