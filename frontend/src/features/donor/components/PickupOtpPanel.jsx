import { useState } from 'react';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { DONATION_LIMITS } from '@/constants/index.js';
import { formatDateTime } from '@/utils/format.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { generatePickupOtp } from '../api/donor.api.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { useToast } from './Toast.jsx';

/**
 * Pickup OTP for a CLAIMED donation (rendered only while CLAIMED).
 * The plain OTP lives ONLY in this component's state: never in storage, the URL or a log,
 * so it disappears when the donor leaves or reloads the page.
 * status = pickupOtp from the detail API: { generated, generatedAt, attemptsLeft, locked }.
 */
export default function PickupOtpPanel({ donationId, status, onChanged }) {
  const toast = useToast();
  const [otp, setOtp] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null); // { message, cooldown }
  const [confirming, setConfirming] = useState(false);

  const alreadyGenerated = Boolean(otp) || Boolean(status?.generated);
  const locked = Boolean(status?.locked);
  const attemptsLeft = status?.attemptsLeft ?? DONATION_LIMITS.MAX_OTP_ATTEMPTS;

  const generate = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await generatePickupOtp(donationId);
      setOtp(result.otp);
      setConfirming(false);
      onChanged();
    } catch (err) {
      setConfirming(false);
      const code = err.response?.status;
      setError({ message: getErrorMessage(err), cooldown: code === 429 });
      if (code === 409 || code === 404) onChanged(); // no longer claimed: show the real state
    } finally {
      setSaving(false);
    }
  };

  const onGenerateClick = () => (alreadyGenerated ? setConfirming(true) : generate());

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(otp);
      toast({ title: 'Code copied', tone: 'success' });
    } catch {
      toast({ title: 'Could not copy. Read the digits out instead.', tone: 'warning' });
    }
  };

  return (
    <section id="otp" className="scroll-mt-24 rounded-lg border-2 border-brand bg-brand-light p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-brand-dark">Pickup code (OTP)</h2>
      <p className="mt-1 text-sm text-gray-700">
        Give this code to the NGO volunteer <b>only when they are in front of you</b> with the food. They enter it to confirm the pickup.
      </p>

      <div aria-live="polite" aria-atomic="true">
        {otp ? (
          <div className="mt-4">
            <p className="sr-only">Pickup code: {otp.split('').join(' ')}</p>
            <div className="flex justify-center gap-1.5 sm:justify-start sm:gap-2" aria-hidden>
              {otp.split('').map((digit, i) => (
                <span
                  key={i}
                  className="flex h-14 w-11 items-center justify-center rounded-md border border-gray-300 bg-white font-mono text-3xl font-bold text-gray-900 sm:h-16 sm:w-12 sm:text-4xl"
                >
                  {digit}
                </span>
              ))}
            </div>
            <p className="mt-2 text-center text-xs text-gray-600 sm:text-left">
              Shown only now. It disappears when you leave this page.
            </p>
          </div>
        ) : (
          status?.generated && (
            <p className="mt-3 text-sm text-gray-700">
              A code was created {formatDateTime(status.generatedAt)}. For safety it is not shown again. Create a new one if it was lost.
            </p>
          )
        )}
      </div>

      {status?.generated && !locked && (
        <p className="mt-3 text-sm text-gray-700">
          Wrong tries left for the NGO: <b>{attemptsLeft}</b> of {DONATION_LIMITS.MAX_OTP_ATTEMPTS}
        </p>
      )}
      {locked && (
        <Alert tone="error" className="mt-3">
          Locked: the code was entered wrongly {DONATION_LIMITS.MAX_OTP_ATTEMPTS} times. Create a new code and share it in person.
        </Alert>
      )}
      {error && (
        <Alert tone={error.cooldown ? 'warning' : 'error'} className="mt-3">
          {error.cooldown ? `Please wait a little before creating another code. ${error.message}` : error.message}
        </Alert>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={onGenerateClick} loading={saving && !confirming}>
          {alreadyGenerated ? 'Create a new code' : 'Show pickup code'}
        </Button>
        {otp && (
          <Button variant="secondary" onClick={copy}>
            Copy code
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title="Create a new pickup code?"
        confirmLabel="Create new code"
        loading={saving}
        onConfirm={generate}
        onClose={() => setConfirming(false)}
      >
        The current code will stop working immediately and the NGO gets {DONATION_LIMITS.MAX_OTP_ATTEMPTS} fresh tries.
      </ConfirmDialog>
    </section>
  );
}
