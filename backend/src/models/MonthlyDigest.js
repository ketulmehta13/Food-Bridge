import mongoose from 'mongoose';

// "This person was already told about this month" (task 14). Owner: Jay.
// Inserted BEFORE anything is sent; the unique index makes a re-run skip people already reached,
// so nobody is ever notified twice for the same month and kind.

export const DIGEST_KINDS = Object.freeze({
  TOP_PERFORMER: 'TOP_PERFORMER',
  MONTHLY_IMPACT: 'MONTHLY_IMPACT',
  ADMIN_SUMMARY: 'ADMIN_SUMMARY',
});

const monthlyDigestSchema = new mongoose.Schema({
  month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: Object.values(DIGEST_KINDS), required: true },
  emailed: { type: Boolean, default: false },
  at: { type: Date, default: Date.now },
});

monthlyDigestSchema.index({ month: 1, user: 1, kind: 1 }, { unique: true });

export const MonthlyDigest = mongoose.model('MonthlyDigest', monthlyDigestSchema);
