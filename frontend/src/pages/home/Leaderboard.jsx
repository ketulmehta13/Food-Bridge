import { useEffect, useId, useState } from 'react';
import { USER_TYPES } from '@/constants/index.js';
import { label } from '@/utils/format.js';
import { getLeaderboard } from './home.api.js';
import { container } from './styles.js';

// Monthly top 10 of donors or NGOs by meals saved (public endpoint).
// Names are shown exactly as the API returns them ("Anonymous household" stays anonymous).

const MONTHS_SHOWN = 6;
const LIMIT = 10;
const TYPES = [
  { value: USER_TYPES.DONOR, label: 'Donors' },
  { value: USER_TYPES.NGO, label: 'NGOs' },
];

// Impact months are counted in India time on the server; use the same clock here so the
// current month is never "in the future" for the API.
const indiaMonth = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'year').value}-${parts.find((p) => p.type === 'month').value}`;
};

/** The current month and the 5 before it, newest first: [{ value: '2026-12', label: 'December 2026' }]. */
const recentMonths = () => {
  const [year, month] = indiaMonth().split('-').map(Number);
  return Array.from({ length: MONTHS_SHOWN }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    const value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const text = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return { value, label: i === 0 ? `${text} (this month)` : text };
  });
};

function SkeletonRows() {
  return Array.from({ length: 5 }, (_, i) => (
    <tr key={i} aria-hidden>
      <td colSpan={4} className="py-2">
        <div className="h-6 animate-pulse rounded bg-gray-100" />
      </td>
    </tr>
  ));
}

export default function Leaderboard() {
  const monthSelectId = useId();
  const [months] = useState(recentMonths);
  const [month, setMonth] = useState(months[0].value);
  const [type, setType] = useState(USER_TYPES.DONOR);
  const [state, setState] = useState({ loading: true, items: [], failed: false });

  useEffect(() => {
    let active = true;
    setState((s) => ({ ...s, loading: true, failed: false }));
    getLeaderboard({ type, month, limit: LIMIT })
      .then((data) => active && setState({ loading: false, items: data.items, failed: false }))
      .catch(() => active && setState({ loading: false, items: [], failed: true }));
    return () => {
      active = false;
    };
  }, [type, month]);

  const isDonor = type === USER_TYPES.DONOR;
  const monthLabel = months.find((m) => m.value === month)?.label.replace(' (this month)', '');

  return (
    <section aria-labelledby="leaderboard-title" className="border-y border-gray-200 bg-white py-12 sm:py-16">
      <div className={container}>
        <h2 id="leaderboard-title" className="text-2xl font-bold text-gray-900 sm:text-3xl">
          Leaderboard
        </h2>
        <p className="mt-2 text-gray-600">Top {isDonor ? 'donors' : 'NGOs'} by meals saved each month.</p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div role="group" aria-label="Show" className="inline-flex self-start overflow-hidden rounded-md border border-gray-300">
            {TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                aria-pressed={type === t.value}
                onClick={() => setType(t.value)}
                className={`px-4 py-2 text-sm font-medium ${
                  type === t.value ? 'bg-brand-light text-brand-dark' : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div>
            <label htmlFor={monthSelectId} className="mb-1 block text-sm font-medium text-gray-700">
              Month
            </label>
            <select
              id={monthSelectId}
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-light sm:w-60 sm:text-sm"
            >
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-gray-200" aria-live="polite" aria-busy={state.loading}>
          {state.failed ? (
            <p className="p-5 text-gray-600">The leaderboard could not be loaded right now. Please try again in a minute.</p>
          ) : !state.loading && state.items.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="font-semibold text-gray-900">No meals recorded for {monthLabel} yet.</p>
              <p className="mt-1 text-sm text-gray-600">
                {isDonor ? 'Every shared meal counts. Yours could be first.' : 'The first NGO to distribute food this month leads the board.'}
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Top {isDonor ? 'donors' : 'NGOs'} for {monthLabel}, by meals saved
              </caption>
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th scope="col" className="w-12 px-3 py-2 sm:px-4">
                    #
                  </th>
                  <th scope="col" className="px-3 py-2 sm:px-4">
                    Name
                  </th>
                  <th scope="col" className="hidden px-3 py-2 sm:table-cell sm:px-4">
                    {isDonor ? 'Type' : 'City'}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right sm:px-4">
                    Meals
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {state.loading ? (
                  <SkeletonRows />
                ) : (
                  state.items.map((row) => {
                    const detail = isDonor ? label(row.category) : row.city;
                    return (
                      <tr key={row.rank}>
                        <td className="px-3 py-2.5 font-semibold text-gray-500 sm:px-4">{row.rank}</td>
                        <td className="px-3 py-2.5 sm:px-4">
                          <span className="font-medium text-gray-900">{row.displayName}</span>
                          {detail && <span className="block text-xs text-gray-500 sm:hidden">{detail}</span>}
                        </td>
                        <td className="hidden px-3 py-2.5 text-gray-600 sm:table-cell sm:px-4">{detail || '—'}</td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-gray-900 sm:px-4">
                          {row.mealsSaved.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}
