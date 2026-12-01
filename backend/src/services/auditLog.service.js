import { AuditLog } from '../models/AuditLog.js';

// The only way to write the audit log. Owner: Ketul. Shared: Jay calls it from his admin code.

/**
 * Record one admin action. Pass the transaction session so the log entry commits
 * together with the change it describes.
 *
 * @param {object} args
 * @param {string} [args.actor]   admin user id (omit for system actions, e.g. auto-suspend)
 * @param {string} args.action    one of AUDIT_ACTIONS
 * @param {string} args.entity    'User' | 'Donation' | 'Report' ...
 * @param {string} args.entityId  id of the changed document
 * @param {object} [args.meta]    small extra details, e.g. { reason, previousStatus }
 * @param {import('mongoose').ClientSession} [args.session]
 * @returns {Promise<import('mongoose').Document>} the saved entry
 */
export const logAdminAction = async ({ actor, action, entity, entityId, meta, session }) => {
  const [entry] = await AuditLog.create([{ actor, action, entity, entityId, meta }], { session });
  return entry;
};
