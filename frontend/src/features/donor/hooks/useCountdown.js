import { useEffect, useState } from 'react';

/** "1h 12m", "4m", "under a minute" for a positive number of milliseconds. */
export const formatDuration = (ms) => {
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return 'under a minute';
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const minutes = totalMin % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
};

/**
 * Live countdown to `target` (Date | ISO string). Re-renders every `tickMs` (default 30s).
 * Display only: the server decides expiry with its own clock.
 * @returns {{ msLeft: number, past: boolean, label: string }}
 */
export default function useCountdown(target, { tickMs = 30000 } = {}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!target) return undefined;
    const id = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [target, tickMs]);

  const msLeft = target ? new Date(target).getTime() - now : 0;
  const past = msLeft <= 0;
  return { msLeft, past, label: past ? 'Past best-before' : `Expires in ${formatDuration(msLeft)}` };
}
