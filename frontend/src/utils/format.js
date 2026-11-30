// Display helpers shared by all pages (labels, dates, time left, distances).

/** "FRUITS_VEGETABLES" -> "Fruits vegetables", "NON_VEG" -> "Non veg". */
export const label = (value) => {
  if (!value) return '';
  const text = value.replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Enum object -> [{ value, label }] for <Select>. */
export const toOptions = (enumObject) =>
  Object.values(enumObject).map((value) => ({ value, label: label(value) }));

/** "27 Nov, 6:30 pm" in the user's local time. */
export const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';

/** "6:30 pm" in local time. */
export const formatTime = (value) =>
  value ? new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '—';

/** Pickup window as "27 Nov, 6:30 pm – 8:00 pm" (date shown once if same day). */
export const formatWindow = ({ start, end } = {}) => {
  if (!start || !end) return '—';
  const sameDay = new Date(start).toDateString() === new Date(end).toDateString();
  return `${formatDateTime(start)} – ${sameDay ? formatTime(end) : formatDateTime(end)}`;
};

/**
 * Time left until a date: { text: "3h 20m left", urgency: "ok" | "soon" | "urgent" | "over" }.
 * soon = under 2 hours, urgent = under 1 hour.
 */
export const timeLeft = (value, now = Date.now()) => {
  const ms = new Date(value).getTime() - now;
  if (ms <= 0) return { text: 'Expired', urgency: 'over' };
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const text = h > 0 ? `${h}h ${m}m left` : `${m}m left`;
  const urgency = totalMin < 60 ? 'urgent' : totalMin < 120 ? 'soon' : 'ok';
  return { text, urgency };
};

/** Short summary of items: "Veg biryani, Rotis +2 more". */
export const summarizeItems = (items = [], max = 2) => {
  const names = items.map((i) => i.name);
  if (names.length <= max) return names.join(', ');
  return `${names.slice(0, max).join(', ')} +${names.length - max} more`;
};

/** "1.2 km" (or "< 0.1 km"). */
export const formatKm = (km) => (km == null ? '' : km < 0.1 ? '< 0.1 km' : `${km} km`);
