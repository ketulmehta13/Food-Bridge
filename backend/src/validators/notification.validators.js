import { z } from 'zod';
import { paginationQuery } from './common.validators.js';

// Request schemas for /api/notifications (any logged-in user).

/** Query of GET /api/notifications. unreadOnly is "true" or "false" in the URL. */
export const listNotificationsQuery = paginationQuery.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

/** For GET routes that take no query parameters. */
export const emptyQuery = z.strictObject({});
