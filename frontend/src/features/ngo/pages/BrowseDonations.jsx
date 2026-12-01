import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext.jsx';
import { getNearbyDonations } from '@/features/ngo/api/ngo.api.js';
import DonationCard from '@/features/ngo/components/DonationCard.jsx';
import VerificationBanner from '@/features/ngo/components/VerificationBanner.jsx';
import Select from '@/components/ui/Select.jsx';
import Button from '@/components/ui/Button.jsx';
import Alert from '@/components/ui/Alert.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import useAsync from '@/hooks/useAsync.js';
import useGeolocation from '@/hooks/useGeolocation.js';
import { useSocketEvent, useSocketStatus } from '@/components/shared/SocketProvider.jsx';
import MapView from '@/components/shared/MapView.jsx';
import { FOOD_TYPES, FOOD_CATEGORIES, VERIFICATION_STATUS, SOCKET_EVENTS } from '@/constants/index.js';
import { toOptions, formatKm, summarizeItems } from '@/utils/format.js';

const PAGE_SIZE = 10;
const MAP_PAGE_SIZE = 50; // the map shows more donations at once (API maximum)

// Pins in the same ~1 km cell would sit exactly on top of each other: spread them a little
// (about 80 m) around the cell so each stays clickable. Still only the approximate area.
const SPREAD_DEG = 0.0007;
const toMarkers = (items) => {
  const seen = new Map();
  return items
    .filter((d) => d.approxLocation)
    .map((d) => {
      const { lat, lng } = d.approxLocation;
      const key = `${lat},${lng}`;
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      const angle = n * 2.4; // golden-angle-ish spiral
      const r = n === 0 ? 0 : SPREAD_DEG * Math.sqrt(n);
      return {
        id: d._id,
        lat: lat + r * Math.sin(angle),
        lng: lng + r * Math.cos(angle),
        label: `${summarizeItems(d.items)} · ~${formatKm(d.distanceKm)}`,
        href: `/ngo/donations/${d._id}`,
        tone: 'brand',
      };
    });
};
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
  const { locate, locating, error: geoError } = useGeolocation();

  // List or map (?view=map). Not a filter: it is not sent to the API.
  const isMap = params.get('view') === 'map';

  // Current filters from the URL (empty values are left out of the API call).
  const query = useMemo(() => {
    const q = { limit: params.get('view') === 'map' ? MAP_PAGE_SIZE : PAGE_SIZE };
    for (const key of FILTER_KEYS) {
      const value = params.get(key);
      if (value) q[key] = value;
    }
    return q;
  }, [params]);

  const { data, error, loading, reload, setData } = useAsync(() => getNearbyDonations(query), [query]);

  // ---- Live updates ----
  const live = useSocketStatus();
  const [newCount, setNewCount] = useState(0); // new donations posted since the list loaded

  // New food posted within this NGO's service radius: offer to show it.
  useSocketEvent(SOCKET_EVENTS.DONATION_NEW, () => setNewCount((n) => n + 1));

  // Claimed by someone else / cancelled / expired: take it off the list right away.
  useSocketEvent(SOCKET_EVENTS.DONATION_REMOVED, ({ id }) => {
    setData((d) => {
      if (!d?.items.some((item) => item._id === id)) return d;
      const total = Math.max(0, d.pagination.total - 1);
      return {
        ...d,
        items: d.items.filter((item) => item._id !== id),
        pagination: { ...d.pagination, total },
      };
    });
  });

  const showNew = () => {
    setNewCount(0);
    reload();
  };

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

  // Switch list <-> map (back to page 1: the two views use different page sizes).
  const setView = (view) => {
    const next = new URLSearchParams(params);
    if (view === 'map') next.set('view', 'map');
    else next.delete('view');
    next.delete('page');
    setParams(next);
  };

  const searchAroundMe = async () => {
    const pos = await locate();
    if (pos) update(pos);
  };

  const savedRadius = user.ngoProfile?.serviceRadiusKm ?? 10;
  const radiusOptions = [...new Set([...RADIUS_CHOICES, savedRadius])]
    .sort((a, b) => a - b)
    .map((km) => ({ value: String(km), label: km === savedRadius ? `${km} km (your radius)` : `${km} km` }));

  const usingCurrent = Boolean(params.get('lat'));
  const pagination = data?.pagination;

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            Find food
            {live && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800"
                title="New donations appear automatically"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-600" aria-hidden />
                Live
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            Surplus food available for pickup near {usingCurrent ? 'your current location' : 'your saved location'}
            {data?.search ? ` (within ${data.search.radiusKm} km)` : ''}.
          </p>
        </div>
        <Button variant="secondary" onClick={showNew} loading={loading} className="px-3 py-1.5">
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
            <Button variant="secondary" onClick={searchAroundMe} loading={locating} className="px-3 py-1.5 text-xs">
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
      {newCount > 0 && (
        <button
          type="button"
          onClick={showNew}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm font-semibold text-green-800 hover:bg-green-100"
        >
          🍱 {newCount} new donation{newCount === 1 ? '' : 's'} nearby – show
        </button>
      )}

      <section className="mt-6" aria-live="polite">
        <Alert tone="error" className="mb-4">{error || geoError}</Alert>

        {!error && loading && !data && <p className="text-gray-500">Searching for food nearby...</p>}

        {!error && data && data.items.length === 0 && (
          <EmptyState title="No food available nearby right now">
            Try a larger distance, remove filters, or check back later.{' '}
            {!usingCurrent && (
              <>
                You can also update your location in your{' '}
                <Link to="/ngo/profile" className="text-brand-dark underline">profile</Link>.
              </>
            )}
          </EmptyState>
        )}

        {!error && data && data.items.length > 0 && (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-gray-600">
                {pagination.total} donation{pagination.total === 1 ? '' : 's'} found
              </p>
              <ViewToggle isMap={isMap} onChange={setView} />
            </div>
            {isMap ? (
              <div className={loading ? 'opacity-60' : ''}>
                <MapView
                  label="Food donations near you"
                  height={460}
                  markers={[
                    ...(data.search?.center
                      ? [{ id: 'me', ...data.search.center, label: usingCurrent ? 'You are here' : 'Your saved location', tone: 'blue' }]
                      : []),
                    ...toMarkers(data.items),
                  ]}
                  radiusKm={data.search?.radiusKm}
                  radiusCenter={data.search?.center}
                />
                <p className="mt-2 text-xs text-gray-500">
                  Pins show the approximate area (about 1 km). The exact pickup point and address appear after you
                  claim the food. Click a pin to open it.
                </p>
              </div>
            ) : (
              <div className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
                {data.items.map((d) => (
                  <DonationCard
                    key={d._id}
                    donation={d}
                    aside={<span className="text-sm font-semibold text-brand-dark" title="Approximate distance">~{formatKm(d.distanceKm)}</span>}
                  />
                ))}
              </div>
            )}
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              disabled={loading}
              onChange={(page) => update({ page })}
            />
          </>
        )}
      </section>
    </main>
  );
}

/** List / Map switch (a pair of toggle buttons). */
function ViewToggle({ isMap, onChange }) {
  const base = 'px-3 py-1.5 text-sm font-medium transition';
  const on = 'bg-brand-light text-brand-dark';
  const off = 'text-gray-600 hover:bg-gray-100';
  return (
    <div role="group" aria-label="Show results as" className="inline-flex overflow-hidden rounded-md border border-gray-200">
      <button type="button" aria-pressed={!isMap} onClick={() => onChange('list')} className={`${base} ${isMap ? off : on}`}>
        List
      </button>
      <button
        type="button"
        aria-pressed={isMap}
        onClick={() => onChange('map')}
        className={`${base} border-l border-gray-200 ${isMap ? on : off}`}
      >
        Map
      </button>
    </div>
  );
}
