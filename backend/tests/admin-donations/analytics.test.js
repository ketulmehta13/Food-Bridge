import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createDonation, createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { User } from '../../src/models/User.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { getAnalytics, bucketsFor } from '../../src/services/adminAnalytics.service.js';
import { CLAIM_ACTIONS, DONATION_STATUS as S, USER_TYPES } from '../../src/constants/index.js';
import { createCast, backdate } from './fixtures.js';

// Fixed "now": Thursday 10 Dec 2026, 12:00 India time (06:30 UTC).
// 30d  = 11 Nov .. 10 Dec (days); 90d = weeks starting Mon 14 Sep .. Mon 7 Dec; 12m = Jan .. Dec 2026.
const NOW = new Date('2026-12-10T06:30:00Z');
const IST = (iso) => new Date(`${iso}+05:30`); // a local India time -> instant

describe('admin analytics', () => {
  let c;

  before(async () => {
    await startDb();
    c = await createCast();

    const make = async (donor, fields, times) => {
      const doc = await createDonation(donor, fields);
      await backdate(Donation, doc._id, times);
      return doc;
    };
    // d1: posted today, still AVAILABLE
    await make(c.donor, {}, { createdAt: IST('2026-12-10T09:00:00') });
    // d2: posted 9 Dec 23:59 IST, claimed +30 min, picked up +90 min after claim, distributed 10 Dec 01:00 IST
    const d2 = await make(c.donor, { status: S.DISTRIBUTED, claimedBy: c.ngo._id, totalServings: 10, estimatedWeightKg: 2 }, {
      createdAt: IST('2026-12-09T23:59:00'),
      claimedAt: IST('2026-12-10T00:29:00'),
      pickedUpAt: IST('2026-12-10T01:59:00'),
      distributedAt: IST('2026-12-10T02:30:00'),
    });
    await ClaimHistory.create({ donation: d2._id, ngo: c.ngo._id, action: CLAIM_ACTIONS.CLAIMED, at: IST('2026-12-10T00:29:00') });
    // d3: expired, posted 1 Dec
    await make(c.donor, { status: S.EXPIRED }, { createdAt: IST('2026-12-01T10:00:00') });
    // d4: cancelled, posted 20 Nov
    await make(c.donor2, { status: S.CANCELLED }, { createdAt: IST('2026-11-20T10:00:00') });
    // d5: posted + distributed in October (outside 30d, inside 12m), 5 meals
    await make(c.donor2, { status: S.DISTRIBUTED, claimedBy: c.ngo._id, totalServings: 5, estimatedWeightKg: 1 }, {
      createdAt: IST('2026-10-01T10:00:00'),
      distributedAt: IST('2026-10-02T10:00:00'),
    });
    // d6: Surat, posted 3 Dec 08:00, first claim +60 (re-claimed later), pickup +30 after claim, distributed 3 Dec
    const d6 = await make(c.donor2, {
      status: S.DISTRIBUTED, claimedBy: c.ngo2._id, totalServings: 20, estimatedWeightKg: 5,
      address: { line1: '1 Ring Road', city: 'Surat', state: 'Gujarat', pincode: '395001' },
    }, {
      createdAt: IST('2026-12-03T08:00:00'),
      claimedAt: IST('2026-12-03T09:30:00'),
      pickedUpAt: IST('2026-12-03T10:00:00'),
      distributedAt: IST('2026-12-03T12:00:00'),
    });
    await ClaimHistory.create([
      { donation: d6._id, ngo: c.ngo._id, action: CLAIM_ACTIONS.CLAIMED, at: IST('2026-12-03T09:00:00') }, // first claim: +60
      { donation: d6._id, ngo: c.ngo._id, action: CLAIM_ACTIONS.UNCLAIMED, at: IST('2026-12-03T09:10:00') },
      { donation: d6._id, ngo: c.ngo2._id, action: CLAIM_ACTIONS.CLAIMED, at: IST('2026-12-03T09:30:00') },
      { donation: d6._id, ngo: c.ngo._id, action: CLAIM_ACTIONS.NO_SHOW, at: IST('2026-12-05T18:00:00') },
    ]);
    // New users: put the cast in March (12m only), then 2 donors + 1 NGO on 2 Dec, 1 NGO on 9 Dec.
    await User.collection.updateMany({}, { $set: { createdAt: IST('2026-03-15T10:00:00') } });
    for (const [type, day] of [[USER_TYPES.DONOR, '2026-12-02'], [USER_TYPES.DONOR, '2026-12-02'], [USER_TYPES.NGO, '2026-12-02'], [USER_TYPES.NGO, '2026-12-09']]) {
      const u = await createUser(type);
      await backdate(User, u._id, { createdAt: IST(`${day}T11:00:00`) });
    }
  });
  after(stopDb);

  const row = (series, key) => series.find((r) => r.bucket === key);

  it('bucket keys for 30d / 90d / 12m (India time, Monday weeks)', () => {
    const d = bucketsFor('30d', NOW).buckets.map((b) => b.key);
    assert.equal(d.length, 30);
    assert.equal(d[0], '2026-11-11');
    assert.equal(d.at(-1), '2026-12-10');
    const w = bucketsFor('90d', NOW).buckets.map((b) => b.key);
    assert.equal(w.length, 13);
    assert.equal(w[0], '2026-09-14');
    assert.equal(w.at(-1), '2026-12-07');
    const m = bucketsFor('12m', NOW).buckets.map((b) => b.key);
    assert.deepEqual([m.length, m[0], m.at(-1)], [12, '2026-01-01', '2026-12-01']);
  });

  it('30d: exact buckets, India-midnight boundary, empty buckets = 0', async () => {
    const a = await getAnalytics({ range: '30d' }, NOW);
    assert.equal(a.unit, 'day');
    assert.equal(a.donationsByStatus.length, 30);
    assert.equal(row(a.donationsByStatus, '2026-12-10').AVAILABLE, 1);
    assert.equal(row(a.donationsByStatus, '2026-12-09').DISTRIBUTED, 1, 'posted 23:59 IST on 9 Dec stays on 9 Dec');
    assert.equal(row(a.donationsByStatus, '2026-12-01').EXPIRED, 1);
    assert.equal(row(a.donationsByStatus, '2026-11-20').CANCELLED, 1);
    assert.deepEqual(row(a.donationsByStatus, '2026-11-12'), { bucket: '2026-11-12', AVAILABLE: 0, CLAIMED: 0, PICKED_UP: 0, DISTRIBUTED: 0, EXPIRED: 0, CANCELLED: 0, total: 0 });
    assert.equal(a.totals.posted, 5);

    assert.deepEqual(row(a.saved, '2026-12-10'), { bucket: '2026-12-10', meals: 10, kg: 2, distributed: 1 });
    assert.deepEqual(row(a.saved, '2026-12-03'), { bucket: '2026-12-03', meals: 20, kg: 5, distributed: 1 });
    assert.equal(row(a.saved, '2026-12-09').meals, 0);
    assert.equal(a.totals.meals, 30);

    // Posted in range with a final status: d2 + d6 distributed, d3 expired, d4 cancelled -> 2/4
    assert.deepEqual(a.fulfilment, { distributed: 2, expired: 1, cancelled: 1, rate: 0.5 });
    // Time to first claim: d2 30 min, d6 60 min -> 45; claim -> pickup: d2 90, d6 30 -> 60
    assert.equal(a.averages.minutesToClaim, 45);
    assert.equal(a.averages.claimsMeasured, 2);
    assert.equal(a.averages.minutesToPickup, 60);
    assert.deepEqual(a.topCities, [{ city: 'Surat', meals: 20, kg: 5 }, { city: 'Ahmedabad', meals: 10, kg: 2 }]);
    assert.deepEqual(row(a.newUsers, '2026-12-02'), { bucket: '2026-12-02', DONOR: 2, NGO: 1 });
    assert.deepEqual(row(a.newUsers, '2026-12-09'), { bucket: '2026-12-09', DONOR: 0, NGO: 1 });
    assert.equal(row(a.noShows, '2026-12-05').noShows, 1);
    assert.equal(a.totals.noShows, 1);
  });

  it('90d: weekly buckets starting on Monday', async () => {
    const a = await getAnalytics({ range: '90d' }, NOW);
    assert.equal(a.unit, 'week');
    assert.equal(a.saved.length, 13);
    assert.equal(row(a.saved, '2026-12-07').meals, 10, 'distributed Thu 10 Dec -> week of Mon 7 Dec');
    assert.equal(row(a.saved, '2026-11-30').meals, 20, 'distributed Thu 3 Dec -> week of Mon 30 Nov');
    assert.equal(row(a.saved, '2026-09-28').meals, 5, 'distributed Fri 2 Oct -> week of Mon 28 Sep');
    assert.equal(row(a.donationsByStatus, '2026-12-07').total, 2, 'd2 posted Wed 9 Dec + d1 Thu 10 Dec');
    assert.deepEqual(row(a.newUsers, '2026-11-30'), { bucket: '2026-11-30', DONOR: 2, NGO: 1 });
    assert.equal(row(a.noShows, '2026-11-30').noShows, 1);
    assert.equal(a.totals.meals, 35);
  });

  it('12m: monthly buckets incl. October; fulfilment includes it', async () => {
    const a = await getAnalytics({ range: '12m' }, NOW);
    assert.equal(a.unit, 'month');
    assert.equal(row(a.saved, '2026-10-01').meals, 5);
    assert.equal(row(a.saved, '2026-12-01').meals, 30);
    assert.equal(row(a.saved, '2026-06-01').meals, 0);
    assert.deepEqual(a.fulfilment, { distributed: 3, expired: 1, cancelled: 1, rate: 0.6 });
    assert.equal(row(a.newUsers, '2026-03-01').DONOR, 3, 'the cast donors (incl. the suspended one) in March');
  });

  it('no data at all -> every bucket 0, rate and averages null', async () => {
    const a = await getAnalytics({ range: '30d' }, new Date('2020-06-15T06:30:00Z'));
    assert.ok(a.saved.every((r) => r.meals === 0));
    assert.equal(a.fulfilment.rate, null);
    assert.equal(a.averages.minutesToClaim, null);
    assert.deepEqual(a.topCities, []);
  });

  it('endpoint: default range 30d; invalid range / unknown key / operators -> 400; access', async () => {
    const res = await request(app).get('/api/admin/analytics').set(authHeaders(c.admin));
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.range, '30d');
    for (const q of ['?range=7d', '?range=', '?range[$ne]=x', '?from=2026-01-01']) {
      assert.equal((await request(app).get(`/api/admin/analytics${q}`).set(authHeaders(c.admin))).status, 400, q);
    }
    assert.equal((await request(app).get('/api/admin/analytics')).status, 401);
    for (const user of [c.donor, c.ngo, c.suspendedAdmin]) {
      assert.equal((await request(app).get('/api/admin/analytics').set(authHeaders(user))).status, 403);
    }
    assert.ok(!res.text.includes(c.donor.email));
  });
});
