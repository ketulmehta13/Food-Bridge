import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { ImpactStat } from '../../src/models/ImpactStat.js';
import { Notification } from '../../src/models/Notification.js';
import {
  recordImpact,
  rebuildImpactStats,
  toImpactMonth,
  normalizeCity,
  getMyImpact,
  getGlobalImpact,
  lastMonths,
} from '../../src/services/impact.service.js';
import { runExpireDonations } from '../../src/services/donationExpiry.service.js';
import * as donationEvents from '../../src/services/donationEvents.service.js';
import { markDistributed } from '../../src/services/ngoDistribution.service.js';
import {
  USER_TYPES,
  DONATION_STATUS as S,
  IMPACT_SCOPES as SCOPE,
  NOTIFICATION_TYPES as T,
} from '../../src/constants/index.js';

const DIST_AT = new Date('2026-11-15T10:00:00Z'); // month 2026-11 in India

/** Compact view of the whole ImpactStat collection, for exact comparisons. */
const snapshot = async () =>
  (await ImpactStat.find().lean())
    .map((d) => ({
      key: `${d.scope}|${d.refId}|${d.month}|${d.userType ?? ''}`,
      meals: d.mealsSaved,
      kg: Math.round(d.kgSaved * 100) / 100,
      co2: Math.round(d.co2AvoidedKg * 100) / 100,
      n: d.donationsCount,
    }))
    .sort((a, b) => a.key.localeCompare(b.key));

