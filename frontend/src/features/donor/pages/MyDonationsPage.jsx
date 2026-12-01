import { Link, useSearchParams } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import useAsync from '@/hooks/useAsync.js';
import { listMyDonations } from '../api/donor.api.js';
import { DONATION_TABS } from '../donor.constants.js';
import useDonationEvents from '../hooks/useDonationEvents.js';
import DonationCard from '../components/DonationCard.jsx';
import { SkeletonCards } from '../components/Skeleton.jsx';

// My donations (/donor/donations). Tab and page live in the URL (?tab=claimed&page=2),
// so refresh and the Back button keep them.
const PAGE_SIZE = 10;

export default function MyDonationsPage() {
  const [params, setParams] = useSearchParams();
  const tab = DONATION_TABS.find((t) => t.key === params.get('tab')) ?? DONATION_TABS[0];
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);

  const { data, error, loading, reload } = useAsync(
    () => listMyDonations({ status: tab.status, page, limit: PAGE_SIZE }),
    [tab.status, page]
  );
  useDonationEvents(reload);

  const go = (nextTab, nextPage = 1) => {
    const next = new URLSearchParams();
    if (nextTab !== 'all') next.set('tab', nextTab);
    if (nextPage > 1) next.set('page', String(nextPage));
    setParams(next);
  };

  const items = data?.items ?? [];
  const pagination = data?.pagination;

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">My donations</h1>
        <Link
          to="/donor/donations/new"
          className="inline-flex items-center justify-center rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
        >
          + Post food
        </Link>
      </div>

      <nav aria-label="Filter by status" className="-mx-4 mt-4 overflow-x-auto px-4">
        <ul className="flex w-max gap-1 border-b border-gray-200">
          {DONATION_TABS.map((t) => {
            const active = t.key === tab.key;
            return (
              <li key={t.key}>
                <button
                  type="button"
                  onClick={() => go(t.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                    active ? 'border-brand text-brand-dark' : 'border-transparent text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {t.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mt-4">
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data && <SkeletonCards count={4} />}
        {data && items.length === 0 && (
          <EmptyState
            title={tab.key === 'all' ? 'You have not posted any food yet' : `No ${tab.label.toLowerCase()} donations`}
            action={
              tab.key === 'all' ? (
                <Link to="/donor/donations/new" className="font-semibold text-brand-dark underline">
                  Post your first donation
                </Link>
              ) : (
                <button type="button" onClick={() => go('all')} className="font-semibold text-brand-dark underline">
                  Show all donations
                </button>
              )
            }
          />
        )}
        {items.length > 0 && (
          <ul className={`space-y-3 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
            {items.map((d) => (
              <li key={d._id}>
                <DonationCard donation={d} />
              </li>
            ))}
          </ul>
        )}
        {pagination && (
          <Pagination page={pagination.page} totalPages={pagination.totalPages} disabled={loading} onChange={(p) => go(tab.key, p)} />
        )}
      </div>
    </main>
  );
}
