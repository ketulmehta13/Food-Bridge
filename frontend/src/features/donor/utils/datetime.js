// Helpers between <input type="datetime-local"> values (local time, no timezone)
// and the API's ISO 8601 strings (UTC, with "Z"). Display formatting lives in '@/utils/format.js'.

const pad = (n) => String(n).padStart(2, '0');
const MINUTE_MS = 60 * 1000;

/** Date -> "YYYY-MM-DDTHH:mm" in the browser's local time, for datetime-local inputs. */
export const toLocalInput = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "YYYY-MM-DDTHH:mm" (local) -> ISO string with timezone, or "" if empty/invalid. */
export const fromLocalInput = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};

/** "YYYY-MM-DDTHH:mm" (local) -> epoch ms, or NaN if empty/invalid. */
export const localInputToMs = (value) => (value ? new Date(value).getTime() : Number.NaN);

/** Epoch ms rounded UP to the next `step` minutes (e.g. 7:04 -> 7:15 for step 15). */
export const roundUpMinutes = (ms, step) => Math.ceil(ms / (step * MINUTE_MS)) * step * MINUTE_MS;

/** Epoch ms rounded DOWN to the previous `step` minutes. */
export const roundDownMinutes = (ms, step) => Math.floor(ms / (step * MINUTE_MS)) * step * MINUTE_MS;
