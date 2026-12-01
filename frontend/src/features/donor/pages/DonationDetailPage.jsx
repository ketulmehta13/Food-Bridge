import { useEffect } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import FoodTypeBadge from '@/components/shared/FoodTypeBadge.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONATION_STATUS } from '@/constants/index.js';
import { formatDateTime, formatWindow, label } from '@/utils/format.js';
import { getMyDonation } from '../api/donor.api.js';
import { CANCELLABLE, SAFETY_CHECKS } from '../donor.constants.js';
import useDonationEvents from '../hooks/useDonationEvents.js';
import StatusTimeline from '../components/StatusTimeline.jsx';
import ClaimingNgoCard from '../components/ClaimingNgoCard.jsx';
import PickupOtpPanel from '../components/PickupOtpPanel.jsx';
import PhotoManager from '../components/PhotoManager.jsx';
import CancelDonationBox from '../components/CancelDonationBox.jsx';
import ExpiryCountdown from '../components/ExpiryCountdown.jsx';
import { SkeletonCards } from '../components/Skeleton.jsx';
import PickupPointCard from '../components/PickupPointCard.jsx';
import PartRequestsCard from '../components/PartRequestsCard.jsx';

// One of my donations (/donor/donations/:id): progress, details, photos, pickup code, history.
// Reloads itself when this donation changes live (claimed, picked up, released...).

const Row = ({ term, children }) => (
  <div className="grid gap-1 border-t border-gray-100 py-2 sm:grid-cols-3 sm:gap-2">
    <dt className="text-sm text-gray-500">{term}</dt>
    <dd className="text-sm text-gray-900 sm:col-span-2">{children || '—'}</dd>
  </div>
);

const editLinkClass =
  'inline-flex items-center justify-center rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark';

