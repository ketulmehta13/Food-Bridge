import api from '@/api/axiosInstance.js';

// Development-only helpers for the dev tools page. Never imported by a normal page, so they
// are not part of the production bundle. Requests use the normal login cookie + CSRF header.

/**
 * Send any request with the body text exactly as typed (attack payloads, malformed JSON).
 * Content-Type is application/json whenever a body is sent.
 * @param {{ method: string, url: string, text?: string }} args url is relative to /api
 */
export const sendRaw = ({ method, url, text }) =>
  api({
    method: method.toLowerCase(),
    url,
    ...(text !== undefined &&
      text !== '' && {
        data: text,
        headers: { 'Content-Type': 'application/json' },
        transformRequest: [(data) => data],
      }),
  });

/** An axios error as { message, status, body } for the raw JSON view. */
export const describeError = (err) => ({
  message: err.response?.data?.message || err.message || 'Request failed',
  status: err.response?.status ?? null,
  body: err.response?.data ?? null,
});
