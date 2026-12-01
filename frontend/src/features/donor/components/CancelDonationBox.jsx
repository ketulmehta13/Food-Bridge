import { useId, useState } from 'react';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { DONATION_STATUS } from '@/constants/index.js';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { cancelDonation } from '../api/donor.api.js';
import { CANCEL_REASON } from '../donor.constants.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { useToast } from './Toast.jsx';

/**
 * "Cancel donation" button + confirm dialog (shown while AVAILABLE or CLAIMED).
 * When CLAIMED a reason is required (the NGO sees it); the server enforces it either way.
 * onCancelled() is called after a successful cancel (and after a 409, to show the real state).
 */
export default function CancelDonationBox({ donationId, status, onCancelled }) {
  const reasonId = useId();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const claimed = status === DONATION_STATUS.CLAIMED;
  const trimmed = reason.trim();
  const reasonTooShort = trimmed.length > 0 && trimmed.length < CANCEL_REASON.MIN;
  const missingReason = claimed && trimmed.length < CANCEL_REASON.MIN;

  const close = () => {
    setOpen(false);
    setError('');
  };

  const confirm = async () => {
    setSaving(true);
    setError('');
    try {
      await cancelDonation(donationId, trimmed ? { reason: trimmed } : {});
      setOpen(false);
      setReason('');
      toast({ title: 'Donation cancelled', tone: 'success' });
      onCancelled();
    } catch (err) {
      setError(getFieldErrors(err).reason || getErrorMessage(err));
      if (err.response?.status === 409) onCancelled();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Cancel donation
      </Button>

      <ConfirmDialog
        open={open}
        title="Cancel this donation?"
        confirmLabel="Yes, cancel it"
        cancelLabel="Keep it"
        tone="danger"
        loading={saving}
        confirmDisabled={missingReason || reasonTooShort}
        onConfirm={confirm}
        onClose={close}
      >
        <p>
          {claimed
            ? 'An NGO has already claimed this food and may be on the way. They will be told, with your reason.'
            : 'NGOs will no longer see this food. This cannot be undone.'}
        </p>
        <label htmlFor={reasonId} className="mt-3 block text-sm font-medium text-gray-700">
          Reason {claimed ? <span className="text-red-500">*</span> : '(optional)'}
        </label>
        <textarea
          id={reasonId}
          rows={3}
          maxLength={CANCEL_REASON.MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={reasonTooShort}
          className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-base text-gray-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand-light sm:text-sm"
          placeholder="e.g. The event was cancelled"
        />
        <p className={`mt-1 text-xs ${reasonTooShort ? 'text-red-600' : 'text-gray-500'}`}>
          {CANCEL_REASON.MIN}–{CANCEL_REASON.MAX} characters{claimed ? ', required because an NGO claimed it' : ''}.
        </p>
        {error && (
          <Alert tone="error" className="mt-3">
            {error}
          </Alert>
        )}
      </ConfirmDialog>
    </>
  );
}
