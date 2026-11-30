import { Router } from 'express';
import { protect, requireUserType, requireVerified } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson, rejectBody } from '../middlewares/csrf.middleware.js';
import {
  createDonationLimiter,
  photoUploadLimiter,
  otpLimiter,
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
import * as donor from '../controllers/donor.controller.js';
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
  validate({ body: createDonationBody }),
  donor.createDonation
);
router.get('/donations', validate({ query: listMyDonationsQuery }), donor.listMyDonations);
router.get('/donations/:id', validate({ params: idParam }), donor.getMyDonation);
router.patch(
  '/donations/:id',
  requireVerified,
  requireJson,
  validate({ params: idParam, body: updateDonationBody }),
  donor.updateDonation
);
router.patch(
  '/donations/:id/cancel',
  requireVerified,
  requireJson,
  validate({ params: idParam, body: cancelDonationBody }),
  donor.cancelDonation
);

// ---- Photos ----
// loadMyEditableDonation runs before the upload middleware reads any file bytes.
router.post(
  '/donations/:id/photos',
  requireVerified,
  photoUploadLimiter,
  validate({ params: idParam }),
  donor.loadMyEditableDonation,
  donationPhotosUpload,
  donor.addPhotos
);
router.delete(
  '/donations/:id/photos/:photoId',
  requireVerified,
  rejectBody,
  validate({ params: photoParams }),
  donor.removePhoto
);

// ---- Pickup OTP ----
router.post(
  '/donations/:id/otp',
  requireVerified,
  otpLimiter,
  requireJson,
  validate({ params: idParam, body: emptyBody }),
  donor.generateOtp
);

export default router;
