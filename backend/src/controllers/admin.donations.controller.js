import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as service from '../services/admin.donations.service.js';
import { getAnalytics } from '../services/adminAnalytics.service.js';

// Admin overview, donations monitor and analytics controllers. Owner: Jay. Thin.

export const getOverview = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.getOverview(), 'Overview');
});

export const listDonations = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.listDonations(req.query), 'Donations');
});

export const getDonation = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await service.getDonationDetail(req.params.id), 'Donation');
});

export const cancelDonation = asyncHandler(async (req, res) => {
  const result = await service.adminCancelDonation(req.user.id, req.params.id, req.body.reason);
  ApiResponse.send(res, 200, result, 'Donation removed');
});

export const getAnalyticsReport = asyncHandler(async (req, res) => {
  ApiResponse.send(res, 200, await getAnalytics(req.query), 'Analytics');
});
