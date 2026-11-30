import mongoose from 'mongoose';
import { Donation } from '../models/Donation.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { transitionDonation, logClaimAction } from './donationStatus.service.js';
import { uploadImage, deleteFile } from './storage.service.js';
import { getDonationForNgo } from './ngoDonations.service.js';
import * as donationEvents from './donationEvents.service.js';
import { recordImpact } from './impact.service.js';
import { DONATION_STATUS, CLAIM_ACTIONS } from '../constants/index.js';

// NGO: record that picked-up food was served, with an optional photo. Owner: Ketul.

const S = DONATION_STATUS;
const notFound = () => ApiError.notFound('Donation not found');

/** Statuses in which the claiming NGO may add/replace the distribution photo. */
const PHOTO_STATUSES = [S.PICKED_UP, S.DISTRIBUTED];

/** Folder for distribution photos: foodbridge/<NODE_ENV>/donations/<id>/distribution. */
const distributionPhotoFolder = (donationId) =>
  `foodbridge/${env.NODE_ENV}/donations/${donationId}/distribution`;

/** Delete a stored file without failing the request (logs instead). */
const deleteQuietly = async (publicId) => {
  try {
    await deleteFile(publicId);
  } catch (err) {
    console.error(`Failed to delete distribution photo ${publicId}: ${err.message}`);
  }
};

/**
 * Mark a picked-up donation as DISTRIBUTED. Only the NGO that picked it up.
 * Records how many people were fed and an optional note, logs DISTRIBUTED in the
 * claim history (same transaction) and thanks the donor.
 *
 * @param {string} ngoId
 * @param {string} donationId
 * @param {{ beneficiariesCount: number, note?: string }} input validated body
 * @returns {Promise<{ donation: object }>} the NGO's view, now DISTRIBUTED
 * @throws {ApiError} 404 missing / not this NGO's; 409 not picked up yet or already distributed
 */
export const markDistributed = async (ngoId, donationId, { beneficiariesCount, note }) => {
  let distributed;
  try {
    await mongoose.connection.transaction(async (session) => {
      distributed = await transitionDonation({
        donationId,
        from: [S.PICKED_UP],
        to: S.DISTRIBUTED,
        extraFilter: { claimedBy: ngoId },
        set: { distributedAt: new Date(), beneficiariesCount, ...(note && { distributionNote: note }) },
        session,
      });
      await logClaimAction({
        donation: donationId,
        ngo: ngoId,
        actor: ngoId,
        action: CLAIM_ACTIONS.DISTRIBUTED,
        session,
      });
      // Count meals / kg / CO2 saved exactly once, committed together with the status change.
      await recordImpact(distributed, { session });
    });
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 409) {
      const current = await Donation.findById(donationId).select('status').lean();
      if (current?.status === S.CLAIMED) {
        throw ApiError.conflict("Confirm the pickup with the donor's code before recording the distribution");
      }
      if (current?.status === S.DISTRIBUTED) throw ApiError.conflict('This donation is already marked as distributed');
    }
    throw err;
  }

  await donationEvents.distributed(distributed); // never throws
  return getDonationForNgo(ngoId, donationId);
};

/**
 * Cheap check before any file bytes are read: this NGO picked it up (or distributed it).
 * @throws {ApiError} 404 missing / not this NGO's; 409 wrong status
 */
export const assertCanSetDistributionPhoto = async (ngoId, donationId) => {
  if (!mongoose.isValidObjectId(donationId)) throw notFound();
  const donation = await Donation.findOne({ _id: donationId, claimedBy: ngoId }).select('status').lean();
  if (!donation) throw notFound();
  if (!PHOTO_STATUSES.includes(donation.status)) {
    throw ApiError.conflict('A distribution photo can be added only after the pickup is confirmed');
  }
};

/**
 * Add or replace the distribution photo. The old file is deleted after the new one is saved;
 * if the donation changed meanwhile, the new upload is deleted again.
 *
 * @param {string} ngoId
 * @param {string} donationId
 * @param {{ buffer: Buffer }} file type-checked image from the upload middleware
 * @returns {Promise<{ donation: object }>}
 * @throws {ApiError} 404; 409; 502 storage failure; 500 storage not configured
 */
export const setDistributionPhoto = async (ngoId, donationId, file) => {
  await assertCanSetDistributionPhoto(ngoId, donationId);

  const uploaded = await uploadImage(file.buffer, { folder: distributionPhotoFolder(donationId) });

  const before = await Donation.findOneAndUpdate(
    { _id: donationId, claimedBy: ngoId, status: { $in: PHOTO_STATUSES } },
    { $set: { distributionPhoto: uploaded } },
    { returnDocument: 'before', projection: { distributionPhoto: 1 } }
  );
  if (!before) {
    await deleteQuietly(uploaded.publicId);
    throw ApiError.conflict('Donation changed meanwhile, please reload');
  }
  if (before.distributionPhoto?.publicId) await deleteQuietly(before.distributionPhoto.publicId);

  return getDonationForNgo(ngoId, donationId);
};
