import { Router } from 'express';
import {
  register,
  login,
  refresh,
  logout,
  verifyEmail,
  resendVerification,
} from '../controllers/auth.controller.js';
import { validate } from '../middlewares/validate.middleware.js';
import { csrfGuard, requireJson } from '../middlewares/csrf.middleware.js';
import { authLimiter, sessionLimiter } from '../middlewares/rateLimit.middleware.js';
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '../validators/auth.validator.js';
import { emptyBody } from '../validators/common.validators.js';

// Auth routes, mounted at /api/auth. Owner: Ketul.
const router = Router();

// Every /api/auth write must carry the CSRF header (another site's form can't add it);
// this matters most for refresh/logout, which act on the cookies alone.
router.use(csrfGuard);

router.post('/register', authLimiter, requireJson, validate({ body: registerSchema }), register);
router.post('/login', authLimiter, requireJson, validate({ body: loginSchema }), login);
// Uses the refreshToken cookie. Own, higher limit: the app refreshes every 15 minutes.
router.post('/refresh', sessionLimiter, requireJson, validate({ body: emptyBody }), refresh);
// Works even if the access token has expired.
router.post('/logout', sessionLimiter, requireJson, validate({ body: emptyBody }), logout);

// Email verification (task 15): the link from the email, and "send me a new link".
router.post('/verify-email', authLimiter, requireJson, validate({ body: verifyEmailSchema }), verifyEmail);
router.post(
  '/resend-verification',
  authLimiter,
  requireJson,
  validate({ body: resendVerificationSchema }),
  resendVerification
);

export default router;
