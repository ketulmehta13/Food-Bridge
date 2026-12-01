// Fixed-height placeholder while the map chunk loads (no Leaflet import here), so the page
// does not jump when the map appears.
export default function MapSkeleton({ height = 280, label = 'Loading map' }) {
  return (
    <div
      role="status"
      aria-label={label}
      style={{ height }}
      className="flex w-full animate-pulse items-center justify-center rounded-md border border-gray-200 bg-gray-100 text-sm text-gray-500"
    >
      Loading map…
    </div>
  );
}
