import { useEffect, useId, useState } from 'react';
import Button from '@/components/ui/Button.jsx';
import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { DONATION_LIMITS } from '@/constants/index.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { uploadDonationPhotos, deleteDonationPhoto } from '../api/donor.api.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { useToast } from './Toast.jsx';

// Food photos on the donation detail page. Upload/delete only while editable;
// otherwise thumbnails are read-only. Client checks are for UX only; the server
// re-checks everything (type by magic bytes, size, count, ownership, status).

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MB = 5;
const MAX_BYTES = MAX_MB * 1024 * 1024;

export default function PhotoManager({ donationId, photos = [], editable, highlight = false, onChange }) {
  const inputId = useId();
  const toast = useToast();
  const [selected, setSelected] = useState([]); // [{ file, preview }]
  const [problems, setProblems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toDelete, setToDelete] = useState(null); // photo id waiting for confirmation

  const remaining = DONATION_LIMITS.MAX_PHOTOS - photos.length;

  // Free preview URLs when the selection changes or the component unmounts.
  useEffect(() => () => selected.forEach((s) => URL.revokeObjectURL(s.preview)), [selected]);

  const pick = (e) => {
    setError('');
    const files = [...e.target.files];
    e.target.value = '';
    const found = [];
    if (files.length > remaining) found.push(`You can add ${remaining} more photo${remaining === 1 ? '' : 's'}.`);
    for (const f of files) {
      if (!ACCEPT.includes(f.type)) found.push(`${f.name}: only JPG, PNG or WEBP photos.`);
      if (f.size > MAX_BYTES) found.push(`${f.name}: larger than ${MAX_MB} MB.`);
    }
    setProblems(found);
    setSelected(found.length ? [] : files.map((file) => ({ file, preview: URL.createObjectURL(file) })));
  };

  const run = async (call, successTitle) => {
    setSaving(true);
    setError('');
    try {
      await call();
      setSelected([]);
      setProblems([]);
      toast({ title: successTitle, tone: 'success' });
      onChange();
      return true;
    } catch (err) {
      setError(getErrorMessage(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const upload = () =>
    run(
      () => uploadDonationPhotos(donationId, selected.map((s) => s.file)),
      selected.length === 1 ? 'Photo added' : 'Photos added'
    );

  const confirmDelete = async () => {
    await run(() => deleteDonationPhoto(donationId, toDelete), 'Photo removed');
    setToDelete(null);
  };

  return (
    <Card
      title={`Photos (${photos.length}/${DONATION_LIMITS.MAX_PHOTOS})`}
      subtitle={editable ? 'Clear photos help NGOs decide quickly.' : 'Photos can only be changed while the food is still available.'}
      className={highlight ? 'ring-2 ring-brand' : ''}
    >
      {photos.length === 0 && <p className="text-sm text-gray-500">No photos yet.</p>}
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:gap-3">
          {photos.map((p, i) => (
            <li key={p._id} className="sm:w-32">
              <a href={p.url} target="_blank" rel="noreferrer" aria-label={`Open photo ${i + 1} in a new tab`}>
                <img src={p.url} alt={`Food photo ${i + 1}`} className="aspect-square w-full rounded-md border border-gray-200 object-cover" />
              </a>
              {editable && (
                <Button variant="secondary" className="mt-1 w-full px-2 py-1 text-xs" disabled={saving} onClick={() => setToDelete(p._id)}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {editable && remaining > 0 && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          <label htmlFor={inputId} className="block text-sm font-medium text-gray-700">
            Add photos (JPG, PNG or WEBP, up to {MAX_MB} MB each, {remaining} more allowed)
          </label>
          <input
            id={inputId}
            type="file"
            accept={ACCEPT.join(',')}
            multiple
            onChange={pick}
            disabled={saving}
            className="mt-2 block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-light file:px-3 file:py-2 file:font-semibold file:text-brand-dark"
          />
          {problems.length > 0 && (
            <Alert tone="warning" className="mt-2">
              {problems.join(' ')}
            </Alert>
          )}
          {selected.length > 0 && (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                {selected.map((s) => (
                  <img key={s.preview} src={s.preview} alt={`Selected: ${s.file.name}`} className="h-20 w-20 rounded-md border border-gray-200 object-cover" />
                ))}
              </div>
              <Button className="mt-3" onClick={upload} loading={saving}>
                Upload {selected.length} photo{selected.length === 1 ? '' : 's'}
              </Button>
            </>
          )}
        </div>
      )}
      {editable && remaining <= 0 && <p className="mt-3 text-sm text-gray-500">Maximum number of photos reached.</p>}
      {error && (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      )}

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Remove this photo?"
        confirmLabel="Remove photo"
        tone="danger"
        loading={saving}
        onConfirm={confirmDelete}
        onClose={() => setToDelete(null)}
      >
        The photo is deleted for good.
      </ConfirmDialog>
    </Card>
  );
}
