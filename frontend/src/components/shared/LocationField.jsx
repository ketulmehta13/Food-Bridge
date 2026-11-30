import Input from '@/components/ui/Input.jsx';
import Button from '@/components/ui/Button.jsx';
import useGeolocation from '@/hooks/useGeolocation.js';

/**
 * Latitude/longitude inputs with a "Use my current location" button.
 * value: { lat: string, lng: string }   onChange: ({ lat, lng }) => void
 */
export default function LocationField({
  value,
  onChange,
  error,
  label = 'Location',
  hint = 'Used to show you food donations nearby.',
  required = false,
}) {
  const { locate, locating, error: geoError } = useGeolocation();

  const useMyLocation = async () => {
    const pos = await locate();
    if (pos) onChange(pos);
  };

  const message = error || geoError;

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-gray-700">
          {label}
          {required && <span className="text-red-500"> *</span>}
        </span>
        <Button variant="secondary" onClick={useMyLocation} loading={locating} className="px-3 py-1 text-xs">
          Use my current location
        </Button>
      </div>
      {hint && <p className="mb-2 text-xs text-gray-500">{hint}</p>}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <Input
          placeholder="Latitude"
          aria-label="Latitude"
          inputMode="decimal"
          value={value.lat}
          onChange={(e) => onChange({ ...value, lat: e.target.value })}
        />
        <Input
          placeholder="Longitude"
          aria-label="Longitude"
          inputMode="decimal"
          value={value.lng}
          onChange={(e) => onChange({ ...value, lng: e.target.value })}
        />
      </div>
      {message && <p className="mt-1 text-xs text-red-600">{message}</p>}
    </div>
  );
}
