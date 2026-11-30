import rateLimit from 'express-rate-limit';

// Per-NGO rate limits (keyed by the logged-in user, not the IP). Owner: Ketul.
// Use after protect/loadCurrentUser.

/**
 * Pickup code attempts: 30 per 15 minutes per NGO. Each code also locks after 5 wrong
 * attempts (pickupOtp.service.js); this limit stops guessing across regenerated codes.
 */
export const pickupOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => `ngo-otp:${req.user.id}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { success: false, statusCode: 429, message: 'Too many pickup code attempts, please wait a few minutes' },
});
