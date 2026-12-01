import { Router } from 'express';
import { adminOnly, adminWriteLimiter } from '../middlewares/admin.middleware.js';
import { requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { emptyQuery } from '../validators/common.validators.js';
import { verificationsQuery, userIdParam, verifyUserBody } from '../validators/admin.users.validators.js';
import * as ctrl from '../controllers/admin.users.controller.js';

// Admin: NGO verification and user management, mounted at /api/admin. Owner: Ketul.
const router = Router();

router.use(adminOnly);

// ---- NGO verification (task 3) ----
router.get('/verifications', validate({ query: verificationsQuery }), ctrl.listVerifications);
router.patch(
  '/users/:id/verify',
  adminWriteLimiter,
  requireJson,
  validate({ params: userIdParam, query: emptyQuery, body: verifyUserBody }),
  ctrl.verifyUser
);

export default router;
