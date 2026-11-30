import { Link } from 'react-router-dom';
import FoodTypeBadge from './FoodTypeBadge.jsx';
import { label, summarizeItems, timeLeft, formatWindow, formatKm } from '../utils/format.js';

const URGENCY_STYLES = {
  ok: 'text-gray-600',
  soon: 'text-amber-700 font-medium',
  urgent: 'text-red-700 font-semibold',
  over: 'text-gray-400',
};

// One donation in the "Find food" list. The whole card links to the detail page.
export default function DonationCard({ donation }) {
  const left = timeLeft(donation.bestBefore);

  return (
    <Link
      to={`/ngo/donations/${donation._id}`}
      className="flex gap-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm transition hover:border-brand hover:shadow"
    >
      {donation.coverPhoto?.url ? (
        <img
          src={donation.coverPhoto.url}
          alt=""
          className="h-20 w-20 shrink-0 rounded-md object-cover"
          loading="lazy"
        />
      ) : (
        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-brand-light text-2xl" aria-hidden>
          🍱
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="truncate font-semibold text-gray-900">{summarizeItems(donation.items)}</h3>
          <span className="shrink-0 text-sm font-semibold text-brand-dark">{formatKm(donation.distanceKm)}</span>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
          <FoodTypeBadge type={donation.foodType} />
          <span>{label(donation.category)}</span>
          <span aria-hidden>·</span>
          <span>{donation.totalServings} servings</span>
          <span aria-hidden>·</span>
          <span>{donation.estimatedWeightKg} kg</span>
          {donation.address?.city && (
            <>
              <span aria-hidden>·</span>
              <span>{donation.address.city}</span>
            </>
          )}
        </div>

        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span className={URGENCY_STYLES[left.urgency]}>Best before: {left.text}</span>
          <span className="text-gray-600">Pickup: {formatWindow(donation.pickupWindow)}</span>
        </div>
      </div>
    </Link>
  );
}
