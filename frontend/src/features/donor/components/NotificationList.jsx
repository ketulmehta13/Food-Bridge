import { Link } from 'react-router-dom';
import Button from '@/components/ui/Button.jsx';
import { formatDateTime } from '@/utils/format.js';
import { NOTIFICATION_TYPES } from '@/constants/index.js';

/**
 * Notifications as a list. Unread ones have a "New" label (not only a colour).
 * onMarkRead(id) is optional: without it no "Mark read" buttons are shown.
 * busyId: the notification being marked (its button shows a spinner).
 */
export default function NotificationList({ items, onMarkRead, busyId }) {
  return (
    <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
      {items.map((n) => {
        const donationId = n.data?.donationId;
        return (
          <li key={n._id} className={`flex items-start gap-3 p-3 sm:p-4 ${n.isRead ? '' : 'bg-brand-light/40'}`}>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-medium text-gray-900">
                {!n.isRead && (
                  <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">New</span>
                )}
                {n.title}
              </p>
              <p className="mt-0.5 text-sm text-gray-600">{n.message}</p>
              <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-gray-500">
                <span>{formatDateTime(n.createdAt)}</span>
                {donationId && (
                  <Link to={`/donor/donations/${donationId}`} className="font-medium text-brand-dark underline">
                    Open donation
                  </Link>
                )}
                {n.type === NOTIFICATION_TYPES.MONTHLY_IMPACT && (
                  <Link to="/donor" className="font-medium text-brand-dark underline">
                    See your impact
                  </Link>
                )}
              </p>
            </div>
            {onMarkRead && !n.isRead && (
              <Button
                variant="secondary"
                className="shrink-0 px-2 py-1 text-xs"
                loading={busyId === n._id}
                onClick={() => onMarkRead(n._id)}
              >
                Mark read
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
