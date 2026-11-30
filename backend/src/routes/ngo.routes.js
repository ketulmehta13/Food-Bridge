import { Router } from 'express';
import { protect, requireUserType } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { idParam } from '../validators/common.validators.js';
import { updateNgoProfileBody, nearbyDonationsQuery } from '../validators/ngo.validators.js';
import * as ngo from '../controllers/ngo.controller.js';
import { USER_TYPES } from '../constants/index.js';

// NGO feature routes, mounted at /api/ngo. Owner: Ketul.
const router = Router();

// Every /api/ngo route requires a logged-in, active NGO user (re-checked against the DB),
// and state-changing requests must carry the CSRF header. Same chain as the donor routes.
router.use(protect, requireUserType(USER_TYPES.NGO), loadCurrentUser, csrfGuard);

// ---- Profile ----
router.get('/profile', ngo.getProfile);
router.patch('/profile', requireJson, validate({ body: updateNgoProfileBody }), ngo.updateProfile);

// ---- Donations (browsing is allowed before verification; claiming will need requireVerified) ----
// "/nearby" must come before "/:id", otherwise "nearby" would be treated as an id.
router.get('/donations/nearby', validate({ query: nearbyDonationsQuery }), ngo.listNearbyDonations);
router.get('/donations/:id', validate({ params: idParam }), ngo.getDonation);

export default router;
