import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getMe, updateMe } from '../controllers/user.controller.js';
import { protect } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { emptyQuery } from '../validators/common.validators.js';
import { updateMeBody } from '../validators/user.validators.js';

// User account routes, mounted at /api/users. Owner: Ketul.
const router = Router();

router.use(protect); // every /api/users route needs a logged-in user

/** Profile edits: 30 per 15 minutes per user. */
const profileLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => `profile:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, statusCode: 429, message: 'Too many profile changes, please wait a few minutes' },
});

router.get('/me', getMe);

// Change own name, phone, address, location and donor profile fields (task 10).
router.patch(
  '/me',
  loadCurrentUser,
  csrfGuard,
  profileLimiter,
  requireJson,
  validate({ query: emptyQuery, body: updateMeBody }),
  updateMe
);

export default router;
