import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Report } from '../../src/models/Report.js';
import { createReport } from '../../src/services/report.service.js';
import { ROLES, USER_TYPES, DONATION_STATUS as S, REPORT_STATUS } from '../../src/constants/index.js';

const URL = '/api/reports/mine';

describe('GET /api/reports/mine', () => {
  let u;
  let donation;
  let mine; // donorA's reports

  const get = (user, query = '') => {
    let req = request(app).get(`${URL}${query}`);
    if (user) req = req.set(authHeaders(user));
    return req;
  };

  before(async () => {
    await startDb();
    const [donorA, donorB, ngo, ngo2, inactive, admin] = await Promise.all([
      createUser(USER_TYPES.DONOR, { phone: '9300000001' }),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO, { phone: '9300000002' }),
      createUser(USER_TYPES.NGO),
      createUser(USER_TYPES.DONOR, { isActive: false }),
      createUser(ROLES.ADMIN),
    ]);
    u = { donorA, donorB, ngo, ngo2, inactive, admin };
    donation = await createDonation(donorA, {
      status: S.CLAIMED,
      claimedBy: ngo._id,
      claimedAt: new Date(),
      items: [{ name: 'Veg biryani', quantity: 5, unit: 'KG' }, { name: 'Rotis', quantity: 40, unit: 'PIECES' }],
    });
    const asDonor = { id: String(donorA._id), userType: USER_TYPES.DONOR };
    const asNgo = { id: String(ngo._id), userType: USER_TYPES.NGO };
    const base = { donationId: String(donation._id), description: 'Something went wrong with this pickup.' };

    mine = [
      await createReport(asDonor, { ...base, targetType: 'USER', targetUserId: String(ngo._id), reason: 'NO_SHOW' }),
    ];
    // A resolved one (resolved later by Task 6; simulated here) plus a fresh open one.
    await Report.updateOne(
      { _id: mine[0]._id },
      { status: REPORT_STATUS.RESOLVED, resolution: { note: 'We warned the NGO.', action: 'WARNED', by: admin._id, at: new Date() } }
    );
    mine.push(await createReport(asDonor, { ...base, targetType: 'USER', targetUserId: String(ngo._id), reason: 'MISBEHAVIOUR' }));
    // Someone else's report (must never show up for donorA).
    await createReport(asNgo, { ...base, targetType: 'DONATION', reason: 'SPOILED_FOOD', description: 'NGO private text about the food.' });
    // An open report that already has a resolution draft (note must stay hidden until resolved).
    await Report.updateOne({ _id: mine[1]._id }, { status: REPORT_STATUS.IN_REVIEW, resolution: { note: 'Draft, not final' } });
  });
  after(stopDb);

  it('returns only my reports, newest first, with a short donation summary', async () => {
    const res = await get(u.donorA);
    assert.equal(res.status, 200, res.text);
    const { items, pagination } = res.body.data;
    assert.equal(pagination.total, 2);
    assert.deepEqual(items.map((r) => String(r._id)), [String(mine[1]._id), String(mine[0]._id)]);
    assert.equal(items[0].donation.summary, 'Veg biryani, Rotis');
    assert.ok(!res.text.includes('NGO private text'));
  });

  it('resolution note only once the report is resolved / dismissed', async () => {
    const { items } = (await get(u.donorA)).body.data;
    const resolved = items.find((r) => r.status === REPORT_STATUS.RESOLVED);
    const inReview = items.find((r) => r.status === REPORT_STATUS.IN_REVIEW);
    assert.equal(resolved.resolution.note, 'We warned the NGO.');
    assert.equal(inReview.resolution, null);
    assert.ok(!JSON.stringify(items).includes('Draft, not final'));
  });

  it("never returns other users' data (ids, names, contact details, admin id)", async () => {
    const res = await get(u.donorA);
    for (const secret of [u.ngo.name, u.ngo.email, '9300000002', String(u.ngo._id), String(u.admin._id), u.donorA.email]) {
      assert.ok(!res.text.includes(secret), `leaked ${secret}`);
    }
    for (const key of ['reporter', 'targetUser', 'targetId', 'publicId', 'action', 'by']) {
      assert.ok(!res.text.includes(`"${key}"`), `has key ${key}`);
    }
  });

  it('an NGO sees only its own reports', async () => {
    const res = await get(u.ngo);
    assert.equal(res.body.data.pagination.total, 1);
    assert.equal(res.body.data.items[0].reason, 'SPOILED_FOOD');
    assert.equal((await get(u.ngo2)).body.data.pagination.total, 0);
  });

  it('status filter and pagination', async () => {
    const open = await get(u.donorA, `?status=${REPORT_STATUS.RESOLVED}`);
    assert.equal(open.body.data.pagination.total, 1);
    const page = await get(u.donorA, '?limit=1&page=2');
    assert.equal(page.body.data.items.length, 1);
    assert.equal(String(page.body.data.items[0]._id), String(mine[0]._id));
  });

  it('bad query -> 400 (limit 51, unknown status, unknown key, operators, reporter override)', async () => {
    for (const q of ['?limit=51', '?limit=0', '?page=0', '?status=BAD', '?sort=reporter', '?status[$ne]=x', `?reporter=${u.ngo._id}`]) {
      assert.equal((await get(u.donorA, q)).status, 400, q);
    }
  });

  it('access: no token 401, admin 403, inactive 403', async () => {
    assert.equal((await get(null)).status, 401);
    assert.equal((await get(u.admin)).status, 403);
    assert.equal((await get(u.inactive)).status, 403);
  });
});
