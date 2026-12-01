import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

// Small pop-up messages at the bottom of the screen. Candidate to move to shared later.
//   const toast = useToast();  toast({ title: 'Copied', tone: 'success', to: '/donor/...' });
// Screen readers hear each toast through the aria-live region.

const ToastContext = createContext(null);
const SHOW_MS = 6000;
const MAX_TOASTS = 3;

const TONES = {
  info: 'border-gray-200 bg-white text-gray-900',
  success: 'border-green-200 bg-green-50 text-green-900',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    ({ title, message, tone = 'info', to }) => {
      const id = ++nextId.current;
      setToasts((list) => [...list, { id, title, message, tone, to }].slice(-MAX_TOASTS));
      timers.current.set(id, setTimeout(() => dismiss(id), SHOW_MS));
    },
    [dismiss]
  );

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border p-3 text-sm shadow-lg ${TONES[t.tone] ?? TONES.info}`}
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{t.title}</p>
              {t.message && <p className="mt-0.5 text-gray-600">{t.message}</p>}
              {t.to && (
                <Link to={t.to} onClick={() => dismiss(t.id)} className="mt-1 inline-block font-medium text-brand-dark underline">
                  View
                </Link>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="rounded px-1 text-gray-500 hover:text-gray-900"
              aria-label="Dismiss message"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Returns toast({ title, message?, tone?, to? }). Does nothing outside a ToastProvider. */
export function useToast() {
  return useContext(ToastContext) ?? (() => {});
}
