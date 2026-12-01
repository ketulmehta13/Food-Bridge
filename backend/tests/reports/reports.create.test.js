import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { spyEmitter } from '../helpers/spyEmitter.js';
import app from '../../src/app.js';
import { Report } from '../../src/models/Report.js';
import { Notification } from '../../src/models/Notification.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { reportLimiter, REPORT_RATE_LIMIT } from '../../src/middlewares/reportLimits.middleware.js';
import { setIoForTests, resetIo } from '../../src/sockets/emitter.js';
import { toPoint } from '../../src/utils/geo.js';
import {
  ROLES,
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS as S,
  CLAIM_ACTIONS,
  REPORT_STATUS,
  NOTIFICATION_TYPES,
  SOCKET_EVENTS,
} from '../../src/constants/index.js';

const URL = '/api/reports';
const DESCRIPTION = 'The food smelled bad when we opened it.';

describe('POST /api/reports', () => {
  let u; // users
  let dClaimed; // donorA's donation, claimed by u.ngo, previously claimed by u.ngoPast
  let dAvail; // donorA's available donation near Ahmedabad
  let dOther; // donorB's donation claimed by u.ngoOther
  let spy;

  const post = (user, body, headers) => {
    let req = request(app).post(URL);
    if (user) req = req.set(authHeaders(user));
    if (headers) req = req.set(headers);
    return req.send(body);
  };
  const donationReport = (overrides = {}) => ({
    targetType: 'DONATION',
    donationId: String(dClaimed._id),
    reason: 'SPOILED_FOOD',
    description: DESCRIPTION,
    ...overrides,
  });
  const userReport = (targetUser, overrides = {}) => ({
    targetType: 'USER',
    donationId: String(dClaimed._id),
    targetUserId: String(targetUser._id),
    reason: 'NO_SHOW',
    description: 'They did not come during the pickup window.',
    ...overrides,
  });

  before(async () => {
    await startDb();
    const mumbai = toPoint(19.076, 72.8777); // ~440 km from the donations
    const [donorA, donorB, pendingDonor, ngo, ngoPast, ngoNear, ngoFar, ngoOther, pendingNgo, suspendedNgo, admin, admin2, inactiveAdmin] =
      await Promise.all([
        createUser(USER_TYPES.DONOR, { phone: '9200000001' }),
        createUser(USER_TYPES.DONOR),
        createUser(USER_TYPES.DONOR, { verificationStatus: VERIFICATION_STATUS.PENDING }),
        createUser(USER_TYPES.NGO, { phone: '9200000002' }),
        createUser(USER_TYPES.NGO),
        createUser(USER_TYPES.NGO),
        createUser(USER_TYPES.NGO, { location: mumbai }),
        createUser(USER_TYPES.NGO),
        createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING }),
        createUser(USER_TYPES.NGO, { isActive: false }),
        createUser(ROLES.ADMIN),
        createUser(ROLES.ADMIN),
        createUser(ROLES.ADMIN, { isActive: false }),
      ]);
    u = { donorA, donorB, pendingDonor, ngo, ngoPast, ngoNear, ngoFar, ngoOther, pendingNgo, suspendedNgo, admin, admin2, inactiveAdmin };

    dClaimed = await createDonation(donorA, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() });
    dAvail = await createDonation(donorA);
    dOther = await createDonation(donorB, { status: S.CLAIMED, claimedBy: ngoOther._id, claimedAt: new Date() });
    await ClaimHistory.create([
      { donation: dClaimed._id, ngo: ngoPast._id, actor: ngoPast._id, action: CLAIM_ACTIONS.CLAIMED },
      { donation: dClaimed._id, ngo: ngoPast._id, actor: ngoPast._id, action: CLAIM_ACTIONS.UNCLAIMED },
      { donation: dClaimed._id, ngo: ngo._id, actor: ngo._id, action: CLAIM_ACTIONS.CLAIMED },
    ]);
  });
  after(async () => {
    resetIo();
    await stopDb();
  });
  beforeEach(async () => {
    await Promise.all([Report.deleteMany({}), Notification.deleteMany({})]);
    for (const user of Object.values(u)) await reportLimiter.resetKey(`report:${user._id}`);
    spy?.restore();
    spy = spyEmitter();
  });

  // ---------------- who can report what ----------------
  describe('who can report', () => {
    it('NGO reports a donation it claimed -> 201, stored with the donor as targetUser', async () => {
      const res = await post(u.ngo, donationReport());
      assert.equal(res.status, 201, res.text);
      const r = res.body.data;
      assert.equal(r.status, REPORT_STATUS.OPEN);
      assert.equal(r.reporterType, USER_TYPES.NGO);
      assert.equal(r.targetType, 'DONATION');
      assert.equal(String(r.targetId), String(dClaimed._id));
      assert.equal(String(r.targetUser), String(u.donorA._id));
      assert.equal(r.description, DESCRIPTION);
      assert.equal(r.evidence, undefined);
      assert.equal(r.resolution, undefined);
    });

    it('NGO reports a donation it can see in its feed (claimable, within its radius) -> 201', async () => {
      const res = await post(u.ngoNear, donationReport({ donationId: String(dAvail._id), reason: 'FAKE_POST' }));
      assert.equal(res.status, 201, res.text);
    });

    it('NGO that claimed it in the past (claim history) -> 201', async () => {
      const res = await post(u.ngoPast, donationReport({ reason: 'UNSAFE_FOOD' }));
      assert.equal(res.status, 201, res.text);
    });

    it('NGO outside its service radius -> 404', async () => {
      const res = await post(u.ngoFar, donationReport({ donationId: String(dAvail._id) }));
      assert.equal(res.status, 404);
    });

    it("NGO reporting someone else's claimed donation (not visible to it) -> 404", async () => {
      const res = await post(u.ngoNear, donationReport());
      assert.equal(res.status, 404);
    });

    it('unknown donation id -> 404 (same as not involved)', async () => {
      const res = await post(u.ngo, donationReport({ donationId: '64b7f0c2a1b2c3d4e5f60718' }));
      assert.equal(res.status, 404);
      assert.equal(res.body.message, (await post(u.ngoNear, donationReport())).body.message);
    });

    it('donor reports the NGO that claims its donation -> 201', async () => {
      const res = await post(u.donorA, userReport(u.ngo));
      assert.equal(res.status, 201, res.text);
      assert.equal(String(res.body.data.targetUser), String(u.ngo._id));
      assert.equal(res.body.data.reporterType, USER_TYPES.DONOR);
    });

    it('donor reports an NGO that claimed it before (claim history) -> 201', async () => {
      assert.equal((await post(u.donorA, userReport(u.ngoPast, { reason: 'MISBEHAVIOUR' }))).status, 201);
    });

    it('donor reports a random NGO that never claimed it -> 404', async () => {
      assert.equal((await post(u.donorA, userReport(u.ngoNear))).status, 404);
    });

    it("donor reports through someone else's donation -> 404", async () => {
      assert.equal((await post(u.donorA, userReport(u.ngoOther, { donationId: String(dOther._id) }))).status, 404);
      assert.equal((await post(u.donorB, userReport(u.ngo))).status, 404);
    });

    it('NGO reports the donor of a donation it claimed -> 201', async () => {
      const res = await post(u.ngo, userReport(u.donorA, { reason: 'MISBEHAVIOUR' }));
      assert.equal(res.status, 201, res.text);
    });

    it('NGO reports the donor of a donation it never claimed -> 404', async () => {
      assert.equal((await post(u.ngoNear, userReport(u.donorA, { donationId: String(dAvail._id), reason: 'MISBEHAVIOUR' }))).status, 404);
      assert.equal((await post(u.ngo, userReport(u.donorB, { donationId: String(dOther._id), reason: 'MISBEHAVIOUR' }))).status, 404);
    });

    it('NGO reports a user who is not the donor of that donation -> 404', async () => {
      assert.equal((await post(u.ngo, userReport(u.donorB, { reason: 'MISBEHAVIOUR' }))).status, 404);
    });

    it('report yourself -> 400', async () => {
      const res = await post(u.donorA, userReport(u.donorA, { reason: 'OTHER' }));
      assert.equal(res.status, 400);
      assert.match(res.body.message, /yourself/);
    });

    it('a donor reporting a DONATION -> 400', async () => {
      const res = await post(u.donorA, donationReport());
      assert.equal(res.status, 400);
    });
  });

  // ---------------- access control ----------------
  describe('access control', () => {
    it('no token -> 401', async () => {
      assert.equal((await post(null, donationReport(), { 'X-Requested-With': 'XMLHttpRequest' })).status, 401);
    });
    it('admin token -> 403 (admins review reports, they do not file them)', async () => {
      assert.equal((await post(u.admin, donationReport())).status, 403);
    });
    it('pending NGO -> 403, pending donor -> 403', async () => {
      assert.equal((await post(u.pendingNgo, donationReport())).status, 403);
      assert.equal((await post(u.pendingDonor, userReport(u.ngo))).status, 403);
    });
    it('suspended (inactive) user -> 403', async () => {
      assert.equal((await post(u.suspendedNgo, donationReport())).status, 403);
    });
    it('stale VERIFIED token of a now-pending user -> 403 (verification reloaded from the DB)', async () => {
      const res = await request(app)
        .post(URL)
        .set(authHeaders(u.pendingNgo, { verificationStatus: VERIFICATION_STATUS.VERIFIED }))
        .send(donationReport());
      assert.equal(res.status, 403);
    });
    it('missing CSRF header -> 403', async () => {
      const res = await request(app)
        .post(URL)
        .set('Authorization', authHeaders(u.ngo).Authorization)
        .send(donationReport());
      assert.equal(res.status, 403);
    });
    it('non-JSON body -> 415', async () => {
      const res = await post(u.ngo, 'targetType=DONATION', { 'Content-Type': 'application/x-www-form-urlencoded' });
      assert.equal(res.status, 415);
    });
    it('nothing is saved by any rejected request above', async () => {
      await post(u.admin, donationReport());
      await post(u.pendingNgo, donationReport());
      assert.equal(await Report.countDocuments(), 0);
    });
  });

  // ---------------- validation ----------------
  describe('validation', () => {
    const bad = async (body, user = u.ngo) => {
      await reportLimiter.resetKey(`report:${user._id}`); // many attacks per test; the limit has its own test
      const res = await post(user, body);
      assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${res.status} ${res.text}`);
      return res;
    };

    it('reason that does not fit the target -> 400', async () => {
      await bad(donationReport({ reason: 'NO_SHOW' }));
      await bad(donationReport({ reason: 'MISBEHAVIOUR' }));
      await bad(userReport(u.donorA, { reason: 'SPOILED_FOOD' }));
      await bad(userReport(u.donorA, { reason: 'UNSAFE_FOOD' }));
    });
    it('unknown reason / target type -> 400', async () => {
      await bad(donationReport({ reason: 'BORED' }));
      await bad(donationReport({ targetType: 'NGO' }));
    });
    it('USER report without targetUserId, DONATION report with one -> 400', async () => {
      const { targetUserId, ...noTarget } = userReport(u.donorA);
      assert.ok(targetUserId);
      await bad(noTarget);
      await bad(donationReport({ targetUserId: String(u.donorA._id) }));
    });
    it('description too short (after trimming) or too long -> 400', async () => {
      await bad(donationReport({ description: 'too short' }));
      await bad(donationReport({ description: `   ${'x'.repeat(8)}   ` }));
      await bad(donationReport({ description: 'x'.repeat(1001) }));
      assert.equal((await post(u.ngo, donationReport({ description: 'x'.repeat(1000) }))).status, 201);
    });
    it('description is stored trimmed', async () => {
      const res = await post(u.ngo, donationReport({ description: `   ${DESCRIPTION}   ` }));
      assert.equal(res.body.data.description, DESCRIPTION);
    });
    it('forbidden fields (status, reporter, resolution, evidence, targetUser, ...) -> 400', async () => {
      const attacks = {
        status: REPORT_STATUS.RESOLVED,
        reporter: String(u.donorB._id),
        reporterType: 'DONOR',
        resolution: { note: 'done' },
        evidence: { url: 'https://evil.example/x.jpg', publicId: 'x' },
        targetUser: String(u.donorB._id),
        targetId: String(u.donorB._id),
        _id: '64b7f0c2a1b2c3d4e5f60718',
      };
      for (const [field, value] of Object.entries(attacks)) await bad(donationReport({ [field]: value }));
      assert.equal(await Report.countDocuments(), 0);
    });
    it('malformed ids and operator injection -> 400', async () => {
      await bad(donationReport({ donationId: 'abc' }));
      await bad(donationReport({ donationId: { $ne: null } }));
      await bad(userReport(u.donorA, { targetUserId: { $gt: '' } }));
      await bad(donationReport({ description: { $ne: null } }));
    });
    it('unknown query parameter -> 400', async () => {
      const res = await request(app).post(`${URL}?reporter=x`).set(authHeaders(u.ngo)).send(donationReport());
      assert.equal(res.status, 400);
    });
  });

  // ---------------- duplicates ----------------
  describe('duplicates', () => {
    it('second open report on the same target -> 409 "You have already reported this"', async () => {
      assert.equal((await post(u.ngo, donationReport())).status, 201);
      const res = await post(u.ngo, donationReport({ reason: 'UNSAFE_FOOD', description: 'A different description here.' }));
      assert.equal(res.status, 409);
      assert.equal(res.body.message, 'You have already reported this');
    });
    it('two parallel identical requests -> exactly one 201', async () => {
      const results = await Promise.all([post(u.ngo, donationReport()), post(u.ngo, donationReport())]);
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
      assert.equal(await Report.countDocuments(), 1);
    });
    it('a different reporter on the same target is fine; so is the same reporter on another target', async () => {
      assert.equal((await post(u.ngo, donationReport())).status, 201);
      assert.equal((await post(u.ngoPast, donationReport())).status, 201);
      assert.equal((await post(u.ngo, userReport(u.donorA, { reason: 'OTHER' }))).status, 201);
    });
    it('after the first report is resolved, a new one is allowed', async () => {
      const first = await post(u.ngo, donationReport());
      await Report.updateOne({ _id: first.body.data._id }, { status: REPORT_STATUS.RESOLVED });
      assert.equal((await post(u.ngo, donationReport())).status, 201);
      await Report.updateOne({ status: REPORT_STATUS.OPEN }, { status: REPORT_STATUS.IN_REVIEW });
      assert.equal((await post(u.ngo, donationReport())).status, 409, 'IN_REVIEW still blocks a duplicate');
    });
  });

  // ---------------- admin alerts ----------------
  describe('admin alerts', () => {
    it('every ACTIVE admin gets a REPORT_NEW notification; inactive admins and others do not', async () => {
      const res = await post(u.ngo, donationReport());
      const notes = await Notification.find({ type: NOTIFICATION_TYPES.REPORT_NEW }).lean();
      assert.deepEqual(notes.map((n) => String(n.user)).sort(), [String(u.admin._id), String(u.admin2._id)].sort());
      for (const n of notes) {
        assert.equal(n.title, 'New report: Spoiled food');
        assert.equal(String(n.data.reportId), String(res.body.data._id));
        assert.equal(String(n.data.donationId), String(dClaimed._id));
        assert.ok(!n.message.includes(DESCRIPTION));
      }
    });
    it('live report:new to the admins room with ids and categories only', async () => {
      const res = await post(u.donorA, userReport(u.ngo));
      const live = spy.events.filter((e) => e.event === SOCKET_EVENTS.REPORT_NEW);
      assert.equal(live.length, 1);
      assert.equal(live[0].room, 'admins');
      assert.deepEqual(Object.keys(live[0].payload).sort(), ['createdAt', 'id', 'reason', 'targetType']);
      assert.equal(live[0].payload.id, String(res.body.data._id));
      const text = JSON.stringify(live[0].payload);
      for (const secret of ['They did not come', u.donorA.name, u.ngo.name, u.donorA.email, u.ngo.email, '9200000001', '9200000002']) {
        assert.ok(!text.includes(secret), `payload leaked ${secret}`);
      }
    });
    it('no admin alert for a rejected report', async () => {
      await post(u.ngoFar, donationReport({ donationId: String(dAvail._id) }));
      assert.equal(await Notification.countDocuments(), 0);
      assert.equal(spy.events.length, 0);
    });
    it('a failing socket emit never fails the request', async () => {
      setIoForTests({ to: () => ({ emit: () => { throw new Error('socket down'); } }) });
      const res = await post(u.ngo, donationReport());
      assert.equal(res.status, 201);
      assert.equal(await Report.countDocuments(), 1);
    });
  });

  // ---------------- rate limit ----------------
  describe('rate limit', () => {
    it(`more than ${REPORT_RATE_LIMIT.limit} report requests per hour -> 429 (per user)`, async () => {
      for (let i = 0; i < REPORT_RATE_LIMIT.limit; i += 1) {
        assert.equal((await post(u.ngoNear, {})).status, 400);
      }
      assert.equal((await post(u.ngoNear, donationReport({ donationId: String(dAvail._id) }))).status, 429);
      // Another user is not affected.
      assert.equal((await post(u.ngo, donationReport())).status, 201);
    });
  });
});
