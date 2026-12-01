import { DONATION_STATUS as S } from '@/constants/index.js';
import { formatDateTime } from '@/utils/format.js';

// Posted -> Claimed -> Picked up -> Distributed, or a final Cancelled / Expired step.
// Each step says "done", "now" or "next" in words, so colour is never the only signal.

const FLOW = [
  { status: S.AVAILABLE, label: 'Posted', at: 'createdAt' },
  { status: S.CLAIMED, label: 'Claimed by an NGO', at: 'claimedAt' },
  { status: S.PICKED_UP, label: 'Picked up', at: 'pickedUpAt' },
  { status: S.DISTRIBUTED, label: 'Distributed', at: 'distributedAt' },
];
const ORDER = FLOW.map((s) => s.status);

const STATE_TEXT = { done: 'Done', current: 'Now', next: 'Next', stopped: 'Stopped' };
const DOT = {
  done: 'bg-brand text-white',
  current: 'bg-brand text-white ring-4 ring-brand-light',
  next: 'bg-gray-200 text-gray-600',
  stopped: 'bg-red-600 text-white',
};

/** Steps (with state) for a donation. */
const buildSteps = (d) => {
  const final = d.status === S.CANCELLED || d.status === S.EXPIRED;
  if (!final) {
    const reached = ORDER.indexOf(d.status);
    return FLOW.map((step, i) => ({
      ...step,
      time: d[step.at],
      state: i < reached ? 'done' : i === reached ? (d.status === S.DISTRIBUTED ? 'done' : 'current') : 'next',
    }));
  }
  // Cancelled / expired: the steps that really happened, then the final one.
  const happened = FLOW.filter((step) => step.status === S.AVAILABLE || d[step.at]).map((step) => ({
    ...step,
    time: d[step.at],
    state: 'done',
  }));
  const end =
    d.status === S.CANCELLED
      ? { label: 'Cancelled', time: d.cancelledAt }
      : { label: 'Expired before pickup', time: d.expiredAt };
  return [...happened, { ...end, status: d.status, state: 'stopped' }];
};

export default function StatusTimeline({ donation }) {
  const steps = buildSteps(donation);
  return (
    <ol className="flex flex-col gap-3 sm:flex-row sm:gap-0" aria-label="Donation progress">
      {steps.map((step, i) => (
        <li key={step.status} className="flex items-start gap-3 sm:flex-1 sm:flex-col sm:items-center sm:text-center">
          <div className="flex items-center sm:w-full">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold sm:mx-auto ${DOT[step.state]}`}
              aria-hidden
            >
              {step.state === 'done' ? '✓' : step.state === 'stopped' ? '✕' : i + 1}
            </span>
          </div>
          <div className="min-w-0 sm:mt-2">
            <p className={`text-sm font-medium ${step.state === 'next' ? 'text-gray-500' : 'text-gray-900'}`}>
              {step.label}
              <span className="sr-only"> ({STATE_TEXT[step.state]})</span>
            </p>
            <p className="text-xs text-gray-500">
              {step.time ? formatDateTime(step.time) : step.state === 'current' ? 'Waiting' : STATE_TEXT[step.state]}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
