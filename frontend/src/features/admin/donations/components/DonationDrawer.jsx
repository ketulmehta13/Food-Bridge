import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import FoodTypeBadge from '@/components/shared/FoodTypeBadge.jsx';
import MapView from '@/components/shared/MapView.jsx';
import { googleMapsUrl } from '@/components/shared/map/coords.js';
import useAsync from '@/hooks/useAsync.js';
import { formatDateTime, formatWindow, label } from '@/utils/format.js';
import ReportStatusBadge from '@/features/admin/reports/components/ReportStatusBadge.jsx';
import { getDonation } from '../donations.api.js';
import AdminCancelPanel from './AdminCancelPanel.jsx';

/**
 * Side panel with everything about one donation (opened by ?id=<donationId>).
 * Native <dialog>: focus stays inside, Esc closes, labelled by its title.
 */

const Section = ({ title, children }) => (
  <section className="border-t border-gray-100 pt-4">
    <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
    {children}
  </section>
);

const Row = ({ term, children }) => (
  <div className="grid grid-cols-3 gap-2 py-1 text-sm">
    <dt className="text-gray-500">{term}</dt>
    <dd className="col-span-2 break-words text-gray-900">{children || '—'}</dd>
  </div>
);

const Contact = ({ email, phone }) => (
  <>
    <Row term="Email">{email ? <a className="underline" href={`mailto:${email}`}>{email}</a> : null}</Row>
    <Row term="Phone">{phone ? <a className="underline" href={`tel:${phone}`}>{phone}</a> : null}</Row>
  </>
);

const AUDIT_TEXT = { DONATION_CANCELLED_BY_ADMIN: 'Removed by an admin' };

