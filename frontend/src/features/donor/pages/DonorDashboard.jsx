import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DevTokenPanel from '../components/DevTokenPanel.jsx';
import RawRequestPanel from '../components/RawRequestPanel.jsx';
import LiveEventsBox from '../components/LiveEventsBox.jsx';
import useDonorSocket from '../hooks/useDonorSocket.js';
import { getUnreadCount } from '../api/donor.api.js';
import { SOCKET_EVENTS } from '../../../constants/index.js';

// Donor landing page (/donor): links, unread badge, live events and the dev token panel.
const LINKS = [
  ['/donor/donations/new', 'Post a donation', 'Pre-filled form plus a raw JSON request box.'],
  ['/donor/donations', 'My donations', 'Filter by status, sort and page through your posts.'],
];

export default function DonorDashboard() {
  const [unread, setUnread] = useState(null);

  const refreshUnread = () =>
    getUnreadCount()
      .then((res) => setUnread(res.data.data.count))
      .catch(() => setUnread(null));

  useEffect(() => {
    refreshUnread();
  }, []);

  const live = useDonorSocket({
    onEvent: (event) => {
      if (event === SOCKET_EVENTS.NOTIFICATION_NEW) refreshUnread();
    },
  });

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="text-2xl font-bold text-brand-dark">Donor Dashboard</h1>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {LINKS.map(([to, title, text]) => (
          <Link key={to} to={to} className="rounded-lg border border-gray-200 bg-white p-4 hover:border-green-600">
            <h2 className="font-semibold">{title}</h2>
            <p className="text-sm text-gray-600">{text}</p>
          </Link>
        ))}
        <Link to="/donor/notifications" className="rounded-lg border border-gray-200 bg-white p-4 hover:border-green-600">
          <h2 className="flex items-center gap-2 font-semibold">
            Notifications
            {unread > 0 && (
              <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{unread}</span>
            )}
          </h2>
          <p className="text-sm text-gray-600">
            {unread === null ? 'Save a token to see your alerts.' : `${unread} unread`}
          </p>
        </Link>
      </div>

      <LiveEventsBox {...live} />
      <DevTokenPanel />
      <RawRequestPanel presets={[{ label: 'GET my donations', method: 'GET', path: '/donor/donations' }]} />
    </main>
  );
}
