import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { getUnreadCount } from '@/api/notifications.api.js';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import { SOCKET_EVENTS } from '@/constants/index.js';

/**
 * Bell icon with the unread count. Goes up live when a notification arrives
 * (inside a SocketProvider) and is re-checked whenever the page changes.
 *   <NotificationBell to="/ngo/notifications" />
 */
export default function NotificationBell({ to }) {
  const [count, setCount] = useState(0);
  const { pathname } = useLocation();

  useEffect(() => {
    let active = true;
    getUnreadCount()
      .then((n) => active && setCount(n))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  useSocketEvent(SOCKET_EVENTS.NOTIFICATION_NEW, () => setCount((n) => n + 1));

  return (
    <Link
      to={to}
      className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100"
      aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden>
        <path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0a3 3 0 1 1-6 0" />
      </svg>
      {count > 0 && (
        <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-semibold leading-5 text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
