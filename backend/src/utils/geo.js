// GeoJSON helpers for MongoDB 2dsphere queries. GeoJSON order is [lng, lat].

// Build a GeoJSON Point from latitude/longitude.
export const toPoint = (lat, lng) => ({
  type: 'Point',
  coordinates: [Number(lng), Number(lat)],
});

const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/**
 * Straight-line ("as the crow flies") distance in km between two GeoJSON Points,
 * rounded to 1 decimal. Returns null if either point is missing.
 */
export const distanceKm = (a, b) => {
  if (!a?.coordinates || !b?.coordinates) return null;
  const [lng1, lat1] = a.coordinates;
  const [lng2, lat2] = b.coordinates;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
  return Math.round(km * 10) / 10;
};

/**
 * Distance shown to an NGO BEFORE it has claimed a donation: rounded to 0.5 km (min 0.5),
 * so exact distances from several search points can't pinpoint the donor's address.
 * Same rule as the live "donation:new" payload. Returns null for a missing distance.
 */
export const approxDistanceKm = (km) =>
  km == null || Number.isNaN(Number(km)) ? null : Math.max(0.5, Math.round(Number(km) * 2) / 2);

// Build a $near filter (the field needs a 2dsphere index). Results are sorted by distance.
export const nearQuery = (lat, lng, maxDistanceKm = 10, field = 'location') => ({
  [field]: {
    $near: {
      $geometry: toPoint(lat, lng),
      $maxDistance: maxDistanceKm * 1000, // metres
    },
  },
});
