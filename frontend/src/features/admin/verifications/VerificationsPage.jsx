import { useState } from 'react';
import useAsync from '@/hooks/useAsync.js';
import Card from '@/components/ui/Card.jsx';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import { NGO_DOCUMENT_LABELS, VERIFICATION_STATUS as V } from '@/constants/index.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { formatDateTime } from '@/utils/format.js';
import { getVerifications, verifyNgo } from './verifications.api.js';

const TABS = [
  { status: V.PENDING, label: 'Pending' },
  { status: V.REJECTED, label: 'Rejected' },
  { status: V.VERIFIED, label: 'Verified' },
];
const MIN_REMARKS = 5;

// Admin: review NGOs. Tabs Pending / Rejected / Verified; approve, or reject with remarks. Owner: Ketul.
export default function VerificationsPage() {
  const [status, setStatus] = useState(V.PENDING);
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState({ tone: '', text: '' });
  const { data, error, loading, reload } = useAsync(
    () => getVerifications({ status, page, limit: 10 }),
    [status, page]
  );

  const changeTab = (next) => {
    setStatus(next);
    setPage(1);
    setNotice({ tone: '', text: '' });
  };

  const onDecided = (message) => {
    setNotice({ tone: 'success', text: message });
    reload();
  };

  const items = data?.items ?? [];

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">NGO verifications</h1>
      <p className="mt-1 text-sm text-gray-600">
        Check each NGO&apos;s documents, then approve it or reject it with a reason the NGO will see.
      </p>

      <div role="tablist" aria-label="Verification status" className="mt-6 flex gap-1 overflow-x-auto">
        {TABS.map((tab) => (
          <button
            key={tab.status}
            type="button"
            role="tab"
            aria-selected={status === tab.status}
            onClick={() => changeTab(tab.status)}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
              status === tab.status ? 'bg-brand-light text-brand-dark' : 'text-gray-600 hover:bg-gray-100'
            }`}
          >
            {tab.label}
            {status === tab.status && data?.pagination ? ` (${data.pagination.total})` : ''}
          </button>
        ))}
      </div>

      <Alert tone={notice.tone || 'info'} className="mt-4">
        {notice.text}
      </Alert>
      <Alert tone="error" className="mt-4">
        {error}
      </Alert>

      {loading && !data ? (
        <p className="mt-6 text-sm text-gray-600">Loading…</p>
      ) : items.length === 0 && !error ? (
        <div className="mt-6">
          <EmptyState title={status === V.PENDING ? 'No NGOs waiting for review' : 'Nothing here'}>
            {status === V.PENDING ? 'New NGO sign-ups will show up here.' : 'No NGOs with this status.'}
          </EmptyState>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {items.map((ngo) => (
            <NgoReviewCard key={ngo._id} ngo={ngo} onDecided={onDecided} />
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={data?.pagination?.totalPages} onChange={setPage} disabled={loading} />
    </main>
  );
}

/** One NGO: details, documents and the approve / reject actions. */
function NgoReviewCard({ ngo, onDecided }) {
  const [rejecting, setRejecting] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const profile = ngo.ngoProfile ?? {};
  const documents = profile.documents ?? [];
  const place = [ngo.address?.line1, ngo.address?.city, ngo.address?.state].filter(Boolean).join(', ');
  const canApprove = ngo.verificationStatus !== V.VERIFIED;
  const remarksOk = remarks.trim().length >= MIN_REMARKS;

  const decide = async (decision) => {
    setBusy(decision);
    setError('');
    try {
      const res = await verifyNgo(ngo._id, { decision, remarks: decision === 'REJECT' ? remarks.trim() : undefined });
      onDecided(`${profile.orgName || ngo.name}: ${res.message}`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <Card title={profile.orgName || ngo.name} subtitle={`Signed up ${formatDateTime(ngo.createdAt)}`}>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <Detail label="Contact">{profile.contactPerson || ngo.name}</Detail>
        <Detail label="Email">{ngo.email}</Detail>
        <Detail label="Phone">{ngo.phone}</Detail>
        <Detail label="Registration no.">{profile.registrationNumber}</Detail>
        <Detail label="Address">{place}</Detail>
        <Detail label="Service radius">{profile.serviceRadiusKm ? `${profile.serviceRadiusKm} km` : ''}</Detail>
        {ngo.verifiedAt && <Detail label="Verified on">{formatDateTime(ngo.verifiedAt)}</Detail>}
      </dl>

      {ngo.rejectionReason && (
        <Alert tone="warning" className="mt-3">
          Rejected: {ngo.rejectionReason}
        </Alert>
      )}

      <h3 className="mt-4 text-sm font-semibold text-gray-900">Documents ({documents.length})</h3>
      {documents.length === 0 ? (
        <p className="mt-1 text-sm text-gray-600">No documents uploaded yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100 rounded-md border border-gray-200">
          {documents.map((doc) => (
            <li key={doc._id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-gray-900">{NGO_DOCUMENT_LABELS[doc.docType] ?? doc.name}</span>
                <span className="ml-2 text-gray-500">
                  {doc.fileType?.toUpperCase()} · {formatDateTime(doc.uploadedAt)}
                </span>
              </span>
              <a
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-brand-dark hover:underline"
              >
                View
              </a>
            </li>
          ))}
        </ul>
      )}

      <Alert tone="error" className="mt-3">
        {error}
      </Alert>

      {rejecting ? (
        <div className="mt-4">
          <label htmlFor={`remarks-${ngo._id}`} className="block text-sm font-medium text-gray-700">
            Reason (the NGO will see this)
          </label>
          <textarea
            id={`remarks-${ngo._id}`}
            rows={3}
            maxLength={500}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 sm:text-sm"
            placeholder="e.g. The registration certificate is unreadable, please upload a clearer copy."
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="danger" loading={busy === 'REJECT'} disabled={!remarksOk || !!busy} onClick={() => decide('REJECT')}>
              {ngo.verificationStatus === V.VERIFIED ? 'Revoke verification' : 'Reject'}
            </Button>
            <Button variant="secondary" disabled={!!busy} onClick={() => setRejecting(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {canApprove && (
            <Button loading={busy === 'APPROVE'} disabled={!!busy} onClick={() => decide('APPROVE')}>
              Approve
            </Button>
          )}
          {ngo.verificationStatus !== V.REJECTED && (
            <Button variant="secondary" disabled={!!busy} onClick={() => setRejecting(true)}>
              {ngo.verificationStatus === V.VERIFIED ? 'Revoke…' : 'Reject…'}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function Detail({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-gray-500">{label}</dt>
      <dd className="truncate text-gray-900">{children || '—'}</dd>
    </div>
  );
}
