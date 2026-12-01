import { Router } from 'express';
import { protect, requireUserType, requireVerified } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson } from '../middlewares/csrf.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { reportLimiter, reportEvidenceUpload } from '../middlewares/reportLimits.middleware.js';
import { emptyQuery, idParam } from '../validators/common.validators.js';
import { createReportBody, myReportsQuery } from '../validators/report.validators.js';
import * as report from '../controllers/report.controller.js';
import { USER_TYPES } from '../constants/index.js';

// Reports by any logged-in donor or NGO, mounted at /api/reports. Owner: Jay.
const router = Router();

router.use(protect, loadCurrentUser, csrfGuard);

// Donors and NGOs only: admins review reports (Task 6), they don't file them.
const donorOrNgo = requireUserType(USER_TYPES.DONOR, USER_TYPES.NGO);

router.post(
  '/',
  donorOrNgo,
  requireVerified,
  reportLimiter,
  requireJson,
  validate({ query: emptyQuery, body: createReportBody }),
  report.createReport
);

// The pre-check runs before the upload middleware reads any file bytes.
router.post(
  '/:id/evidence',
  donorOrNgo,
  reportLimiter,
  validate({ params: idParam, query: emptyQuery }),
  report.checkEvidenceAllowed,
  reportEvidenceUpload,
  report.addEvidence
);

router.get('/mine', donorOrNgo, validate({ query: myReportsQuery }), report.listMyReports);

export default router;
