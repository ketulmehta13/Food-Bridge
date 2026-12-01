import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as reportService from '../services/report.service.js';

// /api/reports controllers. Owner: Jay. Thin: validated input -> one service call -> response.

export const createReport = asyncHandler(async (req, res) => {
  const report = await reportService.createReport({ id: req.user.id, userType: req.user.userType }, req.body);
  ApiResponse.send(res, 201, report, 'Report sent. Our team will review it.');
});

/** Runs BEFORE the upload middleware reads any file bytes: my report, still open, no photo yet. */
export const checkEvidenceAllowed = asyncHandler(async (req, res, next) => {
  await reportService.assertEvidenceAllowed(req.user.id, req.params.id);
  next();
});

export const addEvidence = asyncHandler(async (req, res) => {
  const report = await reportService.addReportEvidence(req.user.id, req.params.id, req.files[0]);
  ApiResponse.send(res, 201, report, 'Photo added to the report');
});

export const listMyReports = asyncHandler(async (req, res) => {
  const result = await reportService.listMyReports(req.user.id, req.query);
  ApiResponse.send(res, 200, result, 'Your reports');
});
