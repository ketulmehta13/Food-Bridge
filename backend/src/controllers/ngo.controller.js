import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as ngoService from '../services/ngo.service.js';
import * as ngoDonations from '../services/ngoDonations.service.js';
import * as ngoClaims from '../services/ngoClaims.service.js';
import * as ngoDistribution from '../services/ngoDistribution.service.js';
import * as ngoDocuments from '../services/ngoDocuments.service.js';

// Thin handlers for /api/ngo/*: read validated input, call one service, send the response.

// ---- Profile ----

export const getProfile = asyncHandler(async (req, res) => {
  const user = await ngoService.getProfile(req.user.id);
  ApiResponse.send(res, 200, { user }, 'Profile fetched');
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { user, verificationReset } = await ngoService.updateProfile(req.user.id, req.body);
  ApiResponse.send(
    res,
    200,
    { user, verificationReset },
    verificationReset
      ? 'Profile updated. Your NGO will be re-verified because the organisation details changed.'
      : 'Profile updated'
  );
});

// ---- Donations ----

export const listNearbyDonations = asyncHandler(async (req, res) => {
  const result = await ngoDonations.listNearbyDonations(req.user.id, req.query);
  ApiResponse.send(res, 200, result, 'Nearby donations fetched');
});

export const getDonation = asyncHandler(async (req, res) => {
  const result = await ngoDonations.getDonationForNgo(req.user.id, req.params.id);
  ApiResponse.send(res, 200, result, 'Donation fetched');
});

// ---- Claims ----

export const claimDonation = asyncHandler(async (req, res) => {
  const result = await ngoClaims.claimDonation(req.user.id, req.params.id);
  ApiResponse.send(res, 200, result, 'Donation claimed. Pickup details are now visible.');
});

export const releaseClaim = asyncHandler(async (req, res) => {
  const result = await ngoClaims.releaseClaim(req.user.id, req.params.id, req.body?.reason);
  ApiResponse.send(res, 200, result, 'Claim released. The donation is available to other NGOs again.');
});

export const listMyClaims = asyncHandler(async (req, res) => {
  const result = await ngoClaims.listMyClaims(req.user.id, req.query);
  ApiResponse.send(res, 200, result, 'Claims fetched');
});

export const confirmPickup = asyncHandler(async (req, res) => {
  const result = await ngoClaims.confirmPickup(req.user.id, req.params.id, req.body.otp);
  ApiResponse.send(res, 200, result, 'Pickup confirmed. Thank you for collecting the food!');
});

// ---- Distribution ----

export const markDistributed = asyncHandler(async (req, res) => {
  const result = await ngoDistribution.markDistributed(req.user.id, req.params.id, req.body);
  ApiResponse.send(res, 200, result, 'Distribution recorded. Thank you for feeding people in need!');
});

/** Runs before the upload is parsed, so no file bytes are read for a request that will fail. */
export const checkDistributionPhotoAllowed = asyncHandler(async (req, res, next) => {
  await ngoDistribution.assertCanSetDistributionPhoto(req.user.id, req.params.id);
  next();
});

export const setDistributionPhoto = asyncHandler(async (req, res) => {
  const result = await ngoDistribution.setDistributionPhoto(req.user.id, req.params.id, req.files[0]);
  ApiResponse.send(res, 200, result, 'Photo saved');
});

// ---- Verification documents ----

/** Runs before the upload is parsed: room for one more document? */
export const checkDocumentUploadAllowed = asyncHandler(async (req, res, next) => {
  await ngoDocuments.assertCanUploadDocument(req.user.id);
  next();
});

export const uploadDocument = asyncHandler(async (req, res) => {
  const { user, verificationReset } = await ngoDocuments.uploadDocument(req.user.id, req.query.type, req.files[0]);
  ApiResponse.send(
    res,
    201,
    { user, verificationReset },
    verificationReset
      ? 'Document uploaded. Your NGO has been sent back for admin review.'
      : 'Document uploaded'
  );
});

export const deleteDocument = asyncHandler(async (req, res) => {
  const result = await ngoDocuments.deleteDocument(req.user.id, req.params.documentId);
  ApiResponse.send(res, 200, result, 'Document deleted');
});
