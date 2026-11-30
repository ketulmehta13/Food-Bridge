import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import * as impactService from '../services/impact.service.js';

// /api/impact/*: public platform numbers + the caller's own impact.

export const getGlobal = asyncHandler(async (req, res) => {
  const result = await impactService.getGlobalImpact();
  res.set('Cache-Control', 'public, max-age=60');
  ApiResponse.send(res, 200, result, 'Global impact');
});

export const getLeaderboard = asyncHandler(async (req, res) => {
  const { month, type, limit } = req.query;
  const items = await impactService.getLeaderboard({ month, type, limit });
  ApiResponse.send(res, 200, { month, type, items }, 'Leaderboard');
});

export const getMine = asyncHandler(async (req, res) => {
  const result = await impactService.getMyImpact(req.user.id);
  ApiResponse.send(res, 200, result, 'My impact');
});
