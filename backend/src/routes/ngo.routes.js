import { Router } from 'express';
import { protect, requireUserType, requireVerified } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson, rejectBody } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { idParam, emptyBody, emptyQuery } from '../validators/common.validators.js';
import {
  updateNgoProfileBody,
  nearbyDonationsQuery,
  releaseClaimBody,
  myClaimsQuery,
  confirmPickupBody,
  distributeBody,
  uploadDocumentQuery,
  documentParams,
} from '../validators/ngo.validators.js';
import {
  distributionPhotoUpload,
  verificationDocumentUpload,
  ngoUploadLimiter,
} from '../middlewares/ngoUploads.middleware.js';
import { pickupOtpLimiter } from '../middlewares/ngoLimits.middleware.js';
import { claimRequestLimiter } from '../middlewares/claimRequestLimits.middleware.js';
import { createClaimRequestBody, myClaimRequestsQuery } from '../validators/claimRequest.validators.js';
import * as ngo from '../controllers/ngo.controller.js';
import * as claimRequests from '../controllers/claimRequest.controller.js';
import { USER_TYPES } from '../constants/index.js';

// NGO feature routes, mounted at /api/ngo. Owner: Ketul.
const router = Router();

// Every /api/ngo route requires a logged-in, active NGO user (re-checked against the DB),
// and state-changing requests must carry the CSRF header. Same chain as the donor routes.
router.use(protect, requireUserType(USER_TYPES.NGO), loadCurrentUser, csrfGuard);

// ---- Profile ----
router.get('/profile', ngo.getProfile);
router.patch('/profile', requireJson, validate({ body: updateNgoProfileBody }), ngo.updateProfile);

// ---- Verification documents (multipart field "document"; ?type=REGISTRATION_CERTIFICATE ...) ----
router.post(
  '/documents',
  validate({ query: uploadDocumentQuery }),
  ngo.checkDocumentUploadAllowed, // before any file bytes are read
  ngoUploadLimiter,
  verificationDocumentUpload,
  ngo.uploadDocument
);
router.delete('/documents/:documentId', validate({ params: documentParams }), ngo.deleteDocument);

// ---- Donations (browsing is allowed before verification; claiming is not) ----
// "/nearby" must come before "/:id", otherwise "nearby" would be treated as an id.
router.get('/donations/nearby', validate({ query: nearbyDonationsQuery }), ngo.listNearbyDonations);
router.get('/donations/:id', validate({ params: idParam }), ngo.getDonation);

// ---- Claims ----
router.post(
  '/donations/:id/claim',
  requireVerified,
  requireJson,
  validate({ params: idParam, body: emptyBody }),
  ngo.claimDonation
);
// Releasing is allowed even if verification was withdrawn, so food is never stuck.
router.post(
  '/donations/:id/release',
  requireJson,
  validate({ params: idParam, body: releaseClaimBody }),
  ngo.releaseClaim
);
// Pickup: the claiming NGO enters the donor's 6-digit code at handover.
router.post(
  '/donations/:id/pickup',
  pickupOtpLimiter,
  requireJson,
  validate({ params: idParam, body: confirmPickupBody }),
  ngo.confirmPickup
);
router.get('/claims', validate({ query: myClaimsQuery }), ngo.listMyClaims);

// ---- Part requests (added by Jay, agreed with Ketul): ask the donor for part of the food ----
router.post(
  '/donations/:id/requests',
  requireVerified,
  claimRequestLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: createClaimRequestBody }),
  claimRequests.createRequest
);
router.get('/requests', validate({ query: myClaimRequestsQuery }), claimRequests.listMyRequests);
// Withdrawing is allowed even if verification was withdrawn.
router.delete(
  '/requests/:id',
  claimRequestLimiter,
  rejectBody,
  validate({ params: idParam, query: emptyQuery }),
  claimRequests.withdrawRequest
);

// ---- Distribution (only the NGO that picked the food up) ----
router.post(
  '/donations/:id/distribute',
  requireJson,
  validate({ params: idParam, body: distributeBody }),
  ngo.markDistributed
);
// Optional photo, multipart field "photo". Checked before any file bytes are read.
router.post(
  '/donations/:id/distribution-photo',
  validate({ params: idParam }),
  ngo.checkDistributionPhotoAllowed,
  ngoUploadLimiter,
  distributionPhotoUpload,
  ngo.setDistributionPhoto
);

export default router;
