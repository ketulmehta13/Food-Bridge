import api from '@/api/axiosInstance.js';

// All NGO API calls. Owner: Ketul. Paths are relative to /api.
// Each function returns the "data" part of the backend response.

// ---- Profile ----

/** GET /api/ngo/profile -> { user } */
export const getNgoProfile = async () => (await api.get('/ngo/profile')).data.data;

/**
 * PATCH /api/ngo/profile -> { user, verificationReset } plus the server message.
 * Send only changed fields; null clears an optional field.
 */
export const updateNgoProfile = async (body) => {
  const res = await api.patch('/ngo/profile', body);
  return { ...res.data.data, message: res.data.message };
};

// ---- Donations ----

/**
 * GET /api/ngo/donations/nearby -> { items, pagination, search }
 * params: { page, limit, lat, lng, radiusKm, foodType, category, sort } (all optional)
 */
export const getNearbyDonations = async (params) =>
  (await api.get('/ngo/donations/nearby', { params })).data.data;

/** GET /api/ngo/donations/:id -> { donation } */
export const getNgoDonation = async (id) => (await api.get(`/ngo/donations/${id}`)).data.data;

// ---- Claims ----

/** POST /api/ngo/donations/:id/claim -> { donation } (now with pickup details) + message */
export const claimDonation = async (id) => {
  const res = await api.post(`/ngo/donations/${id}/claim`, {});
  return { ...res.data.data, message: res.data.message };
};

/** POST /api/ngo/donations/:id/release with an optional { reason } -> message */
export const releaseClaim = async (id, reason) => {
  const res = await api.post(`/ngo/donations/${id}/release`, reason ? { reason } : {});
  return { message: res.data.message };
};

// ---- Part requests (added by Jay): ask the donor for only some of the food ----

/** POST /api/ngo/donations/:id/requests { items: [{ index, quantity }] } -> { request } + message */
export const requestPart = async (id, items) => {
  const res = await api.post(`/ngo/donations/${id}/requests`, { items });
  return { ...res.data.data, message: res.data.message };
};

/** DELETE /api/ngo/requests/:id -> { request } */
export const withdrawPartRequest = async (requestId) => (await api.delete(`/ngo/requests/${requestId}`)).data.data;

/** GET /api/ngo/requests -> { items, pagination }. params: { page, limit, status, donationId } */
export const getMyPartRequests = async (params) => (await api.get('/ngo/requests', { params })).data.data;

/** GET /api/ngo/claims -> { items, pagination, counts }. params: { page, limit, status } */
export const getMyClaims = async (params) => (await api.get('/ngo/claims', { params })).data.data;

/** POST /api/ngo/donations/:id/pickup with { otp } -> { donation } (now PICKED_UP) + message */
export const confirmPickup = async (id, otp) => {
  const res = await api.post(`/ngo/donations/${id}/pickup`, { otp });
  return { ...res.data.data, message: res.data.message };
};

// ---- Distribution ----

/** POST /api/ngo/donations/:id/distribute { beneficiariesCount, note? } -> { donation } + message */
export const markDistributed = async (id, body) => {
  const res = await api.post(`/ngo/donations/${id}/distribute`, body);
  return { ...res.data.data, message: res.data.message };
};

/** POST /api/ngo/donations/:id/distribution-photo (multipart field "photo") -> { donation } */
export const uploadDistributionPhoto = async (id, file) => {
  const form = new FormData();
  form.append('photo', file);
  const res = await api.post(`/ngo/donations/${id}/distribution-photo`, form);
  return { ...res.data.data, message: res.data.message };
};

// ---- Verification documents ----

/** POST /api/ngo/documents?type=... (multipart "document") -> { user, verificationReset } + message */
export const uploadNgoDocument = async (type, file) => {
  const form = new FormData();
  form.append('document', file);
  const res = await api.post('/ngo/documents', form, { params: { type } });
  return { ...res.data.data, message: res.data.message };
};

/** DELETE /api/ngo/documents/:id -> { user } + message */
export const deleteNgoDocument = async (id) => {
  const res = await api.delete(`/ngo/documents/${id}`);
  return { ...res.data.data, message: res.data.message };
};
