import api from '@/api/axiosInstance.js';

// Admin: overview, donations monitor and moderation. Owner: Jay. Paths are relative to /api.

const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));

/** GET /api/admin/overview -> numbers for the admin dashboard. */
export const getOverview = async () => (await api.get('/admin/overview')).data.data;

/**
 * GET /api/admin/donations -> { items, pagination }
 * params: { status, city, from, to (YYYY-MM-DD), q, donorId, ngoId, sort, page, limit }
 */
export const getDonations = async (params) => (await api.get('/admin/donations', { params: clean(params) })).data.data;

/** GET /api/admin/donations/:id -> full moderation detail. */
export const getDonation = async (id) => (await api.get(`/admin/donations/${encodeURIComponent(id)}`)).data.data;

/** PATCH /api/admin/donations/:id/cancel { reason } -> the detail after the change. */
export const cancelDonation = async (id, reason) =>
  (await api.patch(`/admin/donations/${encodeURIComponent(id)}/cancel`, { reason })).data.data;
