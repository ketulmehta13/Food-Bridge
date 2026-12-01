import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { toPoint, distanceKm, approxDistanceKm } from '../../src/utils/geo.js';
import {
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS,
  FOOD_TYPES,
  FOOD_CATEGORIES,
} from '../../src/constants/index.js';

const NEARBY = '/api/ngo/donations/nearby';
const MIN = 60 * 1000;
const ago = (m) => new Date(Date.now() - m * MIN);
const fromNow = (m) => new Date(Date.now() + m * MIN);

// NGO factory default location: (23.0225, 72.5714), Ahmedabad.
const NEAR_1KM = toPoint(23.03, 72.58); // ~1.2 km
const NEAR_3KM = toPoint(23.05, 72.58); // ~3.2 km
const FAR_20KM = toPoint(23.2, 72.6); // ~20 km

const get = (user, url, query = {}) => request(app).get(url).query(query).set(authHeaders(user));

describe('GET /api/ngo/donations/nearby', () => {
  let ngo;
  let donor;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    ngo = await createUser(USER_TYPES.NGO, { ngoProfile: { orgName: 'Asha', registrationNumber: 'R-1', serviceRadiusKm: 10 } });
    donor = await createUser(USER_TYPES.DONOR);
  });

  it('donor -> 403, no token -> 401', async () => {
    assert.equal((await request(app).get(NEARBY)).status, 401);
    assert.equal((await get(donor, NEARBY)).status, 403);
  });

  it('returns available food within the service radius, closest first, with distance', async () => {
    const far = await createDonation(donor, { location: NEAR_3KM });
    const near = await createDonation(donor, { location: NEAR_1KM });
    await createDonation(donor, { location: FAR_20KM }); // outside 10 km

    const res = await get(ngo, NEARBY);
    assert.equal(res.status, 200);
    const { items, pagination, search } = res.body.data;

    assert.deepEqual(items.map((d) => d._id), [near.id, far.id]);
    assert.equal(pagination.total, 2);
    assert.equal(search.radiusKm, 10);
    assert.equal(search.usingSavedLocation, true);
    assert.ok(items[0].distanceKm > 0.5 && items[0].distanceKm < 2, `got ${items[0].distanceKm}`);
    assert.ok(items[1].distanceKm > 2.5 && items[1].distanceKm < 4);
  });

  it('hides claimed, cancelled, expired and pickup-ended food', async () => {
    const otherNgo = await createUser(USER_TYPES.NGO);
    const visible = await createDonation(donor, { location: NEAR_1KM });
    await createDonation(donor, {
      location: NEAR_1KM,
      status: DONATION_STATUS.CLAIMED,
      claimedBy: otherNgo._id,
      claimedAt: new Date(),
    });
    await createDonation(donor, { location: NEAR_1KM, status: DONATION_STATUS.CANCELLED });
    // Past best-before (still AVAILABLE because no expiry job ran yet).
    await createDonation(donor, {
      location: NEAR_1KM,
      preparedAt: ago(6 * 60),
      bestBefore: ago(60),
      pickupWindow: { start: ago(4 * 60), end: ago(2 * 60) },
    });
    // Best-before still ahead, but the pickup window has already closed.
    await createDonation(donor, {
      location: NEAR_1KM,
      preparedAt: ago(3 * 60),
      bestBefore: fromNow(3 * 60),
      pickupWindow: { start: ago(2 * 60), end: ago(10) },
    });

    const res = await get(ngo, NEARBY);
    assert.deepEqual(res.body.data.items.map((d) => d._id), [visible.id]);
  });

  it('never exposes the exact address, location, phone or donor id in the list', async () => {
    await createDonation(donor, { location: NEAR_1KM });
    const [item] = (await get(ngo, NEARBY)).body.data.items;

    assert.equal(item.address.city, 'Ahmedabad');
    for (const secret of ['location', 'contactPhone', 'donor', 'pickupOtpHash', 'claimedBy']) {
      assert.ok(!(secret in item), `list item must not contain ${secret}`);
    }
    assert.ok(!('line1' in item.address));
  });

  it('map point (task 12): only an approximate location, rounded to about 1 km, never the exact one', async () => {
    await createDonation(donor, { location: toPoint(23.034567, 72.581234) });
    const [item] = (await get(ngo, NEARBY)).body.data.items;

    assert.deepEqual(item.approxLocation, { lat: 23.03, lng: 72.58 });
    const text = JSON.stringify(item);
    assert.ok(!text.includes('23.034567') && !text.includes('72.581234'), 'exact coordinates leaked');
  });

  it('radiusKm overrides the service radius', async () => {
    await createDonation(donor, { location: NEAR_1KM });
    await createDonation(donor, { location: FAR_20KM });

    const small = await get(ngo, NEARBY, { radiusKm: 2 });
    assert.equal(small.body.data.pagination.total, 1);
    const big = await get(ngo, NEARBY, { radiusKm: 30 });
    assert.equal(big.body.data.pagination.total, 2);
  });

  it('lat/lng search from another point', async () => {
    await createDonation(donor, { location: FAR_20KM });
    const res = await get(ngo, NEARBY, { lat: 23.2, lng: 72.6, radiusKm: 1 });
    assert.equal(res.body.data.pagination.total, 1);
    assert.equal(res.body.data.search.usingSavedLocation, false);
    assert.deepEqual(res.body.data.search.center, { lat: 23.2, lng: 72.6 });
  });

  it('filters by foodType and category', async () => {
    await createDonation(donor, { location: NEAR_1KM, foodType: FOOD_TYPES.VEG, category: FOOD_CATEGORIES.COOKED });
    await createDonation(donor, { location: NEAR_1KM, foodType: FOOD_TYPES.NON_VEG, category: FOOD_CATEGORIES.COOKED });
    await createDonation(donor, { location: NEAR_1KM, foodType: FOOD_TYPES.VEG, category: FOOD_CATEGORIES.BAKERY });

    const veg = await get(ngo, NEARBY, { foodType: 'VEG' });
    assert.equal(veg.body.data.pagination.total, 2);
    const vegBakery = await get(ngo, NEARBY, { foodType: 'VEG', category: 'BAKERY' });
    assert.equal(vegBakery.body.data.pagination.total, 1);
  });

  it('sort=bestBefore puts the food that spoils soonest first', async () => {
    const later = await createDonation(donor, { location: NEAR_1KM, bestBefore: fromNow(10 * 60) });
    const sooner = await createDonation(donor, { location: NEAR_3KM, bestBefore: fromNow(5 * 60) });
    const res = await get(ngo, NEARBY, { sort: 'bestBefore' });
    assert.deepEqual(res.body.data.items.map((d) => d._id), [sooner.id, later.id]);
  });

  it('paginates', async () => {
    for (let i = 0; i < 3; i += 1) await createDonation(donor, { location: NEAR_1KM });
    const res = await get(ngo, NEARBY, { limit: 2, page: 2 });
    assert.equal(res.body.data.items.length, 1);
    assert.deepEqual(res.body.data.pagination, { page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('a PENDING (unverified) NGO can still browse', async () => {
    const pending = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    await createDonation(donor, { location: NEAR_1KM });
    const res = await get(pending, NEARBY);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.pagination.total, 1);
  });

  it('rejects bad queries with 400', async () => {
    for (const query of [
      { lat: 23 }, // lng missing
      { lat: '', lng: '' }, // empty must not become 0
      { radiusKm: 500 },
      { radiusKm: 0 },
      { foodType: 'PIZZA' },
      { sort: 'donor' },
      { 'status[$ne]': 'CANCELLED' }, // unknown key / injection attempt
    ]) {
      const res = await get(ngo, NEARBY, query);
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(query)}`);
    }
  });
});

describe('GET /api/ngo/donations/:id', () => {
  let ngo;
  let donor;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    ngo = await createUser(USER_TYPES.NGO);
    donor = await createUser(USER_TYPES.DONOR, {
      donorProfile: { donorCategory: 'RESTAURANT', businessName: 'Ravi Cafe' },
    });
  });

  it('available donation: food details + approx distance only (no donor name, notes, address, phone)', async () => {
    const photos = [1, 2].map((n) => ({ url: `https://img.test/${n}.jpg`, publicId: `p/${n}` }));
    const d = await createDonation(donor, { location: NEAR_1KM, contactPhone: '9876543210', notes: 'Ask for Ravi at the back door', photos });
    const res = await get(ngo, `/api/ngo/donations/${d.id}`);

    assert.equal(res.status, 200);
    const { donation } = res.body.data;
    assert.ok(!('name' in donation.donor), 'donor name must stay hidden before claiming');
    assert.ok(!('notes' in donation), 'notes must stay hidden before claiming');
    assert.equal(donation.photos.length, 1, 'only the first photo before claiming');
    assert.equal(donation.donor.donorCategory, 'RESTAURANT');
    assert.equal(donation.address.city, 'Ahmedabad');
    assert.equal(donation.claimedByMe, false);
    // Approximate (0.5 km steps) so several searches can't pinpoint the donor.
    assert.equal(donation.distanceKm, approxDistanceKm(distanceKm(ngo.location, NEAR_1KM)));
    assert.equal(donation.distanceKm % 0.5, 0);
    for (const secret of ['contactPhone', 'location', 'pickupOtpHash', 'otpAttempts']) {
      assert.ok(!(secret in donation), `must not contain ${secret}`);
    }
    assert.ok(!('line1' in donation.address));
    assert.ok(!('_id' in donation.donor), 'donor id must not leak');
  });

  it('donation claimed by ANOTHER NGO -> 404', async () => {
    const other = await createUser(USER_TYPES.NGO);
    const d = await createDonation(donor, {
      status: DONATION_STATUS.CLAIMED,
      claimedBy: other._id,
      claimedAt: new Date(),
    });
    assert.equal((await get(ngo, `/api/ngo/donations/${d.id}`)).status, 404);
  });

  it('donation claimed by ME -> full address, location and phone', async () => {
    const d = await createDonation(donor, {
      status: DONATION_STATUS.CLAIMED,
      claimedBy: ngo._id,
      claimedAt: new Date(),
      contactPhone: '9876543210',
    });
    const res = await get(ngo, `/api/ngo/donations/${d.id}`);
    assert.equal(res.status, 200);
    const { donation } = res.body.data;
    assert.equal(donation.claimedByMe, true);
    assert.equal(donation.contactPhone, '9876543210');
    assert.equal(donation.address.line1, '12 Test Road');
    assert.deepEqual(donation.location, { lat: 23.03, lng: 72.58 });
    assert.equal(donation.donor.name, 'Ravi Cafe'); // revealed after claiming
  });

  it('expired or cancelled -> 404', async () => {
    const expired = await createDonation(donor, {
      preparedAt: ago(6 * 60),
      bestBefore: ago(60),
      pickupWindow: { start: ago(4 * 60), end: ago(2 * 60) },
    });
    const cancelled = await createDonation(donor, { status: DONATION_STATUS.CANCELLED });
    assert.equal((await get(ngo, `/api/ngo/donations/${expired.id}`)).status, 404);
    assert.equal((await get(ngo, `/api/ngo/donations/${cancelled.id}`)).status, 404);
  });

  it('unknown id -> 404, malformed id -> 400', async () => {
    assert.equal((await get(ngo, '/api/ngo/donations/64b7f0c2a1b2c3d4e5f60718')).status, 404);
    assert.equal((await get(ngo, '/api/ngo/donations/not-an-id')).status, 400);
  });
});
