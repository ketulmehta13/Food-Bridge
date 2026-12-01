import Card from '@/components/ui/Card.jsx';
import MapView from '@/components/shared/MapView.jsx';
import { googleMapsUrl } from '@/components/shared/map/coords.js';

/**
 * The donation's exact pickup point on a map, with an "Open in Google Maps" link.
 * Donor-only page: the donor may see the exact location of their own donation.
 */
export default function PickupPointCard({ donation }) {
  const coords = donation.location?.coordinates; // GeoJSON: [lng, lat]
  if (!coords) return null;
  const [lng, lat] = coords;
  const address = [donation.address?.line1, donation.address?.city].filter(Boolean).join(', ');

  return (
    <Card
      title="Pickup point"
      action={
        <a
          href={googleMapsUrl(lat, lng)}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-brand-dark underline"
        >
          Open in Google Maps
        </a>
      }
    >
      <MapView
        markers={[{ id: String(donation._id), lat, lng, label: address || 'Pickup point', tone: 'brand' }]}
        height={240}
        label="Map of the pickup point"
      />
      {address && <p className="mt-2 text-sm text-gray-600">{address}</p>}
    </Card>
  );
}
