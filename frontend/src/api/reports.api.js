import api from '@/api/axiosInstance.js';

// Reports about a donation or a user (donors and NGOs). Owner: Jay.
// Each function returns the "data" part of the backend response.

/**
 * POST /api/reports -> the new report.
 * @param {{ targetType: 'DONATION'|'USER', donationId: string, targetUserId?: string, reason: string, description: string }} body
 */
export const createReport = async (body) => (await api.post('/reports', body)).data.data;

/**
 * POST /api/reports/:id/evidence -> the report with its evidence url.
 * One jpeg/png/webp photo, max 5 MB, sent as multipart field "evidence".
 */
export const addReportEvidence = async (reportId, file) => {
  const form = new FormData();
  form.append('evidence', file);
  return (await api.post(`/reports/${encodeURIComponent(reportId)}/evidence`, form)).data.data;
};

/** GET /api/reports/mine -> { items, pagination }. params: { page, limit, status } */
export const listMyReports = async ({ page = 1, limit = 10, status } = {}) =>
  (await api.get('/reports/mine', { params: { page, limit, ...(status && { status }) } })).data.data;
