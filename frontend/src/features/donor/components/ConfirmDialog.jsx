import { useEffect, useId, useRef } from 'react';
import Button from '@/components/ui/Button.jsx';

/**
 * Accessible confirm box built on the native <dialog> (focus is kept inside, Esc closes).
 * Replaces window.confirm. Candidate to move to shared later.
 *
 *   <ConfirmDialog open={open} title="Delete photo?" confirmLabel="Delete" tone="danger"
 *     onConfirm={...} onClose={() => setOpen(false)} loading={busy}>Optional body</ConfirmDialog>
 *
 * confirmDisabled: keep the confirm button disabled (e.g. a required reason is missing).
 */
export default function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Go back',
  tone = 'primary',
  loading = false,
  confirmDisabled = false,
  onConfirm,
  onClose,
}) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Esc fires "cancel": let the parent decide (and never close while saving).
  const onCancel = (e) => {
    e.preventDefault();
    if (!loading) onClose();
  };

  const submit = (e) => {
    e.preventDefault();
    if (!confirmDisabled && !loading) onConfirm();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={onCancel}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-gray-200 bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/50"
    >
      {open && (
        <form onSubmit={submit} className="p-5">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          {children && <div className="mt-2 text-sm text-gray-600">{children}</div>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose} disabled={loading}>
              {cancelLabel}
            </Button>
            <Button type="submit" variant={tone} loading={loading} disabled={confirmDisabled}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
