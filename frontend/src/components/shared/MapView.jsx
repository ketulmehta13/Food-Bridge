import { lazy, Suspense } from 'react';
import MapSkeleton from './map/MapSkeleton.jsx';

/**
 * Read-only map with markers, popups and an optional service-radius circle. Owner: Jay.
 * Leaflet is loaded lazily (its own chunk), so pages without a map never download it.
 *
 * PRIVACY: only pass coordinates the current viewer is allowed to see. Do not show the exact
 * pickup point of unclaimed donations to NGOs: use the approximate location the API returns,
 * or no marker at all. A donor may see their own donations; an NGO may see the exact point of
 * a donation it has claimed.
 *
 * Props
 * - markers       [{ id, lat, lng, label?, href?, tone? }]  numbers; tone: 'brand' | 'amber' | 'blue' | 'grey'
 *                 href: an app path ('/ngo/donations/123', opens with the router) or a full URL (new tab)
 * - center        { lat, lng }  start point when there are no markers (default: India)
 * - zoom          number        start zoom
 * - radiusKm      number        draw a circle of this radius (e.g. an NGO's service area)...
 * - radiusCenter  { lat, lng }  ...around this point
 * - height        number (px), default 280
 * - fitToMarkers  default true: zoom so every marker (and the circle) is visible
 * - label         accessible name of the map, default "Map"
 *
 * Example (NGO feed):
 *   <MapView
 *     markers={items.map((d) => ({ id: d._id, lat, lng, label: summarizeItems(d.items), href: `/ngo/donations/${d._id}` }))}
 *     radiusKm={ngo.serviceRadiusKm} radiusCenter={{ lat: ngoLat, lng: ngoLng }}
 *   />
 */
const MapViewImpl = lazy(() => import('./map/MapViewImpl.jsx'));

export default function MapView(props) {
  return (
    <Suspense fallback={<MapSkeleton height={props.height ?? 280} />}>
      <MapViewImpl {...props} />
    </Suspense>
  );
}
