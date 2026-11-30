import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as donorService from '../services/donor.service.js';
import * as donorEditService from '../services/donor.edit.service.js';
import * as donorPhotoService from '../services/donor.photo.service.js';
import { generatePickupOtp } from '../services/pickupOtp.service.js';
import { getDonorSummary } from '../services/donor.summary.service.js';

// Thin handlers for /api/donor/*: read validated input, call one service, send the response.

export const createDonation = asyncHandler(async (req, res) => {
  const donation = await donorService.createDonation(req.user.id, req.body);
  ApiResponse.send(res, 201, donation, 'Donation posted');
});

export const listMyDonations = asyncHandler(async (req, res) => {
  const result = await donorService.listMyDonations(req.user.id, req.query);
  ApiResponse.send(res, 200, result, 'Donations fetched');
});

export const getMyDonation = asyncHandler(async (req, res) => {
  const result = await donorService.getMyDonation(req.user.id, req.params.id);
  ApiResponse.send(res, 200, result, 'Donation fetched');
});

export const updateDonation = asyncHandler(async (req, res) => {
  const result = await donorEditService.updateMyDonation(req.user.id, req.params.id, req.body);
  ApiResponse.send(res, 200, result, 'Donation updated');
});

export const cancelDonation = asyncHandler(async (req, res) => {
  const result = await donorEditService.cancelMyDonation(req.user.id, req.params.id, req.body.reason);
  ApiResponse.send(res, 200, result, 'Donation cancelled');
});

/**
 * Pre-check for photo uploads, run BEFORE multer reads the body: the donation must be
 * mine, AVAILABLE, before best-before and not full. Rejects early so nothing is read or uploaded.
 */
export const loadMyEditableDonation = asyncHandler(async (req, res, next) => {
  await donorPhotoService.assertCanAddPhotos(req.user.id, req.params.id);
  next();
});

export const addPhotos = asyncHandler(async (req, res) => {
  const result = await donorPhotoService.addDonationPhotos(req.user.id, req.params.id, req.files);
  ApiResponse.send(res, 201, result, 'Photos added');
});

export const removePhoto = asyncHandler(async (req, res) => {
  const result = await donorPhotoService.removeDonationPhoto(
    req.user.id,
    req.params.id,
    req.params.photoId
  );
  ApiResponse.send(res, 200, result, 'Photo removed');
});

export const generateOtp = asyncHandler(async (req, res) => {
  const result = await generatePickupOtp(req.user.id, req.params.id);
  // The plain OTP must never be cached by the browser or a proxy.
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  ApiResponse.send(res, 200, result, 'Pickup OTP generated');
});

export const getSummary = asyncHandler(async (req, res) => {
  const result = await getDonorSummary(req.user.id);
  ApiResponse.send(res, 200, result, 'Donor summary');
});
