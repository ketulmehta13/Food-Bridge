import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import Card from '@/components/ui/Card.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import StatusBadge from '@/components/shared/StatusBadge.jsx';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONATION_STATUS, SOCKET_EVENTS } from '@/constants/index.js';
import { getDonorSummary, getMyImpact, getNotifications } from '../api/donor.api.js';
import useDonationEvents from '../hooks/useDonationEvents.js';
import ImpactCards from '../components/ImpactCards.jsx';
import MonthlyBars from '../components/MonthlyBars.jsx';
import DonationCard from '../components/DonationCard.jsx';
import NotificationList from '../components/NotificationList.jsx';
import Skeleton, { SkeletonCards } from '../components/Skeleton.jsx';

// Donor home (/donor): impact, status counts, active donations with their next step,
// latest notifications. Refreshes itself when a donation changes live.

const primaryLink =
  'inline-flex items-center justify-center rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** The next thing the donor should do for an active donation. */
const nextAction = (d) =>
  d.status === DONATION_STATUS.CLAIMED ? (
    <Link to={`/donor/donations/${d._id}#otp`} className="text-sm font-semibold text-brand-dark underline">
      NGO is coming: share the pickup code (OTP)
    </Link>
  ) : (
    <span className="text-sm text-gray-600">Waiting for an NGO to claim it</span>
  );

export default function DonorDashboard() {
  const { user } = useAuth();

  const overview = useAsync(async () => {
    const [summary, impact] = await Promise.all([getDonorSummary(), getMyImpact()]);
    return { summary, impact };
  }, []);
  const latest = useAsync(() => getNotifications({ limit: 5 }), []);

  const { reload: reloadOverview } = overview;
  const { reload: reloadLatest } = latest;
  const refreshAll = useCallback(() => {
    reloadOverview();
    reloadLatest();
  }, [reloadOverview, reloadLatest]);

  useDonationEvents(refreshAll);
  useSocketEvent(SOCKET_EVENTS.NOTIFICATION_NEW, reloadLatest);

  const summary = overview.data?.summary;
  const impact = overview.data?.impact;
  const firstLoad = overview.loading && !overview.data;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:py-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {greeting()}, {user.name?.split(' ')[0] || 'there'}
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            {user.donorProfile?.businessName ? `${user.donorProfile.businessName} · ` : ''}Thank you for sharing food instead of wasting it.
          </p>
        </div>
        <Link to="/donor/donations/new" className={primaryLink}>
          + Post surplus food
        </Link>
      </div>

      {overview.error && <Alert tone="error">{overview.error}</Alert>}

      <section aria-labelledby="impact-title">
        <h2 id="impact-title" className="mb-2 font-semibold text-gray-900">
          Your impact
        </h2>
        {firstLoad ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="status" aria-label="Loading">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
        ) : (
          impact && (
            <>
              <ImpactCards allTime={impact.allTime} thisMonth={impact.thisMonth} />
              <Card title="Meals saved, last 6 months" className="mt-3">
                <MonthlyBars months={impact.last6Months} />
              </Card>
            </>
          )
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section aria-labelledby="active-title" className="lg:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="active-title" className="font-semibold text-gray-900">
              Active donations
            </h2>
            <Link to="/donor/donations" className="text-sm font-medium text-brand-dark underline">
              See all
            </Link>
          </div>
          {firstLoad && <SkeletonCards count={2} />}
          {summary && summary.activeDonations.length === 0 && (
            <EmptyState
              title="Nothing active right now"
              action={
                <Link to="/donor/donations/new" className={primaryLink}>
                  Post surplus food
                </Link>
              }
            >
              Have food left over? Post it and nearby NGOs are alerted at once.
            </EmptyState>
          )}
          {summary && summary.activeDonations.length > 0 && (
            <ul className="space-y-3">
              {summary.activeDonations.map((d) => (
                <li key={d._id}>
                  <DonationCard donation={d} action={nextAction(d)} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <Card title="All donations by status">
          {firstLoad && <Skeleton className="h-40" />}
          {summary && (
            <ul className="space-y-2 text-sm">
              {Object.values(DONATION_STATUS).map((s) => (
                <li key={s} className="flex items-center justify-between">
                  <StatusBadge status={s} />
                  <span className="font-semibold text-gray-900">{summary.countsByStatus[s] ?? 0}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <section aria-labelledby="latest-title">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="latest-title" className="font-semibold text-gray-900">
            Latest notifications
          </h2>
          <Link to="/donor/notifications" className="text-sm font-medium text-brand-dark underline">
            See all
          </Link>
        </div>
        {latest.error && <Alert tone="error">{latest.error}</Alert>}
        {latest.loading && !latest.data && <SkeletonCards count={2} className="h-16" />}
        {latest.data && latest.data.items.length === 0 && (
          <EmptyState title="No notifications yet">You will be told here when an NGO claims or collects your food.</EmptyState>
        )}
        {latest.data && latest.data.items.length > 0 && <NotificationList items={latest.data.items} />}
      </section>
    </main>
  );
}
