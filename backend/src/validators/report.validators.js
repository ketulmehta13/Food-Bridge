import { z } from 'zod';
import { objectId, paginationFields, trimmedString } from './common.validators.js';
import { REPORT_REASONS as R, REPORT_STATUS, REPORT_TARGET_TYPES as T } from '../constants/index.js';

// Request schemas for /api/reports. Owner: Jay.

/** Which reasons make sense for which kind of target. Other combinations -> 400. */
export const REASONS_BY_TARGET = Object.freeze({
  [T.DONATION]: Object.freeze([R.SPOILED_FOOD, R.UNSAFE_FOOD, R.FAKE_POST, R.OTHER]),
  [T.USER]: Object.freeze([R.NO_SHOW, R.MISBEHAVIOUR, R.FAKE_POST, R.OTHER]),
});

export const REPORT_DESCRIPTION = Object.freeze({ MIN: 10, MAX: 1000 });

/**
 * Body of POST /api/reports. Strict: status, reporter, resolution, evidence... -> 400.
 * targetUserId is required for USER reports and not allowed for DONATION reports.
 */
export const createReportBody = z
  .strictObject({
    targetType: z.enum(Object.values(T)),
    donationId: objectId,
    targetUserId: objectId.optional(),
    reason: z.enum(Object.values(R)),
    description: trimmedString(REPORT_DESCRIPTION.MAX, { min: REPORT_DESCRIPTION.MIN }),
  })
  .superRefine((body, ctx) => {
    if (!REASONS_BY_TARGET[body.targetType].includes(body.reason)) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: `Reason must be one of: ${REASONS_BY_TARGET[body.targetType].join(', ')}`,
      });
    }
    if (body.targetType === T.USER && !body.targetUserId) {
      ctx.addIssue({ code: 'custom', path: ['targetUserId'], message: 'Choose who you are reporting' });
    }
    if (body.targetType === T.DONATION && body.targetUserId) {
      ctx.addIssue({ code: 'custom', path: ['targetUserId'], message: 'Not used for donation reports' });
    }
  });

/** Query of GET /api/reports/mine. */
export const myReportsQuery = z.strictObject({
  ...paginationFields,
  status: z.enum(Object.values(REPORT_STATUS)).optional(),
});
