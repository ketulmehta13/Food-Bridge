import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { getNgoDonation } from '../api/ngo.api.js';
import FoodTypeBadge from '../components/FoodTypeBadge.jsx';
import StatusBadge from '../../../components/shared/StatusBadge.jsx';
import { VERIFICATION_STATUS } from '../../../constants/index.js';
import { getErrorMessage } from '../../../utils/apiError.js';
import { label, formatDateTime, formatWindow, timeLeft, formatKm } from '../utils/format.js';

const SAFETY_CHECKS = [
  ['preparedHygienically', 'Prepared hygienically'],
  ['storedAtSafeTemperature', 'Stored at a safe temperature'],
  ['packedAndCovered', 'Packed and covered'],
  ['notSpoiled', 'Not spoiled'],
];

// One donation as an NGO sees it (/ngo/donations/:id).
export default function NgoDonationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [donation, setDonation] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setDonation(null);
    setError('');
    getNgoDonation(id)
      .then(({ donation: d }) => setDonation(d))
      .catch((err) => setError(getErrorMessage(err)));
  }, [id]);

  // Back to the list with its filters (browser history), or to the plain list.
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/ngo/donations'));

  if (error) {
    return (
      <Shell onBack={goBack}>
        <div className="rounded-lg border border-gray-200 bg-white p-8 text-center">
          <p className="font-medium text-gray-900">{error}</p>
          <p className="mt-1 text-sm text-gray-600">It may have been claimed by another NGO, cancelled or expired.</p>
          <Link to="/ngo/donations" className="mt-4 inline-block text-sm font-semibold text-brand-dark hover:underline">
            Find other food →
          </Link>
        </div>
      </Shell>
    );
  }
  if (!donation) return <Shell onBack={goBack}><p className="text-gray-500">Loading...</p></Shell>;

  const left = timeLeft(donation.bestBefore);
  const isVerified = user.verificationStatus === VERIFICATION_STATUS.VERIFIED;

  return (
    <Shell onBack={goBack}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <FoodTypeBadge type={donation.foodType} />
            <span className="text-sm text-gray-600">{label(donation.category)}</span>
            <StatusBadge status={donation.status} />
          </div>
          <h1 className="mt-2 text-2xl font-bold text-gray-900">
            {donation.totalServings} servings · {donation.estimatedWeightKg} kg
          </h1>
          <p className="mt-1 text-gray-600">
            From <span className="font-medium text-gray-900">{donation.donor.name}</span>
            {donation.donor.donorCategory && ` (${label(donation.donor.donorCategory)})`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold text-brand-dark">{formatKm(donation.distanceKm)} away</p>
          <p className="text-sm text-gray-600">{[donation.address?.city, donation.address?.state].filter(Boolean).join(', ')}</p>
        </div>
      </div>

      {/* Photos */}
      {donation.photos.length > 0 && (
        <div className="mt-6 grid grid-cols-3 gap-3">
          {donation.photos.map((p) => (
            <img key={p.url} src={p.url} alt="Donated food" className="aspect-square w-full rounded-lg object-cover" />
          ))}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card title="Items">
          <ul className="divide-y divide-gray-100">
            {donation.items.map((item, i) => (
              <li key={i} className="flex justify-between py-2 text-sm">
                <span className="text-gray-900">{item.name}</span>
                <span className="text-gray-600">
                  {item.quantity} {label(item.unit).toLowerCase()}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Timing">
          <dl className="space-y-2 text-sm">
            <Row term="Pickup window" value={formatWindow(donation.pickupWindow)} />
            <Row
              term="Best before"
              value={
                <>
                  {formatDateTime(donation.bestBefore)}{' '}
                  <span className={left.urgency === 'urgent' ? 'font-semibold text-red-700' : left.urgency === 'soon' ? 'font-medium text-amber-700' : 'text-gray-500'}>
                    ({left.text})
                  </span>
                </>
              }
            />
            <Row term="Prepared at" value={formatDateTime(donation.preparedAt)} />
            <Row term="Posted" value={formatDateTime(donation.createdAt)} />
          </dl>
        </Card>

        <Card title="Food safety">
          <ul className="space-y-1 text-sm">
            {SAFETY_CHECKS.map(([key, text]) => (
              <li key={key} className="flex items-center gap-2">
                <span className={donation.safetyChecklist?.[key] ? 'text-green-600' : 'text-gray-400'} aria-hidden>
                  {donation.safetyChecklist?.[key] ? '✓' : '–'}
                </span>
                {text}
              </li>
            ))}
          </ul>
          {donation.allergenInfo && (
            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <span className="font-medium">Allergens:</span> {donation.allergenInfo}
            </p>
          )}
        </Card>

        <Card title="Notes from the donor">
          <p className="text-sm text-gray-700">{donation.notes || 'No notes.'}</p>
        </Card>
      </div>

      {/* Pickup details: only after THIS NGO has claimed it */}
      {donation.claimedByMe ? (
        <Card title="Pickup details" className="mt-4">
          <dl className="space-y-2 text-sm">
            <Row term="Address" value={[donation.address.line1, donation.address.city, donation.address.state, donation.address.pincode].filter(Boolean).join(', ')} />
            <Row term="Phone" value={donation.contactPhone ? <a href={`tel:${donation.contactPhone}`} className="text-brand-dark underline">{donation.contactPhone}</a> : '—'} />
            {donation.location && (
              <Row
                term="Map"
                value={
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${donation.location.lat},${donation.location.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand-dark underline"
                  >
                    Open in Google Maps
                  </a>
                }
              />
            )}
          </dl>
        </Card>
      ) : (
        <div className="mt-4 rounded-lg border border-gray-200 bg-white p-5">
          <p className="text-sm text-gray-700">
            The exact pickup address and the donor&apos;s phone number are shared after you claim this donation.
          </p>
          {isVerified ? (
            <p className="mt-2 text-sm text-gray-500">Claiming will be added in the next update.</p>
          ) : (
            <p className="mt-2 text-sm font-medium text-amber-700">
              Your NGO must be verified by an admin before you can claim food.
            </p>
          )}
        </div>
      )}
    </Shell>
  );
}

// ---- Layout helpers used only on this page ----

function Shell({ children, onBack }) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <button type="button" onClick={onBack} className="mb-4 text-sm text-gray-600 hover:text-gray-900">
        ← Back to results
      </button>
      {children}
    </main>
  );
}

function Card({ title, children, className = '' }) {
  return (
    <section className={`rounded-lg border border-gray-200 bg-white p-5 shadow-sm ${className}`}>
      <h2 className="mb-3 font-semibold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

function Row({ term, value }) {
  return (
    <div className="flex flex-wrap justify-between gap-2">
      <dt className="text-gray-500">{term}</dt>
      <dd className="text-right text-gray-900">{value}</dd>
    </div>
  );
}
