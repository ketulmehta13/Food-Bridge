import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  describeError,
} from '../api/donor.api.js';
import ApiResult from '../components/ApiResult.jsx';
import DevTokenNotice from '../components/DevTokenNotice.jsx';
import RawRequestPanel from '../components/RawRequestPanel.jsx';
import { formatDateTime } from '../utils/datetime.js';

// Test page: my notifications (/donor/notifications).
const PAGE_SIZE = 10;

export default function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(undefined);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listNotifications({ page, limit: PAGE_SIZE, unreadOnly })
      .then((res) => active && setData(res.data))
      .catch((err) => active && (setError(describeError(err)), setData(undefined)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [page, unreadOnly, reloadKey]);

  const run = async (call) => {
    try {
      await call();
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(describeError(err));
    }
  };

  const items = data?.data?.items ?? [];
  const pagination = data?.data?.pagination;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Link to="/donor" className="text-sm text-blue-700 hover:underline">← Donor dashboard</Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Notifications</h1>
        <button type="button" onClick={() => run(markAllNotificationsRead)} className="rounded border border-gray-300 px-3 py-1.5 text-sm">
          Mark all as read
        </button>
      </div>
      <DevTokenNotice />

      <label className="mt-4 inline-flex items-center gap-2 text-sm">
        <input type="checkbox" checked={unreadOnly} onChange={(e) => { setUnreadOnly(e.target.checked); setPage(1); }} />
        Unread only
      </label>

      <ul className="mt-3 space-y-2">
        {!loading && items.length === 0 && <li className="text-sm text-gray-500">No notifications.</li>}
        {items.map((n) => (
          <li key={n._id} className={`rounded-lg border p-3 text-sm ${n.isRead ? 'border-gray-200 bg-white' : 'border-blue-300 bg-blue-50'}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{n.title}</p>
                <p className="text-gray-700">{n.message}</p>
                <p className="mt-1 text-xs text-gray-500">
                  {formatDateTime(n.createdAt)} · {n.type}
                  {n.data?.donationId && (
                    <>
                      {' · '}
                      <Link to={`/donor/donations/${n.data.donationId}`} className="text-blue-700 hover:underline">open donation</Link>
                    </>
                  )}
                </p>
              </div>
              {!n.isRead && (
                <button type="button" onClick={() => run(() => markNotificationRead(n._id))} className="shrink-0 rounded border border-blue-300 bg-white px-2 py-1 text-xs">
                  Mark read
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {pagination && (
        <div className="mt-3 flex items-center gap-3 text-sm">
          <button disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)} className="rounded border px-2 py-1 disabled:opacity-40">Prev</button>
          <span>Page {pagination.page} of {Math.max(pagination.totalPages, 1)} ({pagination.total} total)</span>
          <button disabled={page >= pagination.totalPages || loading} onClick={() => setPage((p) => p + 1)} className="rounded border px-2 py-1 disabled:opacity-40">Next</button>
        </div>
      )}

      <ApiResult loading={loading} error={error} data={data} />

      <RawRequestPanel
        presets={[
          { label: 'GET unread', method: 'GET', path: '/notifications?unreadOnly=true' },
          { label: 'GET unread-count', method: 'GET', path: '/notifications/unread-count' },
          { label: 'PATCH read-all', method: 'PATCH', path: '/notifications/read-all', body: {} },
          { label: 'GET limit=51 (attack)', method: 'GET', path: '/notifications?limit=51' },
        ]}
      />
    </main>
  );
}
