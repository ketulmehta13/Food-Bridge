import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import useAsync from '@/hooks/useAsync.js';
import { SOCKET_EVENTS } from '@/constants/index.js';
import { getErrorMessage } from '@/utils/apiError.js';
import { getNotifications, markAllNotificationsRead, markNotificationRead } from '../api/donor.api.js';
import NotificationList from '../components/NotificationList.jsx';
import { SkeletonCards } from '../components/Skeleton.jsx';

// My notifications (/donor/notifications): All / Unread, mark one or all read, pages.
const PAGE_SIZE = 10;
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
];

export default function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const unreadOnly = params.get('filter') === 'unread';
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);

  const { data, error, loading, reload } = useAsync(
    () => getNotifications({ page, limit: PAGE_SIZE, unreadOnly }),
    [page, unreadOnly]
  );
  useSocketEvent(SOCKET_EVENTS.NOTIFICATION_NEW, reload);

  const [busyId, setBusyId] = useState(null); // one id, or 'all'
  const [actionError, setActionError] = useState('');

  const go = (filter, nextPage = 1) => {
    const next = new URLSearchParams();
    if (filter === 'unread') next.set('filter', 'unread');
    if (nextPage > 1) next.set('page', String(nextPage));
    setParams(next);
  };

  const run = async (key, call) => {
    setBusyId(key);
    setActionError('');
    try {
      await call();
      await reload();
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const items = data?.items ?? [];
  const hasUnread = items.some((n) => !n.isRead);

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Notifications</h1>
        <Button
          variant="secondary"
          loading={busyId === 'all'}
          disabled={!hasUnread || busyId !== null}
          onClick={() => run('all', markAllNotificationsRead)}
        >
          Mark all as read
        </Button>
      </div>

      <div role="group" aria-label="Show" className="mt-4 inline-flex overflow-hidden rounded-md border border-gray-300">
        {FILTERS.map((f) => {
          const active = (f.key === 'unread') === unreadOnly;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={active}
              onClick={() => go(f.key)}
              className={`px-4 py-1.5 text-sm font-medium ${active ? 'bg-brand-light text-brand-dark' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4 space-y-3">
        {(error || actionError) && <Alert tone="error">{actionError || error}</Alert>}
        {loading && !data && <SkeletonCards count={4} className="h-16" />}
        {data && items.length === 0 && (
          <EmptyState title={unreadOnly ? 'You are all caught up' : 'No notifications yet'}>
            {unreadOnly ? 'No unread notifications.' : 'You will be told here when an NGO claims or collects your food.'}
          </EmptyState>
        )}
        {items.length > 0 && (
          <NotificationList
            items={items}
            busyId={busyId}
            onMarkRead={(nid) => run(nid, () => markNotificationRead(nid))}
          />
        )}
        {data?.pagination && (
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            disabled={loading}
            onChange={(p) => go(unreadOnly ? 'unread' : 'all', p)}
          />
        )}
      </div>
    </main>
  );
}
