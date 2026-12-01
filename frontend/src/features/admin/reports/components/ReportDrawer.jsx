import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import useAsync from '@/hooks/useAsync.js';
import { formatDateTime, formatWindow, label } from '@/utils/format.js';
import { getReport } from '../reports.api.js';
import { AUDIT_TEXT, RESOLUTION_ACTION_TEXT, STATUS_TEXT, userTypeText } from '../reportConstants.js';
import ReportStatusBadge from './ReportStatusBadge.jsx';
import ReportActions from './ReportActions.jsx';

/**
 * Side panel with everything about one report, opened by ?id=<reportId> on the reports page.
 * Native <dialog>: focus stays inside, Esc closes, labelled by the title.
 * onClose(): remove ?id from the URL. onChanged(): the list should reload.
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

const Person = ({ person, extra }) =>
  person ? (
    <dl>
      <Row term="Name">{person.displayName && person.displayName !== person.name ? `${person.displayName} (${person.name})` : person.name}</Row>
      <Row term="Type">{userTypeText(person.userType)}</Row>
      <Row term="Email">{person.email ? <a className="underline" href={`mailto:${person.email}`}>{person.email}</a> : null}</Row>
      <Row term="Phone">{person.phone ? <a className="underline" href={`tel:${person.phone}`}>{person.phone}</a> : null}</Row>
      {extra}
    </dl>
  ) : (
    <p className="text-sm text-gray-500">This account no longer exists.</p>
  );

export default function ReportDrawer({ reportId, onClose, onChanged }) {
  const titleId = useId();
  const ref = useRef(null);
  const [zoom, setZoom] = useState(false);
  const [notice, setNotice] = useState(null);
  const { data: r, error, loading, reload } = useAsync(() => getReport(reportId), [reportId]);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.open && dialog.close();
  }, []);

  useEffect(() => {
    setNotice(null);
    setZoom(false);
  }, [reportId]);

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
          {r ? `${label(r.reason)} · ${r.targetType === 'USER' ? 'user report' : 'food report'}` : 'Report'}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md px-2 py-1 text-sm font-medium text-gray-600 hover:bg-gray-100"
          aria-label="Close report details"
        >
          Close ✕
        </button>
      </div>

      <div className="space-y-4 px-4 py-4 sm:px-6">
        {loading && !r && <p className="text-sm text-gray-500" role="status">Loading report…</p>}
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone={notice.tone ?? 'success'}>{notice.message}</Alert>}

        {r && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
              <ReportStatusBadge status={r.status} />
              <span>Reported {formatDateTime(r.createdAt)}</span>
            </div>

            <ReportActions report={r} onChanged={changed} />

            {r.resolution && (
              <Section title="Outcome">
                <dl>
                  <Row term="Decision">{STATUS_TEXT[r.status]}</Row>
                  <Row term="Action">{RESOLUTION_ACTION_TEXT[r.resolution.action] ?? r.resolution.action}</Row>
                  {r.resolution.alreadySuspended && <Row term="Note">The user was already suspended.</Row>}
                  <Row term="Admin note">{r.resolution.note}</Row>
                  <Row term="By">{r.resolution.by?.name}</Row>
                  <Row term="When">{formatDateTime(r.resolution.at)}</Row>
                </dl>
              </Section>
            )}

            <Section title="What was reported">
              <p className="whitespace-pre-line break-words text-sm text-gray-900">{r.description}</p>
              {r.evidenceUrl && (
                <button type="button" onClick={() => setZoom((z) => !z)} className="mt-3 block" aria-label={zoom ? 'Show the evidence photo smaller' : 'Enlarge the evidence photo'}>
                  <img
                    src={r.evidenceUrl}
                    alt="Evidence photo sent with the report"
                    className={`rounded-md border border-gray-200 object-contain ${zoom ? 'max-h-[80vh] w-full' : 'h-32 w-32 object-cover'}`}
                  />
                  <span className="mt-1 block text-xs text-gray-500">{zoom ? 'Click to make smaller' : 'Click to enlarge'}</span>
                </button>
              )}
            </Section>

            <Section title="Reported by">
              <Person person={r.reporter} />
            </Section>

            <Section title={r.targetType === 'USER' ? 'Reported user' : 'Donor of the reported food'}>
              <Person
                person={r.targetUser}
                extra={
                  r.targetUser && (
                    <>
                      <Row term="Account">{r.targetUser.isActive ? 'Active' : 'Suspended'}</Row>
                      <Row term="Verification">{label(r.targetUser.verificationStatus)}</Row>
                      <Row term="No-show strikes">{String(r.targetUser.strikes ?? 0)}</Row>
                    </>
                  )
                }
              />
            </Section>

            {r.donation && (
              <Section title="Donation">
                <Link to={`/admin/donations?id=${r.donation._id}`} className="mb-2 inline-block text-sm font-medium text-brand-dark underline">
                  Open donation
                </Link>
                <dl>
                  <Row term="Food">
                    {r.donation.items.map((i) => `${i.name} (${i.quantity} ${label(i.unit).toLowerCase()})`).join(', ')}
                  </Row>
                  <Row term="Servings">{`${r.donation.totalServings} servings, about ${r.donation.estimatedWeightKg} kg`}</Row>
                  <Row term="Status">{label(r.donation.status)}</Row>
                  <Row term="City">{r.donation.city}</Row>
                  <Row term="Posted">{formatDateTime(r.donation.times.createdAt)}</Row>
                  <Row term="Pickup window">{formatWindow(r.donation.times.pickupWindow ?? {})}</Row>
                  <Row term="Best before">{formatDateTime(r.donation.times.bestBefore)}</Row>
                  <Row term="Claimed by">{r.donation.claimedBy?.name}</Row>
                </dl>
                {r.donation.photos.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {r.donation.photos.map((p, i) => (
                      <a key={p._id} href={p.url} target="_blank" rel="noreferrer" aria-label={`Open food photo ${i + 1} in a new tab`}>
                        <img src={p.url} alt={`Food photo ${i + 1}`} className="h-20 w-20 rounded-md border border-gray-200 object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                <h4 className="mt-3 text-sm font-medium text-gray-900">Claim history</h4>
                {r.donation.claimHistory.length === 0 ? (
                  <p className="text-sm text-gray-500">No claims.</p>
                ) : (
                  <ol className="mt-1 space-y-1 text-sm">
                    {r.donation.claimHistory.map((h, i) => (
                      <li key={i}>
                        <span className="text-gray-500">{formatDateTime(h.at)}</span> <b>{label(h.action)}</b>
                        {h.ngo && ` by ${h.ngo.name}`}
                        {h.reason && <span className="text-gray-600">: {h.reason}</span>}
                      </li>
                    ))}
                  </ol>
                )}
              </Section>
            )}

            <Section title={`Other reports about this ${r.targetType === 'USER' ? 'user' : 'food'} (${r.otherReports.count})`}>
              {r.otherReports.count === 0 ? (
                <p className="text-sm text-gray-500">None.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {r.otherReports.latest.map((o) => (
                    <li key={o._id} className="flex flex-wrap items-center gap-2">
                      <ReportStatusBadge status={o.status} />
                      <span>{label(o.reason)}</span>
                      <span className="text-gray-500">by {o.reporterType === 'NGO' ? 'an NGO' : 'a donor'}, {formatDateTime(o.createdAt)}</span>
                    </li>
                  ))}
                  {r.otherReports.count > r.otherReports.latest.length && (
                    <li className="text-xs text-gray-500">…and {r.otherReports.count - r.otherReports.latest.length} more.</li>
                  )}
                </ul>
              )}
            </Section>

            <Section title="Audit trail">
              {r.audit.length === 0 ? (
                <p className="text-sm text-gray-500">No admin decisions yet.</p>
              ) : (
                <ol className="space-y-1 text-sm">
                  {r.audit.map((a, i) => (
                    <li key={i}>
                      <span className="text-gray-500">{formatDateTime(a.at)}</span> <b>{AUDIT_TEXT[a.action] ?? label(a.action)}</b>
                      {a.actor && ` by ${a.actor.name}`}
                      {a.meta?.action && <span className="text-gray-600"> ({RESOLUTION_ACTION_TEXT[a.meta.action] ?? a.meta.action})</span>}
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
