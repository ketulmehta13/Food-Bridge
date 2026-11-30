import { useState } from 'react';
import { markDistributed, uploadDistributionPhoto } from '@/features/ngo/api/ngo.api.js';
import PhotoPicker from '@/features/ngo/components/PhotoPicker.jsx';
import Button from '@/components/ui/Button.jsx';
import Input from '@/components/ui/Input.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { DONATION_STATUS } from '@/constants/index.js';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { formatDateTime } from '@/utils/format.js';

/**
 * After pickup: form to record how many people were fed (+ note, optional photo).
 * After distribution: shows the record and lets the NGO add/replace the photo.
 *
 * Props: donation (NGO view), onUpdated({ donation, message, tone })
 */
export default function DistributionPanel({ donation, onUpdated }) {
  return donation.status === DONATION_STATUS.DISTRIBUTED ? (
    <DistributedSummary donation={donation} onUpdated={onUpdated} />
  ) : (
    <DistributeForm donation={donation} onUpdated={onUpdated} />
  );
}

function DistributeForm({ donation, onUpdated }) {
  const [count, setCount] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    const people = Number(count);
    if (!Number.isInteger(people) || people < 1) {
      setFieldErrors({ beneficiariesCount: 'Enter how many people were fed (a whole number, at least 1).' });
      return;
    }

    setBusy(true);
    try {
      const result = await markDistributed(donation._id, { beneficiariesCount: people, note: note.trim() });
      // The distribution is saved; the photo is a separate, optional step.
      if (photo) {
        try {
          const withPhoto = await uploadDistributionPhoto(donation._id, photo);
          onUpdated({ donation: withPhoto.donation, message: result.message, tone: 'success' });
        } catch (err) {
          onUpdated({
            donation: result.donation,
            message: `Distribution saved, but the photo could not be uploaded: ${getErrorMessage(err)} You can add it below.`,
            tone: 'warning',
          });
        }
      } else {
        onUpdated({ donation: result.donation, message: result.message, tone: 'success' });
      }
    } catch (err) {
      setFieldErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-4 rounded-lg border border-green-200 bg-green-50 p-4 shadow-sm sm:p-5">
      <p className="font-medium text-green-900">
        Picked up on {formatDateTime(donation.pickedUpAt)}. Once the food is served, record it here.
      </p>
      <form onSubmit={onSubmit} className="mt-3 space-y-4 rounded-md border border-green-200 bg-white p-3 sm:p-4" noValidate>
        <Alert tone="error">{error}</Alert>
        <Input
          label="How many people were fed?"
          type="number"
          inputMode="numeric"
          min="1"
          step="1"
          required
          className="max-w-xs"
          hint={`The donor estimated ${donation.totalServings} servings.`}
          value={count}
          onChange={(e) => setCount(e.target.value)}
          error={fieldErrors.beneficiariesCount}
        />
        <div>
          <label htmlFor="dist-note" className="mb-1 block text-sm font-medium text-gray-700">
            Note for the donor (optional)
          </label>
          <textarea
            id="dist-note"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Served at the night shelter on MG Road"
            className="block w-full rounded-md border border-gray-300 px-3 py-2 text-base shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-light sm:text-sm"
          />
          {fieldErrors.note && <p className="mt-1 text-xs text-red-600">{fieldErrors.note}</p>}
        </div>
        <PhotoPicker value={photo} onChange={setPhoto} label="Photo of the distribution (optional)" />
        <Button type="submit" loading={busy} className="w-full sm:w-auto">
          Mark as distributed
        </Button>
      </form>
    </section>
  );
}

function DistributedSummary({ donation, onUpdated }) {
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const onUpload = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await uploadDistributionPhoto(donation._id, photo);
      setPhoto(null);
      onUpdated({ donation: result.donation, message: result.message, tone: 'success' });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const people = donation.beneficiariesCount;
  return (
    <section className="mt-4 rounded-lg border border-purple-200 bg-purple-50 p-4 shadow-sm sm:p-5">
      <p className="text-lg font-semibold text-purple-900">
        🎉 Fed {people ?? '—'} {people === 1 ? 'person' : 'people'}
      </p>
      <p className="text-sm text-purple-900">Distributed on {formatDateTime(donation.distributedAt)}. Thank you!</p>
      {donation.distributionNote && (
        <p className="mt-2 break-words text-sm text-gray-800">“{donation.distributionNote}”</p>
      )}
      {donation.distributionPhoto?.url && (
        <img
          src={donation.distributionPhoto.url}
          alt="Food being distributed"
          className="mt-3 max-h-72 w-full rounded-lg object-cover sm:w-auto"
        />
      )}
      <div className="mt-3 space-y-2">
        <PhotoPicker
          value={photo}
          onChange={setPhoto}
          label={donation.distributionPhoto?.url ? 'Replace the photo' : 'Add a photo'}
        />
        {photo && (
          <Button onClick={onUpload} loading={busy}>
            Upload photo
          </Button>
        )}
        <Alert tone="error">{error}</Alert>
      </div>
    </section>
  );
}
