import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import { getGlobalImpact } from './home.api.js';
import useCountUp from './useCountUp.js';
import useVisibleInterval from './useVisibleInterval.js';
import { container, linkButton } from './styles.js';

// Live platform totals (public endpoint). Refreshes every minute while the tab is visible.
// A failed request never breaks the page: the numbers are hidden behind a calm message,
// and a later successful refresh brings them back.

const REFRESH_MS = 60 * 1000;

const COUNTERS = [
  { id: 'mealsSaved', label: 'Meals saved', unit: '', decimals: 0 },
  { id: 'kgSaved', label: 'Food saved', unit: 'kg', decimals: 0 },
  { id: 'co2AvoidedKg', label: 'CO₂ avoided (est.)', unit: 'kg', decimals: 0 },
  { id: 'citiesServed', label: 'Cities served', unit: '', decimals: 0, noMonth: true },
];

const format = (n, decimals) =>
  Number(n ?? 0).toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: 0 });

function Counter({ label, unit, decimals, value, monthValue, noMonth }) {
  const shown = useCountUp(Math.round(value ?? 0));
  return (
    <div className="flex h-32 flex-col justify-center rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:h-36 sm:p-5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="mt-1">
        {/* The animated digits are hidden from screen readers; they hear the final value once. */}
        <span className="sr-only">
          {format(value, decimals)} {unit}
        </span>
        <span aria-hidden className="text-3xl font-bold tabular-nums text-brand-dark sm:text-4xl">
          {format(shown, decimals)}
        </span>
        {unit && (
          <span aria-hidden className="ml-1 text-base font-semibold text-gray-600">
            {unit}
          </span>
        )}
        <span className="mt-1 block text-xs text-gray-500">
          {noMonth ? 'Where food has been shared' : `This month: ${format(monthValue, decimals)}${unit ? ` ${unit}` : ''}`}
        </span>
      </dd>
    </div>
  );
}

function CounterSkeleton() {
  return <div className="h-32 animate-pulse rounded-lg border border-gray-200 bg-gray-100 sm:h-36" aria-hidden />;
}

export default function ImpactCounters() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const result = await getGlobalImpact();
      if (!mounted.current) return;
      setData(result);
      setFailed(false);
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  useVisibleInterval(load, REFRESH_MS);

  const nothingYet = data && data.allTime.mealsSaved === 0 && data.allTime.donationsCount === 0;
  const { user, loading: authLoading } = useAuth();
  const showJoin = !authLoading && !user; // sign-up button is for visitors only

  return (
    <section aria-labelledby="impact-title" className="py-12 sm:py-16">
      <div className={container}>
        <h2 id="impact-title" className="text-2xl font-bold text-gray-900 sm:text-3xl">
          Impact so far
        </h2>
        <p className="mt-2 text-gray-600">Live totals from every donation that reached people. Updated every minute.</p>

        <div className="mt-6" aria-live="polite" aria-busy={loading}>
          {loading && !data && (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {COUNTERS.map((c) => (
                <CounterSkeleton key={c.id} />
              ))}
              <span className="sr-only">Loading impact numbers…</span>
            </div>
          )}

          {failed && !data && (
            <p className="rounded-lg border border-gray-200 bg-white p-5 text-gray-600">
              Live numbers are taking a break right now. Please check back in a minute.
            </p>
          )}

          {nothingYet && (
            <div className="rounded-lg border border-dashed border-gray-300 bg-white px-4 py-8 text-center">
              <p className="text-lg font-semibold text-gray-900">The first meals are waiting to be shared.</p>
              <p className="mt-1 text-gray-600">Post your surplus food today and be the first name on the board.</p>
              {showJoin && (
                <Link to="/register" className={`${linkButton.primary} mt-4`}>
                  Donate surplus food
                </Link>
              )}
            </div>
          )}

          {data && !nothingYet && (
            <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {COUNTERS.map((c) => (
                <Counter
                  key={c.id}
                  {...c}
                  value={c.id === 'citiesServed' ? data.citiesServed : data.allTime[c.id]}
                  monthValue={data.thisMonth[c.id]}
                />
              ))}
            </dl>
          )}
        </div>
        {data && !nothingYet && (
          <p className="mt-3 text-xs text-gray-500">
            Meals are the servings donors report. CO₂ is an estimate of the emissions avoided when food is eaten instead of wasted.
          </p>
        )}
      </div>
    </section>
  );
}
