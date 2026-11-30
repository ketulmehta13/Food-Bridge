import { Link } from 'react-router-dom';
import FoodTypeBadge from '@/components/shared/FoodTypeBadge.jsx';
import { label, summarizeItems, timeLeft, formatWindow } from '@/utils/format.js';

const URGENCY_STYLES = {
  ok: 'text-gray-600',
  soon: 'text-amber-700 font-medium',
  urgent: 'text-red-700 font-semibold',
  over: 'text-gray-400',
};

/**
 * One donation as a clickable card (used by "Find food" and "My claims").
 * - aside:  shown top-right (e.g. distance or a status badge)
 * - footer: replaces the default "best before / pickup" line
 */
export default function DonationCard({ donation, aside, footer }) {
  const left = timeLeft(donation.bestBefore);

  return (
    <Link
      to={`/ngo/donations/${donation._id}`}
      className="flex gap-3 rounded-lg border border-gray-200 bg-white p-3 shadow-sm transition hover:border-brand hover:shadow sm:gap-4 sm:p-4"
    >
      {donation.coverPhoto?.url ? (
        <img
          src={donation.coverPhoto.url}
          alt=""
          className="h-16 w-16 shrink-0 rounded-md object-cover sm:h-20 sm:w-20"
          loading="lazy"
        />
      ) : (
        <div
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-brand-light text-2xl sm:h-20 sm:w-20"
          aria-hidden
        >
          🍱
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 truncate font-semibold text-gray-900">{summarizeItems(donation.items)}</h3>
          {aside && <div className="shrink-0">{aside}</div>}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-600">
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
          {footer ?? (
            <>
              <span className={URGENCY_STYLES[left.urgency]}>Best before: {left.text}</span>
              <span className="text-gray-600">Pickup: {formatWindow(donation.pickupWindow)}</span>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}
