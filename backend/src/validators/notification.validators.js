import { z } from 'zod';
import { paginationQuery, emptyQuery } from './common.validators.js';

// Request schemas for /api/notifications (any logged-in user).

/** Query of GET /api/notifications. unreadOnly is "true" or "false" in the URL. */
export const listNotificationsQuery = paginationQuery.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

/** Re-exported for existing imports; defined in common.validators.js. */
export { emptyQuery };
