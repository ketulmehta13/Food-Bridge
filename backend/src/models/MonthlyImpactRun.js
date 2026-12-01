import mongoose from 'mongoose';

// One row per monthly leaderboard run (task 14). Owner: Jay.
// The unique month is the run lock: only one process can create / take over a month.

export const MONTHLY_RUN_STATUS = Object.freeze({
  RUNNING: 'RUNNING',
  DONE: 'DONE',
  FAILED: 'FAILED',
});

const monthlyImpactRunSchema = new mongoose.Schema({
  month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  status: { type: String, enum: Object.values(MONTHLY_RUN_STATUS), required: true },
  startedAt: { type: Date, required: true },
  finishedAt: Date,
  attempts: { type: Number, default: 1, min: 1 },
  stats: { type: mongoose.Schema.Types.Mixed },
  error: { type: String, maxlength: 500 },
});

monthlyImpactRunSchema.index({ month: 1 }, { unique: true });
monthlyImpactRunSchema.index({ finishedAt: -1 }); // "last run" on the admin overview

export const MonthlyImpactRun = mongoose.model('MonthlyImpactRun', monthlyImpactRunSchema);
