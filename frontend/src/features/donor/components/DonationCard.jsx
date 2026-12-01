import { Link } from 'react-router-dom';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import FoodTypeBadge from '@/components/shared/FoodTypeBadge.jsx';
import { DONATION_STATUS } from '@/constants/index.js';
import { formatDateTime, label, summarizeItems } from '@/utils/format.js';
import ExpiryCountdown from './ExpiryCountdown.jsx';

/**
 * One of the donor's donations as a clickable card (list rows from the API: coverPhoto,
 * items, servings, status...). `action` is an optional button/link shown under the card
 * (kept outside the card link so it isn't a link inside a link).
 */
export default function DonationCard({ donation, action }) {
  const live = donation.status === DONATION_STATUS.AVAILABLE || donation.status === DONATION_STATUS.CLAIMED;

  return (
    <article className="rounded-lg border border-gray-200 bg-white shadow-sm transition hover:border-brand">
      <Link to={`/donor/donations/${donation._id}`} className="flex gap-3 p-3 sm:gap-4 sm:p-4">
        {donation.coverPhoto?.url ? (
          <img
            src={donation.coverPhoto.url}
            alt=""
            loading="lazy"
            className="h-16 w-16 shrink-0 rounded-md object-cover sm:h-20 sm:w-20"
          />
        ) : (
          <div
            aria-hidden
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-brand-light text-2xl sm:h-20 sm:w-20"
          >
            🍱
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 truncate font-semibold text-gray-900">{summarizeItems(donation.items)}</h3>
            <StatusBadge status={donation.status} className="shrink-0" />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-600">
            <FoodTypeBadge type={donation.foodType} />
            <span>{label(donation.category)}</span>
            <span aria-hidden>·</span>
            <span>{donation.totalServings} servings</span>
            <span aria-hidden>·</span>
            <span>{donation.estimatedWeightKg} kg</span>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            {live ? (
              <ExpiryCountdown bestBefore={donation.bestBefore} />
            ) : (
              <>Posted {formatDateTime(donation.createdAt)}</>
            )}
          </p>
        </div>
      </Link>
      {action && <div className="border-t border-gray-100 px-3 py-2 sm:px-4">{action}</div>}
    </article>
  );
}
