import { Router } from 'express';
import { adminOnly, adminWriteLimiter } from '../middlewares/admin.middleware.js';
import { requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { emptyQuery } from '../validators/common.validators.js';
import {
  verificationsQuery,
  userIdParam,
  verifyUserBody,
  usersQuery,
  suspendUserBody,
  restoreUserBody,
} from '../validators/admin.users.validators.js';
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

// ---- Users: list, suspend / restore (task 7) ----
router.get('/users', validate({ query: usersQuery }), ctrl.listUsers);
router.patch(
  '/users/:id/suspend',
  adminWriteLimiter,
  requireJson,
  validate({ params: userIdParam, query: emptyQuery, body: suspendUserBody }),
  ctrl.suspendUser
);
router.patch(
  '/users/:id/restore',
  adminWriteLimiter,
  requireJson,
  validate({ params: userIdParam, query: emptyQuery, body: restoreUserBody }),
  ctrl.restoreUser
);

export default router;
