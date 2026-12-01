import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { ROLES, USER_TYPES, VERIFICATION_STATUS } from '../constants/index.js';
import { toPoint } from '../utils/geo.js';
import { isEmailVerificationRequired, sendVerificationLink } from './emailVerification.service.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
} from '../utils/tokens.js';

/**
 * Create a new access + refresh token pair for a user and remember the
 * refresh token (as a hash) on the user. Only ONE refresh token is valid
 * at a time: issuing a new one replaces the old one.
 */
const issueTokens = async (user, { isLogin = false } = {}) => {
  const accessToken = signAccessToken(user.toTokenPayload());
  const refreshToken = signRefreshToken(user._id);

  const update = { refreshTokenHash: hashToken(refreshToken) };
  if (isLogin) update.lastLoginAt = new Date();
  await User.updateOne({ _id: user._id }, update);

  return { accessToken, refreshToken };
};

// Register a donor or NGO (data is already validated by registerSchema).
export const register = async (data) => {
  const { location, ...rest } = data;

  // Task 15: when email can be sent, a donor stays PENDING until they click the link in the
  // verification email. Without SMTP (fallback) donors are VERIFIED at signup as before (task 1),
  // so nobody gets stuck. NGOs always stay PENDING until an admin approves them (task 3).
  const emailVerificationRequired = isEmailVerificationRequired();
  const autoVerifyDonor = rest.userType === USER_TYPES.DONOR && !emailVerificationRequired;

  const user = await User.create({
    ...rest,
    ...(location && { location: toPoint(location.lat, location.lng) }),
    ...(autoVerifyDonor && { verificationStatus: VERIFICATION_STATUS.VERIFIED, verifiedAt: new Date() }),
  });

  const tokens = await issueTokens(user, { isLogin: true });
  await sendVerificationLink(user); // email, or the dev console; never throws
  return { user, emailVerificationRequired, ...tokens };
};

// Check email + password and log the user in.
export const login = async ({ email, password }) => {
  const user = await User.findOne({ email }).select('+password');

  // Same message for "no such email" and "wrong password", so attackers
  // can't use the login form to find out which emails are registered.
  if (!user || !(await user.comparePassword(password))) {
    throw ApiError.unauthorized('Invalid email or password');
  }
  if (!user.isActive) {
    throw ApiError.forbidden('Your account has been deactivated. Contact support.');
  }

  const tokens = await issueTokens(user, { isLogin: true });
  return { user, ...tokens };
};

/**
 * Swap a valid refresh token for a NEW access + refresh token pair (rotation).
 * The access token is rebuilt from the database, so changes such as an admin
 * verifying the account show up here.
 */
export const refresh = async (refreshToken) => {
  if (!refreshToken) throw ApiError.unauthorized('No refresh token');

  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw ApiError.unauthorized('Invalid or expired refresh token');
  }

  const user = await User.findById(payload.id).select('+refreshTokenHash');
  if (!user || !user.isActive) throw ApiError.unauthorized('Invalid refresh token');

  // The token is genuine but is not the latest one we issued: it was already
  // used or the user logged out. Possible theft, so end the session completely.
  if (user.refreshTokenHash !== hashToken(refreshToken)) {
    await User.updateOne({ _id: user._id }, { $unset: { refreshTokenHash: 1 } });
    throw ApiError.unauthorized('Session expired, please log in again');
  }

  const tokens = await issueTokens(user);
  return { user, ...tokens };
};

// Invalidate the refresh token so it can't be used again. Never fails.
export const logout = async (refreshToken) => {
  if (!refreshToken) return;
  try {
    const { id } = verifyRefreshToken(refreshToken);
    await User.updateOne(
      { _id: id, refreshTokenHash: hashToken(refreshToken) },
      { $unset: { refreshTokenHash: 1 } }
    );
  } catch {
    // Invalid/expired token: nothing to invalidate.
  }
};

// Load the logged-in user (fresh from the database).
export const getCurrentUser = async (userId) => {
  const user = await User.findById(userId);
  if (!user || !user.isActive) throw ApiError.unauthorized('User no longer exists');
  return user;
};

/**
 * Turn a nested object into dotted paths, so only the sent fields change:
 *   { address: { city: 'X' } }  ->  { 'address.city': 'X' }
 */
const toPaths = (obj, prefix = '') =>
  Object.entries(obj).reduce((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(acc, toPaths(value, path));
    else acc[path] = value;
    return acc;
  }, {});

/**
 * PATCH /api/users/me: change own name, phone, address, location and (donors) donor profile.
 * Only the sent fields change; null clears an optional field. Email, role, userType and
 * verification are not accepted by the validator. NGO organisation details stay on
 * PATCH /api/ngo/profile (which handles re-verification).
 *
 * @param {string} userId
 * @param {object} body validated by updateMeBody
 * @returns {Promise<{ user: import('mongoose').Document }>}
 * @throws {ApiError} 400 donorProfile for a non-donor, or an NGO clearing its phone
 */
export const updateMe = async (userId, body) => {
  const user = await getCurrentUser(userId);
  const { location, ...rest } = body;

  if (rest.donorProfile && user.userType !== USER_TYPES.DONOR) {
    throw ApiError.badRequest('Only donors have donor profile details');
  }
  if (rest.phone === null && user.userType === USER_TYPES.NGO) {
    throw ApiError.badRequest('NGOs must keep a phone number');
  }
  if (location && user.role === ROLES.ADMIN) {
    throw ApiError.badRequest('Admin accounts have no location');
  }

  for (const [path, value] of Object.entries(toPaths(rest))) {
    user.set(path, value === null ? undefined : value);
  }
  if (location) user.location = toPoint(location.lat, location.lng);

  await user.save(); // runs the User model's validators
  return { user };
};
