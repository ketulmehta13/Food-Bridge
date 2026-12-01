import crypto from 'node:crypto';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { hashToken } from '../utils/tokens.js';
import { sendEmail, isEmailEnabled } from '../utils/email.js';
import { env } from '../config/env.js';
import { USER_TYPES, VERIFICATION_STATUS } from '../constants/index.js';

// Email verification (task 15). Owner: Ketul.
//
// Signup creates a one-time link (/verify-email?token=...). Only the sha256 hash of the token
// is stored; the link expires after LINK_HOURS and works once. Clicking it sets emailVerifiedAt;
// a PENDING donor becomes VERIFIED (NGOs still wait for an admin).
//
// Fallback: verification is REQUIRED only when email can be sent (SMTP configured). Without
// SMTP, donors are verified at signup as before (task 1), so nobody gets stuck; in development
// the link is still printed in the server console so the flow can be tried.

export const LINK_HOURS = 24;
const RESEND_COOLDOWN_SECONDS = 60;
const HOUR_MS = 60 * 60 * 1000;

// ---- Mail delivery (test seam, like setStorageProvider) ----
let testMailer = null;

/** Tests only: { enabled: boolean, send: (message) => any }. Pass null to go back to real email. */
export const setVerificationMailerForTests = (mailer) => {
  testMailer = mailer;
};

/** True when new accounts must confirm their email (email can actually be sent). */
export const isEmailVerificationRequired = () => (testMailer ? testMailer.enabled : isEmailEnabled());

const linkFor = (token) => `${env.CLIENT_URL.replace(/\/+$/, '')}/verify-email?token=${token}`;

/**
 * Create a new one-time link for a user (replaces any older link) and deliver it:
 * email when enabled, else the server console in development. Never throws on delivery.
 * @param {import('mongoose').Document|object} user needs _id, name, email
 */
export const sendVerificationLink = async (user) => {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        emailVerifyTokenHash: hashToken(token),
        emailVerifyExpiresAt: new Date(now.getTime() + LINK_HOURS * HOUR_MS),
        emailVerifySentAt: now,
      },
    }
  );

  const link = linkFor(token);
  const message = {
    to: user.email,
    subject: 'FoodBridge: confirm your email',
    text:
      `Hi ${user.name},\n\nPlease confirm your email address for FoodBridge by opening this link:\n${link}\n\n` +
      `The link works once and expires in ${LINK_HOURS} hours. If you did not sign up, you can ignore this email.`,
  };

  try {
    if (testMailer) await testMailer.send(message);
    else if (isEmailEnabled()) await sendEmail(message);
    else if (env.NODE_ENV === 'development') console.log(`[dev] Email verification link for ${user.email}: ${link}`);
  } catch (err) {
    console.error(`Verification email failed: ${err.message}`);
  }
};

/**
 * Confirm an email with the token from the link. Works once; expired / unknown -> 400.
 * @param {string} token
 * @returns {Promise<{ user: import('mongoose').Document }>}
 */
export const verifyEmail = async (token) => {
  const tokenHash = hashToken(token);
  const now = new Date();
  const user = await User.findOne({ emailVerifyTokenHash: tokenHash, emailVerifyExpiresAt: { $gt: now } })
    .select('+emailVerifyTokenHash')
    .lean();
  if (!user) throw ApiError.badRequest('This link is invalid or has expired. Ask for a new one.');

  const set = { emailVerifiedAt: now };
  // Donors only needed a confirmed email; NGOs still wait for an admin.
  if (user.userType === USER_TYPES.DONOR && user.verificationStatus === VERIFICATION_STATUS.PENDING) {
    set.verificationStatus = VERIFICATION_STATUS.VERIFIED;
    set.verifiedAt = now;
  }

  // The token hash is in the filter, so the link works exactly once (also under a double click).
  const updated = await User.findOneAndUpdate(
    { _id: user._id, emailVerifyTokenHash: tokenHash },
    { $set: set, $unset: { emailVerifyTokenHash: 1, emailVerifyExpiresAt: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) throw ApiError.badRequest('This link is invalid or has expired. Ask for a new one.');
  return { user: updated };
};

/**
 * Send a new link. The answer never reveals whether the email exists, is already verified
 * or is suspended (no account discovery). At most one email per RESEND_COOLDOWN_SECONDS.
 * @param {string} email
 */
export const resendVerification = async (email) => {
  const user = await User.findOne({ email }).select('name email isActive emailVerifiedAt emailVerifySentAt').lean();
  if (!user || !user.isActive || user.emailVerifiedAt) return;
  const last = user.emailVerifySentAt?.getTime() ?? 0;
  if (Date.now() - last < RESEND_COOLDOWN_SECONDS * 1000) return;
  await sendVerificationLink(user);
};
