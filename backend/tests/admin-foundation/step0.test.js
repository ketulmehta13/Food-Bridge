import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { logAdminAction } from '../../src/services/auditLog.service.js';
import { ROLES, USER_TYPES, AUDIT_ACTIONS } from '../../src/constants/index.js';

// Step 0 shared foundation: admin guard, empty routers, audit log.
describe('Step 0 foundation', () => {
  before(startDb);
  after(stopDb);
  beforeEach(clearDb);

  it('/api/admin: 401 without login, 403 for donor and NGO, 404 for admin (no endpoints yet)', async () => {
    assert.equal((await request(app).get('/api/admin/anything')).status, 401);
    const donor = await createUser(USER_TYPES.DONOR);
    const ngo = await createUser(USER_TYPES.NGO);
    const admin = await createUser(ROLES.ADMIN);
    assert.equal((await request(app).get('/api/admin/anything').set(authHeaders(donor))).status, 403);
    assert.equal((await request(app).get('/api/admin/anything').set(authHeaders(ngo))).status, 403);
    assert.equal((await request(app).get('/api/admin/anything').set(authHeaders(admin))).status, 404);
  });

  it('/api/admin: a deactivated admin is blocked; writes need the CSRF header', async () => {
    const admin = await createUser(ROLES.ADMIN, { isActive: false });
    assert.equal((await request(app).get('/api/admin/anything').set(authHeaders(admin))).status, 403);
    const active = await createUser(ROLES.ADMIN);
    const { Authorization } = authHeaders(active);
    assert.equal((await request(app).post('/api/admin/anything').set({ Authorization })).status, 403);
  });

  it('/api/reports: 401 without login, logged-in user passes the guard (404, no endpoints yet)', async () => {
    assert.equal((await request(app).get('/api/reports/anything')).status, 401);
    const donor = await createUser(USER_TYPES.DONOR);
    assert.equal((await request(app).get('/api/reports/anything').set(authHeaders(donor))).status, 404);
  });

  it('logAdminAction writes an audit entry (system actor allowed)', async () => {
    const admin = await createUser(ROLES.ADMIN);
    const ngo = await createUser(USER_TYPES.NGO);
    await logAdminAction({ actor: admin._id, action: AUDIT_ACTIONS.NGO_VERIFIED, entity: 'User', entityId: ngo._id, meta: { note: 'ok' } });
    await logAdminAction({ action: AUDIT_ACTIONS.USER_SUSPENDED, entity: 'User', entityId: ngo._id, meta: { reason: '3 strikes' } });
    const entries = await AuditLog.find({ entityId: ngo._id }).sort({ at: 1 }).lean();
    assert.deepEqual(entries.map((e) => e.action), ['NGO_VERIFIED', 'USER_SUSPENDED']);
    assert.equal(entries[1].actor, undefined);
    await assert.rejects(logAdminAction({ action: 'HACKED', entity: 'User', entityId: ngo._id }));
  });
});
