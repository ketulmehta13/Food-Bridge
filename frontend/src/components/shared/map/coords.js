// Coordinate helpers shared by the map components. No Leaflet import here (safe anywhere).
// Form values use the same shape as LocationField: { lat: string, lng: string }.

/** Roughly the middle of India, and a zoom that shows the whole country. */
export const INDIA_CENTER = Object.freeze({ lat: 22.5937, lng: 78.9629 });
export const INDIA_ZOOM = 5;
/** Zoom used when showing one exact point (street level). */
export const POINT_ZOOM = 16;

/** 6 decimals = about 10 cm, the same precision LocationField uses. */
export const roundCoord = (n) => Math.round(n * 1e6) / 1e6;

/** Latitude must stay between -90 and 90. */
export const clampLat = (lat) => Math.min(90, Math.max(-90, lat));

/** Longitude wraps around the globe into -180..180 (dragging past the date line). */
export const wrapLng = (lng) => {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 && lng > 0 ? 180 : wrapped;
};

/**
 * Form value -> { lat, lng } numbers, or null when empty / not a valid coordinate.
 * @param {{ lat?: string|number, lng?: string|number }} value
 */
export const toLatLng = (value) => {
  const latText = String(value?.lat ?? '').trim();
  const lngText = String(value?.lng ?? '').trim();
  if (!latText || !lngText) return null;
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
};

/** Map point -> form value: rounded strings, latitude clamped, longitude wrapped. */
export const toFormValue = ({ lat, lng }) => ({
  lat: String(roundCoord(clampLat(lat))),
  lng: String(roundCoord(wrapLng(lng))),
});

/** "23.0225, 72.5714" for display. */
export const formatPoint = ({ lat, lng }) => `${roundCoord(lat)}, ${roundCoord(lng)}`;

/** Google Maps link for a point (opens directions / the app on phones). */
export const googleMapsUrl = (lat, lng) => `https://www.google.com/maps?q=${roundCoord(lat)},${roundCoord(lng)}`;
