import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from '@/api/notifications.api.js';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import useAsync from '@/hooks/useAsync.js';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import { SOCKET_EVENTS, NOTIFICATION_TYPES } from '@/constants/index.js';
import { formatDateTime } from '@/utils/format.js';
import { getErrorMessage } from '@/utils/apiError.js';

const PAGE_SIZE = 15;

// Icon per notification type (decorative).
const ICONS = {
  [NOTIFICATION_TYPES.DONATION_NEW]: '🍱',
  [NOTIFICATION_TYPES.DONATION_CANCELLED]: '⚠️',
  [NOTIFICATION_TYPES.DONATION_EXPIRED]: '⌛',
  [NOTIFICATION_TYPES.DONATION_RELEASED]: '↩️',
  [NOTIFICATION_TYPES.VERIFICATION_UPDATED]: '✅',
};

// /ngo/notifications: everything the app told this NGO (new food nearby, cancellations, ...).
export default function NgoNotifications() {
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [actionError, setActionError] = useState('');
  const { data, error, loading, reload, setData } = useAsync(
    () => getNotifications({ page, limit: PAGE_SIZE, unreadOnly }),
    [page, unreadOnly]
  );

  // A new notification arrived while this page is open: show it straight away.
  useSocketEvent(SOCKET_EVENTS.NOTIFICATION_NEW, () => {
    if (page === 1) reload();
  });

  const markRead = async (n) => {
    if (n.isRead) return;
    // Update the screen first, then tell the server.
    setData((d) => ({ ...d, items: d.items.map((x) => (x._id === n._id ? { ...x, isRead: true } : x)) }));
    try {
      await markNotificationRead(n._id);
    } catch (err) {
      setActionError(getErrorMessage(err));
    }
  };

  const markAll = async () => {
    setActionError('');
    try {
      await markAllNotificationsRead();
      reload();
    } catch (err) {
      setActionError(getErrorMessage(err));
    }
  };

  const items = data?.items ?? [];

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Notifications</h1>
          <p className="mt-1 text-sm text-gray-600">New food nearby, cancellations and account updates.</p>
        </div>
        <Button variant="secondary" onClick={markAll} className="px-3 py-1.5">
          Mark all as read
        </Button>
      </div>

      <label className="mt-4 inline-flex items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={unreadOnly}
          onChange={(e) => {
            setUnreadOnly(e.target.checked);
            setPage(1);
          }}
          className="h-4 w-4 accent-green-600"
        />
        Show unread only
      </label>

      <section className="mt-4" aria-live="polite">
        <Alert tone="error" className="mb-3">{error || actionError}</Alert>
        {!error && loading && !data && <p className="text-gray-500">Loading...</p>}
        {!error && data && items.length === 0 && (
          <EmptyState title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}>
            You&apos;ll be told here when food is posted near you or a donor cancels your claim.
          </EmptyState>
        )}

        {items.length > 0 && (
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
            {items.map((n) => {
              const donationId = n.data?.donationId;
              const body = (
                <div className="flex gap-3">
                  <span className="text-xl" aria-hidden>{ICONS[n.type] ?? '🔔'}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`break-words ${n.isRead ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>
                        {n.title}
                      </p>
                      {!n.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
                    </div>
                    <p className="mt-0.5 break-words text-sm text-gray-600">{n.message}</p>
                    <p className="mt-1 text-xs text-gray-400">{formatDateTime(n.createdAt)}</p>
                  </div>
                </div>
              );
              return (
                <li key={n._id} className={n.isRead ? '' : 'bg-green-50/50'}>
                  {donationId ? (
                    <Link to={`/ngo/donations/${donationId}`} onClick={() => markRead(n)} className="block p-4 hover:bg-gray-50">
                      {body}
                    </Link>
                  ) : (
                    <button type="button" onClick={() => markRead(n)} className="block w-full p-4 text-left hover:bg-gray-50">
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {data && (
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            disabled={loading}
            onChange={setPage}
          />
        )}
      </section>
    </main>
  );
}
