import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Report } from '../../src/models/Report.js';
import { User } from '../../src/models/User.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { Notification } from '../../src/models/Notification.js';
import { adminWriteLimiter, ADMIN_RATE_LIMITS } from '../../src/middlewares/admin.middleware.js';
import { reportLimiter } from '../../src/middlewares/reportLimits.middleware.js';
import { AUDIT_ACTIONS, NOTIFICATION_TYPES, REPORT_STATUS as RS } from '../../src/constants/index.js';
import { createCast, userReport, donationReport, DESCRIPTION } from './fixtures.js';

const url = (id, action) => `/api/admin/reports/${id}/${action}`;
const NOTE = 'Checked with both sides; the NGO was warned.';

describe('admin report actions (review / resolve / dismiss)', () => {
  let c;
  let report; // donor -> NGO (USER report)

  const patch = (user, id, action, body = {}) => {
    let req = request(app).patch(url(id, action));
    if (user) req = req.set(authHeaders(user));
    return req.send(body);
  };
  const resolve = (id, body = { note: NOTE, action: 'NONE' }, user = c.admin) => patch(user, id, 'resolve', body);
  const fresh = (id) => Report.findById(id).lean();

  before(async () => {
    await startDb();
    c = await createCast();
  });
  after(stopDb);
  beforeEach(async () => {
    await Promise.all([Report.deleteMany({}), AuditLog.deleteMany({}), Notification.deleteMany({})]);
    await User.updateMany({ _id: { $in: [c.donor._id, c.ngo._id, c.otherDonor._id] } }, { $set: { isActive: true }, $unset: { suspendedAt: 1, suspensionReason: 1, suspendedBy: 1 } });
    for (const u of [c.admin, c.admin2]) await adminWriteLimiter.resetKey(`admin-write:${u._id}`);
    report = await userReport(c);
  });

  // ---------------- state machine ----------------
  describe('state changes', () => {
    it('review: OPEN -> IN_REVIEW; again -> 409 with the current status', async () => {
      const res = await patch(c.admin, report._id, 'review');
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.status, RS.IN_REVIEW);
      const again = await patch(c.admin, report._id, 'review');
      assert.equal(again.status, 409);
      assert.match(again.body.message, /IN_REVIEW/);
    });

    it('review then resolve: RESOLVED with note, action, by, at; audit REPORT_RESOLVED in the same step', async () => {
      await patch(c.admin, report._id, 'review');
      const res = await resolve(report._id);
      assert.equal(res.status, 200, res.text);
      const doc = await fresh(report._id);
      assert.equal(doc.status, RS.RESOLVED);
      assert.equal(doc.resolution.note, NOTE);
      assert.equal(doc.resolution.action, 'NONE');
      assert.equal(String(doc.resolution.by), String(c.admin._id));
      assert.ok(doc.resolution.at instanceof Date);
      const audit = await AuditLog.find({ entity: 'Report', entityId: report._id }).lean();
      assert.equal(audit.length, 1);
      assert.equal(audit[0].action, AUDIT_ACTIONS.REPORT_RESOLVED);
      assert.equal(String(audit[0].actor), String(c.admin._id));
      assert.deepEqual(audit[0].meta, { action: 'NONE', targetUser: String(c.ngo._id) });
    });

    it('resolve straight from OPEN', async () => {
      assert.equal((await resolve(report._id)).status, 200);
      assert.equal((await fresh(report._id)).status, RS.RESOLVED);
    });

    it('dismiss: DISMISSED, audit REPORT_DISMISSED', async () => {
      const res = await patch(c.admin, report._id, 'dismiss', { note: 'Not enough information to act.' });
      assert.equal(res.status, 200, res.text);
      const doc = await fresh(report._id);
      assert.equal(doc.status, RS.DISMISSED);
      assert.equal(doc.resolution.action, 'NONE');
      const audit = await AuditLog.findOne({ entityId: report._id }).lean();
      assert.equal(audit.action, AUDIT_ACTIONS.REPORT_DISMISSED);
    });

    it('RESOLVED and DISMISSED are final -> 409 for review, resolve and dismiss', async () => {
      await resolve(report._id);
      for (const action of ['review', 'resolve', 'dismiss']) {
        const res = await patch(c.admin, report._id, action, action === 'review' ? {} : { note: NOTE, ...(action === 'resolve' && { action: 'NONE' }) });
        assert.equal(res.status, 409, action);
        assert.match(res.body.message, /RESOLVED/);
      }
      const other = await donationReport(c);
      await patch(c.admin, other._id, 'dismiss', { note: NOTE });
      assert.equal((await resolve(other._id)).status, 409);
      assert.equal((await AuditLog.countDocuments({ action: AUDIT_ACTIONS.REPORT_RESOLVED })).valueOf(), 1);
    });

    it('unknown id -> 404, malformed id -> 400', async () => {
      for (const action of ['review', 'resolve', 'dismiss']) {
        const body = action === 'review' ? {} : { note: NOTE, ...(action === 'resolve' && { action: 'NONE' }) };
        assert.equal((await patch(c.admin, '64b7f0c2a1b2c3d4e5f60718', action, body)).status, 404, action);
        assert.equal((await patch(c.admin, 'abc', action, body)).status, 400, action);
      }
    });

    it('two admins resolve at the same time -> exactly one 200, one audit entry', async () => {
      const results = await Promise.all([resolve(report._id), resolve(report._id, undefined, c.admin2)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(await AuditLog.countDocuments({ entityId: report._id }), 1);
    });

    it('resolve and dismiss at the same time -> exactly one wins', async () => {
      const results = await Promise.all([resolve(report._id), patch(c.admin2, report._id, 'dismiss', { note: NOTE })]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    });
  });

  // ---------------- SUSPEND_USER ----------------
  describe('resolve with SUSPEND_USER', () => {
    it('suspends the reported user, audits both, and blocks their next request', async () => {
      const res = await resolve(report._id, { note: 'Repeated no-shows.', action: 'SUSPEND_USER' });
      assert.equal(res.status, 200, res.text);
      const ngo = await User.findById(c.ngo._id).lean();
      assert.equal(ngo.isActive, false);
      assert.equal(ngo.suspensionReason, `Report ${report._id}: Repeated no-shows.`);
      assert.equal(String(ngo.suspendedBy), String(c.admin._id));
      const actions = (await AuditLog.find().lean()).map((a) => a.action).sort();
      assert.deepEqual(actions, [AUDIT_ACTIONS.REPORT_RESOLVED, AUDIT_ACTIONS.USER_SUSPENDED].sort());
      assert.equal((await fresh(report._id)).resolution.action, 'SUSPEND_USER');
      const next = await request(app).get('/api/notifications').set(authHeaders(c.ngo));
      assert.equal(next.status, 403);
    });

    it('already suspended -> the report is still resolved (recorded), no second suspension', async () => {
      await User.updateOne({ _id: c.ngo._id }, { isActive: false });
      const res = await resolve(report._id, { note: 'Suspend anyway.', action: 'SUSPEND_USER' });
      assert.equal(res.status, 200, res.text);
      const doc = await fresh(report._id);
      assert.equal(doc.status, RS.RESOLVED);
      assert.equal(doc.resolution.alreadySuspended, true);
      assert.equal(await AuditLog.countDocuments({ action: AUDIT_ACTIONS.USER_SUSPENDED }), 0);
    });

    it('a DONATION report suspends the donor', async () => {
      const r = await donationReport(c);
      assert.equal((await resolve(r._id, { note: 'Unsafe food again.', action: 'SUSPEND_USER' })).status, 200);
      assert.equal((await User.findById(c.donor._id).lean()).isActive, false);
      assert.equal((await User.findById(c.ngo._id).lean()).isActive, true);
    });

    it('suspend fails for another reason (user gone) -> error, report unchanged, nothing audited', async () => {
      const ghost = await userReport(c, { targetUser: '64b7f0c2a1b2c3d4e5f60718', targetId: '64b7f0c2a1b2c3d4e5f60718', reporter: c.otherDonor._id });
      const res = await resolve(ghost._id, { note: 'Suspend the ghost.', action: 'SUSPEND_USER' });
      assert.equal(res.status, 404);
      const doc = await fresh(ghost._id);
      assert.equal(doc.status, RS.OPEN);
      assert.equal(doc.resolution, undefined);
      assert.equal(await AuditLog.countDocuments(), 0);
    });

    it('a report that is already closed never suspends anyone', async () => {
      await resolve(report._id);
      const res = await resolve(report._id, { note: 'Too late now.', action: 'SUSPEND_USER' });
      assert.equal(res.status, 409);
      assert.equal((await User.findById(c.ngo._id).lean()).isActive, true);
    });
  });

  // ---------------- notifications ----------------
  describe('notifications', () => {
    it('WARN_USER: the target is warned with the admin note only (no reporter name, no report text)', async () => {
      assert.equal((await resolve(report._id, { note: 'Please keep to the pickup window.', action: 'WARN_USER' })).status, 200);
      const warning = await Notification.findOne({ user: c.ngo._id, type: NOTIFICATION_TYPES.GENERAL }).lean();
      assert.equal(warning.title, 'Warning from FoodBridge');
      assert.equal(warning.message, 'Please keep to the pickup window.');
      const text = JSON.stringify(warning);
      for (const secret of [c.donor.name, 'Spice Hub', DESCRIPTION, c.donor.email]) assert.ok(!text.includes(secret), secret);
      assert.equal((await User.findById(c.ngo._id).lean()).isActive, true, 'a warning does not suspend');
    });

    it('NONE: nobody but the reporter is notified', async () => {
      await resolve(report._id);
      assert.equal(await Notification.countDocuments({ user: c.ngo._id }), 0);
    });

    it('the reporter is told on resolve and on dismiss (REPORT_UPDATED with the note)', async () => {
      await resolve(report._id);
      const resolved = await Notification.findOne({ user: c.donor._id, type: NOTIFICATION_TYPES.REPORT_UPDATED }).lean();
      assert.equal(resolved.title, 'Your report was reviewed: resolved');
      assert.ok(resolved.message.includes(NOTE));
      const other = await donationReport(c);
      await patch(c.admin, other._id, 'dismiss', { note: 'Photos show the food was fine.' });
      const dismissed = await Notification.findOne({ user: c.ngo._id, type: NOTIFICATION_TYPES.REPORT_UPDATED }).lean();
      assert.equal(dismissed.title, 'Your report was reviewed: dismissed');
    });

    it('after the report is resolved, the reporter can report the same target again (201)', async () => {
      await resolve(report._id);
      await reportLimiter.resetKey(`report:${c.donor._id}`);
      const res = await request(app)
        .post('/api/reports')
        .set(authHeaders(c.donor))
        .send({ targetType: 'USER', donationId: String(c.donation._id), targetUserId: String(c.ngo._id), reason: 'MISBEHAVIOUR', description: 'It happened again with the same NGO.' });
      assert.equal(res.status, 201, res.text);
    });
  });

  // ---------------- validation + access ----------------
  describe('validation and access', () => {
    it('extra fields -> 400 (status, by, at, reporter, resolution, targetUser)', async () => {
      for (const [field, value] of Object.entries({ status: 'RESOLVED', by: String(c.admin2._id), at: '2026-01-01', reporter: String(c.ngo._id), resolution: {}, targetUser: String(c.donor._id) })) {
        assert.equal((await resolve(report._id, { note: NOTE, action: 'NONE', [field]: value })).status, 400, `resolve + ${field}`);
        assert.equal((await patch(c.admin, report._id, 'dismiss', { note: NOTE, [field]: value })).status, 400, `dismiss + ${field}`);
        assert.equal((await patch(c.admin, report._id, 'review', { [field]: value })).status, 400, `review + ${field}`);
      }
      assert.equal((await fresh(report._id)).status, RS.OPEN);
    });

    it('note too short / too long / missing, unknown action -> 400', async () => {
      assert.equal((await resolve(report._id, { note: 'ok', action: 'NONE' })).status, 400);
      assert.equal((await resolve(report._id, { note: '    abc    ', action: 'NONE' })).status, 400);
      assert.equal((await resolve(report._id, { note: 'x'.repeat(1001), action: 'NONE' })).status, 400);
      assert.equal((await resolve(report._id, { action: 'NONE' })).status, 400);
      assert.equal((await resolve(report._id, { note: NOTE, action: 'BAN_FOREVER' })).status, 400);
      assert.equal((await resolve(report._id, { note: NOTE })).status, 400);
      assert.equal((await patch(c.admin, report._id, 'dismiss', { note: 'no' })).status, 400);
      assert.equal((await resolve(report._id, { note: { $ne: null }, action: 'NONE' })).status, 400);
    });

    it('donor / NGO -> 403, no token -> 401, suspended admin -> 403, nothing changed', async () => {
      for (const action of ['review', 'resolve', 'dismiss']) {
        const body = action === 'review' ? {} : { note: NOTE, ...(action === 'resolve' && { action: 'NONE' }) };
        assert.equal((await patch(c.donor, report._id, action, body)).status, 403);
        assert.equal((await patch(c.ngo, report._id, action, body)).status, 403);
        assert.equal((await patch(c.suspendedAdmin, report._id, action, body)).status, 403);
        assert.equal((await patch(null, report._id, action, body).set('X-Requested-With', 'XMLHttpRequest')).status, 401);
      }
      assert.equal((await fresh(report._id)).status, RS.OPEN);
    });

    it('missing CSRF header -> 403; non-JSON body -> 415', async () => {
      const noCsrf = await request(app).patch(url(report._id, 'review')).set('Authorization', authHeaders(c.admin).Authorization).send({});
      assert.equal(noCsrf.status, 403);
      const form = await request(app).patch(url(report._id, 'dismiss')).set(authHeaders(c.admin)).set('Content-Type', 'text/plain').send('note=hello there');
      assert.equal(form.status, 415);
    });

    it(`rate limit: more than ${ADMIN_RATE_LIMITS.WRITE.limit} admin writes per window -> 429`, async () => {
      for (let i = 0; i < ADMIN_RATE_LIMITS.WRITE.limit; i += 1) {
        await patch(c.admin, '64b7f0c2a1b2c3d4e5f60718', 'review');
      }
      assert.equal((await patch(c.admin, report._id, 'review')).status, 429);
      assert.equal((await fresh(report._id)).status, RS.OPEN);
    });
  });
});
