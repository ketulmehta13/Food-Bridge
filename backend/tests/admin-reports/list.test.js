import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { REPORT_STATUS as RS } from '../../src/constants/index.js';
import { createCast, userReport, donationReport } from './fixtures.js';

const URL = '/api/admin/reports';

describe('GET /api/admin/reports', () => {
  let c;
  const get = (user, query = '') => {
    let req = request(app).get(`${URL}${query}`);
    if (user) req = req.set(authHeaders(user));
    return req;
  };

  before(async () => {
    await startDb();
    c = await createCast();
    const day = 24 * 60 * 60 * 1000;
    const at = (daysAgo) => new Date(Date.now() - daysAgo * day);
    // 6 reports: 2 OPEN, 1 IN_REVIEW, 2 RESOLVED, 1 DISMISSED (distinct reporters/targets so the
    // one-open-report index is respected).
    await userReport(c, { createdAt: at(5) }); // OPEN, NO_SHOW, USER
    await donationReport(c, { createdAt: at(4), evidence: { url: 'https://fake.storage.test/e.jpg', publicId: 'secret/e' } }); // OPEN, SPOILED_FOOD
    await userReport(c, { reporter: c.otherDonor._id, reason: 'MISBEHAVIOUR', status: RS.IN_REVIEW, createdAt: at(3) });
    await userReport(c, { status: RS.RESOLVED, createdAt: at(2) });
    await donationReport(c, { status: RS.RESOLVED, reason: 'UNSAFE_FOOD', createdAt: at(1) });
    await donationReport(c, { status: RS.DISMISSED, reason: 'FAKE_POST', createdAt: at(0) });
  });
  after(stopDb);

  it('lists all reports newest first with countsByStatus', async () => {
    const res = await get(c.admin);
    assert.equal(res.status, 200, res.text);
    const { items, pagination, countsByStatus } = res.body.data;
    assert.equal(pagination.total, 6);
    assert.deepEqual(countsByStatus, { OPEN: 2, IN_REVIEW: 1, RESOLVED: 2, DISMISSED: 1 });
    const times = items.map((r) => new Date(r.createdAt).getTime());
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
  });

  it('items: reason, type, status, reporter {name, userType}, target summary, hasEvidence only', async () => {
    const { items } = (await get(c.admin, '?status=OPEN')).body.data;
    const donationOne = items.find((r) => r.targetType === 'DONATION');
    const userOne = items.find((r) => r.targetType === 'USER');
    assert.deepEqual(donationOne.reporter, { name: c.ngo.name, userType: 'NGO' });
    assert.equal(donationOne.target.name, 'Spice Hub');
    assert.equal(donationOne.target.donationSummary, 'Veg pulao, Raita');
    assert.equal(donationOne.hasEvidence, true);
    assert.equal(userOne.target.name, c.ngo.ngoProfile.orgName);
    assert.equal(userOne.hasEvidence, false);
    assert.deepEqual(Object.keys(userOne).sort(), ['_id', 'createdAt', 'hasEvidence', 'reason', 'reporter', 'status', 'target', 'targetType']);
  });

  it('the list never carries contact details, descriptions or storage ids', async () => {
    const res = await get(c.admin);
    for (const secret of [c.donor.email, c.ngo.email, '9400000001', '9400000002', 'secret/e', 'never arrived', 'publicId']) {
      assert.ok(!res.text.includes(secret), secret);
    }
  });

  it('filters: status, reason, targetType; counts follow reason/type but not status', async () => {
    const byStatus = (await get(c.admin, '?status=RESOLVED')).body.data;
    assert.equal(byStatus.pagination.total, 2);
    assert.ok(byStatus.items.every((r) => r.status === RS.RESOLVED));
    assert.deepEqual(byStatus.countsByStatus, { OPEN: 2, IN_REVIEW: 1, RESOLVED: 2, DISMISSED: 1 });

    const donations = (await get(c.admin, '?targetType=DONATION')).body.data;
    assert.equal(donations.pagination.total, 3);
    assert.deepEqual(donations.countsByStatus, { OPEN: 1, IN_REVIEW: 0, RESOLVED: 1, DISMISSED: 1 });

    const noShow = (await get(c.admin, '?reason=NO_SHOW&status=OPEN')).body.data;
    assert.equal(noShow.pagination.total, 1);
    assert.deepEqual(noShow.countsByStatus, { OPEN: 1, IN_REVIEW: 0, RESOLVED: 1, DISMISSED: 0 });
  });

  it('sort=oldest and pagination', async () => {
    const oldest = (await get(c.admin, '?sort=oldest&limit=2')).body.data;
    assert.equal(oldest.items[0].reason, 'NO_SHOW');
    assert.equal(oldest.items.length, 2);
    assert.equal(oldest.pagination.totalPages, 3);
    const page3 = (await get(c.admin, '?sort=oldest&limit=2&page=3')).body.data;
    assert.equal(page3.items[1].reason, 'FAKE_POST');
  });

  it('bad queries -> 400', async () => {
    for (const q of ['?limit=51', '?limit=0', '?page=0', '?status=BAD', '?reason=BORED', '?targetType=NGO', '?sort=-createdAt', '?status[$ne]=x', '?reporter=abc', '?q=x']) {
      assert.equal((await get(c.admin, q)).status, 400, q);
    }
  });

  it('access: no token 401, donor / NGO 403, suspended admin 403', async () => {
    assert.equal((await get(null)).status, 401);
    assert.equal((await get(c.donor)).status, 403);
    assert.equal((await get(c.ngo)).status, 403);
    assert.equal((await get(c.suspendedAdmin)).status, 403);
  });
});
