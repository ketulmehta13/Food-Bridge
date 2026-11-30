import { useEffect, useState } from 'react';
import { uploadDonationPhotos, deleteDonationPhoto, describeError } from '../api/donor.api.js';
import ApiResult from './ApiResult.jsx';
import { DONATION_LIMITS } from '../../../constants/index.js';

// Food photos on the donation detail page. Upload/delete only while editable;
// otherwise thumbnails are read-only. Client checks are for UX only; the server
// re-checks everything (type by magic bytes, size, count, ownership, status).

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

export default function PhotoManager({ donationId, photos = [], editable, onChange }) {
  const [selected, setSelected] = useState([]); // [{ file, preview }]
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [hint, setHint] = useState('');

  const remaining = DONATION_LIMITS.MAX_PHOTOS - photos.length;

  // Free preview URLs when the selection changes or the component unmounts.
  useEffect(() => () => selected.forEach((s) => URL.revokeObjectURL(s.preview)), [selected]);

  const pick = (e) => {
    setError(null);
    const files = [...e.target.files];
    e.target.value = '';
    const problems = [];
    if (files.length > remaining) problems.push(`You can add ${remaining} more photo(s).`);
    for (const f of files) {
      if (!ACCEPT.includes(f.type)) problems.push(`${f.name}: only JPG, PNG or WEBP.`);
      if (f.size > MAX_BYTES) problems.push(`${f.name}: larger than 5 MB.`);
    }
    setHint(problems.join(' '));
    setSelected(files.map((file) => ({ file, preview: URL.createObjectURL(file) })));
  };

  const run = async (call) => {
    setLoading(true);
    setError(null);
    try {
      await call();
      setSelected([]);
      setHint('');
      onChange();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  };

  const uploadSelected = () => run(() => uploadDonationPhotos(donationId, selected.map((s) => s.file)));

  const remove = (photoId) => {
    if (!window.confirm('Delete this photo?')) return;
    run(() => deleteDonationPhoto(donationId, photoId));
  };

  return (
    <section className="mt-4 rounded-lg border border-gray-200 bg-white p-4 text-sm">
      <h2 className="font-semibold">
        Photos ({photos.length}/{DONATION_LIMITS.MAX_PHOTOS})
      </h2>

      {photos.length === 0 && <p className="mt-1 text-gray-500">No photos yet.</p>}
      <div className="mt-2 flex flex-wrap gap-3">
        {photos.map((p) => (
          <figure key={p._id} className="w-32">
            <a href={p.url} target="_blank" rel="noreferrer">
              <img src={p.url} alt="Food" className="h-32 w-32 rounded border object-cover" />
            </a>
            {editable && (
              <button
                type="button"
                disabled={loading}
                onClick={() => remove(p._id)}
                className="mt-1 w-full rounded border border-red-300 py-0.5 text-xs text-red-700 disabled:opacity-50"
              >
                Delete
              </button>
            )}
          </figure>
        ))}
      </div>

      {editable && remaining > 0 && (
        <div className="mt-4 border-t border-gray-100 pt-3">
          <input type="file" accept={ACCEPT.join(',')} multiple onChange={pick} disabled={loading} />
          {hint && <p className="mt-1 text-xs text-amber-700">{hint} (You can still send it to see the server's answer.)</p>}

          {selected.length > 0 && (
            <>
              <div className="mt-2 flex flex-wrap gap-2">
                {selected.map((s) => (
                  <img key={s.preview} src={s.preview} alt={s.file.name} className="h-20 w-20 rounded border object-cover opacity-80" />
                ))}
              </div>
              <button
                type="button"
                onClick={uploadSelected}
                disabled={loading}
                className="mt-2 rounded bg-green-700 px-3 py-1.5 text-white disabled:opacity-50"
              >
                {loading ? 'Uploading...' : `Upload ${selected.length} photo(s)`}
              </button>
            </>
          )}
        </div>
      )}
      {editable && remaining <= 0 && <p className="mt-2 text-gray-500">Maximum photos reached.</p>}
      {!editable && <p className="mt-2 text-gray-500">Photos can only be changed while the donation is AVAILABLE.</p>}

      <ApiResult loading={false} error={error} data={undefined} title="Photo error" />
    </section>
  );
}
