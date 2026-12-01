import api from '@/api/axiosInstance.js';

// Admin: NGO verification API calls. Owner: Ketul. Paths are relative to /api.

/**
 * GET /api/admin/verifications -> { items, pagination }
 * params: { status: 'PENDING' | 'REJECTED' | 'VERIFIED', page, limit }
 */
export const getVerifications = async (params) =>
  (await api.get('/admin/verifications', { params })).data.data;

/**
 * PATCH /api/admin/users/:id/verify -> { user } plus the server message.
 * decision 'APPROVE', or 'REJECT' with remarks (at least 5 characters).
 */
export const verifyNgo = async (id, { decision, remarks }) => {
  const res = await api.patch(`/admin/users/${id}/verify`, remarks ? { decision, remarks } : { decision });
  return { ...res.data.data, message: res.data.message };
};
