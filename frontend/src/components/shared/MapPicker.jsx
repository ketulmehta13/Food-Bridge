import { lazy, Suspense } from 'react';
import MapSkeleton from './map/MapSkeleton.jsx';

/**
 * Map where the user taps / drags a pin to choose a point. Owner: Jay.
 * Leaflet is loaded lazily (its own chunk), so pages without a map never download it.
 *
 * Props
 * - value     { lat: string, lng: string }  same shape as LocationField ('' when not set)
 * - onChange  ({ lat, lng }) => void         strings, 6 decimals, latitude clamped, longitude wrapped
 * - height    number (px), default 280
 * - disabled  boolean: view only, no placing or dragging
 * - label     text above the map (also the map's accessible name)
 * - showLocateButton  default true; LocationPicker hides it (LocationField has its own)
 *
 * No value -> the map starts over India with "Tap the map to set the pickup point".
 * It never asks for the browser location by itself; only the "Use my location" button does.
 * Keyboard users type the numbers (use LocationPicker, which adds the number fields).
 */
const MapPickerImpl = lazy(() => import('./map/MapPickerImpl.jsx'));

export default function MapPicker(props) {
  return (
    <Suspense fallback={<MapSkeleton height={props.height ?? 280} />}>
      <MapPickerImpl {...props} />
    </Suspense>
  );
}
