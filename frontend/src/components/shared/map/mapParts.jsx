import { useEffect, useRef } from 'react';
import { TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './mapTheme.css';
import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from './tiles.js';

// Building blocks shared by MapPicker and MapView. Only imported by the lazy map chunk,
// so Leaflet (JS + CSS) never loads on pages without a map.

/**
 * Fixes the classic "grey map" problem: Leaflet measures its container once, so a map that
 * starts hidden, inside a dialog or in a resized layout must be told to measure again.
 */
export function SizeFixer() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    const fix = () => map.invalidateSize({ pan: false });
    const timer = setTimeout(fix, 0);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fix) : null;
    observer?.observe(container);
    return () => {
      clearTimeout(timer);
      observer?.disconnect();
    };
  }, [map]);
  return null;
}

/**
 * OpenStreetMap tiles. onFailure(true) once tiles keep failing and none has loaded
 * (offline / blocked); onFailure(false) again as soon as one loads.
 */
export function BaseTiles({ onFailure }) {
  const loaded = useRef(0);
  const failed = useRef(0);
  return (
    <TileLayer
      url={TILE_URL}
      attribution={TILE_ATTRIBUTION}
      maxZoom={TILE_MAX_ZOOM}
      eventHandlers={{
        tileload: () => {
          loaded.current += 1;
          onFailure?.(false);
        },
        tileerror: () => {
          failed.current += 1;
          if (loaded.current === 0 && failed.current >= 2) onFailure?.(true);
        },
      }}
    />
  );
}

/** Small notice shown over the map when tiles cannot load. */
export function TilesNotice({ children = 'The map could not load (offline or blocked). You can still type the coordinates.' }) {
  return (
    <p role="status" className="mt-1 text-xs text-amber-700">
      {children}
    </p>
  );
}
