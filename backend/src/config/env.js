import 'dotenv/config';

// Central access to environment variables (with safe defaults for local dev).
export const env = Object.freeze({
  PORT: Number(process.env.PORT) || 5000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_PROD: process.env.NODE_ENV === 'production',

  MONGO_URI: process.env.MONGO_URI || '',

  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || '',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || '',
  JWT_ACCESS_EXPIRY: process.env.JWT_ACCESS_EXPIRY || '15m',
  JWT_REFRESH_EXPIRY: process.env.JWT_REFRESH_EXPIRY || '7d',

  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',

  // How many proxies sit in front of the app in production, so req.ip is the visitor's
  // real IP (used by rate limits). Render alone = 1; Vercel -> Render = 2.
  TRUST_PROXY: Number(process.env.TRUST_PROXY) || 1,

  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '',
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || '',

  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT) || 587,
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || '',

  // Scheduled jobs (expiry, no-shows). Set ENABLE_JOBS=false to turn them all off.
  ENABLE_JOBS: process.env.ENABLE_JOBS !== 'false',
});

const MIN_SECRET_LENGTH = 32;

/**
 * Problems that must stop the server from starting (checked by server.js, not on import,
 * so tests and scripts are unaffected). Returns { errors, warnings }.
 */
export const checkRuntimeConfig = (source = process.env) => {
  const errors = [];
  const warnings = [];
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    if ((source[key] ?? '').length < MIN_SECRET_LENGTH) {
      errors.push(`${key} must be set and at least ${MIN_SECRET_LENGTH} characters long`);
    }
  }
  if (source.JWT_ACCESS_SECRET && source.JWT_ACCESS_SECRET === source.JWT_REFRESH_SECRET) {
    errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }
  if (!source.MONGO_URI) errors.push('MONGO_URI must be set');
  if (!source.NODE_ENV) {
    warnings.push('NODE_ENV is not set: running as "development". Set NODE_ENV=production when deployed.');
  }
  return { errors, warnings };
};
