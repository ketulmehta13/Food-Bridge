import { getCloudinary } from '../config/cloudinary.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

// The ONLY place that talks to file storage (Cloudinary). Shared by donor and NGO code.
// Callers pass bytes that were already checked (see upload.middleware.js) and get back
// { url, publicId }. Store publicId in the DB so the file can be deleted; never send it
// to clients, and never accept a file URL from a client.

/** Image upload settings applied by Cloudinary to every stored image. */
const IMAGE_UPLOAD_OPTIONS = Object.freeze({
  resource_type: 'image',
  use_filename: false, // random public id, never the client's filename
  unique_filename: true,
  overwrite: false,
  allowed_formats: ['jpg', 'png', 'webp'],
  // Incoming transformation: only the processed copy is stored. Limits the size and
  // re-encodes the image, which also strips EXIF/GPS metadata.
  transformation: [{ width: 1600, height: 1600, crop: 'limit' }],
});

/** Real provider backed by the Cloudinary SDK. */
const cloudinaryProvider = {
  upload: (buffer, { folder }) =>
    new Promise((resolve, reject) => {
      const stream = getCloudinary().uploader.upload_stream(
        { ...IMAGE_UPLOAD_OPTIONS, folder },
        (error, result) => (error ? reject(error) : resolve(result))
      );
      stream.end(buffer);
    }).then((result) => ({ url: result.secure_url, publicId: result.public_id })),

  destroy: async (publicId) => {
    const result = await getCloudinary().uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true,
    });
    if (result?.result !== 'ok' && result?.result !== 'not found') {
      throw new Error(`Cloudinary destroy returned "${result?.result}"`);
    }
  },
};

let provider = cloudinaryProvider;

/** Test seam: replace the storage provider ({ upload, destroy }) so tests never hit the network. */
export const setStorageProvider = (fake) => {
  provider = fake;
};

/** Restore the real Cloudinary provider. */
export const resetStorageProvider = () => {
  provider = cloudinaryProvider;
};

/** Configuration errors (500) pass through; anything else from storage becomes 502. */
const toStorageError = (err) =>
  err instanceof ApiError ? err : new ApiError(502, 'Image storage failed, please try again');

/**
 * Upload one image from memory.
 * @param {Buffer} buffer file bytes (already type-checked)
 * @param {{ folder: string }} opts target folder, e.g. donationPhotosFolder(id)
 * @returns {Promise<{ url: string, publicId: string }>} https URL + id needed to delete it
 * @throws {ApiError} 502 storage failure; 500 storage not configured
 */
export const uploadImage = async (buffer, { folder }) => {
  try {
    return await provider.upload(buffer, { folder });
  } catch (err) {
    throw toStorageError(err);
  }
};

/**
 * Delete a stored file. Deleting a file that is already gone counts as success.
 * @param {string} publicId
 * @throws {ApiError} 502 storage failure; 500 storage not configured
 */
export const deleteFile = async (publicId) => {
  try {
    await provider.destroy(publicId);
  } catch (err) {
    throw toStorageError(err);
  }
};

/** Folder for a donation's food photos: foodbridge/<NODE_ENV>/donations/<donationId>. */
export const donationPhotosFolder = (donationId) =>
  `foodbridge/${env.NODE_ENV}/donations/${donationId}`;