export default function DonationDetailPage() {
  const { id } = useParams();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const { data, error, loading, reload } = useAsync(() => getMyDonation(id), [id]);

  useDonationEvents((_event, payload) => {
    if (payload?.id === id) reload();
  });

  const d = data?.donation;
  const history = data?.history ?? [];
  const parts = data?.parts ?? [];
  const justPosted = params.get('new') === '1';

  // "Share OTP" links from the dashboard jump straight to the code panel.
  useEffect(() => {
    if (hash === '#otp' && d?.status === DONATION_STATUS.CLAIMED) {
      document.getElementById('otp')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [hash, d?.status]);

  if (loading && !d) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8">
        <SkeletonCards count={3} className="h-40" />
      </main>
    );
  }

  if (!d) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8">
        <EmptyState
          title="Donation not found"
          action={
            <Link to="/donor/donations" className="font-semibold text-brand-dark underline">
              Back to my donations
            </Link>
          }
        >
          {error || 'It may have been removed, or it belongs to someone else.'}
        </EmptyState>
      </main>
    );
  }

  const available = d.status === DONATION_STATUS.AVAILABLE;
  const claimed = d.status === DONATION_STATUS.CLAIMED;
  const photosEditable = available && new Date(d.bestBefore) > new Date();
  const address = [d.address?.line1, d.address?.city, d.address?.state, d.address?.pincode].filter(Boolean).join(', ');

  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:py-8">
      <Link to="/donor/donations" className="text-sm font-medium text-brand-dark underline">
        ← My donations
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-900">{d.items.map((i) => i.name).join(', ')}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
            <StatusBadge status={d.status} />
            <FoodTypeBadge type={d.foodType} />
            <span>{label(d.category)}</span>
            <span aria-hidden>·</span>
            <span>{d.totalServings} servings</span>
            {available && <ExpiryCountdown bestBefore={d.bestBefore} />}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {available && (
            <Link to={`/donor/donations/${d._id}/edit`} className={editLinkClass}>
              Edit
            </Link>
          )}
          {CANCELLABLE.has(d.status) && <CancelDonationBox donationId={d._id} status={d.status} onCancelled={reload} />}
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {d.parentDonation && (
        <Alert tone="info">
          This is the part an NGO asked for and you approved.{' '}
          <Link to={`/donor/donations/${d.parentDonation}`} className="font-semibold underline">
            Open the original donation
          </Link>
        </Alert>
      )}

      {justPosted && available && (
        <Alert tone="success">
          Your food is posted and nearby NGOs are being alerted. <b>Add a photo or two</b> below so they can decide faster.{' '}
          <button type="button" className="font-semibold underline" onClick={() => setParams({}, { replace: true })}>
            Dismiss
          </button>
        </Alert>
      )}

      {/* The pickup code is the one thing a donor needs when the volunteer arrives: keep it on top. */}
      {claimed && <PickupOtpPanel donationId={d._id} status={data.pickupOtp} onChanged={reload} />}

      <PartRequestsCard
        donationId={d._id}
        available={available && new Date(d.pickupWindow?.end) > new Date()}
        onChanged={reload}
      />

      {parts.length > 0 && (
        <Card title="Given in parts" subtitle="Parts of this food you gave to NGOs that asked for some of it.">
          <ul className="divide-y divide-gray-100 text-sm">
            {parts.map((p) => (
              <li key={p._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link to={`/donor/donations/${p._id}`} className="font-medium text-brand-dark underline">
                  {p.items.map((i) => `${i.quantity} ${label(i.unit).toLowerCase()} ${i.name}`).join(', ')}
                </Link>
                <span className="flex items-center gap-2 text-gray-600">
                  {p.totalServings} servings <StatusBadge status={p.status} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Progress">
        <StatusTimeline donation={d} />
        {d.status === DONATION_STATUS.CANCELLED && d.cancelReason && (
          <p className="mt-3 text-sm text-gray-600">Reason: {d.cancelReason}</p>
        )}
      </Card>

      <ClaimingNgoCard donationId={d._id} claimedBy={d.claimedBy} claimedAt={d.claimedAt} />

      <PickupPointCard donation={d} />

      <Card title="Details">
        <dl>
          <Row term="Items">
            <ul>
              {d.items.map((i, idx) => (
                <li key={idx}>
                  {i.name}: {i.quantity} {label(i.unit).toLowerCase()}
                </li>
              ))}
            </ul>
          </Row>
          <Row term="Servings / weight">
            {d.totalServings} servings, about {d.estimatedWeightKg} kg
          </Row>
          <Row term="Prepared">{formatDateTime(d.preparedAt)}</Row>
          <Row term="Pickup window">{formatWindow(d.pickupWindow)}</Row>
          <Row term="Best before">{formatDateTime(d.bestBefore)}</Row>
          <Row term="Pickup address">{address}</Row>
          <Row term="Contact phone">{d.contactPhone}</Row>
          <Row term="Safety checks">
            <ul>
              {SAFETY_CHECKS.map(([key, title]) => (
                <li key={key}>
                  {d.safetyChecklist?.[key] ? '✓ Confirmed:' : '✕ Not confirmed:'} {title}
                </li>
              ))}
            </ul>
          </Row>
          <Row term="Allergens">{d.allergenInfo}</Row>
          <Row term="Notes">{d.notes}</Row>
          <Row term="Posted">{formatDateTime(d.createdAt)}</Row>
        </dl>
      </Card>

      <PhotoManager
        donationId={d._id}
        photos={d.photos}
        editable={photosEditable}
        highlight={justPosted && photosEditable}
        onChange={reload}
      />

      <Card title="History">
        {history.length === 0 ? (
          <p className="text-sm text-gray-500">No NGO activity yet.</p>
        ) : (
          <ol className="space-y-2 text-sm">
            {history.map((h, i) => (
              <li key={i} className="flex flex-wrap gap-x-2">
                <span className="text-gray-500">{formatDateTime(h.at)}</span>
                <span className="font-medium text-gray-900">{label(h.action)}</span>
                {h.reason && <span className="text-gray-600">: {h.reason}</span>}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </main>
  );
}
