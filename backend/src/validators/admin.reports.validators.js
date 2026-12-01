import { z } from 'zod';
import { paginationFields, trimmedString } from './common.validators.js';
import { REPORT_REASONS, REPORT_STATUS, REPORT_TARGET_TYPES } from '../constants/index.js';

// Request schemas for /api/admin/reports. Owner: Jay.

/** What an admin can do to the reported user when resolving a report. */
export const REPORT_RESOLUTION_ACTIONS = Object.freeze({
  NONE: 'NONE',
  WARN_USER: 'WARN_USER',
  SUSPEND_USER: 'SUSPEND_USER',
});

export const RESOLUTION_NOTE = Object.freeze({ MIN: 5, MAX: 1000 });

const note = trimmedString(RESOLUTION_NOTE.MAX, { min: RESOLUTION_NOTE.MIN });

/** Query of GET /api/admin/reports. Unknown keys and operators -> 400. */
export const listReportsQuery = z.strictObject({
  ...paginationFields,
  status: z.enum(Object.values(REPORT_STATUS)).optional(),
  reason: z.enum(Object.values(REPORT_REASONS)).optional(),
  targetType: z.enum(Object.values(REPORT_TARGET_TYPES)).optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
});

/** Body of PATCH /api/admin/reports/:id/review (no fields). */
export const reviewReportBody = z.strictObject({});

/** Body of PATCH /api/admin/reports/:id/resolve. */
export const resolveReportBody = z.strictObject({
  note,
  action: z.enum(Object.values(REPORT_RESOLUTION_ACTIONS)),
});

/** Body of PATCH /api/admin/reports/:id/dismiss. */
export const dismissReportBody = z.strictObject({ note });
