import api from '@/api/axiosInstance.js';

// All donor API calls. Owner: Jay.
// The shared axios instance sends the login cookie and the CSRF header, and refreshes the
// session once on a 401. Each function returns the "data" part of the backend response.

export {
  getNotifications,
  getUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
} from '@/api/notifications.api.js';
export { getMyImpact } from '@/api/impact.api.js';

const donationPath = (id) => `/donor/donations/${encodeURIComponent(id)}`;
const dataOf = (res) => res.data.data;

/** Drop empty query values so the strict server validator never sees them. */
const cleanParams = (params = {}) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));

/** GET /api/users/me -> the logged-in user (profile page). */
export const getMyProfile = async () => dataOf(await api.get('/users/me')).user;

/** PATCH /api/users/me with only the changed fields (null clears an optional one) -> the updated user. */
export const updateMyProfile = async (changes) => dataOf(await api.patch('/users/me', changes)).user;

/** POST /api/donor/donations -> the new donation. */
export const createDonation = async (body) => dataOf(await api.post('/donor/donations', body));

/** GET /api/donor/donations -> { items, pagination }. params: { page, limit, status, sort } */
export const listMyDonations = async (params) =>
  dataOf(await api.get('/donor/donations', { params: cleanParams(params) }));

/** GET /api/donor/donations/:id -> { donation, history, pickupOtp, parts } */
export const getMyDonation = async (id) => dataOf(await api.get(donationPath(id)));

/** PATCH /api/donor/donations/:id with only the changed fields. */
export const updateDonation = async (id, changes) => dataOf(await api.patch(donationPath(id), changes));

/** PATCH /api/donor/donations/:id/cancel. body: { reason? } */
export const cancelDonation = async (id, body = {}) =>
  dataOf(await api.patch(`${donationPath(id)}/cancel`, body));

/**
 * POST /api/donor/donations/:id/photos as multipart/form-data (field "photos").
 * Content-Type is left to the browser, which adds the multipart boundary.
 */
export const uploadDonationPhotos = async (id, files) => {
  const form = new FormData();
  for (const file of files) form.append('photos', file);
  return dataOf(await api.post(`${donationPath(id)}/photos`, form));
};

/** DELETE /api/donor/donations/:id/photos/:photoId */
export const deleteDonationPhoto = async (id, photoId) =>
  dataOf(await api.delete(`${donationPath(id)}/photos/${encodeURIComponent(photoId)}`));

/** POST /api/donor/donations/:id/otp -> { otp, generatedAt, maxAttempts } (only while CLAIMED). */
export const generatePickupOtp = async (id) => dataOf(await api.post(`${donationPath(id)}/otp`, {}));

/** GET /api/donor/donations/:id/requests -> { items } (NGOs asking for part of the food). */
export const listDonationRequests = async (id) => dataOf(await api.get(`${donationPath(id)}/requests`));

/** PATCH /api/donor/requests/:id/approve -> { request } (request.resultDonation = the NGO's part). */
export const approvePartRequest = async (requestId) =>
  dataOf(await api.patch(`/donor/requests/${encodeURIComponent(requestId)}/approve`, {}));

/** PATCH /api/donor/requests/:id/reject. body: { reason? } -> { request } */
export const rejectPartRequest = async (requestId, body = {}) =>
  dataOf(await api.patch(`/donor/requests/${encodeURIComponent(requestId)}/reject`, body));

/** GET /api/donor/summary -> { countsByStatus, activeDonations } */
export const getDonorSummary = async () => dataOf(await api.get('/donor/summary'));
