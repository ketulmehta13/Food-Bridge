import { useState } from 'react';
import { uploadNgoDocument, deleteNgoDocument } from '@/features/ngo/api/ngo.api.js';
import Card from '@/components/ui/Card.jsx';
import Button from '@/components/ui/Button.jsx';
import Select from '@/components/ui/Select.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { NGO_DOCUMENT_LABELS, NGO_LIMITS, VERIFICATION_STATUS } from '@/constants/index.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { formatDateTime } from '@/utils/format.js';

const ACCEPT = ['application/pdf', 'image/jpeg', 'image/png'];
const TYPE_OPTIONS = Object.entries(NGO_DOCUMENT_LABELS).map(([value, label]) => ({ value, label }));
const FILE_ICONS = { pdf: '📄', jpeg: '🖼️', png: '🖼️' };

/**
 * "Verification documents" card on the NGO profile: list, upload (PDF/JPG/PNG, 10 MB), delete.
 * Props: user (logged-in NGO), onUserUpdated(user) after a change.
 */
export default function VerificationDocuments({ user, onUserUpdated }) {
  const [docType, setDocType] = useState('REGISTRATION_CERTIFICATE');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [notice, setNotice] = useState({ tone: '', text: '' });
  const [inputKey, setInputKey] = useState(0); // remounts the file input to clear it

  const documents = user.ngoProfile?.documents ?? [];
  const isVerified = user.verificationStatus === VERIFICATION_STATUS.VERIFIED;
  const isFull = documents.length >= NGO_LIMITS.MAX_DOCUMENTS;

  const onPick = (e) => {
    const picked = e.target.files?.[0] ?? null;
    setNotice({ tone: '', text: '' });
    if (picked && !ACCEPT.includes(picked.type)) {
      setNotice({ tone: 'error', text: 'Please choose a PDF, JPG or PNG file.' });
      setInputKey((k) => k + 1);
      return;
    }
    if (picked && picked.size > NGO_LIMITS.MAX_DOCUMENT_MB * 1024 * 1024) {
      setNotice({ tone: 'error', text: `The file must be at most ${NGO_LIMITS.MAX_DOCUMENT_MB} MB.` });
      setInputKey((k) => k + 1);
      return;
    }
    setFile(picked);
  };

  const onUpload = async (e) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setNotice({ tone: '', text: '' });
    try {
      const { user: updated, message } = await uploadNgoDocument(docType, file);
      onUserUpdated(updated);
      setFile(null);
      setInputKey((k) => k + 1);
      setNotice({ tone: 'success', text: message });
    } catch (err) {
      setNotice({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async (doc) => {
    if (!window.confirm(`Delete "${doc.name}"?`)) return;
    setDeletingId(doc._id);
    setNotice({ tone: '', text: '' });
    try {
      const { user: updated, message } = await deleteNgoDocument(doc._id);
      onUserUpdated(updated);
      setNotice({ tone: 'success', text: message });
    } catch (err) {
      setNotice({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Card
      title="Verification documents"
      subtitle="An admin checks these before verifying your NGO. Files are stored privately."
    >
      <Alert tone={notice.tone || 'info'} className="mb-3">{notice.text}</Alert>

      {documents.length === 0 ? (
        <p className="text-sm text-gray-600">No documents yet. Upload your registration certificate to get verified.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
          {documents.map((doc) => (
            <li key={doc._id} className="flex flex-wrap items-center gap-3 p-3">
              <span className="text-xl" aria-hidden>{FILE_ICONS[doc.fileType] ?? '📎'}</span>
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium text-gray-900">{doc.name}</p>
                <p className="text-xs text-gray-500">Uploaded {formatDateTime(doc.uploadedAt)}</p>
              </div>
              <a href={doc.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-dark underline">
                View
              </a>
              {!isVerified && (
                <Button
                  variant="secondary"
                  onClick={() => onDelete(doc)}
                  loading={deletingId === doc._id}
                  className="px-3 py-1 text-xs"
                >
                  Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {isVerified && documents.length > 0 && (
        <p className="mt-2 text-xs text-gray-500">Your NGO is verified, so these documents can no longer be deleted.</p>
      )}

      {isFull ? (
        <p className="mt-3 text-sm text-gray-600">
          You have reached the limit of {NGO_LIMITS.MAX_DOCUMENTS} documents.
        </p>
      ) : (
        <form onSubmit={onUpload} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Select label="Document type" options={TYPE_OPTIONS} value={docType} onChange={(e) => setDocType(e.target.value)} />
          <div>
            <label htmlFor="ngo-doc-file" className="mb-1 block text-sm font-medium text-gray-700">
              File (PDF, JPG or PNG, max {NGO_LIMITS.MAX_DOCUMENT_MB} MB)
            </label>
            <input
              key={inputKey}
              id="ngo-doc-file"
              type="file"
              accept={ACCEPT.join(',')}
              onChange={onPick}
              className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-light file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-dark"
            />
          </div>
          <Button type="submit" loading={busy} disabled={!file}>
            Upload
          </Button>
        </form>
      )}
    </Card>
  );
}
