import mongoose from 'mongoose';
import { Donation, toPublicPhoto } from '../models/Donation.js';
import { ApiError } from '../utils/ApiError.js';
import { DONATION_STATUS, DONATION_LIMITS } from '../constants/index.js';
import { uploadImage, deleteFile, donationPhotosFolder } from './storage.service.js';

// Donor food photos. Owner: Jay. Photos are only added/removed while AVAILABLE and are
// kept when a donation is cancelled or expires (evidence for reports).

const MAX = DONATION_LIMITS.MAX_PHOTOS;
const TOO_MANY = `A donation can have at most ${MAX} photos`;

const notFound = () => ApiError.notFound('Donation not found');

/** Load the fields needed to decide whether photos can be added (404 if missing / not mine). */
const loadOwned = async (donorId, donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw notFound();
  const donation = await Donation.findOne({ _id: donationId, donor: donorId })
    .select('status bestBefore photos._id')
    .lean();
  if (!donation) throw notFound();
  return donation;
};

/** 409 unless the donation is AVAILABLE and before best-before. */
const assertEditable = (donation, now = new Date()) => {
  if (donation.status !== DONATION_STATUS.AVAILABLE) {
    throw ApiError.conflict(`Donation is ${donation.status}; photos can only change while AVAILABLE`);
  }
  if (donation.bestBefore <= now) throw ApiError.conflict('Donation has expired');
};

/** Delete uploaded files without failing the request (the caller is already failing). */
const deleteQuietly = (publicIds) =>
  Promise.allSettled(publicIds.map((id) => deleteFile(id))).then((results) => {
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.error(`Failed to delete orphaned file ${publicIds[i]}: ${r.reason?.message}`);
      }
    });
  });

/**
 * Cheap pre-check before any file bytes are read: mine, AVAILABLE, before best-before,
 * and room for at least one more photo.
 * @param {string} donorId
 * @param {string} donationId
 * @throws {ApiError} 404 missing / not mine; 409 wrong state or expired; 400 already full
 */
export const assertCanAddPhotos = async (donorId, donationId) => {
  const donation = await loadOwned(donorId, donationId);
  assertEditable(donation);
  if ((donation.photos?.length ?? 0) >= MAX) throw ApiError.badRequest(TOO_MANY);
};

/**
 * Upload photos and attach them to the donor's own donation.
 * Total photos never exceed MAX_PHOTOS, even with parallel requests: the atomic update
 * only matches while there is room. Files uploaded for a request that then fails are
 * deleted again.
 *
 * @param {string} donorId
 * @param {string} donationId
 * @param {Array<{ buffer: Buffer }>} files type-checked files from upload.middleware
 * @returns {Promise<{ photos: Array<{ _id, url }> }>}
 * @throws {ApiError} 400 too many photos; 404; 409; 502 storage failure
 */
export const addDonationPhotos = async (donorId, donationId, files) => {
  const donation = await loadOwned(donorId, donationId);
  assertEditable(donation);
  const existing = donation.photos?.length ?? 0;
  if (existing + files.length > MAX) throw ApiError.badRequest(TOO_MANY);

  // Upload everything; if any upload fails, remove the ones that succeeded.
  const folder = donationPhotosFolder(donationId);
  const results = await Promise.allSettled(files.map((f) => uploadImage(f.buffer, { folder })));
  const uploaded = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) {
    await deleteQuietly(uploaded.map((u) => u.publicId));
    throw failed.reason;
  }

  const now = new Date();
  const updated = await Donation.findOneAndUpdate(
    {
      _id: donationId,
      donor: donorId,
      status: DONATION_STATUS.AVAILABLE,
      bestBefore: { $gt: now },
      // Room for all new photos: the slot (MAX - n) must still be empty.
      [`photos.${MAX - files.length}`]: { $exists: false },
    },
    { $push: { photos: { $each: uploaded.map(({ url, publicId }) => ({ url, publicId })) } } },
    { returnDocument: 'after', runValidators: true, projection: { photos: 1 } }
  );

  if (!updated) {
    await deleteQuietly(uploaded.map((u) => u.publicId));
    const current = await loadOwned(donorId, donationId); // 404 if it vanished
    assertEditable(current, now); // 409 if claimed/cancelled/expired meanwhile
    throw ApiError.badRequest(TOO_MANY); // a parallel upload filled the slots
  }

  return { photos: updated.photos.map(toPublicPhoto) };
};

/**
 * Remove one photo from the donor's own AVAILABLE donation, then delete the file
 * (best effort: the DB is the source of truth, a storage failure is only logged).
 *
 * @param {string} donorId
 * @param {string} donationId
 * @param {string} photoId
 * @returns {Promise<{ photos: Array<{ _id, url }> }>}
 * @throws {ApiError} 404 donation or photo not found / not mine; 409 not AVAILABLE
 */
export const removeDonationPhoto = async (donorId, donationId, photoId) => {
  if (!mongoose.isValidObjectId(donationId) || !mongoose.isValidObjectId(photoId)) throw notFound();

  const before = await Donation.findOneAndUpdate(
    { _id: donationId, donor: donorId, status: DONATION_STATUS.AVAILABLE, 'photos._id': photoId },
    { $pull: { photos: { _id: photoId } } },
    { returnDocument: 'before', projection: { photos: 1 } }
  );

  if (!before) {
    const current = await loadOwned(donorId, donationId); // 404 if missing / not mine
    if (current.status !== DONATION_STATUS.AVAILABLE) {
      throw ApiError.conflict(`Donation is ${current.status}; photos can only change while AVAILABLE`);
    }
    throw ApiError.notFound('Photo not found');
  }

  const removed = before.photos.find((p) => String(p._id) === String(photoId));
  // Parts split off by an approved part request share the original's files: keep a file
  // while any other donation still shows it.
  const shared = await Donation.exists({ _id: { $ne: donationId }, 'photos.publicId': removed.publicId });
  if (!shared) await deleteQuietly([removed.publicId]);

  return {
    photos: before.photos.filter((p) => String(p._id) !== String(photoId)).map(toPublicPhoto),
  };
};
