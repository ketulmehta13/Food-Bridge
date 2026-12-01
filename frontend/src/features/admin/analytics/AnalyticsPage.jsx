import { useSearchParams } from 'react-router-dom';
import Alert from '@/components/ui/Alert.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONATION_STATUS as S } from '@/constants/index.js';
import { getAnalytics } from './analytics.api.js';
import ChartCard from './components/ChartCard.jsx';
import StackedBars from './components/StackedBars.jsx';
import LineChart from './components/LineChart.jsx';
import GroupedBars from './components/GroupedBars.jsx';
import BarList from './components/BarList.jsx';
import KpiTile from './components/KpiTile.jsx';
import { bucketLabel, formatMinutes, formatNumber } from './components/chartUtils.js';
import './components/charts.css';

// Admin analytics (/admin/analytics). Owner: Jay. Plain SVG charts, no chart library.
// The range lives in the URL (?range=90d). Buckets are India-time days / weeks / months.

const RANGES = [
  { value: '30d', label: 'Last 30 days', unit: 'day' },
  { value: '90d', label: 'Last 13 weeks', unit: 'week' },
  { value: '12m', label: 'Last 12 months', unit: 'month' },
];
const UNIT_WORD = { day: 'day', week: 'week', month: 'month' };

// Donation lifecycle order = stacking order = fixed categorical slot order (validated palette).
const STATUS_SERIES = [
  { key: S.AVAILABLE, label: 'Available', color: 'var(--viz-1)' },
  { key: S.CLAIMED, label: 'Claimed', color: 'var(--viz-2)' },
  { key: S.PICKED_UP, label: 'Picked up', color: 'var(--viz-3)' },
  { key: S.DISTRIBUTED, label: 'Distributed', color: 'var(--viz-4)' },
  { key: S.EXPIRED, label: 'Expired', color: 'var(--viz-5)' },
  { key: S.CANCELLED, label: 'Cancelled', color: 'var(--viz-6)' },
];
const USER_SERIES = [
  { key: 'DONOR', label: 'New donors', color: 'var(--viz-1)' },
  { key: 'NGO', label: 'New NGOs', color: 'var(--viz-2)' },
];

const ChartSkeleton = () => <div className="h-72 animate-pulse rounded-lg bg-gray-100" aria-hidden />;

export default function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const range = RANGES.find((r) => r.value === params.get('range')) ?? RANGES[0];
  const { data: a, error, loading } = useAsync(() => getAnalytics(range.value), [range.value]);
  const unit = range.unit;
  const per = UNIT_WORD[unit];
  const label = (key) => bucketLabel(key, unit, true);

  return (
    <main className="fb-viz mx-auto max-w-6xl space-y-6 px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Analytics</h1>
          <p className="mt-1 text-sm text-gray-600">How food moves through FoodBridge. Times and days are India time.</p>
        </div>
        <div role="group" aria-label="Time range" className="inline-flex overflow-hidden rounded-md border border-gray-300">
          {RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={r.value === range.value}
              onClick={() => setParams(r.value === '30d' ? {} : { range: r.value })}
              className={`px-3 py-1.5 text-sm font-medium ${r.value === range.value ? 'bg-brand-light text-brand-dark' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      <dl className={`grid grid-cols-2 gap-3 lg:grid-cols-4 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
        {loading && !a ? (
          Array.from({ length: 4 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-gray-100" aria-hidden />)
        ) : (
          a && (
            <>
              <KpiTile
                label="Fulfilment rate"
                value={a.fulfilment.rate == null ? '—' : `${Math.round(a.fulfilment.rate * 100)}%`}
                hint={`${a.fulfilment.distributed} distributed of ${a.fulfilment.distributed + a.fulfilment.expired + a.fulfilment.cancelled} closed (rest expired or cancelled)`}
              />
              <KpiTile label="Avg. time to claim" value={formatMinutes(a.averages.minutesToClaim)} hint={`Posted → first claim, ${a.averages.claimsMeasured} donations`} />
              <KpiTile label="Avg. time to pickup" value={formatMinutes(a.averages.minutesToPickup)} hint={`Claim → pickup, ${a.averages.pickupsMeasured} pickups`} />
              <KpiTile label="NGO no-shows" value={formatNumber(a.totals.noShows)} hint="Claims released because the NGO did not come" />
            </>
          )
        )}
      </dl>

      {loading && !a && (
        <div className="grid gap-6 lg:grid-cols-2">
          <ChartSkeleton />
          <ChartSkeleton />
        </div>
      )}

      {a && (
        <div className={`grid gap-6 lg:grid-cols-2 ${loading ? 'opacity-60' : ''}`}>
          <ChartCard
            title={`Donations posted per ${per}, by current status`}
            subtitle={`${formatNumber(a.totals.posted)} donations in this range`}
            legend={STATUS_SERIES}
            table={{
              columns: [range.unit === 'month' ? 'Month' : range.unit === 'week' ? 'Week' : 'Day', ...STATUS_SERIES.map((s) => s.label), 'Total'],
              rows: a.donationsByStatus.map((r) => [label(r.bucket), ...STATUS_SERIES.map((s) => r[s.key]), r.total]),
            }}
          >
            <StackedBars rows={a.donationsByStatus} series={STATUS_SERIES} unit={unit} ariaLabel={`Stacked bar chart of donations posted per ${per}, split by status`} />
          </ChartCard>

          <ChartCard
            title={`Meals saved per ${per}`}
            subtitle={`${formatNumber(a.totals.meals)} meals and ${formatNumber(a.totals.kg, 2)} kg of food distributed`}
            table={{
              columns: [per.charAt(0).toUpperCase() + per.slice(1), 'Meals', 'Kg', 'Distributions'],
              rows: a.saved.map((r) => [label(r.bucket), r.meals, r.kg, r.distributed]),
            }}
          >
            <LineChart
              rows={a.saved}
              valueKey="meals"
              unit={unit}
              ariaLabel={`Line chart of meals saved per ${per}`}
              tooltipRows={(r) => [['Meals', r.meals], ['Food', `${formatNumber(r.kg, 2)} kg`], ['Distributions', r.distributed]]}
            />
          </ChartCard>

          <ChartCard
            title="Top cities by meals saved"
            subtitle="Where distributed food went in this range"
            table={a.topCities.length ? { columns: ['City', 'Meals', 'Kg'], rows: a.topCities.map((c) => [c.city, c.meals, c.kg]) } : undefined}
          >
            <BarList items={a.topCities.map((c) => ({ label: c.city, value: c.meals, detail: `· ${formatNumber(c.kg, 2)} kg` }))} unit="meals" />
          </ChartCard>

          <ChartCard
            title={`New accounts per ${per}`}
            subtitle="Donors and NGOs who signed up"
            legend={USER_SERIES}
            table={{
              columns: [per.charAt(0).toUpperCase() + per.slice(1), 'New donors', 'New NGOs'],
              rows: a.newUsers.map((r) => [label(r.bucket), r.DONOR, r.NGO]),
            }}
          >
            <GroupedBars rows={a.newUsers} series={USER_SERIES} unit={unit} ariaLabel={`Grouped bar chart of new donors and NGOs per ${per}`} />
          </ChartCard>
        </div>
      )}
    </main>
  );
}
