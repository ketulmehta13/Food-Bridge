import api from '@/api/axiosInstance.js';

// Admin: users list, suspend / restore. Owner: Ketul. Paths are relative to /api.

/**
 * GET /api/admin/users -> { items, pagination }
 * params: { type: 'DONOR'|'NGO'|'ADMIN', status: 'ACTIVE'|'SUSPENDED', q, page, limit } (all optional)
 */
export const getUsers = async (params) => (await api.get('/admin/users', { params })).data.data;

/** PATCH /api/admin/users/:id/suspend { reason } -> { user } plus the server message. */
export const suspendUser = async (id, reason) => {
  const res = await api.patch(`/admin/users/${id}/suspend`, { reason });
  return { ...res.data.data, message: res.data.message };
};

/** PATCH /api/admin/users/:id/restore { reason? } -> { user } plus the server message. */
export const restoreUser = async (id, reason) => {
  const res = await api.patch(`/admin/users/${id}/restore`, reason ? { reason } : {});
  return { ...res.data.data, message: res.data.message };
};
