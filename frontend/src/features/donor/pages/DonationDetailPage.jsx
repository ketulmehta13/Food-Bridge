import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getMyDonation, describeError } from '../api/donor.api.js';
import ApiResult from '../components/ApiResult.jsx';
import DevTokenNotice from '../components/DevTokenNotice.jsx';
import CancelDonationBox from '../components/CancelDonationBox.jsx';
import PhotoManager from '../components/PhotoManager.jsx';
import PickupOtpPanel from '../components/PickupOtpPanel.jsx';
import useDonorSocket from '../hooks/useDonorSocket.js';
import RawRequestPanel from '../components/RawRequestPanel.jsx';
import StatusBadge from '../../../components/shared/StatusBadge.jsx';
import ExpiryCountdown from '../components/ExpiryCountdown.jsx';
import { DONATION_STATUS, SOCKET_EVENTS } from '../../../constants/index.js';
import { SAFETY_CHECKS } from '../donor.constants.js';
import { formatDateTime } from '../utils/datetime.js';

// Test page: one of my donations (/donor/donations/:id).

const Row = ({ label, children }) => (
  <div className="grid grid-cols-3 gap-2 border-t border-gray-100 py-1.5 text-sm">
    <dt className="text-gray-500">{label}</dt>
    <dd className="col-span-2">{children ?? '—'}</dd>
  </div>
);

