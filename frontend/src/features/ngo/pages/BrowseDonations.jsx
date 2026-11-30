import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { getNearbyDonations } from '../api/ngo.api.js';
import DonationCard from '../components/DonationCard.jsx';
import VerificationBanner from '../components/VerificationBanner.jsx';
import Select from '../../../components/ui/Select.jsx';
import Button from '../../../components/ui/Button.jsx';
import { FOOD_TYPES, FOOD_CATEGORIES, VERIFICATION_STATUS } from '../../../constants/index.js';
import { getErrorMessage } from '../../../utils/apiError.js';
import { toOptions } from '../utils/format.js';

const PAGE_SIZE = 10;
const RADIUS_CHOICES = [2, 5, 10, 20, 50, 100];
const SORT_OPTIONS = [
  { value: 'distance', label: 'Closest first' },
  { value: 'bestBefore', label: 'Spoils soonest first' },
  { value: '-createdAt', label: 'Newest first' },
];

// Filters live in the URL (?radiusKm=5&foodType=VEG&page=2), so they survive
// opening a donation and pressing Back, and a filtered list can be shared.
const FILTER_KEYS = ['radiusKm', 'foodType', 'category', 'sort', 'page', 'lat', 'lng'];

export default function BrowseDonations() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);

  // Current filters from the URL (empty values are left out of the API call).
  const query = useMemo(() => {
    const q = { limit: PAGE_SIZE };
    for (const key of FILTER_KEYS) {
      const value = params.get(key);
      if (value) q[key] = value;
    }
    return q;
  }, [params]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getNearbyDonations(query));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  // Change some filters; any filter change goes back to page 1.
  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === '' || value == null) next.delete(key);
      else next.set(key, String(value));
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next);
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError('Your browser does not support location.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        update({ lat: coords.latitude.toFixed(6), lng: coords.longitude.toFixed(6) });
      },
      () => {
        setLocating(false);
        setError('Could not get your location. Please allow location access.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const savedRadius = user.ngoProfile?.serviceRadiusKm ?? 10;
  const radiusOptions = [...new Set([...RADIUS_CHOICES, savedRadius])]
    .sort((a, b) => a - b)
    .map((km) => ({ value: String(km), label: km === savedRadius ? `${km} km (your service radius)` : `${km} km` }));

  const usingCurrent = Boolean(params.get('lat'));
  const pagination = data?.pagination;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Find food</h1>
          <p className="mt-1 text-sm text-gray-600">
            Surplus food available for pickup near{' '}
            {usingCurrent ? 'your current location' : 'your saved location'}
            {data?.search ? ` (within ${data.search.radiusKm} km)` : ''}.
          </p>
        </div>
        <Button variant="secondary" onClick={load} loading={loading} className="px-3 py-1.5">
          Refresh
        </Button>
      </div>

      {user.verificationStatus !== VERIFICATION_STATUS.VERIFIED && (
        <VerificationBanner user={user} className="mt-4" />
      )}

      {/* Filters */}
      <section className="mt-6 grid grid-cols-1 gap-4 rounded-lg border border-gray-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          label="Distance"
          options={radiusOptions}
          value={params.get('radiusKm') ?? String(savedRadius)}
          onChange={(e) => update({ radiusKm: e.target.value === String(savedRadius) ? '' : e.target.value })}
        />
        <Select
          label="Food type"
          placeholder="Any"
          options={toOptions(FOOD_TYPES)}
          value={params.get('foodType') ?? ''}
          onChange={(e) => update({ foodType: e.target.value })}
        />
        <Select
          label="Category"
          placeholder="Any"
          options={toOptions(FOOD_CATEGORIES)}
          value={params.get('category') ?? ''}
          onChange={(e) => update({ category: e.target.value })}
        />
        <Select
          label="Sort by"
          options={SORT_OPTIONS}
          value={params.get('sort') ?? 'distance'}
          onChange={(e) => update({ sort: e.target.value === 'distance' ? '' : e.target.value })}
        />
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
          {usingCurrent ? (
            <Button variant="secondary" onClick={() => update({ lat: '', lng: '' })} className="px-3 py-1.5 text-xs">
              Use my saved location
            </Button>
          ) : (
            <Button variant="secondary" onClick={useCurrentLocation} loading={locating} className="px-3 py-1.5 text-xs">
              Search around my current location
            </Button>
          )}
          {params.toString() && (
            <button type="button" onClick={() => setParams({})} className="text-sm text-gray-600 underline hover:text-gray-900">
              Clear all filters
            </button>
          )}
        </div>
      </section>

      {/* Results */}
      <section className="mt-6" aria-live="polite">
        {error && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        {!error && loading && !data && <p className="text-gray-500">Searching for food nearby...</p>}

        {!error && data && data.items.length === 0 && (
          <div className="rounded-lg border border-dashed border-gray-300 bg-white p-8 text-center">
            <p className="font-medium text-gray-900">No food available nearby right now</p>
            <p className="mt-1 text-sm text-gray-600">
              Try a larger distance, remove filters, or check back later.{' '}
              {!usingCurrent && (
                <>
                  You can also update your location in your <Link to="/ngo/profile" className="text-brand-dark underline">profile</Link>.
                </>
              )}
            </p>
          </div>
        )}

        {!error && data && data.items.length > 0 && (
          <>
            <p className="mb-3 text-sm text-gray-600">
              {pagination.total} donation{pagination.total === 1 ? '' : 's'} found
            </p>
            <div className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
              {data.items.map((d) => (
                <DonationCard key={d._id} donation={d} />
              ))}
            </div>

            {pagination.totalPages > 1 && (
              <nav className="mt-6 flex items-center justify-center gap-3" aria-label="Pages">
                <Button
                  variant="secondary"
                  disabled={pagination.page <= 1 || loading}
                  onClick={() => update({ page: pagination.page - 1 })}
                >
                  ← Previous
                </Button>
                <span className="text-sm text-gray-600">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <Button
                  variant="secondary"
                  disabled={pagination.page >= pagination.totalPages || loading}
                  onClick={() => update({ page: pagination.page + 1 })}
                >
                  Next →
                </Button>
              </nav>
            )}
          </>
        )}
      </section>
    </main>
  );
}
