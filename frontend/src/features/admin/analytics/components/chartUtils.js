import { useEffect, useState } from 'react';

// Small helpers shared by the hand-made SVG charts.

/**
 * Y scale for counts: a whole-number "nice" step (1, 2, 2.5, 5 x 10^n; never a fraction),
 * about 5 gridlines, and a max that is a whole number of steps at or above `value`.
 * 18 -> step 5, max 20; 217 -> step 50, max 250; 0 -> step 1, max 4.
 * @returns {{ max: number, ticks: number[] }}
 */
export const scaleFor = (value) => {
  const v = Math.max(0, value || 0);
  if (v === 0) return { max: 4, ticks: [0, 1, 2, 3, 4] };
  const raw = Math.max(1, v / 5);
  const exp = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * exp).find((s) => s >= raw && Number.isInteger(s)) ?? 10 * exp;
  const max = step * Math.max(1, Math.ceil(v / step));
  const ticks = [];
  for (let t = 0; t <= max + 1e-9; t += step) ticks.push(t);
  return { max, ticks };
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Bucket key "YYYY-MM-DD" -> label. day: "11 Nov", week: "w/c 14 Sep", month: "Jan 26".
 * long = true gives the tooltip version ("Week of 14 Sep 2026", "January 2026", "11 Nov 2026").
 */
export const bucketLabel = (key, unit, long = false) => {
  const [y, m, d] = key.split('-').map(Number);
  if (unit === 'month') {
    return long
      ? new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
      : `${MONTHS[m - 1]} ${String(y).slice(2)}`;
  }
  const short = `${d} ${MONTHS[m - 1]}`;
  if (unit === 'week') return long ? `Week of ${short} ${y}` : `w/c ${short}`;
  return long ? `${short} ${y}` : short;
};

/** "45 min", "1 h 20 min", "2 d 3 h"; "—" when there is no value. */
export const formatMinutes = (minutes) => {
  if (minutes == null) return '—';
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
};

export const formatNumber = (n, digits = 0) =>
  Number(n ?? 0).toLocaleString(undefined, { maximumFractionDigits: digits });

/** Width of an element, kept up to date (charts redraw on resize). */
export const useWidth = (ref) => {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};

/** SVG path: a bar with 4px rounded TOP corners and a square base (anchored on the axis). */
export const topRoundedBar = (x, y, w, h, r = 4) => {
  if (h <= 0 || w <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
};
