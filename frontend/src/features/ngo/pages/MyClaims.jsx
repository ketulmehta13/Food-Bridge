import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getMyClaims } from '@/features/ngo/api/ngo.api.js';
import DonationCard from '@/features/ngo/components/DonationCard.jsx';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import useAsync from '@/hooks/useAsync.js';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import { DONATION_STATUS, SOCKET_EVENTS } from '@/constants/index.js';
import { formatDateTime, formatWindow } from '@/utils/format.js';

const S = DONATION_STATUS;
const PAGE_SIZE = 10;

// Tabs: "" = all. Counts come from the API.
const TABS = [
  { status: S.CLAIMED, label: 'To pick up' },
  { status: S.PICKED_UP, label: 'Picked up' },
  { status: S.DISTRIBUTED, label: 'Distributed' },
  { status: S.CANCELLED, label: 'Cancelled' },
  { status: '', label: 'All' },
];

// The line under each card: what matters for that status.
const claimFooter = (d) => {
  switch (d.status) {
    case S.CLAIMED:
      return (
        <>
          <span className="font-medium text-blue-800">Pickup: {formatWindow(d.pickupWindow)}</span>
          {d.pickupOtpReady && <span className="text-green-700">Pickup code ready – ask the donor</span>}
        </>
      );
    case S.DISTRIBUTED:
      return (
        <span className="text-purple-800">
          Fed {d.beneficiariesCount ?? '—'} {d.beneficiariesCount === 1 ? 'person' : 'people'} ·{' '}
          {formatDateTime(d.distributedAt)}
        </span>
      );
    case S.PICKED_UP:
      return <span className="font-medium text-green-800">Picked up – record the distribution</span>;
    case S.CANCELLED:
      return (
        <span className="text-red-700">
          {d.cancelledBy === 'FOODBRIDGE' ? 'Cancelled by FoodBridge' : 'Cancelled by donor'}
          {d.cancelReason ? `: "${d.cancelReason}"` : ''}
        </span>
      );
    default:
      return <span className="text-gray-600">Claimed {formatDateTime(d.claimedAt)}</span>;
  }
};

// /ngo/claims: everything this NGO has claimed, grouped by status.
export default function MyClaims() {
  const [params, setParams] = useSearchParams();
  // Default tab: "To pick up" (the claims that need action).
  const status = params.has('status') ? params.get('status') : S.CLAIMED;
  const page = Number(params.get('page')) || 1;

  const query = useMemo(
    () => ({ limit: PAGE_SIZE, page, ...(status && { status }) }),
    [status, page]
  );
  const { data, error, loading, reload } = useAsync(() => getMyClaims(query), [query]);

  // A donor cancelled one of our claims: refresh the list and the tab counts.
  useSocketEvent(SOCKET_EVENTS.DONATION_CANCELLED, () => reload());
  // Any new notification (e.g. a claim released as a no-show): refresh too.
  useSocketEvent(SOCKET_EVENTS.NOTIFICATION_NEW, () => reload());

  const counts = data?.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const tabCount = (tab) => (tab.status ? counts[tab.status] ?? 0 : total);

  const setTab = (next) => setParams(next === S.CLAIMED ? {} : { status: next });
  const setPage = (p) => {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next);
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">My claims</h1>
      <p className="mt-1 text-sm text-gray-600">Food your NGO has claimed. Open one for the pickup address and phone.</p>

      {/* Tabs: scroll sideways on small phones instead of overflowing the page */}
      <div className="-mx-4 mt-6 overflow-x-auto px-4">
        <div role="tablist" aria-label="Claim status" className="flex w-max gap-2 border-b border-gray-200 pb-2">
          {TABS.map((tab) => {
            const active = tab.status === status;
            return (
              <button
                key={tab.label}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setTab(tab.status)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${
                  active ? 'bg-brand-light text-brand-dark' : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {tab.label}
                {data && <span className="ml-1.5 text-xs text-gray-500">{tabCount(tab)}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <section className="mt-4" aria-live="polite">
        <Alert tone="error">{error}</Alert>

        {!error && loading && !data && <p className="text-gray-500">Loading your claims...</p>}

        {!error && data && data.items.length === 0 && (
          <EmptyState
            title={status === S.CLAIMED ? 'Nothing to pick up right now' : 'No claims here'}
            action={
              <Link to="/ngo/donations" className="text-sm font-semibold text-brand-dark hover:underline">
                Find food nearby →
              </Link>
            }
          >
            Claimed donations appear here until they are picked up and distributed.
          </EmptyState>
        )}

        {!error && data && data.items.length > 0 && (
          <>
            <div className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
              {data.items.map((d) => (
                <DonationCard
                  key={d._id}
                  donation={d}
                  aside={<StatusBadge status={d.status} />}
                  footer={
                    <>
                      <span className="text-gray-600">From {d.donorName}</span>
                      {claimFooter(d)}
                    </>
                  }
                />
              ))}
            </div>
            <Pagination
              page={data.pagination.page}
              totalPages={data.pagination.totalPages}
              disabled={loading}
              onChange={setPage}
            />
          </>
        )}
      </section>
    </main>
  );
}