export default function DonationDetailPage() {
  const { id } = useParams();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(undefined);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Refresh this page when the NGO claims or picks up THIS donation.
  useDonorSocket({
    onEvent: (event, payload) => {
      const relevant = [
        SOCKET_EVENTS.DONATION_CLAIMED,
        SOCKET_EVENTS.DONATION_PICKED_UP,
        SOCKET_EVENTS.DONATION_EXPIRED,
      ];
      if (relevant.includes(event) && payload?.id === id) setReloadKey((k) => k + 1);
    },
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getMyDonation(id)
      .then((res) => active && setData(res.data))
      .catch((err) => active && (setError(describeError(err)), setData(undefined)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id, reloadKey]);

  const d = data?.data?.donation;
  const history = data?.data?.history ?? [];
  const pickupOtp = data?.data?.pickupOtp ?? null;
  const canEdit = d?.status === DONATION_STATUS.AVAILABLE;
  const canCancel = canEdit || d?.status === DONATION_STATUS.CLAIMED;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Link to="/donor/donations" className="text-sm text-blue-700 hover:underline">← My donations</Link>
      <DevTokenNotice />

      {d && (
        <>
          <div className="mt-2 flex items-center gap-3">
            <h1 className="text-2xl font-bold">Donation</h1>
            <StatusBadge status={d.status} />
            {d.status === DONATION_STATUS.AVAILABLE && <ExpiryCountdown bestBefore={d.bestBefore} />}
            {canEdit && (
              <Link to={`/donor/donations/${d._id}/edit`} className="ml-auto rounded bg-blue-700 px-3 py-1.5 text-sm text-white">
                Edit
              </Link>
            )}
          </div>
          <p className="font-mono text-xs text-gray-500">{d._id}</p>

          {d.claimedBy && (
            <section className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm">
              <h2 className="font-semibold text-blue-900">Claimed by</h2>
              <p>{d.claimedBy.orgName ?? '—'} ({d.claimedBy.name})</p>
              <p>Phone: {d.claimedBy.phone ?? '—'}</p>
              {d.claimedAt && <p>Claimed at: {formatDateTime(d.claimedAt)}</p>}
            </section>
          )}

          <dl className="mt-4 rounded-lg border border-gray-200 bg-white p-4">
            <Row label="Items">
              <ul>
                {d.items.map((i, idx) => <li key={idx}>{i.name}: {i.quantity} {i.unit}</li>)}
              </ul>
            </Row>
            <Row label="Servings / weight">{d.totalServings} servings, {d.estimatedWeightKg} kg</Row>
            <Row label="Type / category">{d.foodType} / {d.category}</Row>
            <Row label="Prepared at">{formatDateTime(d.preparedAt)}</Row>
            <Row label="Pickup window">
              {formatDateTime(d.pickupWindow?.start)} → {formatDateTime(d.pickupWindow?.end)}
            </Row>
            <Row label="Best before">{formatDateTime(d.bestBefore)}</Row>
            <Row label="Address">
              {[d.address?.line1, d.address?.city, d.address?.state, d.address?.pincode].filter(Boolean).join(', ')}
            </Row>
            <Row label="Location (lat, lng)">
              {d.location?.coordinates ? `${d.location.coordinates[1]}, ${d.location.coordinates[0]}` : null}
            </Row>
            <Row label="Contact phone">{d.contactPhone}</Row>
            <Row label="Safety checklist">
              {SAFETY_CHECKS.map(([key, label]) => (
                <div key={key}>{d.safetyChecklist?.[key] ? '✔' : '✖'} {label}</div>
              ))}
            </Row>
            <Row label="Allergen info">{d.allergenInfo}</Row>
            <Row label="Notes">{d.notes}</Row>
            {d.cancelReason && <Row label="Cancel reason">{d.cancelReason}</Row>}
            {d.cancelledAt && <Row label="Cancelled at">{formatDateTime(d.cancelledAt)}</Row>}
            {d.expiredAt && <Row label="Expired at">{formatDateTime(d.expiredAt)}</Row>}
            <Row label="Posted">{formatDateTime(d.createdAt)}</Row>
          </dl>

          {d.status === DONATION_STATUS.CLAIMED && (
            <PickupOtpPanel
              donationId={d._id}
              status={pickupOtp}
              onGenerated={() => setReloadKey((k) => k + 1)}
            />
          )}

          <PhotoManager
            donationId={d._id}
            photos={d.photos}
            editable={canEdit && new Date(d.bestBefore) > new Date()}
            onChange={() => setReloadKey((k) => k + 1)}
          />

          {canCancel && (
            <CancelDonationBox
              donationId={d._id}
              status={d.status}
              onCancelled={() => setReloadKey((k) => k + 1)}
            />
          )}

          <section className="mt-4 rounded-lg border border-gray-200 bg-white p-4 text-sm">
            <h2 className="font-semibold">History</h2>
            {history.length === 0 ? (
              <p className="text-gray-500">No claim activity yet.</p>
            ) : (
              <ol className="mt-2 space-y-1">
                {history.map((h, i) => (
                  <li key={i}>
                    <span className="text-gray-500">{formatDateTime(h.at)}</span>{' '}
                    <b>{h.action.replace(/_/g, ' ')}</b>
                    {h.reason && <span>: {h.reason}</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}

      <ApiResult loading={loading} error={error} data={data} />

      <RawRequestPanel
        presets={[
          { label: 'GET detail', method: 'GET', path: `/donor/donations/${id}` },
          { label: 'PATCH edit', method: 'PATCH', path: `/donor/donations/${id}`, body: { totalServings: 10 } },
          { label: 'PATCH cancel', method: 'PATCH', path: `/donor/donations/${id}/cancel`, body: { reason: 'Event cancelled' } },
          { label: 'PATCH cancel (no reason)', method: 'PATCH', path: `/donor/donations/${id}/cancel`, body: {} },
          { label: 'POST generate OTP', method: 'POST', path: `/donor/donations/${id}/otp`, body: {} },
          { label: 'POST OTP with a body (attack)', method: 'POST', path: `/donor/donations/${id}/otp`, body: { otp: '123456' } },
          {
            label: 'DELETE first photo',
            method: 'DELETE',
            path: `/donor/donations/${id}/photos/${d?.photos?.[0]?._id ?? '<photoId>'}`,
          },
          {
            label: 'POST photo as JSON URL (attack)',
            method: 'POST',
            path: `/donor/donations/${id}/photos`,
            body: { photos: [{ url: 'https://evil.example/x.jpg' }] },
          },
        ]}
      />
    </main>
  );
}
