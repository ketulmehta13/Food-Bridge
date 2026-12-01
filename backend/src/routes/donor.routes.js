import { Router } from 'express';
import { protect, requireUserType, requireVerified } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson, rejectBody } from '../middlewares/csrf.middleware.js';
import {
  createDonationLimiter,
  photoUploadLimiter,
  otpLimiter,
  writeLimiter,
} from '../middlewares/donorLimits.middleware.js';
import { donationPhotosUpload } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { idParam, emptyBody, emptyQuery } from '../validators/common.validators.js';
import {
  createDonationBody,
  listMyDonationsQuery,
  updateDonationBody,
  cancelDonationBody,
  photoParams,
} from '../validators/donor.validators.js';
import { rejectClaimRequestBody } from '../validators/claimRequest.validators.js';
import * as donor from '../controllers/donor.controller.js';
import * as claimRequests from '../controllers/claimRequest.controller.js';
import { USER_TYPES } from '../constants/index.js';

// Donor feature routes, mounted at /api/donor. Owner: Jay.
const router = Router();

// Every /api/donor route requires a logged-in, active DONOR user (re-checked against the DB),
// and state-changing requests must carry the CSRF header.
router.use(protect, requireUserType(USER_TYPES.DONOR), loadCurrentUser, csrfGuard);

// ---- Dashboard ----
router.get('/summary', validate({ query: emptyQuery }), donor.getSummary);

// ---- Donations ----
router.post(
  '/donations',
  requireVerified,
  createDonationLimiter,
  requireJson,
  validate({ query: emptyQuery, body: createDonationBody }),
  donor.createDonation
);
router.get('/donations', validate({ query: listMyDonationsQuery }), donor.listMyDonations);
router.get('/donations/:id', validate({ params: idParam, query: emptyQuery }), donor.getMyDonation);
router.patch(
  '/donations/:id',
  requireVerified,
  writeLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: updateDonationBody }),
  donor.updateDonation
);
router.patch(
  '/donations/:id/cancel',
  requireVerified,
  writeLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: cancelDonationBody }),
  donor.cancelDonation
);

// ---- Photos ----
// loadMyEditableDonation runs before the upload middleware reads any file bytes.
router.post(
  '/donations/:id/photos',
  requireVerified,
  photoUploadLimiter,
  validate({ params: idParam, query: emptyQuery }),
  donor.loadMyEditableDonation,
  donationPhotosUpload,
  donor.addPhotos
);
router.delete(
  '/donations/:id/photos/:photoId',
  requireVerified,
  writeLimiter,
  rejectBody,
  validate({ params: photoParams, query: emptyQuery }),
  donor.removePhoto
);

// ---- Pickup OTP ----
router.post(
  '/donations/:id/otp',
  requireVerified,
  otpLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: emptyBody }),
  donor.generateOtp
);

// ---- Part requests (an NGO asks for part of the food; the donor answers) ----
router.get(
  '/donations/:id/requests',
  validate({ params: idParam, query: emptyQuery }),
  claimRequests.listDonationRequests
);
router.patch(
  '/requests/:id/approve',
  requireVerified,
  writeLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: emptyBody }),
  claimRequests.approveRequest
);
router.patch(
  '/requests/:id/reject',
  requireVerified,
  writeLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: rejectClaimRequestBody }),
  claimRequests.rejectRequest
);

export default router;
