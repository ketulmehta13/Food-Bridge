import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

// Best-effort email. Never throws into the caller, never runs in tests, and quietly
// skips (one warning) when SMTP is not configured. Never put OTPs or donor contact
// details in emails.

/** Counters for tests (proves no transport is created under NODE_ENV=test). */
export const emailStats = { transportsCreated: 0, sent: 0, failed: 0 };

let transporter = null;
let warnedNotConfigured = false;

const isConfigured = () => Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);

/** True when sendEmail would actually try to send (not in tests, SMTP configured). */
export const isEmailEnabled = () => env.NODE_ENV !== 'test' && isConfigured();

const getTransporter = () => {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
    emailStats.transportsCreated += 1;
  }
  return transporter;
};

/**
 * Send one email, best effort.
 * @param {{ to: string, subject: string, text: string, html?: string }} message
 * @returns {Promise<{ sent: boolean, reason?: string }>} never rejects
 */
export const sendEmail = async ({ to, subject, text, html }) => {
  if (env.NODE_ENV === 'test') return { sent: false, reason: 'test' };
  if (!isConfigured()) {
    if (!warnedNotConfigured) {
      console.warn('Email skipped: SMTP_HOST / SMTP_USER / SMTP_PASS are not set');
      warnedNotConfigured = true;
    }
    return { sent: false, reason: 'not-configured' };
  }
  try {
    await getTransporter().sendMail({ from: env.SMTP_FROM || env.SMTP_USER, to, subject, text, html });
    emailStats.sent += 1;
    return { sent: true };
  } catch (err) {
    emailStats.failed += 1;
    console.error(`Email to ${to} failed: ${err.message}`);
    return { sent: false, reason: 'error' };
  }
};