export default function DonationDrawer({ donationId, onClose, onChanged }) {
  const titleId = useId();
  const ref = useRef(null);
  const [notice, setNotice] = useState(null);
  const { data: d, error, loading, reload } = useAsync(() => getDonation(donationId), [donationId]);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.open && dialog.close();
  }, []);

  useEffect(() => setNotice(null), [donationId]);

  const changed = async (result) => {
    setNotice(result);
    await reload();
    onChanged();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-2xl border-l border-gray-200 bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/50"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">
        <h2 id={titleId} className="min-w-0 truncate text-lg font-semibold">
          {d ? d.summary : 'Donation'}
        </h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm font-medium text-gray-600 hover:bg-gray-100" aria-label="Close donation details">
          Close ✕
        </button>
      </div>

      <div className="space-y-4 px-4 py-4 sm:px-6">
        {loading && !d && <p className="text-sm text-gray-500" role="status">Loading donation…</p>}
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone={notice.tone ?? 'success'}>{notice.message}</Alert>}

        {d && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
              <StatusBadge status={d.status} />
              <FoodTypeBadge type={d.foodType} />
              <span>{label(d.category)}</span>
              <span aria-hidden>·</span>
              <span>Posted {formatDateTime(d.times.createdAt)}</span>
            </div>

            {d.cancellation && (
              <Alert tone="warning">
                {d.cancellation.byAdmin ? `Removed by ${d.cancellation.byAdmin.name} (admin)` : 'Cancelled by the donor'}
                {d.cancellation.reason && `: ${d.cancellation.reason}`}
              </Alert>
            )}

            <AdminCancelPanel donation={d} onChanged={changed} />

            <Section title="Food">
              <dl>
                <Row term="Items">{d.items.map((i) => `${i.name} (${i.quantity} ${label(i.unit).toLowerCase()})`).join(', ')}</Row>
                <Row term="Servings">{`${d.totalServings} servings, about ${d.estimatedWeightKg} kg`}</Row>
                <Row term="Prepared">{formatDateTime(d.preparedAt)}</Row>
                <Row term="Pickup window">{formatWindow(d.pickupWindow ?? {})}</Row>
                <Row term="Best before">{formatDateTime(d.bestBefore)}</Row>
                <Row term="Allergens">{d.allergenInfo}</Row>
                <Row term="Notes">{d.notes}</Row>
              </dl>
              {d.photos.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {d.photos.map((p, i) => (
                    <a key={p._id} href={p.url} target="_blank" rel="noreferrer" aria-label={`Open food photo ${i + 1} in a new tab`}>
                      <img src={p.url} alt={`Food photo ${i + 1}`} className="h-20 w-20 rounded-md border border-gray-200 object-cover" />
                    </a>
                  ))}
                </div>
              )}
            </Section>

            {d.location && (
              <Section title="Pickup point">
                <MapView
                  markers={[{ id: String(d._id), lat: d.location.lat, lng: d.location.lng, label: d.summary }]}
                  height={220}
                  label="Map of the pickup point"
                />
                <p className="mt-2 text-sm text-gray-700">
                  {[d.address?.line1, d.address?.city, d.address?.state, d.address?.pincode].filter(Boolean).join(', ')}{' '}
                  <a className="font-medium text-brand-dark underline" href={googleMapsUrl(d.location.lat, d.location.lng)} target="_blank" rel="noreferrer">
                    Open in Google Maps
                  </a>
                </p>
              </Section>
            )}

            <Section title="Donor">
              {d.donor ? (
                <dl>
                  <Row term="Name">{d.donor.businessName ? `${d.donor.businessName} (${d.donor.name})` : d.donor.name}</Row>
                  <Row term="Category">{label(d.donor.category)}</Row>
                  <Contact email={d.donor.email} phone={d.contactPhone ?? d.donor.phone} />
                  <Row term="Account">{d.donor.isActive ? 'Active' : 'Suspended'}</Row>
                </dl>
              ) : (
                <p className="text-sm text-gray-500">This account no longer exists.</p>
              )}
            </Section>

            {d.ngo && (
              <Section title="NGO that claimed it">
                <dl>
                  <Row term="Name">{d.ngo.orgName ? `${d.ngo.orgName} (${d.ngo.name})` : d.ngo.name}</Row>
                  <Contact email={d.ngo.email} phone={d.ngo.phone} />
                  <Row term="Account">{d.ngo.isActive ? 'Active' : 'Suspended'}</Row>
                  <Row term="No-show strikes">{String(d.ngo.strikes)}</Row>
                </dl>
              </Section>
            )}

            {d.distribution && (
              <Section title="Distribution">
                <dl>
                  <Row term="People fed">{d.distribution.beneficiariesCount != null ? String(d.distribution.beneficiariesCount) : null}</Row>
                  <Row term="Note">{d.distribution.note}</Row>
                  <Row term="When">{formatDateTime(d.times.distributedAt)}</Row>
                </dl>
                {d.distribution.photo && (
                  <a href={d.distribution.photo.url} target="_blank" rel="noreferrer" aria-label="Open the distribution photo in a new tab">
                    <img src={d.distribution.photo.url} alt="Photo of the food being distributed" className="mt-2 h-24 w-24 rounded-md border border-gray-200 object-cover" />
                  </a>
                )}
              </Section>
            )}

            <Section title="Claim history">
              {d.claimHistory.length === 0 ? (
                <p className="text-sm text-gray-500">No claims.</p>
              ) : (
                <ol className="space-y-1 text-sm">
                  {d.claimHistory.map((h, i) => (
                    <li key={i}>
                      <span className="text-gray-500">{formatDateTime(h.at)}</span> <b>{label(h.action)}</b>
                      {h.ngo && ` · ${h.ngo.name}`}
                      {h.reason && <span className="text-gray-600">: {h.reason}</span>}
                    </li>
                  ))}
                </ol>
              )}
            </Section>

            <Section title={`Reports about this donation (${d.reports.length})`}>
              {d.reports.length === 0 ? (
                <p className="text-sm text-gray-500">None.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.reports.map((r) => (
                    <li key={r._id} className="flex flex-wrap items-center gap-2">
                      <ReportStatusBadge status={r.status} />
                      <Link to={`/admin/reports?status=&id=${r._id}`} className="font-medium underline">
                        {label(r.reason)}
                      </Link>
                      <span className="text-gray-500">{formatDateTime(r.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Audit trail">
              {d.audit.length === 0 ? (
                <p className="text-sm text-gray-500">No admin actions yet.</p>
              ) : (
                <ol className="space-y-1 text-sm">
                  {d.audit.map((a, i) => (
                    <li key={i}>
                      <span className="text-gray-500">{formatDateTime(a.at)}</span> <b>{AUDIT_TEXT[a.action] ?? label(a.action)}</b> by {a.actor}
                      {a.meta?.reason && <span className="text-gray-600">: {a.meta.reason}</span>}
                    </li>
                  ))}
                </ol>
              )}
            </Section>
          </>
        )}
      </div>
    </dialog>
  );
}
