import { Router } from 'express';
import { adminOnly, adminWriteLimiter } from '../middlewares/admin.middleware.js';
import { requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { emptyQuery, idParam } from '../validators/common.validators.js';
import {
  listReportsQuery,
  reviewReportBody,
  resolveReportBody,
  dismissReportBody,
} from '../validators/admin.reports.validators.js';
import * as ctrl from '../controllers/admin.reports.controller.js';

// Admin: reports review queue, mounted at /api/admin. Owner: Jay.
const router = Router();

router.use(adminOnly);

router.get('/reports', validate({ query: listReportsQuery }), ctrl.listReports);
router.get('/reports/:id', validate({ params: idParam, query: emptyQuery }), ctrl.getReport);

const write = (body) => [adminWriteLimiter, requireJson, validate({ params: idParam, query: emptyQuery, body })];

router.patch('/reports/:id/review', ...write(reviewReportBody), ctrl.startReview);
router.patch('/reports/:id/resolve', ...write(resolveReportBody), ctrl.resolveReport);
router.patch('/reports/:id/dismiss', ...write(dismissReportBody), ctrl.dismissReport);

export default router;
