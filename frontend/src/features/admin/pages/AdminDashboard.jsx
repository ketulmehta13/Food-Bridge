import { Link } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import Card from '@/components/ui/Card.jsx';
import { useSocketEvent } from '@/components/shared/SocketProvider.jsx';
import useAsync from '@/hooks/useAsync.js';
import useVisibleInterval from '@/pages/home/useVisibleInterval.js';
import { SOCKET_EVENTS } from '@/constants/index.js';
import { formatDateTime, label, timeLeft } from '@/utils/format.js';
import { getOverview } from '@/features/admin/donations/donations.api.js';

// Admin overview (/admin). Owner: Jay. Refreshes every minute while the tab is visible and
// whenever a new report arrives.

const REFRESH_MS = 60 * 1000;

const AUDIT_TEXT = {
  NGO_VERIFIED: 'NGO verified',
  NGO_REJECTED: 'NGO rejected',
  USER_SUSPENDED: 'User suspended',
  USER_RESTORED: 'User restored',
  REPORT_RESOLVED: 'Report resolved',
  REPORT_DISMISSED: 'Report dismissed',
  DONATION_CANCELLED_BY_ADMIN: 'Donation removed',
};

/** Where an audit entry's subject can be opened. */
const auditLink = (a) =>
  a.entity === 'Report' ? `/admin/reports?status=&id=${a.entityId}` : a.entity === 'Donation' ? `/admin/donations?id=${a.entityId}` : a.entity === 'User' ? '/admin/users' : null;

function Stat({ to, label: text, value, hint, attention = false }) {
  return (
    <Link
      to={to}
      className={`block rounded-lg border bg-white p-4 shadow-sm transition hover:border-brand ${attention ? 'border-amber-300' : 'border-gray-200'}`}
    >
      <p className="text-sm font-medium text-gray-600">{text}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums text-gray-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </Link>
  );
}

const RUN_STATUS_TEXT = { DONE: 'Finished', RUNNING: 'Running now', FAILED: 'Failed' };

