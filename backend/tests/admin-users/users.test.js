import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { Notification } from '../../src/models/Notification.js';
import { suspendUser, restoreUser } from '../../src/services/admin.users.service.js';
import { ROLES, USER_TYPES, AUDIT_ACTIONS, NOTIFICATION_TYPES as T } from '../../src/constants/index.js';

const list = (user, query = {}) => request(app).get('/api/admin/users').query(query).set(authHeaders(user));
const suspend = (user, id, body) => request(app).patch(`/api/admin/users/${id}/suspend`).set(authHeaders(user)).send(body);
const restore = (user, id, body = {}) =>
  request(app).patch(`/api/admin/users/${id}/restore`).set(authHeaders(user)).send(body);
const ids = (res) => res.body.data.items.map((u) => u._id).sort();

describe('Admin: users list, suspend / restore (task 7)', () => {
  let admin;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    admin = await createUser(ROLES.ADMIN);
  });

  describe('GET /api/admin/users', () => {
    it('lists everyone newest first; filters by type, status and search; no secrets', async () => {
      const donor = await createUser(USER_TYPES.DONOR, {
        name: 'Asha Kitchen',
        donorProfile: { donorCategory: 'RESTAURANT', businessName: 'Spice Hub' },
      });
      const ngo = await createUser(USER_TYPES.NGO, { ngoProfile: { orgName: 'Food For All', registrationNumber: 'R-9' } });
      const off = await createUser(USER_TYPES.DONOR, { isActive: false, suspensionReason: 'Spam' });

      const all = await list(admin);
      assert.equal(all.status, 200);
      assert.equal(all.body.data.pagination.total, 4);
      assert.equal(all.body.data.items[0]._id, off.id); // newest first
      const text = JSON.stringify(all.body);
      assert.ok(!text.includes('"password"') && !text.includes('refreshTokenHash'));

      assert.deepEqual(ids(await list(admin, { type: 'NGO' })), [ngo.id]);
      assert.deepEqual(ids(await list(admin, { type: 'ADMIN' })), [admin.id]);
      assert.deepEqual(ids(await list(admin, { type: 'DONOR' })), [donor.id, off.id].sort());
      assert.deepEqual(ids(await list(admin, { status: 'SUSPENDED' })), [off.id]);
      assert.deepEqual(ids(await list(admin, { q: 'spice' })), [donor.id]); // business name, any case
      assert.deepEqual(ids(await list(admin, { q: 'food for' })), [ngo.id]); // organisation name
      assert.deepEqual(ids(await list(admin, { q: donor.email })), [donor.id]);
    });

    it('search is literal text, not a regex; bad filters -> 400', async () => {
      await createUser(USER_TYPES.DONOR);
      assert.equal((await list(admin, { q: '.*' })).body.data.pagination.total, 0);
      assert.equal((await list(admin, { type: 'SUPER' })).status, 400);
      assert.equal((await list(admin, { status: 'GONE' })).status, 400);
      assert.equal((await list(admin, { q: 'x'.repeat(101) })).status, 400);
      assert.equal((await list(admin, { 'q[$ne]': 'a' })).status, 400);
    });
  });

  describe('PATCH /api/admin/users/:id/suspend', () => {
    it('suspends: blocked on the next request, refresh token cleared, audit log, notification', async () => {
      const ngo = await createUser(USER_TYPES.NGO, { refreshTokenHash: 'abc' });
      const headers = authHeaders(ngo); // a token issued BEFORE the suspension

      const res = await suspend(admin, ngo.id, { reason: 'Repeated no-shows reported' });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.user.isActive, false);

      const saved = await User.findById(ngo._id).select('+refreshTokenHash').lean();
      assert.equal(saved.isActive, false);
      assert.equal(saved.suspensionReason, 'Repeated no-shows reported');
      assert.equal(saved.suspendedBy.toString(), admin.id);
      assert.ok(saved.suspendedAt);
      assert.equal(saved.refreshTokenHash, undefined);

      const audit = await AuditLog.findOne({ entityId: ngo._id }).lean();
      assert.equal(audit.action, AUDIT_ACTIONS.USER_SUSPENDED);
      assert.equal(audit.actor.toString(), admin.id);
      assert.equal(audit.meta.reason, 'Repeated no-shows reported');
      const note = await Notification.findOne({ user: ngo._id, type: T.ACCOUNT_SUSPENDED }).lean();
      assert.match(note.message, /Repeated no-shows/);

      // The old access token no longer works, and the user can't log in again.
      assert.equal((await request(app).get('/api/ngo/profile').set(headers)).status, 403);
      const login = await request(app)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ email: ngo.email, password: 'Password@123' });
      assert.equal(login.status, 403);
    });

    it('reason required (5+ chars); admin -> 403; unknown -> 404; already suspended -> 409; extra field -> 400', async () => {
      const donor = await createUser(USER_TYPES.DONOR);
      assert.equal((await suspend(admin, donor.id, {})).status, 400);
      assert.equal((await suspend(admin, donor.id, { reason: 'bad' })).status, 400);
      assert.equal((await suspend(admin, donor.id, { reason: 'Valid reason', isActive: true })).status, 400);
      const otherAdmin = await createUser(ROLES.ADMIN);
      assert.equal((await suspend(admin, otherAdmin.id, { reason: 'Valid reason' })).status, 403);
      assert.equal((await suspend(admin, admin.id, { reason: 'Valid reason' })).status, 403);
      assert.equal((await suspend(admin, '64b7f0c2a1b2c3d4e5f60718', { reason: 'Valid reason' })).status, 404);
      assert.equal(await AuditLog.countDocuments(), 0);

      assert.equal((await suspend(admin, donor.id, { reason: 'Valid reason' })).status, 200);
      assert.equal((await suspend(admin, donor.id, { reason: 'Valid reason' })).status, 409);
      assert.equal(await AuditLog.countDocuments(), 1); // logged once
    });
  });

  describe('PATCH /api/admin/users/:id/restore', () => {
    it('restores: active again, suspension fields cleared, audit log, notification; works again', async () => {
      const donor = await createUser(USER_TYPES.DONOR);
      await suspend(admin, donor.id, { reason: 'Unsafe food reported' });

      const res = await restore(admin, donor.id, { reason: 'Checked with the donor' });
      assert.equal(res.status, 200);
      const saved = await User.findById(donor._id).lean();
      assert.equal(saved.isActive, true);
      assert.equal(saved.suspendedAt, undefined);
      assert.equal(saved.suspensionReason, undefined);
      assert.equal(saved.suspendedBy, undefined);

      const audit = await AuditLog.findOne({ action: AUDIT_ACTIONS.USER_RESTORED }).lean();
      assert.equal(audit.meta.reason, 'Checked with the donor');
      assert.ok(await Notification.findOne({ user: donor._id, type: T.ACCOUNT_RESTORED }));
      assert.equal((await request(app).get('/api/donor/summary').set(authHeaders(donor))).status, 200);

      assert.equal((await restore(admin, donor.id)).status, 409); // already active
    });
  });

  it('only admins: 401 without login, 403 for donor / NGO, CSRF header required', async () => {
    const donor = await createUser(USER_TYPES.DONOR);
    const ngo = await createUser(USER_TYPES.NGO);
    assert.equal((await request(app).get('/api/admin/users')).status, 401);
    assert.equal((await list(donor)).status, 403);
    assert.equal((await suspend(ngo, donor.id, { reason: 'Valid reason' })).status, 403);
    const { Authorization } = authHeaders(admin);
    const noCsrf = await request(app)
      .patch(`/api/admin/users/${donor.id}/suspend`)
      .set({ Authorization })
      .send({ reason: 'Valid reason' });
    assert.equal(noCsrf.status, 403);
    assert.equal((await User.findById(donor._id).lean()).isActive, true);
  });

  describe('exported services (contract for tasks 6 and 8)', () => {
    it('suspendUser without an actor = the system: no suspendedBy, audit actor empty', async () => {
      const ngo = await createUser(USER_TYPES.NGO);
      const { user } = await suspendUser(ngo.id, { reason: '3 no-shows' });
      assert.equal(user.isActive, false);
      assert.equal(user.suspendedBy, undefined);
      const audit = await AuditLog.findOne({ entityId: ngo._id }).lean();
      assert.equal(audit.actor, undefined);
      await assert.rejects(suspendUser(ngo.id, { reason: '3 no-shows' }), { statusCode: 409 });

      await restoreUser(ngo.id, { actor: admin.id });
      assert.equal((await User.findById(ngo._id).lean()).isActive, true);
    });

    it('suspendUser without a reason -> 400, nothing changed', async () => {
      const donor = await createUser(USER_TYPES.DONOR);
      await assert.rejects(suspendUser(donor.id, { actor: admin.id }), { statusCode: 400 });
      assert.equal((await User.findById(donor._id).lean()).isActive, true);
    });
  });
});
