import { useId, useState } from 'react';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { REPORT_STATUS as RS } from '@/constants/index.js';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { startReview, resolveReport, dismissReport } from '../reports.api.js';
import { NOTE_LIMITS, REPORT_RESOLUTION_ACTIONS as A, RESOLUTION_ACTION_TEXT } from '../reportConstants.js';

/**
 * Decision panel for one OPEN / IN_REVIEW report: Start review, Dismiss (note) or
 * Resolve (note + action). "Suspend user" asks once more, naming the user.
 * onChanged(): reload after any change, and after a 409 (another admin was faster).
 */
export default function ReportActions({ report, onChanged }) {
  const ids = { note: useId(), counter: useId(), actions: useId() };
  const [mode, setMode] = useState(null); // null | 'dismiss' | 'resolve' | 'confirm-suspend'
  const [note, setNote] = useState('');
  const [action, setAction] = useState(A.NONE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [noteError, setNoteError] = useState('');

  const open = report.status === RS.OPEN || report.status === RS.IN_REVIEW;
  if (!open) return null;

  const targetName = report.targetUser?.displayName || report.targetUser?.name || 'this user';
  const trimmed = note.trim();

  const run = async (call) => {
    setSaving(true);
    setError('');
    setNoteError('');
    try {
      await call();
      setMode(null);
      setNote('');
      setAction(A.NONE);
      onChanged({ message: 'Saved.' });
    } catch (err) {
      if (err.response?.status === 409) {
        setMode(null);
        onChanged({ message: 'Another admin already handled this report. Showing the latest version.', tone: 'warning' });
        return;
      }
      setNoteError(getFieldErrors(err).note ?? '');
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const checkNote = () => {
    if (trimmed.length < NOTE_LIMITS.MIN) {
      setNoteError(`Write at least ${NOTE_LIMITS.MIN} characters.`);
      return false;
    }
    return true;
  };

  const submit = (e) => {
    e.preventDefault();
    if (!checkNote()) return;
    if (mode === 'dismiss') return run(() => dismissReport(report._id, { note: trimmed }));
    if (mode === 'resolve' && action === A.SUSPEND_USER) return setMode('confirm-suspend');
    return run(() => resolveReport(report._id, { note: trimmed, action }));
  };

  const cancel = () => {
    setMode(null);
    setError('');
    setNoteError('');
  };

  return (
    <section aria-label="Decision" className="rounded-lg border border-gray-200 bg-gray-50 p-4">
      <h3 className="font-semibold text-gray-900">Decision</h3>
      {error && (
        <Alert tone="error" className="mt-2">
          {error}
        </Alert>
      )}

      {mode === null && (
        <div className="mt-3 flex flex-wrap gap-2">
          {report.status === RS.OPEN && (
            <Button variant="secondary" loading={saving} onClick={() => run(() => startReview(report._id))}>
              Start review
            </Button>
          )}
          <Button variant="secondary" onClick={() => setMode('dismiss')} disabled={saving}>
            Dismiss
          </Button>
          <Button onClick={() => setMode('resolve')} disabled={saving}>
            Resolve
          </Button>
        </div>
      )}

      {(mode === 'dismiss' || mode === 'resolve') && (
        <form onSubmit={submit} noValidate className="mt-3 space-y-3">
          <div>
            <label htmlFor={ids.note} className="mb-1 block text-sm font-medium text-gray-700">
              {mode === 'dismiss' ? 'Why are you dismissing it?' : 'What did you decide?'} <span className="text-red-500">*</span>
            </label>
            <textarea
              id={ids.note}
              rows={3}
              maxLength={NOTE_LIMITS.MAX}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setNoteError('');
              }}
              aria-invalid={Boolean(noteError)}
              aria-describedby={ids.counter}
              className={`block w-full rounded-md border bg-white px-3 py-2 text-base text-gray-900 outline-none focus:ring-2 sm:text-sm ${
                noteError ? 'border-red-400 focus:ring-red-200' : 'border-gray-300 focus:border-brand focus:ring-brand-light'
              }`}
              placeholder="The reporter sees this note. A warned user sees it too."
            />
            <div className="mt-1 flex justify-between gap-2 text-xs">
              <span className="text-red-600">{noteError}</span>
              <span id={ids.counter} className="shrink-0 text-gray-500">
                {trimmed.length}/{NOTE_LIMITS.MAX}
              </span>
            </div>
          </div>

          {mode === 'resolve' && (
            <fieldset>
              <legend id={ids.actions} className="mb-1 text-sm font-medium text-gray-700">
                Action on {targetName}
              </legend>
              <div className="space-y-2">
                {Object.values(A).map((value) => (
                  <label key={value} className="flex items-start gap-2 text-sm text-gray-800">
                    <input
                      type="radio"
                      name="resolution-action"
                      value={value}
                      checked={action === value}
                      onChange={() => setAction(value)}
                      className="mt-0.5 h-4 w-4 accent-brand"
                    />
                    <span>{RESOLUTION_ACTION_TEXT[value]}</span>
                  </label>
                ))}
              </div>
              {report.targetUser && !report.targetUser.isActive && action === A.SUSPEND_USER && (
                <p className="mt-2 text-xs text-gray-600">This user is already suspended; the report will simply be resolved.</p>
              )}
            </fieldset>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={cancel} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant={mode === 'dismiss' ? 'secondary' : 'primary'} loading={saving}>
              {mode === 'dismiss' ? 'Dismiss report' : action === A.SUSPEND_USER ? 'Continue' : 'Resolve report'}
            </Button>
          </div>
        </form>
      )}

      {mode === 'confirm-suspend' && (
        <div className="mt-3 space-y-3" role="alertdialog" aria-label={`Suspend ${targetName}?`}>
          <Alert tone="warning">
            <b>Suspend {targetName}?</b> They will be logged out on their next request and cannot use FoodBridge until an
            admin restores them. The report will be resolved with your note.
          </Alert>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setMode('resolve')} disabled={saving}>
              Back
            </Button>
            <Button
              variant="danger"
              loading={saving}
              onClick={() => run(() => resolveReport(report._id, { note: trimmed, action: A.SUSPEND_USER }))}
              autoFocus
            >
              Yes, suspend {targetName}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
