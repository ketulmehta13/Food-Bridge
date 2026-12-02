import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import useAsync from '@/hooks/useAsync.js';
import { CLAIM_REQUEST_STATUS as R, SOCKET_EVENTS as E } from '@/constants/index.js';
import { formatDateTime, label } from '@/utils/format.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { listDonationRequests, approvePartRequest, rejectPartRequest } from '../api/donor.api.js';
import useCountdown, { formatDuration } from '../hooks/useCountdown.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { useToast } from './Toast.jsx';

// NGOs asking for PART of this donation (e.g. 2 of 10 pizzas). The donor approves or rejects.
// Approving gives that part to the NGO as a new donation; this one keeps the rest.
// Reloads live when a request arrives, is withdrawn, expires or is answered.

const STATUS_TEXT = {
  [R.PENDING]: 'Waiting for you',
  [R.APPROVED]: 'Approved',
  [R.REJECTED]: 'Not accepted',
  [R.EXPIRED]: 'Expired',
  [R.WITHDRAWN]: 'Withdrawn by the NGO',
};

const itemsText = (items) => items.map((i) => `${i.quantity} ${label(i.unit).toLowerCase()} ${i.name}`).join(', ');

function TimeLeft({ until }) {
  const { msLeft, past } = useCountdown(until, { tickMs: 15000 });
  if (past) return <span className="text-red-700">time is up</span>;
  return <span>{formatDuration(msLeft)} left to answer</span>;
}

export default function PartRequestsCard({ donationId, available, onChanged }) {
  const reasonId = useId();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => listDonationRequests(donationId), [donationId]);
  const [dialog, setDialog] = useState(null); // { kind: 'approve' | 'reject', request }
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');

  const mine = (p) => p?.donationId === donationId;
  useSocketEvent(E.CLAIM_REQUEST_NEW, (p) => mine(p) && reload());
  useSocketEvent(E.CLAIM_REQUEST_UPDATED, (p) => mine(p) && reload());

  const items = data?.items ?? [];
  // Nothing to show on a donation that can no longer receive requests and never had any.
  if (!available && items.length === 0) return null;

  const close = () => {
    if (saving) return;
    setDialog(null);
    setReason('');
    setActionError('');
  };

  const confirm = async () => {
    setSaving(true);
    setActionError('');
    try {
      if (dialog.kind === 'approve') {
        await approvePartRequest(dialog.request._id);
        toast({ title: 'Approved. The NGO can now collect its part.', tone: 'success' });
      } else {
        await rejectPartRequest(dialog.request._id, reason.trim() ? { reason: reason.trim() } : {});
        toast({ title: 'Request rejected', tone: 'success' });
      }
      setDialog(null);
      setReason('');
      reload();
      onChanged?.();
    } catch (err) {
      setActionError(getErrorMessage(err));
      if (err.response?.status === 409) {
        reload();
        onChanged?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const pending = items.filter((r) => r.status === R.PENDING);

  return (
    <Card
      title="Requests for part of this food"
      subtitle={available ? 'An NGO can ask for only some of the items. Approve to give them that part.' : undefined}
    >
      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data && <div className="h-16 animate-pulse rounded-md bg-gray-100" aria-hidden />}
      {data && items.length === 0 && <p className="text-sm text-gray-600">No requests yet.</p>}

      {items.length > 0 && (
        <ul className="divide-y divide-gray-100">
          {items.map((r) => (
            <li key={r._id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 text-sm">
                <p className="font-medium text-gray-900">
                  {r.ngo.name} asks for {itemsText(r.items)}
                </p>
                <p className="mt-0.5 text-gray-600">
                  {STATUS_TEXT[r.status] ?? r.status}
                  {r.autoApproved && ' (automatically)'}
                  {r.status === R.PENDING ? (
                    <>
                      {' · '}
                      <TimeLeft until={r.expiresAt} />
                    </>
                  ) : (
                    r.decidedAt && ` · ${formatDateTime(r.decidedAt)}`
                  )}
                </p>
                {r.reason && r.status !== R.PENDING && <p className="text-gray-500">Reason: {r.reason}</p>}
                {r.status === R.APPROVED && r.resultDonation && r.resultDonation !== donationId && (
                  <Link to={`/donor/donations/${r.resultDonation}`} className="font-medium text-brand-dark underline">
                    Open the NGO&apos;s part
                  </Link>
                )}
              </div>
              {r.status === R.PENDING && available && (
                <div className="flex shrink-0 gap-2">
                  <Button variant="secondary" onClick={() => setDialog({ kind: 'reject', request: r })}>
                    Reject
                  </Button>
                  <Button onClick={() => setDialog({ kind: 'approve', request: r })}>Approve</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {pending.length > 1 && (
        <p className="mt-2 text-xs text-gray-500">
          Requests that no longer fit after you approve one are closed automatically.
        </p>
      )}

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog?.kind === 'approve' ? 'Give this part to the NGO?' : 'Reject this request?'}
        confirmLabel={dialog?.kind === 'approve' ? 'Approve' : 'Reject'}
        cancelLabel="Go back"
        tone={dialog?.kind === 'approve' ? 'primary' : 'danger'}
        loading={saving}
        onConfirm={confirm}
        onClose={close}
      >
        {dialog && (
          <>
            <p>
              <b>{dialog.request.ngo.name}</b> gets {itemsText(dialog.request.items)}.
              {dialog.kind === 'approve'
                ? ' That part becomes its own donation, claimed by them (you will give them a pickup code). This donation keeps the rest.'
                : ' They will be told.'}
            </p>
            {dialog.kind === 'reject' && (
              <>
                <label htmlFor={reasonId} className="mt-3 block text-sm font-medium text-gray-700">
                  Reason (optional, shown to the NGO)
                </label>
                <textarea
                  id={reasonId}
                  rows={2}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 p-2 text-sm"
                />
              </>
            )}
            {actionError && (
              <div className="mt-3">
                <Alert tone="error">{actionError}</Alert>
              </div>
            )}
          </>
        )}
      </ConfirmDialog>
    </Card>
  );
}
