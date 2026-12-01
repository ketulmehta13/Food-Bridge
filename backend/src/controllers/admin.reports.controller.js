import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as service from '../services/admin.reports.service.js';

// /api/admin/reports controllers. Owner: Jay. Thin: validated input -> one service call.

export const listReports = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.listReports(req.query), 'Reports');
});

export const getReport = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.getReportDetail(req.params.id), 'Report');
});

export const startReview = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.startReview(req.user.id, req.params.id), 'Review started');
});

export const resolveReport = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.resolveReport(req.user.id, req.params.id, req.body), 'Report resolved');
});

export const dismissReport = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.dismissReport(req.user.id, req.params.id, req.body), 'Report dismissed');
});
