import { useState } from 'react';
import { generatePickupOtp, describeError } from '../api/donor.api.js';
import { formatDateTime } from '../utils/datetime.js';

/**
 * Pickup OTP for a CLAIMED donation (rendered only while CLAIMED).
 * The plain OTP lives ONLY in this component's state: never in storage or the URL,
 * so it disappears when the donor leaves or reloads the page.
 * status = data.pickupOtp from the detail API: { generated, generatedAt, attemptsLeft, locked }.
 */
export default function PickupOtpPanel({ donationId, status, onGenerated }) {
  const [otp, setOtp] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  const alreadyGenerated = Boolean(otp) || status?.generated;

  const generate = async () => {
    if (alreadyGenerated && !window.confirm('Generate a new OTP? The current one will stop working.')) return;
    setLoading(true);
    setError(null);
    setCopied(false);
    try {
      const res = await generatePickupOtp(donationId);
      setOtp(res.data.data.otp);
      onGenerated();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(otp);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm">
      <h2 className="font-semibold text-emerald-900">Pickup OTP</h2>

      {otp ? (
        <div className="mt-2">
          <p className="font-mono text-4xl font-bold tracking-[0.4em] text-emerald-900">{otp}</p>
          <div className="mt-2 flex items-center gap-2">
            <button type="button" onClick={copy} className="rounded border border-emerald-600 bg-white px-3 py-1 text-emerald-800">
              {copied ? 'Copied' : 'Copy'}
            </button>
            <p className="text-emerald-900">
              Share this only when the NGO volunteer is in front of you.
            </p>
          </div>
          <p className="mt-1 text-xs text-emerald-800">
            It is shown only now; it disappears when you leave this page.
          </p>
        </div>
      ) : (
        <p className="mt-1 text-emerald-900">
          {status?.generated
            ? `An OTP was generated at ${formatDateTime(status.generatedAt)}. It is not shown again; generate a new one if it was lost.`
            : 'Generate an OTP when the NGO volunteer arrives to collect the food.'}
        </p>
      )}

      {status?.generated && (
        <p className={`mt-2 ${status.locked ? 'font-semibold text-red-700' : 'text-gray-700'}`}>
          {status.locked
            ? 'Locked: too many wrong attempts. Generate a new OTP.'
            : `Attempts left for the NGO: ${status.attemptsLeft}`}
        </p>
      )}

      <button
        type="button"
        onClick={generate}
        disabled={loading}
        className="mt-3 rounded bg-emerald-700 px-3 py-1.5 text-white disabled:opacity-50"
      >
        {loading ? 'Generating...' : alreadyGenerated ? 'Generate new OTP' : 'Generate pickup OTP'}
      </button>

      {error && (
        <p className={`mt-2 ${error.status === 429 ? 'text-amber-800' : 'text-red-700'}`}>
          {error.status === 429 ? `${error.message}.` : `${error.status ? `${error.status}: ` : ''}${error.message}`}
        </p>
      )}
    </section>
  );
}
