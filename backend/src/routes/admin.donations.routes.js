import { Router } from 'express';
import { adminOnly, adminWriteLimiter } from '../middlewares/admin.middleware.js';
import { requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { emptyQuery, idParam } from '../validators/common.validators.js';
import { adminCancelBody, analyticsQuery, listDonationsQuery } from '../validators/admin.donations.validators.js';
import * as ctrl from '../controllers/admin.donations.controller.js';

// Admin: dashboard, donations monitor and analytics, mounted at /api/admin. Owner: Jay.
const router = Router();

router.use(adminOnly);

router.get('/overview', validate({ query: emptyQuery }), ctrl.getOverview);
router.get('/donations', validate({ query: listDonationsQuery }), ctrl.listDonations);
router.get('/donations/:id', validate({ params: idParam, query: emptyQuery }), ctrl.getDonation);
router.patch(
  '/donations/:id/cancel',
  adminWriteLimiter,
  requireJson,
  validate({ params: idParam, query: emptyQuery, body: adminCancelBody }),
  ctrl.cancelDonation
);
router.get('/analytics', validate({ query: analyticsQuery }), ctrl.getAnalyticsReport);

export default router;
