import { useEffect, useRef } from 'react';

/**
 * Call `callback` every `ms` milliseconds, but only while the browser tab is visible.
 * When a hidden tab becomes visible again it is called once straight away, then the
 * timer restarts. Keeps public, rate-limited endpoints quiet in background tabs.
 */
export default function useVisibleInterval(callback, ms) {
  const ref = useRef(callback);
  ref.current = callback;

  useEffect(() => {
    let timer = null;
    const start = () => {
      clearInterval(timer);
      timer = setInterval(() => ref.current(), ms);
    };
    const stop = () => {
      clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        ref.current();
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ms]);
}
