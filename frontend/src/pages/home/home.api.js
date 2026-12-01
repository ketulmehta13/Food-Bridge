import api from '@/api/axiosInstance.js';

// Public endpoints used by the landing page (no login needed, rate-limited per IP).
// getGlobalImpact lives in the shared impact API; the leaderboard call is landing-page only.
export { getGlobalImpact } from '@/api/impact.api.js';

/**
 * GET /api/impact/leaderboard -> { month, type, items: [{ rank, displayName, category, city, mealsSaved, kgSaved }] }
 * @param {{ type: 'DONOR'|'NGO', month: string, limit?: number }} params month is "YYYY-MM" (India time)
 */
export const getLeaderboard = async ({ type, month, limit = 10 }) =>
  (await api.get('/impact/leaderboard', { params: { type, month, limit } })).data.data;
