import api from '@/api/axiosInstance.js';

// Impact numbers (meals saved, kg saved, CO2 avoided). Shared by every role.

/** GET /api/impact/me -> { allTime, thisMonth, last6Months } for the logged-in donor or NGO. */
export const getMyImpact = async () => (await api.get('/impact/me')).data.data;

/** GET /api/impact/global -> platform totals (public, no login needed). */
export const getGlobalImpact = async () => (await api.get('/impact/global')).data.data;
