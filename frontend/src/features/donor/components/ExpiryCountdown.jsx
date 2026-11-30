import useCountdown from '../hooks/useCountdown.js';

/** "Expires in 1h 12m" badge (amber under 1 hour, red when past). For AVAILABLE donations. */
export default function ExpiryCountdown({ bestBefore, className = '' }) {
  const { msLeft, past, label } = useCountdown(bestBefore);
  const color = past ? 'text-red-700' : msLeft < 60 * 60 * 1000 ? 'text-amber-700' : 'text-gray-600';
  return <span className={`text-xs font-medium ${color} ${className}`}>{label}</span>;
}
