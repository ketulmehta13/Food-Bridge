import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { uploadPrivateDocument, deletePrivateDocument, ngoDocumentsFolder } from './storage.service.js';
import { NGO_LIMITS, NGO_DOCUMENT_LABELS, VERIFICATION_STATUS } from '../constants/index.js';

// NGO verification documents (registration certificate etc.). Owner: Ketul.
// Files are stored privately; clients only ever get { _id, name, docType, fileType, url, uploadedAt }.

const MAX = NGO_LIMITS.MAX_DOCUMENTS;
const V = VERIFICATION_STATUS;

const loadNgo = async (ngoId) => {
  const ngo = await User.findById(ngoId).select('verificationStatus ngoProfile.documents').lean();
  if (!ngo) throw ApiError.unauthorized('User no longer exists');
  return ngo;
};

/** Cheap check before reading any file bytes: room for one more document. */
export const assertCanUploadDocument = async (ngoId) => {
  const ngo = await loadNgo(ngoId);
  if ((ngo.ngoProfile?.documents?.length ?? 0) >= MAX) {
    throw ApiError.badRequest(`You can upload at most ${MAX} documents. Delete one first.`);
  }
};

/**
 * Upload a verification document and attach it to the NGO.
 * A REJECTED NGO that uploads a new document goes back to PENDING (re-review).
 *
 * @param {string} ngoId
 * @param {string} docType one of NGO_DOCUMENT_TYPES (validated)
 * @param {{ buffer: Buffer, detectedType: 'pdf'|'jpeg'|'png' }} file type-checked file
 * @returns {Promise<{ user: object, verificationReset: boolean }>}
 * @throws {ApiError} 400 too many documents; 502/500 storage
 */
export const uploadDocument = async (ngoId, docType, file) => {
  await assertCanUploadDocument(ngoId);

  const stored = await uploadPrivateDocument(file.buffer, { folder: ngoDocumentsFolder(ngoId) });
  const document = {
    name: NGO_DOCUMENT_LABELS[docType],
    docType,
    fileType: file.detectedType,
    url: stored.url,
    publicId: stored.publicId,
    uploadedAt: new Date(),
  };

  // Atomic: only push while there is room (parallel uploads can't exceed the limit).
  const before = await User.findOneAndUpdate(
    { _id: ngoId, [`ngoProfile.documents.${MAX - 1}`]: { $exists: false } },
    { $push: { 'ngoProfile.documents': document } },
    { returnDocument: 'before', projection: { verificationStatus: 1 } }
  );
  if (!before) {
    await deleteQuietly(stored.publicId);
    throw ApiError.badRequest(`You can upload at most ${MAX} documents. Delete one first.`);
  }

  let verificationReset = false;
  if (before.verificationStatus === V.REJECTED) {
    await User.updateOne(
      { _id: ngoId, verificationStatus: V.REJECTED },
      { $set: { verificationStatus: V.PENDING }, $unset: { rejectionReason: 1 } }
    );
    verificationReset = true;
  }

  // FEATURE HOOK (admin): tell admins a new document is waiting for review.

  return { user: await User.findById(ngoId), verificationReset };
};

/**
 * Delete one of the NGO's documents. Not allowed once VERIFIED (it was the evidence
 * an admin approved).
 *
 * @param {string} ngoId
 * @param {string} documentId
 * @returns {Promise<{ user: object }>}
 * @throws {ApiError} 404 unknown document; 409 NGO is verified
 */
export const deleteDocument = async (ngoId, documentId) => {
  if (!mongoose.isValidObjectId(documentId)) throw ApiError.notFound('Document not found');

  const ngo = await User.findById(ngoId).select('verificationStatus ngoProfile.documents').lean();
  const doc = ngo?.ngoProfile?.documents?.find((d) => String(d._id) === String(documentId));
  if (!doc) throw ApiError.notFound('Document not found');
  if (ngo.verificationStatus === V.VERIFIED) {
    throw ApiError.conflict('Your NGO is verified, so its documents can no longer be deleted. Contact an admin.');
  }

  const result = await User.updateOne(
    { _id: ngoId, verificationStatus: { $ne: V.VERIFIED } },
    { $pull: { 'ngoProfile.documents': { _id: doc._id } } }
  );
  if (!result.modifiedCount) throw ApiError.conflict('Your profile changed meanwhile, please reload');
  await deleteQuietly(doc.publicId);

  return { user: await User.findById(ngoId) };
};

/** Delete a stored file without failing the request (logs instead). */
const deleteQuietly = async (publicId) => {
  try {
    await deletePrivateDocument(publicId);
  } catch (err) {
    console.error(`Failed to delete NGO document ${publicId}: ${err.message}`);
  }
};