describe('impact.service', () => {
  let donor, donor2, ngo, ngo2;

  const distributed = (overrides = {}) =>
    createDonation(donor, {
      status: S.DISTRIBUTED,
      claimedBy: ngo._id,
      pickedUpAt: DIST_AT,
      distributedAt: DIST_AT,
      totalServings: 30,
      estimatedWeightKg: 7.5,
      ...overrides,
    });

  before(async () => {
    await startDb();
    [donor, donor2, ngo, ngo2] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO),
      createUser(USER_TYPES.NGO),
    ]);
  });
  after(stopDb);
  beforeEach(async () => {
    await Donation.deleteMany({});
    await ImpactStat.deleteMany({});
    await Notification.deleteMany({});
  });

  it('recordImpact writes exactly 8 stat docs with exact values', async () => {
    const d = await distributed();
    const res = await recordImpact(d);
    assert.deepEqual(res, { recorded: true, month: '2026-11', mealsSaved: 30, kgSaved: 7.5, co2AvoidedKg: 18.75, donationsCount: 1 });

    const docs = await ImpactStat.find().lean();
    assert.equal(docs.length, 8);
    const expectKeys = [
      `${SCOPE.GLOBAL}|global`, `${SCOPE.USER}|${donor._id}`, `${SCOPE.USER}|${ngo._id}`, `${SCOPE.CITY}|ahmedabad`,
    ];
    for (const key of expectKeys) {
      for (const month of ['2026-11', 'ALL']) {
        const doc = docs.find((x) => `${x.scope}|${x.refId}` === key && x.month === month);
        assert.ok(doc, `missing ${key} ${month}`);
        assert.equal(doc.mealsSaved, 30);
        assert.equal(doc.kgSaved, 7.5);
        assert.equal(doc.co2AvoidedKg, 18.75);
        assert.equal(doc.donationsCount, 1);
      }
    }
    assert.equal(docs.find((x) => x.refId === String(donor._id)).userType, USER_TYPES.DONOR);
    assert.equal(docs.find((x) => x.refId === String(ngo._id)).userType, USER_TYPES.NGO);
    assert.ok((await Donation.findById(d._id).lean()).impactRecordedAt);
  });

  it('second call -> recorded:false and numbers unchanged', async () => {
    const d = await distributed();
    await recordImpact(d);
    const before = await snapshot();
    assert.deepEqual(await recordImpact(d), { recorded: false });
    assert.deepEqual(await snapshot(), before);
  });

  it('two PARALLEL calls -> counted exactly once', async () => {
    const d = await distributed();
    const results = await Promise.all([recordImpact(d), recordImpact(d), recordImpact(d)]);
    assert.equal(results.filter((r) => r.recorded).length, 1);
    const global = await ImpactStat.findOne({ scope: SCOPE.GLOBAL, month: 'ALL' }).lean();
    assert.equal(global.mealsSaved, 30);
    assert.equal(global.donationsCount, 1);
  });

  for (const status of [S.AVAILABLE, S.CLAIMED, S.PICKED_UP, S.CANCELLED, S.EXPIRED]) {
    it(`${status} donation -> recorded:false, nothing written`, async () => {
      const d = await createDonation(donor, { status, claimedBy: ngo._id });
      assert.deepEqual(await recordImpact(d), { recorded: false });
      assert.equal(await ImpactStat.countDocuments(), 0);
      assert.equal((await Donation.findById(d._id).lean()).impactRecordedAt, undefined);
    });
  }

  it('bad input -> recorded:false', async () => {
    assert.deepEqual(await recordImpact(null), { recorded: false });
    assert.deepEqual(await recordImpact({ _id: 'nope' }), { recorded: false });
  });

  it('month boundary in India time', async () => {
    assert.equal(toImpactMonth('2026-11-30T18:00:00Z'), '2026-11'); // 11:30 pm IST
    assert.equal(toImpactMonth('2026-11-30T18:31:00Z'), '2026-12'); // 12:01 am IST
    const late = await distributed({ distributedAt: new Date('2026-11-30T18:31:00Z') });
    await recordImpact(late);
    assert.ok(await ImpactStat.exists({ scope: SCOPE.GLOBAL, month: '2026-12' }));
    assert.equal(await ImpactStat.exists({ scope: SCOPE.GLOBAL, month: '2026-11' }), null);
  });

  it('" Ahmedabad " and "ahmedabad" count towards the same city', async () => {
    assert.equal(normalizeCity('  New   Delhi '), 'new delhi');
    const a = await distributed({ address: { line1: '12 CG Road', city: ' Ahmedabad ', state: 'Gujarat', pincode: '380009' } });
    const b = await distributed({ address: { line1: '12 CG Road', city: 'ahmedabad', state: 'Gujarat', pincode: '380009' } });
    await recordImpact(a);
    await recordImpact(b);
    const cities = await ImpactStat.find({ scope: SCOPE.CITY, month: 'ALL' }).lean();
    assert.equal(cities.length, 1);
    assert.equal(cities[0].refId, 'ahmedabad');
    assert.equal(cities[0].donationsCount, 2);
  });

  it('incremental totals after N random distributions == rebuildImpactStats()', async () => {
    const cities = ['Ahmedabad', ' ahmedabad', 'Surat', 'Vadodara  '];
    for (let i = 0; i < 20; i += 1) {
      const d = await createDonation(i % 2 ? donor : donor2, {
        status: S.DISTRIBUTED,
        claimedBy: i % 3 ? ngo._id : ngo2._id,
        distributedAt: new Date(Date.UTC(2026, 6 + (i % 5), 1 + i, 12)),
        totalServings: 1 + ((i * 7) % 40),
        estimatedWeightKg: Math.round((0.3 + i * 1.37) * 100) / 100,
        address: { line1: '1 Main Road', city: cities[i % cities.length], state: 'Gujarat', pincode: '380001' },
      });
      await recordImpact(d);
    }
    const incremental = await snapshot();
    const res = await rebuildImpactStats();
    assert.equal(res.donations, 20);
    assert.deepEqual(await snapshot(), incremental);
    // Rebuild is repeatable and marks donations, so recordImpact will not double count.
    await rebuildImpactStats();
    assert.deepEqual(await snapshot(), incremental);
  });

  it('rebuild counts distributed donations that were never recorded and marks them', async () => {
    const d = await distributed();
    const res = await rebuildImpactStats();
    assert.equal(res.global.mealsSaved, 30);
    assert.ok((await Donation.findById(d._id).lean()).impactRecordedAt);
    assert.deepEqual(await recordImpact(d), { recorded: false });
  });

  it('getMyImpact: own numbers, 6-month series, missing months are 0', async () => {
    const d = await distributed({ distributedAt: new Date() });
    await recordImpact(d);
    const mine = await getMyImpact(donor._id);
    assert.equal(mine.allTime.mealsSaved, 30);
    assert.equal(mine.thisMonth.mealsSaved, 30);
    assert.equal(mine.last6Months.length, 6);
    assert.deepEqual(mine.last6Months.map((m) => m.month), lastMonths(6));
    assert.equal(mine.last6Months[0].mealsSaved, 0);
    assert.equal((await getMyImpact(donor2._id)).allTime.mealsSaved, 0);
  });

  it('getGlobalImpact: totals and cities served', async () => {
    await recordImpact(await distributed({ distributedAt: new Date() }));
    await recordImpact(
      await distributed({
        distributedAt: new Date('2026-06-15T10:00:00Z'), // a past month, not "this month"
        address: { line1: '1 Ring Road', city: 'Surat', state: 'Gujarat', pincode: '395001' },
      })
    );
    const g = await getGlobalImpact();
    assert.equal(g.allTime.mealsSaved, 60);
    assert.equal(g.thisMonth.mealsSaved, 30);
    assert.equal(g.citiesServed, 2);
  });

  it('distributed() notifies the donor', async () => {
    const d = await distributed();
    assert.equal(await donationEvents.distributed(d), true);
    const n = await Notification.findOne({ type: T.DONATION_DISTRIBUTED }).lean();
    assert.equal(String(n.user), String(donor._id));
    assert.match(n.message, /30 meals saved/);
  });

  it("the NGO distribute flow (markDistributed) counts impact exactly once and thanks the donor", async () => {
    const d = await createDonation(donor, { status: S.PICKED_UP, claimedBy: ngo._id, pickedUpAt: new Date() });
    await markDistributed(String(ngo._id), String(d._id), { beneficiariesCount: 42 });

    const global = await ImpactStat.findOne({ scope: SCOPE.GLOBAL, month: 'ALL' }).lean();
    assert.equal(global.mealsSaved, d.totalServings);
    assert.equal(global.donationsCount, 1);
    assert.ok((await Donation.findById(d._id).lean()).impactRecordedAt);

    // Calling the event again (e.g. a retry) never double counts.
    assert.equal(await donationEvents.distributed(await Donation.findById(d._id)), true);
    assert.equal((await ImpactStat.findOne({ scope: SCOPE.GLOBAL, month: 'ALL' }).lean()).donationsCount, 1);

    const thanks = await Notification.findOne({ type: T.DONATION_DISTRIBUTED }).lean();
    assert.match(thanks.message, /42 people/);
    assert.match(thanks.message, /meals saved/);
  });

  it('cancelled and expired donations never change impact', async () => {
    const toCancel = await createDonation(donor);
    await createDonation(donor, { bestBefore: new Date(Date.now() + 60 * 60 * 1000), pickupWindow: { start: new Date(Date.now() + 10 * 60 * 1000), end: new Date(Date.now() + 50 * 60 * 1000) } });
    const res = await request(app).patch(`/api/donor/donations/${toCancel._id}/cancel`).set(authHeaders(donor)).send({});
    assert.equal(res.status, 200);
    await runExpireDonations({ now: new Date(Date.now() + 24 * 60 * 60 * 1000) });
    assert.equal(await Donation.countDocuments({ status: { $in: [S.CANCELLED, S.EXPIRED] } }), 2);
    assert.equal(await ImpactStat.countDocuments(), 0);
    await rebuildImpactStats();
    assert.equal(await ImpactStat.countDocuments(), 0);
  });
});
