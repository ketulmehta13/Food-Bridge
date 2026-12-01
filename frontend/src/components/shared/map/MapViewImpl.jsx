import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { Circle, MapContainer, Marker, Popup, useMap } from 'react-leaflet';
import { pinIcon } from './icons.js';
import { BaseTiles, SizeFixer, TilesNotice } from './mapParts.jsx';
import { INDIA_CENTER, INDIA_ZOOM, POINT_ZOOM } from './coords.js';

// The real MapView (Leaflet). Loaded lazily through components/shared/MapView.jsx.

const isNumber = (n) => typeof n === 'number' && Number.isFinite(n);
const validMarker = (m) => m && isNumber(m.lat) && isNumber(m.lng) && Math.abs(m.lat) <= 90 && Math.abs(m.lng) <= 180;

/** Fit the view to the markers (and the radius circle): 0 -> center/India, 1 -> that point, many -> all. */
function FitView({ markers, center, zoom, radiusKm, radiusCenter, fitToMarkers }) {
  const map = useMap();
  const key = JSON.stringify([markers.map((m) => [m.lat, m.lng]), center, zoom, radiusKm, radiusCenter, fitToMarkers]);
  useEffect(() => {
    if (!fitToMarkers || (markers.length === 0 && !radiusCenter)) {
      const c = center ?? (markers[0] ? { lat: markers[0].lat, lng: markers[0].lng } : INDIA_CENTER);
      map.setView([c.lat, c.lng], zoom ?? (center || markers[0] ? POINT_ZOOM - 2 : INDIA_ZOOM));
      return;
    }
    const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng]));
    if (radiusCenter && radiusKm) bounds.extend(L.latLng(radiusCenter.lat, radiusCenter.lng).toBounds(radiusKm * 2000));
    if (markers.length === 1 && !(radiusCenter && radiusKm)) {
      map.setView([markers[0].lat, markers[0].lng], zoom ?? POINT_ZOOM);
    } else {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: POINT_ZOOM });
    }
    // key covers every input that changes the view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

/** Popup link: react-router Link for app paths, a normal link (new tab) for full URLs. */
const PopupLink = ({ href }) =>
  /^https?:\/\//.test(href) ? (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium underline">
      Open
    </a>
  ) : (
    <Link to={href} className="font-medium underline">
      Open
    </Link>
  );

export default function MapViewImpl({
  markers = [],
  center,
  zoom,
  radiusKm,
  radiusCenter,
  height = 280,
  fitToMarkers = true,
  label = 'Map',
}) {
  const [tilesFailed, setTilesFailed] = useState(false);
  const shown = useMemo(() => markers.filter(validMarker), [markers]);
  const start = center ?? shown[0] ?? INDIA_CENTER;

  return (
    <div className="fb-map">
      <div role="region" aria-label={label} style={{ height }} className="relative isolate overflow-hidden rounded-md border border-gray-200">
        <MapContainer
          center={[start.lat, start.lng]}
          zoom={zoom ?? (shown.length || center ? POINT_ZOOM - 2 : INDIA_ZOOM)}
          className="h-full w-full"
          scrollWheelZoom={false}
        >
          <BaseTiles onFailure={setTilesFailed} />
          <SizeFixer />
          {radiusCenter && radiusKm > 0 && (
            <Circle
              center={[radiusCenter.lat, radiusCenter.lng]}
              radius={radiusKm * 1000}
              pathOptions={{ className: 'fb-radius', weight: 2 }}
            />
          )}
          {shown.map((m) => (
            <Marker key={m.id} position={[m.lat, m.lng]} icon={pinIcon(m.tone)} title={m.label}>
              {(m.label || m.href) && (
                <Popup>
                  {m.label && <p className="font-medium">{m.label}</p>}
                  {m.href && <PopupLink href={m.href} />}
                </Popup>
              )}
            </Marker>
          ))}
          <FitView markers={shown} center={center} zoom={zoom} radiusKm={radiusKm} radiusCenter={radiusCenter} fitToMarkers={fitToMarkers} />
        </MapContainer>
      </div>
      {tilesFailed && <TilesNotice>The map could not load (offline or blocked).</TilesNotice>}
    </div>
  );
}
