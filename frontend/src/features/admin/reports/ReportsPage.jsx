import { useCallback, useEffect, useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import useAsync from '@/hooks/useAsync.js';
import { REPORT_REASONS, REPORT_STATUS, REPORT_TARGET_TYPES, SOCKET_EVENTS } from '@/constants/index.js';
import { formatDateTime, label } from '@/utils/format.js';
import { getReports } from './reports.api.js';
import { STATUS_TABS, userTypeText } from './reportConstants.js';
import ReportStatusBadge from './components/ReportStatusBadge.jsx';
import ReportDrawer from './components/ReportDrawer.jsx';

// Admin: reports review queue (/admin/reports). Owner: Jay.
// Everything lives in the URL: ?status=&reason=&type=&sort=&page= and ?id=<report> opens the
// detail drawer (AdminRoutes has no :id route). New reports arrive live (report:new).

const PAGE_SIZE = 20;
const DEFAULT_STATUS = REPORT_STATUS.OPEN;
const selectClass =
  'block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-light sm:text-sm';

const targetText = (r) =>
  r.targetType === REPORT_TARGET_TYPES.USER
    ? r.target.name ?? 'Deleted user'
    : `${r.target.donationSummary ?? 'Food'}${r.target.name ? ` · donor ${r.target.name}` : ''}`;

const EvidenceBadge = () => (
  <span className="inline-flex rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800 ring-1 ring-inset ring-purple-600/20">
    Evidence
  </span>
);

export default function ReportsPage() {
  const ids = { reason: useId(), type: useId(), sort: useId() };
  const [params, setParams] = useSearchParams();
  const status = params.has('status') ? params.get('status') : DEFAULT_STATUS;
  const reason = params.get('reason') ?? '';
  const targetType = params.get('type') ?? '';
  const sort = params.get('sort') === 'oldest' ? 'oldest' : 'newest';
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const openId = params.get('id');
  const [liveNotice, setLiveNotice] = useState('');

  const { data, error, loading, reload } = useAsync(
    () => getReports({ status, reason, targetType, sort, page, limit: PAGE_SIZE }),
    [status, reason, targetType, sort, page]
  );

  /** Change some URL params; filters reset the page. */
  const update = useCallback(
    (changes, { keepPage = false } = {}) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === undefined) next.delete(k);
          else next.set(k, v);
        }
        if (!keepPage) next.delete('page');
        return next;
      });
    },
    [setParams]
  );

  useSocketEvent(SOCKET_EVENTS.REPORT_NEW, (payload) => {
    setLiveNotice(`New report: ${label(payload?.reason)} (${label(payload?.targetType).toLowerCase()}).`);
    reload();
  });

  useEffect(() => {
    if (!liveNotice) return undefined;
    const t = setTimeout(() => setLiveNotice(''), 8000);
    return () => clearTimeout(t);
  }, [liveNotice]);

  const items = data?.items ?? [];
  const counts = data?.countsByStatus;
  const countFor = (value) =>
    counts ? (value ? counts[value] ?? 0 : Object.values(counts).reduce((a, b) => a + b, 0)) : null;
  const open = (id) => update({ id }, { keepPage: true });

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
      <h1 className="text-2xl font-bold text-gray-900">Reports</h1>
      <p className="mt-1 text-sm text-gray-600">Problems reported by donors and NGOs. Open a report to review it and decide.</p>

      <div aria-live="polite">
        {liveNotice && (
          <Alert tone="info" className="mt-3">
            {liveNotice}
          </Alert>
        )}
      </div>

      <nav aria-label="Report status" className="-mx-4 mt-4 overflow-x-auto px-4">
        <ul className="flex w-max gap-1 border-b border-gray-200">
          {STATUS_TABS.map((t) => {
            const active = t.value === status;
            const n = countFor(t.value);
            return (
              <li key={t.label}>
                <button
                  type="button"
                  onClick={() => update({ status: t.value })}
                  aria-current={active ? 'page' : undefined}
                  className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                    active ? 'border-brand text-brand-dark' : 'border-transparent text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {t.label}
                  {n !== null && <span className="ml-1.5 rounded-full bg-gray-100 px-1.5 text-xs text-gray-700">{n}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={ids.reason} className="mb-1 block text-sm font-medium text-gray-700">Reason</label>
          <select id={ids.reason} value={reason} onChange={(e) => update({ reason: e.target.value || null })} className={selectClass}>
            <option value="">All reasons</option>
            {Object.values(REPORT_REASONS).map((v) => (
              <option key={v} value={v}>{label(v)}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={ids.type} className="mb-1 block text-sm font-medium text-gray-700">About</label>
          <select id={ids.type} value={targetType} onChange={(e) => update({ type: e.target.value || null })} className={selectClass}>
            <option value="">Users and food</option>
            <option value={REPORT_TARGET_TYPES.USER}>Users</option>
            <option value={REPORT_TARGET_TYPES.DONATION}>Food (donations)</option>
          </select>
        </div>
        <div>
          <label htmlFor={ids.sort} className="mb-1 block text-sm font-medium text-gray-700">Order</label>
          <select id={ids.sort} value={sort} onChange={(e) => update({ sort: e.target.value === 'oldest' ? 'oldest' : null })} className={selectClass}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </div>
      </div>

      <div className="mt-4">
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !data && <div className="h-40 animate-pulse rounded-lg bg-gray-100" role="status" aria-label="Loading reports" />}
        {data && items.length === 0 && (
          <EmptyState title="No reports here">
            {status === REPORT_STATUS.OPEN ? 'Nothing is waiting for review. Nice.' : 'No reports match these filters.'}
          </EmptyState>
        )}

        {items.length > 0 && (
          <>
            {/* Phones: cards */}
            <ul className={`space-y-3 md:hidden ${loading ? 'opacity-60' : ''}`}>
              {items.map((r) => (
                <li key={r._id}>
                  <button
                    type="button"
                    onClick={() => open(r._id)}
                    className="w-full rounded-lg border border-gray-200 bg-white p-4 text-left shadow-sm hover:border-brand"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-gray-900">{label(r.reason)}</span>
                      <ReportStatusBadge status={r.status} />
                    </div>
                    <p className="mt-1 text-sm text-gray-700">{targetText(r)}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                      <span>By {r.reporter?.name ?? 'deleted user'} ({userTypeText(r.reporter?.userType)})</span>
                      <span>{formatDateTime(r.createdAt)}</span>
                      {r.hasEvidence && <EvidenceBadge />}
                    </p>
                  </button>
                </li>
              ))}
            </ul>

            {/* Tablet / desktop: table */}
            <div className={`hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block ${loading ? 'opacity-60' : ''}`}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Reports, {STATUS_TABS.find((t) => t.value === status)?.label ?? 'all'}</caption>
                <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th scope="col" className="px-4 py-2">Reason</th>
                    <th scope="col" className="px-4 py-2">About</th>
                    <th scope="col" className="px-4 py-2">Reported by</th>
                    <th scope="col" className="px-4 py-2">When</th>
                    <th scope="col" className="px-4 py-2">Status</th>
                    <th scope="col" className="px-4 py-2"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((r) => (
                    <tr key={r._id} className={r._id === openId ? 'bg-brand-light/40' : ''}>
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-gray-900">{label(r.reason)}</span>
                        {r.hasEvidence && <span className="ml-2"><EvidenceBadge /></span>}
                      </td>
                      <td className="px-4 py-2.5 text-gray-700">
                        <span className="block text-xs text-gray-500">{r.targetType === REPORT_TARGET_TYPES.USER ? 'User' : 'Food'}</span>
                        {targetText(r)}
                      </td>
                      <td className="px-4 py-2.5 text-gray-700">
                        {r.reporter?.name ?? 'Deleted user'}
                        <span className="block text-xs text-gray-500">{userTypeText(r.reporter?.userType)}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-gray-600">{formatDateTime(r.createdAt)}</td>
                      <td className="px-4 py-2.5"><ReportStatusBadge status={r.status} /></td>
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => open(r._id)} className="font-medium text-brand-dark underline">
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {data?.pagination && (
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            disabled={loading}
            onChange={(p) => update({ page: String(p) }, { keepPage: true })}
          />
        )}
      </div>

      {openId && (
        <ReportDrawer reportId={openId} onClose={() => update({ id: null }, { keepPage: true })} onChanged={reload} />
      )}
    </main>
  );
}
