import L from 'leaflet';

// Map pins drawn with inline SVG (L.divIcon), so there are no default-marker image paths to
// break in the Vite build. The brand tone uses the theme token, so it follows dark mode.

const TONE_FILL = {
  brand: 'var(--accent)',
  amber: '#d97706',
  blue: '#2563eb',
  grey: '#6b7280',
};

const cache = new Map();

/**
 * A map pin icon in one of the tones: 'brand' (default), 'amber', 'blue', 'grey'.
 * @param {keyof TONE_FILL} [tone]
 * @returns {L.DivIcon}
 */
export const pinIcon = (tone = 'brand') => {
  const key = TONE_FILL[tone] ? tone : 'brand';
  if (!cache.has(key)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 40" width="30" height="40" aria-hidden="true" focusable="false">
      <path d="M15 1C7.3 1 1 7.2 1 14.9 1 25.3 15 39 15 39s14-13.7 14-24.1C29 7.2 22.7 1 15 1z" fill="${TONE_FILL[key]}" stroke="#ffffff" stroke-width="2"/>
      <circle cx="15" cy="15" r="5.5" fill="#ffffff"/>
    </svg>`;
    cache.set(
      key,
      L.divIcon({ html: svg, className: 'fb-pin', iconSize: [30, 40], iconAnchor: [15, 39], popupAnchor: [0, -34] })
    );
  }
  return cache.get(key);
};
