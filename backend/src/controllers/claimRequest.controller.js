import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as claimRequests from '../services/claimRequest.service.js';
import { CLAIM_REQUEST_STATUS } from '../constants/index.js';

// Thin handlers for partial claims: /api/ngo/... (ask, withdraw, list) and
// /api/donor/... (list, approve, reject). Owner: Jay.

export const createRequest = asyncHandler(async (req, res) => {
  const result = await claimRequests.createClaimRequest(req.user.id, req.params.id, req.body.items);
  const auto = result.request.status === CLAIM_REQUEST_STATUS.APPROVED;
  ApiResponse.send(res, 201, result, auto ? 'Request approved automatically' : 'Request sent to the donor');
});

export const withdrawRequest = asyncHandler(async (req, res) => {
  const result = await claimRequests.withdrawClaimRequest(req.user.id, req.params.id);
  ApiResponse.send(res, 200, result, 'Request withdrawn');
});

export const listMyRequests = asyncHandler(async (req, res) => {
  const result = await claimRequests.listMyRequests(req.user.id, req.query);
  ApiResponse.send(res, 200, result, 'Requests fetched');
});

export const listDonationRequests = asyncHandler(async (req, res) => {
  const result = await claimRequests.listRequestsForDonor(req.user.id, req.params.id);
  ApiResponse.send(res, 200, result, 'Requests fetched');
});

export const approveRequest = asyncHandler(async (req, res) => {
  const result = await claimRequests.approveClaimRequest(req.user.id, req.params.id);
  ApiResponse.send(res, 200, result, 'Request approved');
});

export const rejectRequest = asyncHandler(async (req, res) => {
  const result = await claimRequests.rejectClaimRequest(req.user.id, req.params.id, req.body.reason);
  ApiResponse.send(res, 200, result, 'Request rejected');
});
