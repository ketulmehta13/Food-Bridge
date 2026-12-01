import { useEffect, useId, useRef, useState } from 'react';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import { REPORT_REASONS as R, REPORT_TARGET_TYPES } from '@/constants/index.js';
import { label as toLabel } from '@/utils/format.js';
import { getErrorMessage, getFieldErrors } from '@/utils/apiError.js';
import { createReport, addReportEvidence } from '@/api/reports.api.js';

/**
 * "Report" button + accessible dialog (native <dialog>: focus stays inside, Esc closes).
 * Owner: Jay. Usable by any donor or NGO page.
 *
 * Props
 * - targetType   'DONATION' | 'USER'                      (required)
 * - donationId   the donation the report is about         (required)
 * - targetUserId the reported user's id                   (required when targetType is 'USER')
 * - label        button text                              (default "Report")
 * - variant      Button variant: 'secondary' | 'danger' | 'primary' (default 'secondary')
 * - className    extra classes for the button
 *
 * Examples
 *   NGO about a donation it claimed / can see:
 *     <ReportButton targetType="DONATION" donationId={donation._id} label="Report this food" />
 *   NGO about the donor of a donation it claimed:
 *     <ReportButton targetType="USER" donationId={donation._id} targetUserId={donorId} label="Report donor" />
 *
 * The server decides who may report what: anything not allowed comes back as
 * "You can't report this" (404). One open report per person per target (409).
 */

// Which reasons fit which target (mirrors backend/src/validators/report.validators.js).
const REASONS_BY_TARGET = {
  [REPORT_TARGET_TYPES.DONATION]: [R.SPOILED_FOOD, R.UNSAFE_FOOD, R.FAKE_POST, R.OTHER],
  [REPORT_TARGET_TYPES.USER]: [R.NO_SHOW, R.MISBEHAVIOUR, R.FAKE_POST, R.OTHER],
};
const DESCRIPTION = { MIN: 10, MAX: 1000 };
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTO_MAX_MB = 5;

/** Friendly text for a failed request. */
const errorText = (err) => {
  const status = err.response?.status;
  if (status === 404) return "You can't report this.";
  if (status === 409) return 'You have already reported this. Our team is looking at it.';
  if (status === 429) return 'You have sent several reports in a short time. Please try again later.';
  return getErrorMessage(err);
};

const fieldClass =
  'block w-full rounded-md border px-3 py-2 text-base text-gray-900 shadow-sm outline-none focus:ring-2 sm:text-sm';
const okBorder = 'border-gray-300 bg-white focus:border-brand focus:ring-brand-light';
const errBorder = 'border-red-400 bg-white focus:border-red-500 focus:ring-red-200';

