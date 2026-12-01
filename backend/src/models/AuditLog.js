import mongoose from 'mongoose';
import { AUDIT_ACTIONS } from '../constants/index.js';

// Append-only record of admin actions (verify, suspend, resolve report, ...). Owner: Ketul.
// Written only through services/auditLog.service.js -> logAdminAction().
const auditLogSchema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // empty = the system (e.g. auto-suspend)
  action: { type: String, enum: Object.values(AUDIT_ACTIONS), required: true },
  entity: { type: String, required: true, trim: true, maxlength: 50 }, // e.g. 'User', 'Donation', 'Report'
  entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
  meta: { type: mongoose.Schema.Types.Mixed }, // small extra details, e.g. { reason }
  at: { type: Date, default: Date.now },
});

auditLogSchema.index({ at: -1 });
auditLogSchema.index({ entity: 1, entityId: 1, at: -1 });
auditLogSchema.index({ actor: 1, at: -1 });

auditLogSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
