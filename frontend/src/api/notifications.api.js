import api from '@/api/axiosInstance.js';

// In-app notifications. Shared by every role (the backend scopes everything to the caller).
// Each function returns the "data" part of the backend response.

/** GET /api/notifications -> { items, pagination }. params: { page, limit, unreadOnly } */
export const getNotifications = async ({ page = 1, limit = 10, unreadOnly = false } = {}) =>
  (await api.get('/notifications', { params: { page, limit, ...(unreadOnly && { unreadOnly: 'true' }) } })).data
    .data;

/** GET /api/notifications/unread-count -> number */
export const getUnreadCount = async () => (await api.get('/notifications/unread-count')).data.data.count;

/** PATCH /api/notifications/:id/read */
export const markNotificationRead = async (id) => api.patch(`/notifications/${id}/read`, {});

/** PATCH /api/notifications/read-all */
export const markAllNotificationsRead = async () => api.patch('/notifications/read-all', {});
