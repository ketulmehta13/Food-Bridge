import { useState } from 'react';
import { confirmPickup } from '@/features/ngo/api/ngo.api.js';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { getErrorMessage } from '@/utils/apiError.js';
import { DONATION_LIMITS } from '@/constants/index.js';

/**
 * "Enter the pickup code" box for a donation this NGO has claimed.
 * The donor generates a 6-digit code on their page and tells it at handover.
 *
 * Props:
 * - donationId
 * - otpStatus: { generated, attemptsLeft, locked } from the donation view
 * - onConfirmed({ donation, message }): called after a successful pickup
 * - onRefresh(): reload the donation (e.g. after the donor generated a new code)
 */
export default function PickupOtpForm({ donationId, otpStatus, onConfirmed, onRefresh }) {
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attemptsLeft, setAttemptsLeft] = useState(otpStatus?.attemptsLeft ?? null);
  const [locked, setLocked] = useState(Boolean(otpStatus?.locked));

  const onChange = (e) => {
    // Digits only, max 6 (also when pasting "123 456").
    setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
    setError('');
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setError('Enter the 6-digit code from the donor.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await confirmPickup(donationId, otp);
      onConfirmed(result);
    } catch (err) {
      const status = err.response?.status;
      const left = err.response?.data?.errors?.[0]?.attemptsLeft;
      if (typeof left === 'number') setAttemptsLeft(left);
      if (status === 423) setLocked(true);
      setError(
        status === 400 && typeof left === 'number'
          ? `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.`
          : getErrorMessage(err)
      );
      setOtp('');
    } finally {
      setBusy(false);
    }
  };

  if (locked) {
    return (
      <div className="mt-3 space-y-2">
        <Alert tone="error">
          Too many wrong codes. Ask the donor to generate a new pickup code, then refresh this page.
        </Alert>
        <Button variant="secondary" onClick={onRefresh}>
          Refresh
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 rounded-md border border-blue-200 bg-white p-3 sm:p-4" noValidate>
      <label htmlFor="pickup-otp" className="block text-sm font-medium text-gray-900">
        Pickup code from the donor
      </label>
      <p className="mt-0.5 text-xs text-gray-600">
        {otpStatus?.generated
          ? 'The donor has generated the code. Ask them for it when you collect the food.'
          : 'The donor generates this code on their page when you arrive.'}
      </p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id="pickup-otp"
          value={otp}
          onChange={onChange}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          placeholder="••••••"
          aria-invalid={Boolean(error)}
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-center font-mono text-xl tracking-[0.5em] shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-light sm:w-44"
        />
        <Button type="submit" loading={busy} disabled={otp.length !== 6}>
          Confirm pickup
        </Button>
      </div>
      {attemptsLeft != null && attemptsLeft < DONATION_LIMITS.MAX_OTP_ATTEMPTS && !error && (
        <p className="mt-2 text-xs text-amber-700">{attemptsLeft} attempts left for this code.</p>
      )}
      {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
    </form>
  );
}