/** "2026-11" -> "November 2026". */
const monthName = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** The last monthly leaderboard / impact digest run (task 14). */
function MonthlyRunCard({ run }) {
  return (
    <Card title="Monthly impact digests" subtitle="Leaderboard thank-yous and impact summaries, sent at 06:00 on the 1st (India time).">
      {!run ? (
        <p className="text-sm text-gray-600">No monthly run yet.</p>
      ) : (
        <>
          <p className="text-sm text-gray-900">
            <b>{monthName(run.month)}</b> · {RUN_STATUS_TEXT[run.status] ?? run.status}
            {run.finishedAt && <span className="text-gray-600"> · {formatDateTime(run.finishedAt)}</span>}
          </p>
          {run.status === 'FAILED' && run.error && <p className="mt-1 text-sm text-red-700">Error: {run.error}</p>}
          {run.stats && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
              {[
                ['Top performers thanked', run.stats.topNotified],
                ['Impact digests', run.stats.digestsSent],
                ['Emails sent', run.stats.emailsSent],
                ['Emails failed', run.stats.emailsFailed],
                ['Skipped (already sent)', run.stats.skippedAlreadySent],
                ['Skipped (email not confirmed)', run.stats.skippedUnverified],
                ['Admins notified', run.stats.adminsNotified],
              ].map(([term, value]) => (
                <div key={term} className="flex justify-between gap-2 border-b border-gray-100 py-1">
                  <dt className="text-gray-600">{term}</dt>
                  <dd className="font-medium tabular-nums text-gray-900">{value ?? 0}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </Card>
  );
}

const StatSkeleton = () => <div className="h-28 animate-pulse rounded-lg bg-gray-100" aria-hidden />;

export default function AdminDashboard() {
  const { data: o, error, loading, reload } = useAsync(getOverview, []);
  useVisibleInterval(reload, REFRESH_MS);
  useSocketEvent(SOCKET_EVENTS.REPORT_NEW, reload);

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Overview</h1>
        <p className="mt-1 text-sm text-gray-600">What needs attention right now. Updates every minute.</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {loading && !o ? (
          Array.from({ length: 6 }, (_, i) => <StatSkeleton key={i} />)
        ) : (
          o && (
            <>
              <Stat to="/admin/verifications" label="NGOs to verify" value={o.pendingVerifications} attention={o.pendingVerifications > 0} hint="Waiting for a decision" />
              <Stat to="/admin/reports" label="Open reports" value={o.openReports} attention={o.openReports > 0} hint="Open + in review" />
              <Stat to="/admin/donations?status=AVAILABLE" label="Available food" value={o.donations.available} hint="Waiting for an NGO" />
              <Stat to="/admin/donations?status=CLAIMED" label="Claimed" value={o.donations.claimed} hint="NGO on the way" />
              <Stat to="/admin/donations?status=PICKED_UP" label="Picked up" value={o.donations.pickedUp} hint="Not yet distributed" />
              <Stat to="/admin/users" label="Suspended users" value={o.suspendedUsers} hint="Donors and NGOs" />
            </>
          )
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Expiring soon" subtitle="Available food with less than 2 hours left and no NGO yet.">
          {loading && !o && <div className="h-24 animate-pulse rounded-md bg-gray-100" aria-hidden />}
          {o && o.expiringUnclaimed.count === 0 && <p className="text-sm text-gray-600">Nothing at risk right now.</p>}
          {o && o.expiringUnclaimed.count > 0 && (
            <>
              <p className="mb-2 text-sm font-medium text-amber-800">
                {o.expiringUnclaimed.count} donation{o.expiringUnclaimed.count === 1 ? '' : 's'} at risk of going to waste
              </p>
              <ul className="divide-y divide-gray-100">
                {o.expiringUnclaimed.soonest.map((d) => (
                  <li key={d._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <Link to={`/admin/donations?id=${d._id}`} className="min-w-0 truncate font-medium text-brand-dark underline">
                      {d.summary}
                    </Link>
                    <span className="shrink-0 text-gray-600">
                      {d.city ?? '—'} · <span className="font-medium text-amber-800">{timeLeft(d.bestBefore).text}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card title="Today" subtitle="Food distributed since midnight (India time).">
          {loading && !o && <div className="h-24 animate-pulse rounded-md bg-gray-100" aria-hidden />}
          {o && (
            <dl className="grid grid-cols-3 gap-3 text-center">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Meals saved</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{o.today.meals.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Food saved</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{o.today.kg.toLocaleString()} kg</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Distributions</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{o.today.distributedCount}</dd>
              </div>
            </dl>
          )}
        </Card>
      </div>

      {o && <MonthlyRunCard run={o.lastMonthlyRun} />}

      <Card title="Recent admin actions" action={<Link to="/admin/analytics" className="text-sm font-medium text-brand-dark underline">See analytics</Link>}>
        {loading && !o && <div className="h-32 animate-pulse rounded-md bg-gray-100" aria-hidden />}
        {o && o.recentAudit.length === 0 && <p className="text-sm text-gray-600">No admin actions yet.</p>}
        {o && o.recentAudit.length > 0 && (
          <ol className="divide-y divide-gray-100">
            {o.recentAudit.map((a) => {
              const to = auditLink(a);
              const text = AUDIT_TEXT[a.action] ?? label(a.action);
              return (
                <li key={a._id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm">
                  <span className="min-w-0">
                    {to ? <Link to={to} className="font-medium text-brand-dark underline">{text}</Link> : <b>{text}</b>}
                    <span className="text-gray-600"> by {a.actor}</span>
                    {a.meta?.reason && <span className="block truncate text-gray-500 sm:inline sm:before:content-['_·_']">{a.meta.reason}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-gray-500">{formatDateTime(a.at)}</span>
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </main>
  );
}
