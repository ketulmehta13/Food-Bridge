import LocationField from './LocationField.jsx';
import MapPicker from './MapPicker.jsx';

/**
 * Location input with a map: tap / drag the pin on the map, or type (or fine-tune) the
 * numbers below it. Both share one value. Owner: Jay.
 *
 * Drop-in replacement for LocationField, with the SAME props:
 *   <LocationPicker value={{ lat, lng }} onChange={({ lat, lng }) => ...}
 *     error={...} label="Location" hint="..." required />
 *
 * value / onChange use strings, exactly like LocationField. The "Use my current location"
 * button lives in the number fields part (LocationField), so it is not repeated on the map.
 */
export default function LocationPicker({ value, onChange, error, label = 'Location', hint, required = false, height = 260 }) {
  return (
    <div className="space-y-3">
      <MapPicker
        value={value}
        onChange={onChange}
        height={height}
        label={required ? `${label} *` : label}
        showLocateButton={false}
      />
      <LocationField
        value={value}
        onChange={onChange}
        error={error}
        label="Coordinates"
        hint={hint ?? 'Tap the map or drag the pin; you can also type the numbers here.'}
        required={required}
      />
    </div>
  );
}
