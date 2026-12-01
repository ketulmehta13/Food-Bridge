import api from '@/api/axiosInstance.js';

// Admin analytics. Owner: Jay.

/** GET /api/admin/analytics?range=30d|90d|12m -> series per bucket, KPIs, top cities. */
export const getAnalytics = async (range) => (await api.get('/admin/analytics', { params: { range } })).data.data;
