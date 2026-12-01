import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createDonation, createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { Report } from '../../src/models/Report.js';
import { logAdminAction } from '../../src/services/auditLog.service.js';
import { getOverview } from '../../src/services/admin.donations.service.js';
import { AUDIT_ACTIONS, DONATION_STATUS as S, USER_TYPES, VERIFICATION_STATUS } from '../../src/constants/index.js';
import { createCast, backdate, keysIn, FORBIDDEN_KEYS } from './fixtures.js';

// "Now" for the fixed fixture: 1 Dec 2026, 10:00 India time (04:30 UTC).
// Today (India) therefore starts at 30 Nov 2026 18:30 UTC.
const NOW = new Date('2026-12-01T04:30:00Z');
const MIN = 60 * 1000;

describe('GET /api/admin/overview', () => {
  let c;
  let soonest;

  before(async () => {
    await startDb();
    c = await createCast(); // includes 1 pending NGO and 1 suspended donor
    await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    await createUser(USER_TYPES.NGO, { isActive: false });

    const bb = (minutes) => new Date(NOW.getTime() + minutes * MIN);
    // AVAILABLE: 3 (two expire within 2 h, one later)
    soonest = await createDonation(c.donor, { items: [{ name: 'Idli', quantity: 1, unit: 'KG' }] });
    await backdate(Donation, soonest._id, { bestBefore: bb(30) });
    const second = await createDonation(c.donor2);
    await backdate(Donation, second._id, { bestBefore: bb(110) });
    const later = await createDonation(c.donor);
    await backdate(Donation, later._id, { bestBefore: bb(300) });
    // Past best-before but still AVAILABLE (waiting for the expiry job): not "expiring soon".
    const late = await createDonation(c.donor);
    await backdate(Donation, late._id, { bestBefore: bb(-5) });
    // CLAIMED 2, PICKED_UP 1
    await createDonation(c.donor, { status: S.CLAIMED, claimedBy: c.ngo._id, claimedAt: NOW });
    await createDonation(c.donor2, { status: S.CLAIMED, claimedBy: c.ngo._id, claimedAt: NOW });
    await createDonation(c.donor, { status: S.PICKED_UP, claimedBy: c.ngo._id, claimedAt: NOW, pickedUpAt: NOW });
    // DISTRIBUTED around the India midnight boundary
    const distributed = async (when, servings, kg) => {
      const doc = await createDonation(c.donor, { status: S.DISTRIBUTED, claimedBy: c.ngo._id, totalServings: servings, estimatedWeightKg: kg });
      await backdate(Donation, doc._id, { distributedAt: when });
    };
    await distributed(new Date('2026-11-30T18:29:00Z'), 100, 20); // 23:59 IST on 30 Nov: yesterday
    await distributed(new Date('2026-11-30T18:31:00Z'), 12, 3.5); // 00:01 IST on 1 Dec: today
    await distributed(new Date('2026-12-01T04:00:00Z'), 8, 1.25); // 09:30 IST: today
    await distributed(new Date('2026-12-01T05:00:00Z'), 50, 10); // after NOW: not counted
    // Reports: 2 open-ish, 1 closed
    const base = { reporter: c.ngo._id, reporterType: 'NGO', targetType: 'DONATION', targetUser: c.donor._id, reason: 'SPOILED_FOOD', description: 'Smelled bad when opened.' };
    await Report.create({ ...base, targetId: later._id, donation: later._id });
    await Report.create({ ...base, reporter: c.ngo2._id, targetId: later._id, donation: later._id, status: 'IN_REVIEW' });
    await Report.create({ ...base, reporter: c.ngo2._id, targetId: soonest._id, donation: soonest._id, status: 'RESOLVED' });
    // 12 audit entries; the newest 10 are returned
    for (let i = 0; i < 12; i += 1) {
      await logAdminAction({ actor: c.admin._id, action: AUDIT_ACTIONS.USER_SUSPENDED, entity: 'User', entityId: c.suspendedDonor._id, meta: { reason: `Audit entry ${i}`, secret: { nested: true } } });
    }
  });
  after(stopDb);

  it('exact numbers on a fixed fixture (India-time "today")', async () => {
    const o = await getOverview(NOW);
    assert.equal(o.pendingVerifications, 2);
    assert.equal(o.openReports, 2);
    assert.deepEqual(o.donations, { available: 4, claimed: 2, pickedUp: 1 });
    assert.equal(o.expiringUnclaimed.count, 2);
    assert.equal(o.expiringUnclaimed.soonest.length, 2);
    assert.equal(String(o.expiringUnclaimed.soonest[0]._id), String(soonest._id));
    assert.equal(o.expiringUnclaimed.soonest[0].summary, 'Idli');
    assert.equal(o.expiringUnclaimed.soonest[0].city, 'Ahmedabad');
    assert.deepEqual({ meals: o.today.meals, kg: o.today.kg, distributedCount: o.today.distributedCount }, { meals: 20, kg: 4.75, distributedCount: 2 });
    assert.equal(o.today.since.toISOString(), '2026-11-30T18:30:00.000Z');
    assert.equal(o.suspendedUsers, 2);
    assert.equal(o.recentAudit.length, 10);
    assert.equal(o.recentAudit[0].meta.reason, 'Audit entry 11');
    assert.equal(o.recentAudit[0].actor, c.admin.name);
    assert.equal(o.recentAudit[0].meta.secret, undefined, 'meta is trimmed to safe, short fields');
  });

  it('endpoint: 200 for an admin, no secrets; any query -> 400', async () => {
    const res = await request(app).get('/api/admin/overview').set(authHeaders(c.admin));
    assert.equal(res.status, 200, res.text);
    for (const k of FORBIDDEN_KEYS) assert.ok(!keysIn(res.body).has(k), k);
    assert.ok(!res.text.includes(c.donor.email));
    assert.equal((await request(app).get('/api/admin/overview?x=1').set(authHeaders(c.admin))).status, 400);
  });

  it('access: no token 401; donor / NGO / suspended admin 403', async () => {
    assert.equal((await request(app).get('/api/admin/overview')).status, 401);
    for (const user of [c.donor, c.ngo, c.suspendedAdmin]) {
      assert.equal((await request(app).get('/api/admin/overview').set(authHeaders(user))).status, 403);
    }
  });
});
