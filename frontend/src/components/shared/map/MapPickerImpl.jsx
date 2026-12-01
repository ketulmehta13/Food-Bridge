import { useEffect, useId, useState } from 'react';
import { MapContainer, Marker, useMap, useMapEvents } from 'react-leaflet';
import Button from '@/components/ui/Button.jsx';
import useGeolocation from '@/hooks/useGeolocation.js';
import { pinIcon } from './icons.js';
import { BaseTiles, SizeFixer, TilesNotice } from './mapParts.jsx';
import { INDIA_CENTER, INDIA_ZOOM, POINT_ZOOM, formatPoint, toFormValue, toLatLng } from './coords.js';

// The real MapPicker (Leaflet). Loaded lazily through components/shared/MapPicker.jsx.

/** Tap / click on the map places the pin. */
function ClickToPlace({ disabled, onPick }) {
  useMapEvents({
    click: (e) => {
      if (!disabled) onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

/** When the value changes from outside (typed numbers, "use my location"), bring it into view. */
function FollowValue({ point }) {
  const map = useMap();
  const lat = point?.lat;
  const lng = point?.lng;
  useEffect(() => {
    if (lat === undefined) return;
    if (!map.getBounds().pad(-0.1).contains([lat, lng])) {
      map.setView([lat, lng], Math.max(map.getZoom(), 13));
    }
  }, [map, lat, lng]);
  return null;
}

export default function MapPickerImpl({
  value,
  onChange,
  height = 280,
  disabled = false,
  label = 'Pickup point on the map',
  showLocateButton = true,
}) {
  const labelId = useId();
  const [map, setMap] = useState(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const { locate, locating, error: geoError } = useGeolocation();
  const point = toLatLng(value);

  const pick = (lat, lng) => onChange(toFormValue({ lat, lng }));

  const useMyLocation = async () => {
    const pos = await locate();
    if (!pos) return;
    onChange(toFormValue({ lat: Number(pos.lat), lng: Number(pos.lng) }));
    map?.setView([Number(pos.lat), Number(pos.lng)], POINT_ZOOM);
  };

  const recentre = () => {
    if (!map) return;
    if (point) map.setView([point.lat, point.lng], Math.max(map.getZoom(), POINT_ZOOM - 1));
    else map.setView([INDIA_CENTER.lat, INDIA_CENTER.lng], INDIA_ZOOM);
  };

  return (
    <div className="fb-map">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span id={labelId} className="text-sm font-medium text-gray-700">
          {label}
        </span>
        <div className="flex gap-2">
          {showLocateButton && (
            <Button variant="secondary" className="px-3 py-1 text-xs" onClick={useMyLocation} loading={locating} disabled={disabled}>
              Use my location
            </Button>
          )}
          <Button variant="secondary" className="px-3 py-1 text-xs" onClick={recentre} disabled={!map}>
            Re-centre
          </Button>
        </div>
      </div>

      <div
        role="region"
        aria-labelledby={labelId}
        aria-describedby={`${labelId}-status`}
        style={{ height }}
        className="relative isolate overflow-hidden rounded-md border border-gray-200"
      >
        <MapContainer
          ref={setMap}
          center={point ? [point.lat, point.lng] : [INDIA_CENTER.lat, INDIA_CENTER.lng]}
          zoom={point ? POINT_ZOOM : INDIA_ZOOM}
          className="h-full w-full"
          scrollWheelZoom={false}
        >
          <BaseTiles onFailure={setTilesFailed} />
          <SizeFixer />
          <ClickToPlace disabled={disabled} onPick={pick} />
          <FollowValue point={point} />
          {point && (
            <Marker
              position={[point.lat, point.lng]}
              icon={pinIcon('brand')}
              draggable={!disabled}
              keyboard={false}
              eventHandlers={{
                dragend: (e) => {
                  const p = e.target.getLatLng();
                  pick(p.lat, p.lng);
                },
              }}
            />
          )}
        </MapContainer>
        {!point && !disabled && (
          <p className="pointer-events-none absolute inset-x-0 top-2 z-[500] mx-auto w-max max-w-[90%] rounded-md bg-white/95 px-3 py-1 text-center text-sm font-medium text-gray-800 shadow">
            Tap the map to set the pickup point
          </p>
        )}
      </div>

      <p id={`${labelId}-status`} aria-live="polite" className="mt-1 text-xs text-gray-600">
        {point ? `Pin at ${formatPoint(point)}${disabled ? '' : ' (drag it to adjust)'}` : 'No point chosen yet.'}
      </p>
      {geoError && <p className="mt-1 text-xs text-red-600">{geoError}</p>}
      {tilesFailed && <TilesNotice />}
    </div>
  );
}
