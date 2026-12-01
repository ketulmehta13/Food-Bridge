import { useCallback, useEffect, useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONATION_STATUS } from '@/constants/index.js';
import { formatDateTime, label } from '@/utils/format.js';
import { getDonations } from './donations.api.js';
import DonationDrawer from './components/DonationDrawer.jsx';

// Admin: every donation (/admin/donations). Owner: Jay.
// Filters, page and the open drawer (?id=) live in the URL (AdminRoutes has no :id route).

const PAGE_SIZE = 20;
const FILTER_KEYS = ['status', 'city', 'from', 'to', 'q', 'sort'];
const fieldClass =
  'block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-light sm:text-sm';

/** The most relevant time for a row: final event if any, else best before. */
const keyTime = (d) => {
  const t = d.times;
  if (t.distributedAt) return `Distributed ${formatDateTime(t.distributedAt)}`;
  if (t.cancelledAt) return `Cancelled ${formatDateTime(t.cancelledAt)}`;
  if (t.expiredAt) return `Expired ${formatDateTime(t.expiredAt)}`;
  if (t.pickedUpAt) return `Picked up ${formatDateTime(t.pickedUpAt)}`;
  return `Best before ${formatDateTime(t.bestBefore)}`;
};

export default function DonationsMonitorPage() {
  const ids = { status: useId(), city: useId(), from: useId(), to: useId(), q: useId(), sort: useId() };
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? '']));
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const openId = params.get('id');
  const [draft, setDraft] = useState(filters);

  // Keep the form in step with the URL (back / forward, links from the dashboard).
  const filtersKey = FILTER_KEYS.map((k) => params.get(k) ?? '').join('|');
  useEffect(() => {
    setDraft(Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersKey]);

  const { data, error, loading, reload } = useAsync(
    () => getDonations({ ...filters, sort: filters.sort || 'newest', page, limit: PAGE_SIZE }),
    [filtersKey, page]
  );

  const update = useCallback(
    (changes, { keepPage = false } = {}) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === undefined || v === '') next.delete(k);
          else next.set(k, v);
        }
        if (!keepPage) next.delete('page');
        return next;
      });
    },
    [setParams]
  );

  const apply = (e) => {
    e.preventDefault();
    update({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, draft[k].trim()])) });
  };
  const clear = () => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])));
  const set = (k) => (e) => setDraft((f) => ({ ...f, [k]: e.target.value }));
  const open = (id) => update({ id }, { keepPage: true });
  const items = data?.items ?? [];

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">Donations</h1>
      <p className="mt-1 text-sm text-gray-600">Every donation on FoodBridge. Open one to see who is involved and to moderate it.</p>

      <form onSubmit={apply} className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-gray-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <label htmlFor={ids.status} className="mb-1 block text-sm font-medium text-gray-700">Status</label>
          <select id={ids.status} value={draft.status} onChange={set('status')} className={fieldClass}>
            <option value="">Any status</option>
            {Object.values(DONATION_STATUS).map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={ids.city} className="mb-1 block text-sm font-medium text-gray-700">City</label>
          <input id={ids.city} value={draft.city} onChange={set('city')} maxLength={60} className={fieldClass} placeholder="e.g. Ahmedabad" />
        </div>
        <div>
          <label htmlFor={ids.from} className="mb-1 block text-sm font-medium text-gray-700">Posted from</label>
          <input id={ids.from} type="date" value={draft.from} onChange={set('from')} className={fieldClass} />
        </div>
        <div>
          <label htmlFor={ids.to} className="mb-1 block text-sm font-medium text-gray-700">Posted to</label>
          <input id={ids.to} type="date" value={draft.to} onChange={set('to')} className={fieldClass} />
        </div>
        <div>
          <label htmlFor={ids.q} className="mb-1 block text-sm font-medium text-gray-700">Food name</label>
          <input id={ids.q} type="search" value={draft.q} onChange={set('q')} maxLength={50} className={fieldClass} placeholder="e.g. biryani" />
        </div>
        <div>
          <label htmlFor={ids.sort} className="mb-1 block text-sm font-medium text-gray-700">Order</label>
          <select id={ids.sort} value={draft.sort || 'newest'} onChange={set('sort')} className={fieldClass}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="bestBefore">Best before (soonest)</option>
          </select>
        </div>
        <div className="col-span-2 flex flex-wrap justify-end gap-2 sm:col-span-3 lg:col-span-6">
          <Button variant="secondary" onClick={clear}>Clear</Button>
          <Button type="submit">Apply filters</Button>
        </div>
      </form>

      <div className="mt-4">
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data && <div className="h-40 animate-pulse rounded-lg bg-gray-100" role="status" aria-label="Loading donations" />}
        {data && items.length === 0 && <EmptyState title="No donations match these filters" />}

        {items.length > 0 && (
          <>
            <p className="mb-2 text-sm text-gray-600" aria-live="polite">{data.pagination.total} donation{data.pagination.total === 1 ? '' : 's'}</p>
            {/* Phones: cards */}
            <ul className={`space-y-3 md:hidden ${loading ? 'opacity-60' : ''}`}>
              {items.map((d) => (
                <li key={d._id}>
                  <button type="button" onClick={() => open(d._id)} className="flex w-full gap-3 rounded-lg border border-gray-200 bg-white p-3 text-left shadow-sm hover:border-brand">
                    {d.photo ? (
                      <img src={d.photo.url} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover" />
                    ) : (
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-brand-light text-xl" aria-hidden>🍱</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="truncate font-semibold text-gray-900">{d.summary}</span>
                        <StatusBadge status={d.status} />
                      </span>
                      <span className="block text-sm text-gray-600">{d.donor?.businessName || d.donor?.name || 'Deleted donor'}{d.city ? ` · ${d.city}` : ''}</span>
                      <span className="block text-xs text-gray-500">{keyTime(d)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {/* Tablet / desktop: table */}
            <div className={`hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block ${loading ? 'opacity-60' : ''}`}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Donations</caption>
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th scope="col" className="px-4 py-2">Food</th>
                    <th scope="col" className="px-4 py-2">Donor</th>
                    <th scope="col" className="px-4 py-2">NGO</th>
                    <th scope="col" className="px-4 py-2">Status</th>
                    <th scope="col" className="px-4 py-2">When</th>
                    <th scope="col" className="px-4 py-2"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((d) => (
                    <tr key={d._id} className={d._id === openId ? 'bg-brand-light/40' : ''}>
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-3">
                          {d.photo ? (
                            <img src={d.photo.url} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
                          ) : (
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-brand-light" aria-hidden>🍱</span>
                          )}
                          <span>
                            <span className="block font-medium text-gray-900">{d.summary}</span>
                            <span className="block text-xs text-gray-500">{d.totalServings} servings{d.city ? ` · ${d.city}` : ''}</span>
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-gray-700">{d.donor?.businessName || d.donor?.name || 'Deleted donor'}</td>
                      <td className="px-4 py-2.5 text-gray-700">{d.claimedBy?.orgName ?? '—'}</td>
                      <td className="px-4 py-2.5"><StatusBadge status={d.status} /></td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-gray-600">{keyTime(d)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => open(d._id)} className="font-medium text-brand-dark underline">Open</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {data?.pagination && (
          <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} disabled={loading} onChange={(p) => update({ page: String(p) }, { keepPage: true })} />
        )}
      </div>

      {openId && <DonationDrawer donationId={openId} onClose={() => update({ id: null }, { keepPage: true })} onChanged={reload} />}
    </main>
  );
}
