import { useEffect, useState } from 'react';

const MAX_MB = 5;
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Pick one photo (jpeg/png/webp, max 5 MB) with a preview. The server re-checks everything.
 * value: File | null   onChange: (File | null) => void
 */
export default function PhotoPicker({ value, onChange, label = 'Photo (optional)' }) {
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');

  // Show a local preview; free the memory when the file changes.
  useEffect(() => {
    if (!value) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const onPick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again
    setError('');
    if (!file) return;
    if (!ACCEPT.includes(file.type)) return setError('Please choose a JPG, PNG or WEBP image.');
    if (file.size > MAX_MB * 1024 * 1024) return setError(`The photo must be at most ${MAX_MB} MB.`);
    onChange(file);
  };

  return (
    <div>
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      {preview ? (
        <div className="flex items-center gap-3">
          <img src={preview} alt="Selected" className="h-20 w-20 rounded-md object-cover" />
          <button type="button" onClick={() => onChange(null)} className="text-sm text-red-700 underline">
            Remove
          </button>
        </div>
      ) : (
        <label className="flex cursor-pointer items-center justify-center rounded-md border border-dashed border-gray-300 bg-white px-4 py-4 text-sm text-gray-600 hover:border-brand">
          <input type="file" accept={ACCEPT.join(',')} onChange={onPick} className="sr-only" />
          📷 Choose or take a photo
        </label>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
