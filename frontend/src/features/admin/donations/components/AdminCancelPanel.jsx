import { useId, useState } from 'react';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { DONATION_STATUS as S } from '@/constants/index.js';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { cancelDonation } from '../donations.api.js';

const REASON = { MIN: 10, MAX: 500 };

/**
 * "Cancel donation" for admins (only AVAILABLE / CLAIMED). Two steps: write the reason, then
 * confirm. The donor (and the claiming NGO) are told the reason; the admin is not named.
 * onChanged({ message, tone }): reload after a change, or after a 409 (it changed meanwhile).
 */
export default function AdminCancelPanel({ donation, onChanged }) {
  const ids = { reason: useId(), counter: useId() };
  const [step, setStep] = useState(null); // null | 'reason' | 'confirm'
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [saving, setSaving] = useState(false);

  if (donation.status !== S.AVAILABLE && donation.status !== S.CLAIMED) return null;

  const trimmed = reason.trim();
  const claimed = donation.status === S.CLAIMED;

  const next = (e) => {
    e.preventDefault();
    if (trimmed.length < REASON.MIN) {
      setFieldError(`Write at least ${REASON.MIN} characters.`);
      return;
    }
    setStep('confirm');
  };

  const confirm = async () => {
    setSaving(true);
    setError('');
    try {
      await cancelDonation(donation._id, trimmed);
      setStep(null);
      setReason('');
      onChanged({ message: 'Donation removed. The donor' + (claimed ? ' and the NGO were' : ' was') + ' told.' });
    } catch (err) {
      if (err.response?.status === 409) {
        setStep(null);
        onChanged({ message: 'This donation changed in the meantime, so it was refreshed.', tone: 'warning' });
        return;
      }
      setFieldError(getFieldErrors(err).reason ?? '');
      setError(getErrorMessage(err));
      setStep('reason');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="Moderation" className="rounded-lg border border-red-200 bg-red-50 p-4">
      <h3 className="font-semibold text-gray-900">Moderation</h3>
      {error && (
        <Alert tone="error" className="mt-2">
          {error}
        </Alert>
      )}

      {step === null && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-gray-700">
            Remove this donation if it is unsafe, fake or breaks the rules{claimed ? '. The NGO that claimed it will be told.' : '.'}
          </p>
          <Button variant="danger" onClick={() => setStep('reason')}>
            Cancel donation
          </Button>
        </div>
      )}

      {step === 'reason' && (
        <form onSubmit={next} noValidate className="mt-2 space-y-2">
          <label htmlFor={ids.reason} className="block text-sm font-medium text-gray-700">
            Reason (the donor{claimed ? ' and the NGO' : ''} will see it) <span className="text-red-500">*</span>
          </label>
          <textarea
            id={ids.reason}
            rows={3}
            maxLength={REASON.MAX}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setFieldError('');
            }}
            aria-invalid={Boolean(fieldError)}
            aria-describedby={ids.counter}
            className={`block w-full rounded-md border bg-white px-3 py-2 text-base text-gray-900 outline-none focus:ring-2 sm:text-sm ${
              fieldError ? 'border-red-400 focus:ring-red-200' : 'border-gray-300 focus:border-brand focus:ring-brand-light'
            }`}
            placeholder="e.g. Photos show the food is spoiled."
          />
          <div className="flex justify-between gap-2 text-xs">
            <span className="text-red-600">{fieldError}</span>
            <span id={ids.counter} className="shrink-0 text-gray-500">
              {trimmed.length}/{REASON.MAX} (min {REASON.MIN})
            </span>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setStep(null)}>
              Back
            </Button>
            <Button type="submit" variant="danger">
              Continue
            </Button>
          </div>
        </form>
      )}

      {step === 'confirm' && (
        <div className="mt-2 space-y-2" role="alertdialog" aria-label="Confirm removing this donation">
          <Alert tone="warning">
            <b>Remove “{donation.summary}”?</b> It disappears from every NGO feed and cannot be undone.
            {claimed && ' The NGO that claimed it no longer needs to collect it.'}
          </Alert>
          <p className="text-sm text-gray-700">Reason: {trimmed}</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setStep('reason')} disabled={saving}>
              Back
            </Button>
            <Button variant="danger" onClick={confirm} loading={saving} autoFocus>
              Yes, remove it
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
