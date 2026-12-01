import api from '@/api/axiosInstance.js';

// Admin: reports review queue. Owner: Jay. Paths are relative to /api.

/** Drop empty values so the strict server validator never sees them. */
const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));

/**
 * GET /api/admin/reports -> { items, pagination, countsByStatus }
 * params: { status, reason, targetType, sort: 'newest'|'oldest', page, limit }
 */
export const getReports = async (params) => (await api.get('/admin/reports', { params: clean(params) })).data.data;

/** GET /api/admin/reports/:id -> full detail for one report. */
export const getReport = async (id) => (await api.get(`/admin/reports/${encodeURIComponent(id)}`)).data.data;

/** PATCH /api/admin/reports/:id/review (OPEN -> IN_REVIEW). */
export const startReview = async (id) => (await api.patch(`/admin/reports/${encodeURIComponent(id)}/review`, {})).data.data;

/** PATCH /api/admin/reports/:id/resolve { note, action: 'NONE'|'WARN_USER'|'SUSPEND_USER' } */
export const resolveReport = async (id, body) =>
  (await api.patch(`/admin/reports/${encodeURIComponent(id)}/resolve`, body)).data.data;

/** PATCH /api/admin/reports/:id/dismiss { note } */
export const dismissReport = async (id, body) =>
  (await api.patch(`/admin/reports/${encodeURIComponent(id)}/dismiss`, body)).data.data;
