import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import { getNgoDonation, claimDonation, releaseClaim } from '@/features/ngo/api/ngo.api.js';
import FoodTypeBadge from '@/components/shared/FoodTypeBadge.jsx';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import Button from '@/components/ui/Button.jsx';
import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import PickupOtpForm from '@/features/ngo/components/PickupOtpForm.jsx';
import DistributionPanel from '@/features/ngo/components/DistributionPanel.jsx';
import PartRequestPanel from '@/features/ngo/components/PartRequestPanel.jsx';
import ReportButton from '@/components/shared/ReportButton.jsx';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONATION_STATUS, VERIFICATION_STATUS, SOCKET_EVENTS } from '@/constants/index.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { label, formatDateTime, formatWindow, timeLeft, formatKm } from '@/utils/format.js';

// A claimed donation can be reported once this NGO has it (claimed, picked up or distributed).
const REPORTABLE = [DONATION_STATUS.CLAIMED, DONATION_STATUS.PICKED_UP, DONATION_STATUS.DISTRIBUTED];

const SAFETY_CHECKS = [
  ['preparedHygienically', 'Prepared hygienically'],
  ['storedAtSafeTemperature', 'Stored at a safe temperature'],
  ['packedAndCovered', 'Packed and covered'],
  ['notSpoiled', 'Not spoiled'],
];

