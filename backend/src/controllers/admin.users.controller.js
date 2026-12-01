import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as adminUsers from '../services/admin.users.service.js';

// Thin handlers for the admin users module. Owner: Ketul.

export const listVerifications = asyncHandler(async (req, res) => {
  const result = await adminUsers.listVerifications(req.query);
  ApiResponse.send(res, 200, result, 'Verifications fetched');
});

export const verifyUser = asyncHandler(async (req, res) => {
  const result = await adminUsers.verifyNgo(req.user.id, req.params.id, req.body);
  ApiResponse.send(
    res,
    200,
    result,
    req.body.decision === 'APPROVE' ? 'NGO verified' : 'NGO verification rejected'
  );
});

export const listUsers = asyncHandler(async (req, res) => {
  const result = await adminUsers.listUsers(req.query);
  ApiResponse.send(res, 200, result, 'Users fetched');
});

export const suspendUser = asyncHandler(async (req, res) => {
  const result = await adminUsers.suspendUser(req.params.id, { actor: req.user.id, reason: req.body.reason });
  ApiResponse.send(res, 200, result, 'User suspended');
});

export const restoreUser = asyncHandler(async (req, res) => {
  const result = await adminUsers.restoreUser(req.params.id, { actor: req.user.id, reason: req.body.reason });
  ApiResponse.send(res, 200, result, 'User restored');
});
