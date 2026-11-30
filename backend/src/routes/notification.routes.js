import { Router } from 'express';
import { protect } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { idParam, emptyBody, emptyQuery } from '../validators/common.validators.js';
import { writeLimiter } from '../middlewares/donorLimits.middleware.js';
import { listNotificationsQuery } from '../validators/notification.validators.js';
import * as notifications from '../controllers/notification.controller.js';

// In-app notifications, mounted at /api/notifications. For ANY logged-in user
// (donor, NGO, admin); every query is scoped to the caller.
const router = Router();

router.use(protect, loadCurrentUser, csrfGuard);

router.get('/', validate({ query: listNotificationsQuery }), notifications.listMine);
router.get('/unread-count', validate({ query: emptyQuery }), notifications.unreadCount);
router.patch(
  '/read-all',
  writeLimiter,
  requireJson,
  validate({ query: emptyQuery, body: emptyBody }),
  notifications.markAllRead
);
router.patch(
  '/:id/read',
  writeLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: emptyBody }),
  notifications.markRead
);

export default router;
