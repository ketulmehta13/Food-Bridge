import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { ImpactStat } from '../../src/models/ImpactStat.js';
import { currentImpactMonth } from '../../src/services/impact.service.js';
import { resetPublicImpactLimiter, PUBLIC_IMPACT_LIMIT } from '../../src/middlewares/impactLimits.middleware.js';
import { USER_TYPES, DONOR_CATEGORIES, IMPACT_SCOPES as SCOPE } from '../../src/constants/index.js';

const MONTH = currentImpactMonth();
const nextMonth = () => {
  const [y, m] = MONTH.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 1)); // month index m = next month
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Every key and every string value anywhere in a JSON value. */
const deepScan = (value, keys = new Set(), strings = new Set()) => {
  if (Array.isArray(value)) value.forEach((v) => deepScan(v, keys, strings));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      deepScan(v, keys, strings);
    }
  } else if (typeof value === 'string') strings.add(value);
  return { keys, strings };
};
const FORBIDDEN_KEYS = ['_id', 'id', 'refId', 'userId', 'user', 'email', 'phone', 'donor', 'claimedBy', 'userType'];

describe('/api/impact', () => {
  let restaurant, household, noName, inactiveDonor, ngoA, ngoB;
  const users = () => [restaurant, household, noName, inactiveDonor, ngoA, ngoB];

  const stat = (user, userType, meals, month = MONTH) => ({
    scope: SCOPE.USER, refId: String(user._id), userType, month, mealsSaved: meals, kgSaved: meals / 4, co2AvoidedKg: meals / 2, donationsCount: 1,
  });
  const pub = (path) => request(app).get(`/api/impact${path}`);

  before(async () => {
    await startDb();
    [restaurant, household, noName, inactiveDonor, ngoA, ngoB] = await Promise.all([
      createUser(USER_TYPES.DONOR, { phone: '9000000011', donorProfile: { donorCategory: DONOR_CATEGORIES.RESTAURANT, businessName: 'Spice Hub' } }),
      createUser(USER_TYPES.DONOR, { phone: '9000000012', donorProfile: { donorCategory: DONOR_CATEGORIES.HOUSEHOLD, businessName: 'The Shahs' } }),
      createUser(USER_TYPES.DONOR, { donorProfile: { donorCategory: DONOR_CATEGORIES.CATERER } }),
      createUser(USER_TYPES.DONOR, { isActive: false, donorProfile: { donorCategory: DONOR_CATEGORIES.HOTEL, businessName: 'Gone Hotel' } }),
      createUser(USER_TYPES.NGO, { phone: '9000000013', address: { city: 'Ahmedabad' }, ngoProfile: { orgName: 'Asha Foundation', registrationNumber: 'R-1' } }),
      createUser(USER_TYPES.NGO, { address: { city: 'Surat' }, ngoProfile: { orgName: 'Seva Trust', registrationNumber: 'R-2' } }),
    ]);
    await ImpactStat.insertMany([
      stat(restaurant, USER_TYPES.DONOR, 40),
      stat(household, USER_TYPES.DONOR, 90),
      stat(noName, USER_TYPES.DONOR, 10),
      stat(inactiveDonor, USER_TYPES.DONOR, 500),
      stat(restaurant, USER_TYPES.DONOR, 999, '2026-01'),
      stat(ngoA, USER_TYPES.NGO, 70),
      stat(ngoB, USER_TYPES.NGO, 120),
      { ...stat(restaurant, USER_TYPES.DONOR, 140), month: 'ALL' },
      { ...stat(ngoA, USER_TYPES.NGO, 70), month: 'ALL' },
      { scope: SCOPE.GLOBAL, refId: 'global', month: 'ALL', mealsSaved: 830, kgSaved: 207.5, co2AvoidedKg: 518.75, donationsCount: 7 },
      { scope: SCOPE.GLOBAL, refId: 'global', month: MONTH, mealsSaved: 330, kgSaved: 82.5, co2AvoidedKg: 206.25, donationsCount: 6 },
      { scope: SCOPE.CITY, refId: 'ahmedabad', month: 'ALL', mealsSaved: 700 },
      { scope: SCOPE.CITY, refId: 'surat', month: 'ALL', mealsSaved: 130 },
    ]);
  });
  after(stopDb);
  beforeEach(resetPublicImpactLimiter);

  // ---- /me ----

  it('/me: a donor and an NGO each see only their own numbers', async () => {
    const d = await request(app).get('/api/impact/me').set(authHeaders(restaurant));
    assert.equal(d.status, 200);
    assert.equal(d.body.data.allTime.mealsSaved, 140);
    assert.equal(d.body.data.thisMonth.mealsSaved, 40);
    assert.equal(d.body.data.last6Months.length, 6);
    const n = await request(app).get('/api/impact/me').set(authHeaders(ngoA));
    assert.equal(n.body.data.allTime.mealsSaved, 70);
    const h = await request(app).get('/api/impact/me').set(authHeaders(household));
    assert.equal(h.body.data.allTime.mealsSaved, 0);
  });

  it('/me: 401 without a token, 403 inactive, 400 unknown query key', async () => {
    assert.equal((await request(app).get('/api/impact/me')).status, 401);
    assert.equal((await request(app).get('/api/impact/me').set(authHeaders(inactiveDonor))).status, 403);
    assert.equal((await request(app).get('/api/impact/me?userId=x').set(authHeaders(restaurant))).status, 400);
  });

  // ---- /global ----

  it('/global: public, cached, no user data', async () => {
    const res = await pub('/global');
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'public, max-age=60');
    assert.equal(res.body.data.allTime.mealsSaved, 830);
    assert.equal(res.body.data.thisMonth.mealsSaved, 330);
    assert.equal(res.body.data.citiesServed, 2);
    const { keys, strings } = deepScan(res.body);
    for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `key ${k} leaked`);
    for (const u of users()) assert.ok(!strings.has(String(u._id)) && !strings.has(u.email));
  });

  it('/global: unknown query key -> 400', async () => {
    assert.equal((await pub('/global?x=1')).status, 400);
  });

  it(`/global: 429 after ${PUBLIC_IMPACT_LIMIT.limit} requests per minute`, async () => {
    for (let i = 0; i < PUBLIC_IMPACT_LIMIT.limit; i += 1) assert.equal((await pub('/global')).status, 200);
    assert.equal((await pub('/global')).status, 429);
  });

  // ---- /leaderboard ----

  it('donor leaderboard: ordered by meals, anonymous households, inactive excluded, no ids', async () => {
    const res = await pub('/leaderboard?type=DONOR');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.month, MONTH);
    const items = res.body.data.items;
    assert.deepEqual(items.map((i) => [i.rank, i.displayName, i.mealsSaved]), [
      [1, 'Anonymous household', 90],
      [2, 'Spice Hub', 40],
      [3, 'Anonymous household', 10], // caterer without a business name
    ]);
    assert.equal(items[0].category, DONOR_CATEGORIES.HOUSEHOLD);
    assert.equal(items[0].city, null);
    assert.ok(!items.some((i) => i.displayName === 'Gone Hotel'));

    const { keys, strings } = deepScan(res.body);
    for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `key ${k} leaked`);
    for (const u of users()) {
      assert.ok(!strings.has(String(u._id)), 'id leaked');
      assert.ok(!strings.has(u.email), 'email leaked');
      if (u.phone) assert.ok(!strings.has(u.phone), 'phone leaked');
    }
    assert.ok(!res.text.includes('The Shahs'), 'household business name leaked');
  });

  it('NGO leaderboard shows org name and city; limit and month work', async () => {
    const res = await pub('/leaderboard?type=NGO&limit=1');
    assert.deepEqual(res.body.data.items, [
      { rank: 1, displayName: 'Seva Trust', category: null, city: 'Surat', mealsSaved: 120, kgSaved: 30 },
    ]);
    const jan = await pub('/leaderboard?type=DONOR&month=2026-01');
    assert.deepEqual(jan.body.data.items.map((i) => i.mealsSaved), [999]);
  });

  for (const [label, q] of [
    ['month 2026-13', '?type=DONOR&month=2026-13'],
    ['month abc', '?type=DONOR&month=abc'],
    ['a future month', `?type=DONOR&month=${nextMonth()}`],
    ['month 2024-12 (before 2025-01)', '?type=DONOR&month=2024-12'],
    ['type missing', ''],
    ['type invalid', '?type=ADMIN'],
    ['limit 21', '?type=DONOR&limit=21'],
    ['limit 0', '?type=DONOR&limit=0'],
    ['type[$ne]=X', '?type[$ne]=X'],
    ['unknown key', '?type=DONOR&userId=x'],
    ['type given twice', '?type=DONOR&type=NGO'],
  ]) {
    it(`leaderboard 400 for ${label}`, async () => {
      assert.equal((await pub(`/leaderboard${q}`)).status, 400);
    });
  }

  it(`leaderboard: 429 after ${PUBLIC_IMPACT_LIMIT.limit} requests (shared with /global)`, async () => {
    for (let i = 0; i < PUBLIC_IMPACT_LIMIT.limit; i += 1) await pub('/global');
    assert.equal((await pub('/leaderboard?type=NGO')).status, 429);
  });
});
