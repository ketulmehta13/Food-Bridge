import mongoose from 'mongoose';
import {
  REPORT_STATUS,
  REPORT_TARGET_TYPES,
  REPORT_REASONS,
  USER_TYPES,
} from '../constants/index.js';

// A report by a donor or NGO about a donation or another user. Owner: Jay.
// Created by report.service.js; reviewed by admins (resolution is filled by Task 6).

const { ObjectId } = mongoose.Schema.Types;

// Still waiting for an admin: only one of these per reporter per target.
export const ACTIVE_REPORT_STATUSES = Object.freeze([REPORT_STATUS.OPEN, REPORT_STATUS.IN_REVIEW]);

const evidenceSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, maxlength: 500 },
    publicId: { type: String, required: true, maxlength: 200 },
  },
  { _id: false }
);

const resolutionSchema = new mongoose.Schema(
  {
    note: { type: String, trim: true, maxlength: 1000 },
    action: { type: String, trim: true, maxlength: 50 },
    by: { type: ObjectId, ref: 'User' },
    at: Date,
    alreadySuspended: Boolean, // SUSPEND_USER on a user who was already suspended
  },
  { _id: false }
);

const reportSchema = new mongoose.Schema(
  {
    reporter: { type: ObjectId, ref: 'User', required: true },
    reporterType: { type: String, enum: [USER_TYPES.DONOR, USER_TYPES.NGO], required: true },
    targetType: { type: String, enum: Object.values(REPORT_TARGET_TYPES), required: true },
    // The donation id (DONATION reports) or the reported user's id (USER reports).
    targetId: { type: ObjectId, required: true },
    // The donation the report is about, or the one that links the two users.
    donation: { type: ObjectId, ref: 'Donation', required: true },
    // The reported user; for DONATION reports the donation's donor (for the admin queue).
    targetUser: { type: ObjectId, ref: 'User', required: true },
    reason: { type: String, enum: Object.values(REPORT_REASONS), required: true },
    description: { type: String, trim: true, required: true, minlength: 10, maxlength: 1000 },
    evidence: { type: evidenceSchema, default: undefined },
    status: { type: String, enum: Object.values(REPORT_STATUS), default: REPORT_STATUS.OPEN },
    resolution: { type: resolutionSchema, default: undefined },
  },
  { timestamps: true }
);

reportSchema.index({ status: 1, createdAt: -1 }); // admin queue
reportSchema.index({ targetType: 1, targetId: 1 }); // all reports about one target
reportSchema.index({ reporter: 1, createdAt: -1 }); // "my reports"
// One open report per person per target. Partial, so a resolved report doesn't block a new one.
reportSchema.index(
  { reporter: 1, targetType: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ACTIVE_REPORT_STATUSES } } }
);

// Clients get the evidence url only, never the storage publicId.
reportSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    if (ret.evidence) ret.evidence = { url: ret.evidence.url };
    return ret;
  },
});

export const Report = mongoose.model('Report', reportSchema);
