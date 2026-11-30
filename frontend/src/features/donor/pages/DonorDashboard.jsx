import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DevTokenPanel from '../components/DevTokenPanel.jsx';
import RawRequestPanel from '../components/RawRequestPanel.jsx';
import LiveEventsBox from '../components/LiveEventsBox.jsx';
import ImpactCards from '../components/ImpactCards.jsx';
import MonthlyBars from '../components/MonthlyBars.jsx';
import ExpiryCountdown from '../components/ExpiryCountdown.jsx';
import StatusBadge from '../../../components/shared/StatusBadge.jsx';
import useDonorSocket from '../hooks/useDonorSocket.js';
import { getUnreadCount, getDonorSummary, getMyImpact, describeError } from '../api/donor.api.js';
import { DONATION_STATUS, SOCKET_EVENTS, NOTIFICATION_TYPES } from '../../../constants/index.js';
import { formatDateTime } from '../utils/datetime.js';

// Donor landing page (/donor): impact, status counts, active donations, alerts, dev tools.
const LINKS = [
  ['/donor/donations/new', 'Post a donation', 'Pre-filled form plus a raw JSON request box.'],
  ['/donor/donations', 'My donations', 'Filter by status, sort and page through your posts.'],
  ['/donor/impact-public', 'Public impact', 'Global counters and the leaderboard.'],
];

// Notifications that change the numbers on this page.
const REFRESH_ON = new Set([
  NOTIFICATION_TYPES.DONATION_DISTRIBUTED,
  NOTIFICATION_TYPES.DONATION_CLAIMED,
  NOTIFICATION_TYPES.DONATION_PICKED_UP,
  NOTIFICATION_TYPES.DONATION_EXPIRED,
]);

export default function DonorDashboard() {
  const [unread, setUnread] = useState(null);
  const [summary, setSummary] = useState(null);
  const [impact, setImpact] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    getUnreadCount()
      .then((res) => setUnread(res.data.data.count))
      .catch(() => setUnread(null));
    Promise.all([getDonorSummary(), getMyImpact()])
      .then(([s, i]) => {
        setSummary(s.data.data);
        setImpact(i.data.data);
        setError(null);
      })
      .catch((err) => setError(describeError(err)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const live = useDonorSocket({
    onEvent: (event, payload) => {
      if (event !== SOCKET_EVENTS.NOTIFICATION_NEW) return;
      if (REFRESH_ON.has(payload?.type)) load();
      else getUnreadCount().then((res) => setUnread(res.data.data.count)).catch(() => {});
    },
  });

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <h1 className="text-2xl font-bold text-brand-dark">Donor Dashboard</h1>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {LINKS.map(([to, title, text]) => (
          <Link key={to} to={to} className="rounded-lg border border-gray-200 bg-white p-4 hover:border-green-600">
            <h2 className="font-semibold">{title}</h2>
            <p className="text-sm text-gray-600">{text}</p>
          </Link>
        ))}
        <Link to="/donor/notifications" className="rounded-lg border border-gray-200 bg-white p-4 hover:border-green-600">
          <h2 className="flex items-center gap-2 font-semibold">
            Notifications
            {unread > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{unread}</span>}
          </h2>
          <p className="text-sm text-gray-600">{unread === null ? 'Save a token to see your alerts.' : `${unread} unread`}</p>
        </Link>
      </div>

      {error && <p className="mt-4 text-sm text-red-700">{error.message}</p>}

      {impact && (
        <section className="mt-6">
          <h2 className="mb-2 font-semibold">Your impact</h2>
          <ImpactCards allTime={impact.allTime} thisMonth={impact.thisMonth} />
          <div className="mt-3 rounded-lg border border-gray-200 bg-white p-4">
            <h3 className="mb-2 text-sm font-semibold text-gray-700">Meals saved — last 6 months</h3>
            <MonthlyBars months={impact.last6Months} />
          </div>
        </section>
      )}

      {summary && (
        <section className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="mb-2 font-semibold">Donations by status</h2>
            <ul className="space-y-1 text-sm">
              {Object.values(DONATION_STATUS).map((s) => (
                <li key={s} className="flex items-center justify-between">
                  <StatusBadge status={s} />
                  <span className="font-medium">{summary.countsByStatus[s]}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="mb-2 font-semibold">Active donations</h2>
            {summary.activeDonations.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing active right now.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {summary.activeDonations.map((d) => (
                  <li key={d._id} className="flex items-center justify-between gap-2">
                    <Link to={`/donor/donations/${d._id}`} className="text-blue-700 hover:underline">
                      {d.items.map((i) => i.name).join(', ')} · {d.totalServings} servings
                    </Link>
                    <span className="flex shrink-0 flex-col items-end">
                      <StatusBadge status={d.status} />
                      {d.status === DONATION_STATUS.AVAILABLE ? (
                        <ExpiryCountdown bestBefore={d.bestBefore} />
                      ) : (
                        <span className="text-xs text-gray-500">best before {formatDateTime(d.bestBefore)}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      <LiveEventsBox {...live} />
      <DevTokenPanel />
      <RawRequestPanel
        presets={[
          { label: 'GET summary', method: 'GET', path: '/donor/summary' },
          { label: 'GET my impact', method: 'GET', path: '/impact/me' },
          { label: 'GET summary ?donor= (attack)', method: 'GET', path: '/donor/summary?donor=64b7f0c2a1b2c3d4e5f60718' },
        ]}
      />
    </main>
  );
}
