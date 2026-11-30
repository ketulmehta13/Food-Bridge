import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

// Best-effort email. Never throws into the caller, never runs in tests, and quietly
// skips (one warning) when SMTP is not configured. Never put OTPs or donor contact
// details in emails.

/** Counters for tests (proves no transport is created under NODE_ENV=test). */
export const emailStats = { transportsCreated: 0, sent: 0, failed: 0 };

const envConfig = () => ({
  nodeEnv: env.NODE_ENV,
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  user: env.SMTP_USER,
  pass: env.SMTP_PASS,
  from: env.SMTP_FROM,
});

/**
 * Build an email sender. The app uses the default one (env SMTP_* + nodemailer);
 * tests pass a fake config / transport factory so the real paths run without a network.
 * @param {{ getConfig?: () => object, createTransport?: Function, stats?: object }} [deps]
 */
export const createEmailSender = ({
  getConfig = envConfig,
  createTransport = nodemailer.createTransport,
  stats = emailStats,
} = {}) => {
  let transporter = null;
  let warnedNotConfigured = false;

  const isConfigured = (c) => Boolean(c.host && c.user && c.pass);

  const isEnabled = () => {
    const c = getConfig();
    return c.nodeEnv !== 'test' && isConfigured(c);
  };

  /**
   * Send one email, best effort.
   * @param {{ to: string, subject: string, text: string, html?: string }} message
   * @returns {Promise<{ sent: boolean, reason?: string }>} never rejects
   */
  const send = async ({ to, subject, text, html }) => {
    const c = getConfig();
    if (c.nodeEnv === 'test') return { sent: false, reason: 'test' };
    if (!isConfigured(c)) {
      if (!warnedNotConfigured) {
        console.warn('Email skipped: SMTP_HOST / SMTP_USER / SMTP_PASS are not set');
        warnedNotConfigured = true;
      }
      return { sent: false, reason: 'not-configured' };
    }
    try {
      if (!transporter) {
        transporter = createTransport({
          host: c.host,
          port: c.port,
          secure: c.port === 465,
          auth: { user: c.user, pass: c.pass },
        });
        stats.transportsCreated += 1;
      }
      await transporter.sendMail({ from: c.from || c.user, to, subject, text, html });
      stats.sent += 1;
      return { sent: true };
    } catch (err) {
      stats.failed += 1;
      console.error(`Email to ${to} failed: ${err.message}`);
      return { sent: false, reason: 'error' };
    }
  };

  return { isEnabled, send };
};

const defaultSender = createEmailSender();

/** True when sendEmail would actually try to send (not in tests, SMTP configured). */
export const isEmailEnabled = () => defaultSender.isEnabled();

/** Send one email with the app's SMTP settings. Never rejects. */
export const sendEmail = (message) => defaultSender.send(message);
