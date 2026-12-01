import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { spyEmitter } from '../helpers/spyEmitter.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { Notification } from '../../src/models/Notification.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { generatePickupOtp } from '../../src/services/pickupOtp.service.js';
import { adminWriteLimiter, ADMIN_RATE_LIMITS } from '../../src/middlewares/admin.middleware.js';
import { writeLimiter } from '../../src/middlewares/donorLimits.middleware.js';
import {
  AUDIT_ACTIONS,
  CLAIM_ACTIONS,
  DONATION_STATUS as S,
  NOTIFICATION_TYPES as T,
  SOCKET_EVENTS as E,
} from '../../src/constants/index.js';
import { createCast, keysIn, FORBIDDEN_KEYS } from './fixtures.js';

const url = (id) => `/api/admin/donations/${id}/cancel`;
const REASON = 'Unsafe listing: photos show spoiled food.';

describe('PATCH /api/admin/donations/:id/cancel', () => {
  let c;
  let spy;
  const cancel = (id, body = { reason: REASON }, user = c.admin) => {
    let req = request(app).patch(url(id));
    if (user) req = req.set(authHeaders(user));
    return req.send(body);
  };
  const claimed = () =>
    createDonation(c.donor, { status: S.CLAIMED, claimedBy: c.ngo._id, claimedAt: new Date() });

  before(async () => {
    await startDb();
    c = await createCast();
  });
  after(async () => {
    spy?.restore();
    await stopDb();
  });
  beforeEach(async () => {
    await Promise.all([Donation.deleteMany({}), ClaimHistory.deleteMany({}), Notification.deleteMany({}), AuditLog.deleteMany({})]);
    for (const u of [c.admin, c.admin2]) await adminWriteLimiter.resetKey(`admin-write:${u._id}`);
    await writeLimiter.resetKey(`user:${c.donor._id}`);
    spy?.restore();
    spy = spyEmitter();
  });

  it('AVAILABLE -> CANCELLED: reason, time and admin stored; audit; donor told; nearby NGOs get donation:removed', async () => {
    const d = await createDonation(c.donor);
    const res = await cancel(d._id);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.status, S.CANCELLED);
    assert.equal(res.body.data.cancellation.reason, REASON);
    assert.equal(res.body.data.cancellation.byAdmin.name, c.admin.name);

    const doc = await Donation.findById(d._id).select('+cancelledByAdmin').lean();
    assert.equal(doc.status, S.CANCELLED);
    assert.equal(String(doc.cancelledByAdmin), String(c.admin._id));
    assert.ok(doc.cancelledAt instanceof Date);

    const audit = await AuditLog.find({ entityId: d._id }).lean();
    assert.equal(audit.length, 1);
    assert.equal(audit[0].action, AUDIT_ACTIONS.DONATION_CANCELLED_BY_ADMIN);
    assert.deepEqual(audit[0].meta, { reason: REASON, previousStatus: S.AVAILABLE });
    assert.equal(await ClaimHistory.countDocuments(), 0, 'no claim history when it was not claimed');

    const note = await Notification.findOne({ user: c.donor._id }).lean();
    assert.equal(note.title, 'Your donation was removed by FoodBridge');
    assert.equal(note.message, `Your donation was removed by FoodBridge: ${REASON}`);
    assert.ok(!JSON.stringify(note).includes(c.admin.name));

    assert.ok(spy.to(c.ngo._id).some((e) => e.event === E.DONATION_REMOVED && e.payload.id === String(d._id)));
    assert.ok(spy.to(c.donor._id).some((e) => e.event === E.DONATION_CANCELLED));
  });

  it('CLAIMED -> CANCELLED: CANCELLED_BY_ADMIN in claim history, OTP cleared, the NGO is told', async () => {
    const d = await claimed();
    await generatePickupOtp(c.donor._id, d._id);
    const res = await cancel(d._id);
    assert.equal(res.status, 200, res.text);

    const doc = await Donation.findById(d._id).select('+pickupOtpHash').lean();
    assert.equal(doc.pickupOtpHash, undefined);
    assert.equal(doc.otpGeneratedAt, undefined);
    const history = await ClaimHistory.find({ donation: d._id }).lean();
    assert.equal(history.length, 1);
    assert.equal(history[0].action, CLAIM_ACTIONS.CANCELLED_BY_ADMIN);
    assert.equal(String(history[0].ngo), String(c.ngo._id));
    assert.equal(history[0].reason, REASON);

    const ngoNote = await Notification.findOne({ user: c.ngo._id, type: T.DONATION_CANCELLED }).lean();
    assert.equal(ngoNote.title, 'Donation removed by FoodBridge');
    assert.ok(ngoNote.message.includes(REASON));
    assert.ok(spy.to(c.ngo._id).some((e) => e.event === E.DONATION_CANCELLED));
    assert.equal((await AuditLog.findOne({ entityId: d._id }).lean()).meta.previousStatus, S.CLAIMED);
  });

  it('PICKED_UP / DISTRIBUTED / EXPIRED / CANCELLED -> 409, nothing changed', async () => {
    for (const status of [S.PICKED_UP, S.DISTRIBUTED, S.EXPIRED, S.CANCELLED]) {
      const d = await createDonation(c.donor, { status, claimedBy: c.ngo._id, claimedAt: new Date() });
      const res = await cancel(d._id);
      assert.equal(res.status, 409, status);
      assert.equal((await Donation.findById(d._id).lean()).status, status);
    }
    assert.equal(await AuditLog.countDocuments(), 0);
    assert.equal(await Notification.countDocuments(), 0);
  });

  it('unknown id -> 404, malformed id -> 400', async () => {
    assert.equal((await cancel('64b7f0c2a1b2c3d4e5f60718')).status, 404);
    assert.equal((await cancel('abc')).status, 400);
  });

  it('reason too short / too long / missing; extra fields -> 400', async () => {
    const d = await createDonation(c.donor);
    for (const body of [
      { reason: 'too short' },
      { reason: `   ${'x'.repeat(8)}   ` },
      { reason: 'x'.repeat(501) },
      {},
      { reason: { $ne: null } },
      { reason: REASON, status: S.AVAILABLE },
      { reason: REASON, cancelledByAdmin: String(c.admin2._id) },
      { reason: REASON, donor: String(c.donor2._id) },
    ]) {
      assert.equal((await cancel(d._id, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await Donation.findById(d._id).lean()).status, S.AVAILABLE);
  });

  it("the donor's own views show CANCELLED with the reason, never the admin", async () => {
    const d = await claimed();
    await cancel(d._id);
    const detail = await request(app).get(`/api/donor/donations/${d._id}`).set(authHeaders(c.donor));
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.donation.status, S.CANCELLED);
    assert.equal(detail.body.data.donation.cancelReason, REASON);
    assert.ok(detail.body.data.history.some((h) => h.action === CLAIM_ACTIONS.CANCELLED_BY_ADMIN));
    const list = await request(app).get('/api/donor/donations').set(authHeaders(c.donor));
    for (const res of [detail, list]) {
      assert.ok(!res.text.includes('cancelledByAdmin'));
      assert.ok(!res.text.includes(String(c.admin._id)));
      assert.ok(!res.text.includes(c.admin.name));
    }
  });

  it('the response never leaks OTP data, passwords, tokens or storage ids', async () => {
    const d = await claimed();
    await generatePickupOtp(c.donor._id, d._id);
    const res = await cancel(d._id);
    const keys = keysIn(res.body);
    for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), k);
  });

  describe('races', () => {
    it('two admins cancel at once -> exactly one 200, one audit entry', async () => {
      const d = await createDonation(c.donor);
      const results = await Promise.all([cancel(d._id), cancel(d._id, { reason: REASON }, c.admin2)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(await AuditLog.countDocuments({ entityId: d._id }), 1);
    });

    it('admin cancel vs donor cancel -> exactly one wins', async () => {
      const d = await createDonation(c.donor);
      const results = await Promise.all([
        cancel(d._id),
        request(app).patch(`/api/donor/donations/${d._id}/cancel`).set(authHeaders(c.donor)).send({}),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    });

    it('admin cancel vs NGO claim -> always a consistent final state (never claimed after cancel)', async () => {
      for (let round = 0; round < 5; round += 1) {
        const d = await createDonation(c.donor);
        const [cancelRes, claimRes] = await Promise.all([
          cancel(d._id),
          request(app).post(`/api/ngo/donations/${d._id}/claim`).set(authHeaders(c.ngo)).send({}),
        ]);
        const doc = await Donation.findById(d._id).lean();
        assert.equal(cancelRes.status, 200, 'an admin can always remove AVAILABLE or CLAIMED food');
        assert.equal(doc.status, S.CANCELLED);
        const actions = (await ClaimHistory.find({ donation: d._id }).sort({ at: 1, _id: 1 }).lean()).map((h) => h.action);
        if (claimRes.status === 200) {
          assert.deepEqual(actions, [CLAIM_ACTIONS.CLAIMED, CLAIM_ACTIONS.CANCELLED_BY_ADMIN], 'claimed first, then removed');
        } else {
          assert.equal(claimRes.status, 409, `claim -> ${claimRes.status} ${claimRes.text}`);
          assert.deepEqual(actions, []);
        }
      }
    });
  });

  describe('access', () => {
    it('no token 401; donor / NGO / suspended admin 403; nothing changed', async () => {
      const d = await createDonation(c.donor);
      assert.equal((await cancel(d._id, { reason: REASON }, null).set('X-Requested-With', 'XMLHttpRequest')).status, 401);
      for (const user of [c.donor, c.ngo, c.suspendedAdmin]) assert.equal((await cancel(d._id, { reason: REASON }, user)).status, 403);
      assert.equal((await Donation.findById(d._id).lean()).status, S.AVAILABLE);
    });

    it('missing CSRF header -> 403; non-JSON body -> 415', async () => {
      const d = await createDonation(c.donor);
      const noCsrf = await request(app).patch(url(d._id)).set('Authorization', authHeaders(c.admin).Authorization).send({ reason: REASON });
      assert.equal(noCsrf.status, 403);
      const form = await request(app).patch(url(d._id)).set(authHeaders(c.admin)).set('Content-Type', 'text/plain').send(`reason=${REASON}`);
      assert.equal(form.status, 415);
    });

    it(`rate limit: more than ${ADMIN_RATE_LIMITS.WRITE.limit} admin writes -> 429`, async () => {
      const d = await createDonation(c.donor);
      for (let i = 0; i < ADMIN_RATE_LIMITS.WRITE.limit; i += 1) await cancel('64b7f0c2a1b2c3d4e5f60718');
      assert.equal((await cancel(d._id)).status, 429);
      assert.equal((await Donation.findById(d._id).lean()).status, S.AVAILABLE);
    });
  });
});
