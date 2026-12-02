import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '@/components/ui/Button.jsx';
import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import useAsync from '@/hooks/useAsync.js';
import { CLAIM_REQUEST_STATUS as R, SOCKET_EVENTS } from '@/constants/index.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { label, formatDateTime } from '@/utils/format.js';
import { requestPart, withdrawPartRequest, getMyPartRequests } from '@/features/ngo/api/ngo.api.js';

// "Need only some of it?" (added by Jay). The NGO asks the donor for part of an AVAILABLE
// donation, e.g. 2 of 10 pizzas. When the donor approves, that part becomes a donation claimed
// by this NGO and the page moves there. Shows this NGO's latest request for the donation.

const ANSWER = {
  [R.REJECTED]: 'The donor did not accept your last request.',
  [R.EXPIRED]: 'Your last request expired before the donor answered.',
  [R.WITHDRAWN]: 'You withdrew your last request.',
};

const itemsText = (items) => items.map((i) => `${i.quantity} ${label(i.unit).toLowerCase()} ${i.name}`).join(', ');
const twoDecimals = (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

export default function PartRequestPanel({ donation, isVerified, onDonationChanged }) {
  const navigate = useNavigate();
  const { data, reload } = useAsync(() => getMyPartRequests({ donationId: donation._id, limit: 1 }), [donation._id]);
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState({}); // item index -> string
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState({ tone: '', text: '' });

  const latest = data?.items?.[0];
  const pending = latest?.status === R.PENDING;

  useSocketEvent(SOCKET_EVENTS.CLAIM_REQUEST_UPDATED, (p) => {
    if (p?.donationId !== donation._id) return;
    if (p.status === R.APPROVED && p.resultDonation) {
      navigate(`/ngo/donations/${p.resultDonation}`);
      return;
    }
    reload();
    onDonationChanged?.(); // quantities may have changed after another NGO's approval
  });

  const chosen = donation.items
    .map((item, index) => ({ index, quantity: Number(qty[index] || 0), max: item.quantity }))
    .filter((i) => i.quantity > 0);
  const invalid = chosen.some((i) => i.quantity > i.max || !twoDecimals(i.quantity));
  const takesAll = chosen.length === donation.items.length && chosen.every((i) => i.quantity === i.max);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNotice({ tone: '', text: '' });
    try {
      const { request, message } = await requestPart(
        donation._id,
        chosen.map(({ index, quantity }) => ({ index, quantity }))
      );
      if (request.status === R.APPROVED && request.resultDonation) {
        navigate(`/ngo/donations/${request.resultDonation}`);
        return;
      }
      setOpen(false);
      setQty({});
      setNotice({ tone: 'success', text: message });
      reload();
    } catch (err) {
      setNotice({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    setNotice({ tone: '', text: '' });
    try {
      await withdrawPartRequest(latest._id);
      setNotice({ tone: 'success', text: 'Request withdrawn.' });
    } catch (err) {
      setNotice({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(false);
      reload();
    }
  };

  return (
    <Card
      title="Need only some of it?"
      subtitle="Ask the donor for part of this food. It is yours once they approve."
      className="mt-4"
    >
      {notice.text && (
        <Alert tone={notice.tone} className="mb-3">
          {notice.text}
        </Alert>
      )}

      {pending ? (
        <div className="space-y-2 text-sm">
          <p className="text-gray-900">
            You asked for <b>{itemsText(latest.items)}</b>. Waiting for the donor (until{' '}
            {formatDateTime(latest.expiresAt)}).
          </p>
          <Button variant="secondary" onClick={withdraw} loading={busy}>
            Withdraw request
          </Button>
        </div>
      ) : !open ? (
        <div className="space-y-2 text-sm">
          {latest && ANSWER[latest.status] && (
            <p className="text-gray-600">
              {ANSWER[latest.status]}
              {latest.reason && ` Reason: ${latest.reason}`}
            </p>
          )}
          <Button variant="secondary" onClick={() => setOpen(true)} disabled={!isVerified}>
            Request part of this food
          </Button>
          {!isVerified && <p className="text-gray-500">Your organisation must be verified first.</p>}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <ul className="divide-y divide-gray-100">
            {donation.items.map((item, index) => (
              <li key={index} className="flex items-center justify-between gap-3 py-2 text-sm">
                <label htmlFor={`part-${index}`} className="min-w-0 break-words text-gray-900">
                  {item.name}{' '}
                  <span className="text-gray-500">
                    (up to {item.quantity} {label(item.unit).toLowerCase()})
                  </span>
                </label>
                <input
                  id={`part-${index}`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={item.quantity}
                  step="any"
                  value={qty[index] ?? ''}
                  placeholder="0"
                  onChange={(e) => setQty((q) => ({ ...q, [index]: e.target.value }))}
                  className="w-24 rounded-md border border-gray-300 px-2 py-1 text-right"
                />
              </li>
            ))}
          </ul>
          {invalid && (
            <p className="text-sm text-red-700">Each amount must be at most what is available (2 decimals max).</p>
          )}
          {takesAll && <p className="text-sm text-amber-800">That is everything. Use the Claim button instead.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} disabled={chosen.length === 0 || invalid || takesAll}>
              Send request
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