export default function ReportButton({
  targetType,
  donationId,
  targetUserId,
  label = 'Report',
  variant = 'secondary',
  className = '',
}) {
  const ids = { title: useId(), reason: useId(), description: useId(), counter: useId(), photo: useId() };
  const dialogRef = useRef(null);
  const reasons = REASONS_BY_TARGET[targetType] ?? [];

  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState(null);
  const [photoError, setPhotoError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null); // { photoFailed: boolean } after a successful report
  const [tried, setTried] = useState(false); // show missing-field messages after the first submit

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const reset = () => {
    setReason('');
    setDescription('');
    setPhoto(null);
    setPhotoError('');
    setFieldErrors({});
    setError('');
    setDone(null);
    setTried(false);
  };

  const openDialog = () => {
    reset();
    setOpen(true);
  };
  const close = () => {
    if (!saving) setOpen(false);
  };

  const pickPhoto = (e) => {
    const file = e.target.files?.[0] ?? null;
    setPhotoError('');
    if (file && !PHOTO_TYPES.includes(file.type)) {
      setPhotoError('Only JPG, PNG or WEBP photos.');
      e.target.value = '';
      setPhoto(null);
      return;
    }
    if (file && file.size > PHOTO_MAX_MB * 1024 * 1024) {
      setPhotoError(`The photo must be at most ${PHOTO_MAX_MB} MB.`);
      e.target.value = '';
      setPhoto(null);
      return;
    }
    setPhoto(file);
  };

  const trimmed = description.trim();
  const localErrors = {
    ...(!reason && { reason: 'Choose a reason.' }),
    ...(trimmed.length < DESCRIPTION.MIN && { description: `Please write at least ${DESCRIPTION.MIN} characters.` }),
  };
  const shownErrors = { ...fieldErrors, ...(tried ? localErrors : {}) };

  const submit = async (e) => {
    e.preventDefault();
    setTried(true);
    setError('');
    setFieldErrors({});
    if (Object.keys(localErrors).length || photoError) return;
    setSaving(true);
    try {
      const report = await createReport({
        targetType,
        donationId: String(donationId),
        ...(targetType === REPORT_TARGET_TYPES.USER && { targetUserId: String(targetUserId) }),
        reason,
        description: trimmed,
      });
      let photoFailed = false;
      if (photo) {
        try {
          await addReportEvidence(report._id, photo);
        } catch {
          photoFailed = true;
        }
      }
      setDone({ photoFailed });
    } catch (err) {
      setFieldErrors(getFieldErrors(err));
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant={variant} onClick={openDialog} className={className}>
        {label}
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={ids.title}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-lg border border-gray-200 bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/50"
      >
        {open && (
          <div className="p-5">
            <h2 id={ids.title} className="text-lg font-semibold">
              {targetType === REPORT_TARGET_TYPES.USER ? 'Report a user' : 'Report this food'}
            </h2>

            {done ? (
              <div className="mt-3 space-y-3">
                <Alert tone="success">Thank you. Your report was sent to the FoodBridge team, who review every report.</Alert>
                {done.photoFailed && (
                  <Alert tone="warning">The photo could not be uploaded, but your report was saved.</Alert>
                )}
                <div className="flex justify-end">
                  <Button onClick={close}>Close</Button>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} noValidate className="mt-3 space-y-4">
                <p className="text-sm text-gray-600">
                  Tell us what happened. Reports are private: only the FoodBridge team sees them.
                </p>
                {error && <Alert tone="error">{error}</Alert>}

                <div>
                  <label htmlFor={ids.reason} className="mb-1 block text-sm font-medium text-gray-700">
                    Reason <span className="text-red-500">*</span>
                  </label>
                  <select
                    id={ids.reason}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    aria-invalid={Boolean(shownErrors.reason)}
                    className={`${fieldClass} ${shownErrors.reason ? errBorder : okBorder}`}
                  >
                    <option value="">Choose a reason</option>
                    {reasons.map((r) => (
                      <option key={r} value={r}>
                        {toLabel(r)}
                      </option>
                    ))}
                  </select>
                  {shownErrors.reason && <p className="mt-1 text-xs text-red-600">{shownErrors.reason}</p>}
                </div>

                <div>
                  <label htmlFor={ids.description} className="mb-1 block text-sm font-medium text-gray-700">
                    What happened? <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    id={ids.description}
                    rows={4}
                    maxLength={DESCRIPTION.MAX}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    aria-invalid={Boolean(shownErrors.description)}
                    aria-describedby={ids.counter}
                    className={`${fieldClass} ${shownErrors.description ? errBorder : okBorder}`}
                    placeholder="Describe the problem in a few sentences."
                  />
                  <div className="mt-1 flex justify-between gap-2 text-xs">
                    <span className="text-red-600">{shownErrors.description}</span>
                    <span id={ids.counter} className="shrink-0 text-gray-500">
                      {trimmed.length}/{DESCRIPTION.MAX} (min {DESCRIPTION.MIN})
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor={ids.photo} className="mb-1 block text-sm font-medium text-gray-700">
                    Photo (optional)
                  </label>
                  <input
                    id={ids.photo}
                    type="file"
                    accept={PHOTO_TYPES.join(',')}
                    onChange={pickPhoto}
                    className="block w-full text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-light file:px-3 file:py-2 file:font-semibold file:text-brand-dark"
                  />
                  <p className={`mt-1 text-xs ${photoError ? 'text-red-600' : 'text-gray-500'}`}>
                    {photoError || `JPG, PNG or WEBP, up to ${PHOTO_MAX_MB} MB.`}
                  </p>
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button variant="secondary" onClick={close} disabled={saving}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="danger" loading={saving}>
                    Send report
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
