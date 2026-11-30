import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import { getMyClaims } from '@/features/ngo/api/ngo.api.js';
import { getMyImpact } from '@/api/impact.api.js';
import VerificationBanner from '@/features/ngo/components/VerificationBanner.jsx';
import Card from '@/components/ui/Card.jsx';
import useAsync from '@/hooks/useAsync.js';
import { DONATION_STATUS } from '@/constants/index.js';

const S = DONATION_STATUS;

// NGO landing page (/ngo): verification status, claim numbers and shortcuts.
export default function NgoDashboard() {
  const { user } = useAuth();
  // limit=1: we only need the per-status counts here.
  const { data } = useAsync(() => getMyClaims({ limit: 1 }), []);
  const { data: impact } = useAsync(() => getMyImpact(), []);
  const counts = data?.counts ?? {};

  const stats = [
    { label: 'To pick up', value: counts[S.CLAIMED] ?? 0, to: '/ngo/claims' },
    { label: 'Picked up', value: counts[S.PICKED_UP] ?? 0, to: '/ngo/claims?status=PICKED_UP' },
    { label: 'Distributed', value: counts[S.DISTRIBUTED] ?? 0, to: '/ngo/claims?status=DISTRIBUTED' },
    { label: 'People fed', value: data?.totals?.peopleFed ?? 0, to: '/ngo/claims?status=DISTRIBUTED' },
  ];

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <h1 className="break-words text-2xl font-bold text-brand-dark">{user.ngoProfile?.orgName}</h1>
      <p className="mt-1 text-gray-600">Welcome, {user.name}</p>

      <VerificationBanner user={user} className="mt-6" />

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {stats.map((s) => (
          <Link
            key={s.label}
            to={s.to}
            className="rounded-lg border border-gray-200 bg-white p-3 text-center shadow-sm hover:border-brand sm:p-4"
          >
            <p className="text-2xl font-bold text-gray-900 sm:text-3xl">{data ? s.value : '–'}</p>
            <p className="mt-1 text-xs text-gray-600 sm:text-sm">{s.label}</p>
          </Link>
        ))}
      </div>

      {/* Impact (counted when a donation is marked distributed). Hidden until there is some. */}
      {impact?.allTime?.donationsCount > 0 && (
        <Card title="Your impact" subtitle="All time, from food your NGO distributed" className="mt-6">
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              ['Meals saved', impact.allTime.mealsSaved.toLocaleString()],
              ['Food saved', `${impact.allTime.kgSaved.toLocaleString()} kg`],
              ['CO₂ avoided', `${impact.allTime.co2AvoidedKg.toLocaleString()} kg`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-md bg-green-50 p-3">
                <dd className="text-lg font-bold text-green-800 sm:text-2xl">{value}</dd>
                <dt className="mt-0.5 text-xs text-gray-600 sm:text-sm">{label}</dt>
              </div>
            ))}
          </dl>
        </Card>
      )}

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card title="Find food nearby">
          <p className="text-sm text-gray-600">See surplus food available for pickup within your service radius.</p>
          <Link to="/ngo/donations" className="mt-3 inline-block text-sm font-semibold text-brand-dark hover:underline">
            Browse donations →
          </Link>
        </Card>
        <Card title="Your organisation profile">
          <p className="text-sm text-gray-600">
            Keep your contact details, location and service radius up to date so donors can reach you.
          </p>
          <Link to="/ngo/profile" className="mt-3 inline-block text-sm font-semibold text-brand-dark hover:underline">
            View / edit profile →
          </Link>
        </Card>
      </div>
    </main>
  );
}
