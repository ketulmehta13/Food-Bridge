import { v2 as cloudinary } from 'cloudinary';
import { env } from './env.js';
import { ApiError } from '../utils/ApiError.js';

// Cloudinary SDK setup. Shared by donor photos and NGO documents.
// Importing this file never fails: the app and tests run without keys, and only an
// actual upload/delete without keys returns a clear 500.

const envKeys = () => ({
  cloudName: env.CLOUDINARY_CLOUD_NAME,
  apiKey: env.CLOUDINARY_API_KEY,
  apiSecret: env.CLOUDINARY_API_SECRET,
});

const hasAllKeys = (k) => Boolean(k.cloudName && k.apiKey && k.apiSecret);

/**
 * Build a lazy accessor for a Cloudinary SDK instance. The app uses the default one
 * (env keys + the real SDK); tests pass fake keys / a fake SDK (no network).
 * @param {{ getKeys?: () => object, sdk?: { config: Function } }} [deps]
 */
export const createCloudinaryAccessor = ({ getKeys = envKeys, sdk = cloudinary } = {}) => {
  let configured = false;
  return {
    isConfigured: () => hasAllKeys(getKeys()),
    get: () => {
      const keys = getKeys();
      if (!hasAllKeys(keys)) throw new ApiError(500, 'Image storage is not configured');
      if (!configured) {
        sdk.config({
          cloud_name: keys.cloudName,
          api_key: keys.apiKey,
          api_secret: keys.apiSecret,
          secure: true,
        });
        configured = true;
      }
      return sdk;
    },
  };
};

const defaultAccessor = createCloudinaryAccessor();

/** True when all three CLOUDINARY_* variables are set. */
export const isStorageConfigured = () => defaultAccessor.isConfigured();

/**
 * The configured Cloudinary v2 SDK.
 * @throws {ApiError} 500 when the CLOUDINARY_* variables are missing
 */
export const getCloudinary = () => defaultAccessor.get();
