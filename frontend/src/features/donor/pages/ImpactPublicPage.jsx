import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getGlobalImpact, getLeaderboard, describeError } from '../api/donor.api.js';
import ApiResult from '../components/ApiResult.jsx';
import ImpactCards from '../components/ImpactCards.jsx';
import RawRequestPanel from '../components/RawRequestPanel.jsx';

// Test page for the PUBLIC impact endpoints (/donor/impact-public): no login needed.

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function ImpactPublicPage() {
  const [global, setGlobal] = useState(null);
  const [month, setMonth] = useState(thisMonth);
  const [type, setType] = useState('DONOR');
  const [board, setBoard] = useState(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    getGlobalImpact()
      .then((res) => setGlobal(res.data.data))
      .catch((err) => setError(describeError(err)));
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getLeaderboard({ type, month, limit: 10 })
      .then((res) => active && setBoard(res.data))
      .catch((err) => active && (setError(describeError(err)), setBoard(undefined)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [type, month]);

  const items = board?.data?.items ?? [];

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Link to="/donor" className="text-sm text-blue-700 hover:underline">← Donor dashboard</Link>
      <h1 className="mt-2 text-2xl font-bold">Public impact</h1>
      <p className="text-sm text-gray-600">These endpoints are public: no login, rate-limited by IP, no personal data.</p>

      {global && (
        <section className="mt-4">
          <ImpactCards allTime={global.allTime} thisMonth={global.thisMonth} />
          <p className="mt-2 text-sm text-gray-700">Cities served: <b>{global.citiesServed}</b></p>
        </section>
      )}

      <section className="mt-6 rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <h2 className="font-semibold">Leaderboard</h2>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded border border-gray-300 px-2 py-1" />
          <div className="flex overflow-hidden rounded border border-gray-300">
            {['DONOR', 'NGO'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={`px-3 py-1 ${type === t ? 'bg-green-700 text-white' : 'bg-white'}`}
              >
                {t === 'DONOR' ? 'Donors' : 'NGOs'}
              </button>
            ))}
          </div>
        </div>

        <table className="mt-3 w-full text-left text-sm">
          <thead className="text-gray-600">
            <tr><th className="py-1">#</th><th>Name</th><th>{type === 'DONOR' ? 'Category' : 'City'}</th><th className="text-right">Meals</th><th className="text-right">Kg</th></tr>
          </thead>
          <tbody>
            {!loading && items.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-gray-500">No entries for this month.</td></tr>}
            {items.map((r) => (
              <tr key={r.rank} className="border-t border-gray-100">
                <td className="py-1">{r.rank}</td>
                <td>{r.displayName}</td>
                <td>{(type === 'DONOR' ? r.category : r.city) ?? '—'}</td>
                <td className="text-right">{r.mealsSaved}</td>
                <td className="text-right">{r.kgSaved}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <ApiResult loading={loading} error={error} data={board} />

      <RawRequestPanel
        presets={[
          { label: 'GET global', method: 'GET', path: '/impact/global' },
          { label: 'GET leaderboard NGO', method: 'GET', path: '/impact/leaderboard?type=NGO' },
          { label: 'month 2026-13 (attack)', method: 'GET', path: '/impact/leaderboard?type=DONOR&month=2026-13' },
          { label: 'type[$ne] (attack)', method: 'GET', path: '/impact/leaderboard?type[$ne]=X' },
          { label: 'limit=21 (attack)', method: 'GET', path: '/impact/leaderboard?type=DONOR&limit=21' },
        ]}
      />
    </main>
  );
}