// One donation as an NGO sees it (/ngo/donations/:id): details, claim and release.
export default function NgoDonationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, error, setData, reload } = useAsync(() => getNgoDonation(id), [id]);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState({ tone: '', text: '' });
  const [releasing, setReleasing] = useState(false); // release form open
  const [reason, setReason] = useState('');

  const donation = data?.donation;

  // ---- Live updates for this donation ----
  // Someone else claimed it (or it was cancelled/expired) while we were looking at it.
  useSocketEvent(SOCKET_EVENTS.DONATION_REMOVED, ({ id: removedId }) => {
    if (removedId !== id || donation?.claimedByMe) return;
    setNotice({ tone: 'warning', text: 'This donation is no longer available – another NGO may have just claimed it.' });
    setData((d) => (d ? { donation: { ...d.donation, status: 'UNAVAILABLE' } } : d));
  });
  // The donor cancelled OUR claim: reload to show the cancelled state and reason.
  useSocketEvent(SOCKET_EVENTS.DONATION_CANCELLED, ({ id: cancelledId }) => {
    if (cancelledId === id) reload();
  });
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/ngo/donations'));
  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const onDistributionUpdated = ({ donation: updated, message, tone }) => {
    setData({ donation: updated });
    setNotice({ tone, text: message });
    scrollTop();
  };

  const onPickupConfirmed = ({ donation: pickedUp, message }) => {
    setData({ donation: pickedUp });
    setNotice({ tone: 'success', text: message });
    scrollTop();
  };

  const onClaim = async () => {
    if (!window.confirm('Claim this donation? You are committing to pick it up within the pickup window.')) return;
    setBusy(true);
    setNotice({ tone: '', text: '' });
    try {
      const { donation: claimed, message } = await claimDonation(id);
      setData({ donation: claimed });
      setNotice({ tone: 'success', text: message });
    } catch (err) {
      setNotice({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(false);
      scrollTop();
    }
  };

  const onRelease = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNotice({ tone: '', text: '' });
    try {
      const { message } = await releaseClaim(id, reason.trim() || undefined);
      setReleasing(false);
      setReason('');
      // Reload: it is AVAILABLE again (or gone, if its pickup time has passed meanwhile).
      try {
        setData(await getNgoDonation(id));
      } catch {
        setData(null);
      }
      setNotice({ tone: 'success', text: message });
    } catch (err) {
      setNotice({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(false);
      scrollTop();
    }
  };

  if (error || (data === null && notice.tone === 'success')) {
    return (
      <Shell onBack={goBack}>
        <Alert tone={notice.tone || 'info'} className="mb-4">{notice.text}</Alert>
        <EmptyState
          title={error || 'This donation is no longer available'}
          action={
            <Link to="/ngo/donations" className="text-sm font-semibold text-brand-dark hover:underline">
              Find other food →
            </Link>
          }
        >
          It may have been claimed by another NGO, cancelled or expired.
        </EmptyState>
      </Shell>
    );
  }
  if (!donation) return <Shell onBack={goBack}><p className="text-gray-500">Loading...</p></Shell>;

  const left = timeLeft(donation.bestBefore);
  const isVerified = user.verificationStatus === VERIFICATION_STATUS.VERIFIED;
  const isMine = donation.claimedByMe;
  const canClaim = !isMine && donation.status === DONATION_STATUS.AVAILABLE;
  const canRelease = isMine && donation.status === DONATION_STATUS.CLAIMED;
  // Report the food of a donation this NGO claimed (Jay's shared ReportButton; the server re-checks).
  const canReport = isMine && REPORTABLE.includes(donation.status);
  const fullAddress = isMine
    ? [donation.address?.line1, donation.address?.city, donation.address?.state, donation.address?.pincode]
        .filter(Boolean)
        .join(', ')
    : '';

  return (
    <Shell onBack={goBack}>
      <Alert tone={notice.tone || 'info'} className="mb-4">{notice.text}</Alert>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FoodTypeBadge type={donation.foodType} />
            <span className="text-sm text-gray-600">{label(donation.category)}</span>
            <StatusBadge status={donation.status} />
          </div>
          <h1 className="mt-2 text-xl font-bold text-gray-900 sm:text-2xl">
            {donation.totalServings} servings · {donation.estimatedWeightKg} kg
          </h1>
          <p className="mt-1 text-gray-600">
            {/* The donor's name is shared only after claiming (privacy rule). */}
            {donation.donor.name ? (
              <>
                From <span className="font-medium text-gray-900">{donation.donor.name}</span>
                {donation.donor.donorCategory && ` (${label(donation.donor.donorCategory)})`}
              </>
            ) : (
              `From a ${donation.donor.donorCategory ? label(donation.donor.donorCategory).toLowerCase() : 'local donor'}`
            )}
          </p>
        </div>
        <div className="sm:text-right">
          {donation.distanceKm != null && (
            <p className="text-lg font-semibold text-brand-dark">{donation.claimedByMe ? '' : '~'}{formatKm(donation.distanceKm)} away</p>
          )}
          <p className="text-sm text-gray-600">
            {[donation.address?.city, donation.address?.state].filter(Boolean).join(', ')}
          </p>
          {canReport && (
            <ReportButton
              targetType="DONATION"
              donationId={donation._id}
              label="Report this food"
              className="mt-2 px-3 py-1.5 text-xs"
            />
          )}
        </div>
      </div>

      {/* Claim / status panel */}
      <ClaimPanel
        donation={donation}
        canClaim={canClaim}
        canRelease={canRelease}
        isVerified={isVerified}
        busy={busy}
        onClaim={onClaim}
        releasing={releasing}
        setReleasing={setReleasing}
        reason={reason}
        setReason={setReason}
        onRelease={onRelease}
        onPickupConfirmed={onPickupConfirmed}
        onRefresh={reload}
        onDistributionUpdated={onDistributionUpdated}
      />

      {/* Ask for only part of the food (partial claims, added by Jay) */}
      {canClaim && donation.totalServings >= 2 && (
        <PartRequestPanel donation={donation} isVerified={isVerified} onDonationChanged={reload} />
      )}

      {/* Pickup details: only for the NGO that claimed it */}
      {isMine && (
        <Card title="Pickup details" className="mt-4">
          <dl className="space-y-2 text-sm">
            <Row term="Address" value={fullAddress || '—'} />
            <Row
              term="Phone"
              value={
                donation.contactPhone ? (
                  <a href={`tel:${donation.contactPhone}`} className="text-brand-dark underline">
                    {donation.contactPhone}
                  </a>
                ) : (
                  '—'
                )
              }
            />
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
            <Row term="Pickup window" value={formatWindow(donation.pickupWindow)} />
            {donation.claimedAt && <Row term="Claimed" value={formatDateTime(donation.claimedAt)} />}
          </dl>
        </Card>
      )}

      {/* Photos */}
      {donation.photos.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {donation.photos.map((p) => (
            <img key={p.url} src={p.url} alt="Donated food" className="aspect-square w-full rounded-lg object-cover" />
          ))}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card title="Items">
          <ul className="divide-y divide-gray-100">
            {donation.items.map((item, i) => (
              <li key={i} className="flex justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 break-words text-gray-900">{item.name}</span>
                <span className="shrink-0 text-gray-600">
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
                  <span
                    className={
                      left.urgency === 'urgent'
                        ? 'font-semibold text-red-700'
                        : left.urgency === 'soon'
                          ? 'font-medium text-amber-700'
                          : 'text-gray-500'
                    }
                  >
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
            <Alert tone="warning" className="mt-3">
              <span className="font-medium">Allergens:</span> {donation.allergenInfo}
            </Alert>
          )}
        </Card>

        <Card title="Notes from the donor">
          <p className="break-words text-sm text-gray-700">
            {donation.claimedByMe ? donation.notes || 'No notes.' : 'Shown after you claim this donation.'}
          </p>
        </Card>
      </div>
    </Shell>
  );
}

// The box that explains what the NGO can do next (claim / release / status).
function ClaimPanel({
  donation,
  canClaim,
  canRelease,
  isVerified,
  busy,
  onClaim,
  releasing,
  setReleasing,
  reason,
  setReason,
  onRelease,
  onPickupConfirmed,
  onRefresh,
  onDistributionUpdated,
}) {
  const S = DONATION_STATUS;

  if (canClaim) {
    return (
      <Card className="mt-4">
        <p className="text-sm text-gray-700">
          The donor&apos;s name, notes, exact pickup address and phone number are shared after you claim this donation.
        </p>
        {isVerified ? (
          <Button onClick={onClaim} loading={busy} className="mt-3 w-full sm:w-auto">
            Claim this donation
          </Button>
        ) : (
          <p className="mt-2 text-sm font-medium text-amber-700">
            Your NGO must be verified by an admin before you can claim food.
          </p>
        )}
      </Card>
    );
  }

  if (canRelease) {
    return (
      <section className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-4 shadow-sm sm:p-5">
        <p className="font-medium text-blue-900">You claimed this donation.</p>
        <p className="mt-1 text-sm text-blue-900">
          Go to the address below within the pickup window. At handover, enter the donor&apos;s 6-digit
          pickup code to confirm you collected the food.
        </p>
        <PickupOtpForm
          // A new code from the donor (after Refresh) resets the form.
          key={donation.pickupOtp?.generatedAt ?? 'none'}
          donationId={donation._id}
          otpStatus={donation.pickupOtp}
          onConfirmed={onPickupConfirmed}
          onRefresh={onRefresh}
        />
        {!releasing ? (
          <Button variant="secondary" onClick={() => setReleasing(true)} className="mt-3 w-full sm:w-auto">
            Can&apos;t make it? Release this claim
          </Button>
        ) : (
          <form onSubmit={onRelease} className="mt-3 space-y-3">
            <label className="block text-sm font-medium text-gray-700" htmlFor="release-reason">
              Reason (optional, helps the donor)
            </label>
            <textarea
              id="release-reason"
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Our vehicle is not available today"
              className="block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base shadow-sm sm:text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-light"
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="danger" loading={busy}>
                Release claim
              </Button>
              <Button variant="secondary" onClick={() => setReleasing(false)} disabled={busy}>
                Keep my claim
              </Button>
            </div>
          </form>
        )}
      </section>
    );
  }

  // Picked up / distributed by this NGO: record the distribution or show it.
  if (donation.claimedByMe && [S.PICKED_UP, S.DISTRIBUTED].includes(donation.status)) {
    return <DistributionPanel donation={donation} onUpdated={onDistributionUpdated} />;
  }

  const messages = {
    [S.PICKED_UP]: {
      tone: 'success',
      text: `You picked this up on ${formatDateTime(donation.pickedUpAt)}. Once the food is served, you'll record the distribution here (coming next).`,
    },
    [S.DISTRIBUTED]: { tone: 'success', text: `Distributed on ${formatDateTime(donation.distributedAt)}. Thank you!` },
    [S.CANCELLED]: {
      tone: 'error',
      text: `${donation.cancelledBy === 'FOODBRIDGE' ? 'Cancelled by FoodBridge' : 'The donor cancelled this donation'}${
        donation.cancelReason ? `: "${donation.cancelReason}"` : '.'
      }`,
    },
    [S.EXPIRED]: { tone: 'warning', text: 'This donation expired before pickup.' },
  };
  const msg = messages[donation.status];
  return msg ? <Alert tone={msg.tone} className="mt-4">{msg.text}</Alert> : null;
}

// ---- Layout helpers used only on this page ----

function Shell({ children, onBack }) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:py-8">
      <button type="button" onClick={onBack} className="mb-4 text-sm text-gray-600 hover:text-gray-900">
        ← Back
      </button>
      {children}
    </main>
  );
}

function Row({ term, value }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-3">
      <dt className="shrink-0 text-gray-500">{term}</dt>
      <dd className="break-words text-gray-900 sm:text-right">{value}</dd>
    </div>
  );
}
