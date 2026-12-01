import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { Notification } from '../../src/models/Notification.js';
import {
  ROLES,
  USER_TYPES,
  VERIFICATION_STATUS as V,
  AUDIT_ACTIONS,
  NOTIFICATION_TYPES,
} from '../../src/constants/index.js';

const list = (user, query = {}) => request(app).get('/api/admin/verifications').query(query).set(authHeaders(user));
const verify = (user, id, body) =>
  request(app).patch(`/api/admin/users/${id}/verify`).set(authHeaders(user)).send(body);

describe('Admin: NGO verification (task 3)', () => {
  let admin;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    admin = await createUser(ROLES.ADMIN);
  });

  it('lists PENDING NGOs oldest first, with documents but no storage ids or secrets', async () => {
    const first = await createUser(USER_TYPES.NGO, {
      verificationStatus: V.PENDING,
      ngoProfile: {
        orgName: 'First NGO',
        registrationNumber: 'R-1',
        documents: [
          {
            name: 'Registration certificate',
            docType: 'REGISTRATION_CERTIFICATE',
            fileType: 'pdf',
            url: 'https://x/a.pdf',
            publicId: 'secret/a',
          },
        ],
      },
    });
    const second = await createUser(USER_TYPES.NGO, { verificationStatus: V.PENDING });
    await createUser(USER_TYPES.NGO); // VERIFIED, not in the queue
    await createUser(USER_TYPES.DONOR, { verificationStatus: V.PENDING }); // donors are not in this queue

    const res = await list(admin);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.items.map((u) => u._id), [first.id, second.id]);
    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('secret/a'), 'no storage publicId');
    assert.ok(!body.includes('"password"') && !body.includes('refreshTokenHash'), 'no secrets');
    assert.equal(res.body.data.items[0].ngoProfile.documents[0].url, 'https://x/a.pdf');
  });

  it('status filter: REJECTED queue; unknown status -> 400', async () => {
    const rejected = await createUser(USER_TYPES.NGO, { verificationStatus: V.REJECTED, rejectionReason: 'Blurry' });
    const res = await list(admin, { status: 'REJECTED' });
    assert.deepEqual(res.body.data.items.map((u) => u._id), [rejected.id]);
    assert.equal((await list(admin, { status: 'NOPE' })).status, 400);
  });

  it('APPROVE: VERIFIED + verifiedAt, audit log, notification; the NGO can claim at once', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { verificationStatus: V.PENDING });
    const res = await verify(admin, ngo.id, { decision: 'APPROVE' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.verificationStatus, V.VERIFIED);

    const saved = await User.findById(ngo._id).lean();
    assert.ok(saved.verifiedAt);
    const audit = await AuditLog.findOne({ entityId: ngo._id }).lean();
    assert.equal(audit.action, AUDIT_ACTIONS.NGO_VERIFIED);
    assert.equal(audit.actor.toString(), admin.id);
    const note = await Notification.findOne({ user: ngo._id, type: NOTIFICATION_TYPES.VERIFICATION_UPDATED }).lean();
    assert.ok(note, 'NGO was notified');

    // Claim works straight away, even with an old token that still says PENDING (status is re-read from the DB).
    const donor = await createUser(USER_TYPES.DONOR);
    const donation = await createDonation(donor);
    const claim = await request(app)
      .post(`/api/ngo/donations/${donation.id}/claim`)
      .set(authHeaders(ngo, { verificationStatus: V.PENDING }));
    assert.equal(claim.status, 200);
  });

  it('REJECT needs remarks; stores the reason, audit log, notification with the reason', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { verificationStatus: V.PENDING });
    assert.equal((await verify(admin, ngo.id, { decision: 'REJECT' })).status, 400);
    assert.equal((await verify(admin, ngo.id, { decision: 'REJECT', remarks: 'no' })).status, 400);

    const res = await verify(admin, ngo.id, { decision: 'REJECT', remarks: 'Registration certificate is unreadable' });
    assert.equal(res.status, 200);
    const saved = await User.findById(ngo._id).lean();
    assert.equal(saved.verificationStatus, V.REJECTED);
    assert.equal(saved.rejectionReason, 'Registration certificate is unreadable');
    assert.equal((await AuditLog.findOne({ entityId: ngo._id }).lean()).action, AUDIT_ACTIONS.NGO_REJECTED);
    const note = await Notification.findOne({ user: ngo._id, type: NOTIFICATION_TYPES.VERIFICATION_UPDATED }).lean();
    assert.match(note.message, /unreadable/);
  });

  it('approving a REJECTED NGO clears the reason; revoking a VERIFIED NGO is a REJECT', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { verificationStatus: V.REJECTED, rejectionReason: 'Old reason' });
    assert.equal((await verify(admin, ngo.id, { decision: 'APPROVE' })).status, 200);
    assert.equal((await User.findById(ngo._id).lean()).rejectionReason, undefined);
    const revoke = await verify(admin, ngo.id, { decision: 'REJECT', remarks: 'Fake registration number' });
    assert.equal(revoke.status, 200);
    assert.equal((await User.findById(ngo._id).lean()).verifiedAt, undefined);
  });

  it('already in that state -> 409; donor / admin / unknown id -> 404; bad id or extra field -> 400', async () => {
    const ngo = await createUser(USER_TYPES.NGO); // VERIFIED
    assert.equal((await verify(admin, ngo.id, { decision: 'APPROVE' })).status, 409);
    const donor = await createUser(USER_TYPES.DONOR);
    assert.equal((await verify(admin, donor.id, { decision: 'APPROVE' })).status, 404);
    assert.equal((await verify(admin, admin.id, { decision: 'APPROVE' })).status, 404);
    assert.equal((await verify(admin, '64b7f0c2a1b2c3d4e5f60718', { decision: 'APPROVE' })).status, 404);
    assert.equal((await verify(admin, 'nope', { decision: 'APPROVE' })).status, 400);
    const extra = await verify(admin, ngo.id, { decision: 'REJECT', remarks: 'Valid reason here', role: 'ADMIN' });
    assert.equal(extra.status, 400);
    assert.equal(await AuditLog.countDocuments(), 0);
  });

  it('only admins: 401 without login, 403 for NGO and donor; CSRF header required', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { verificationStatus: V.PENDING });
    const donor = await createUser(USER_TYPES.DONOR);
    assert.equal((await request(app).get('/api/admin/verifications')).status, 401);
    assert.equal((await list(ngo)).status, 403);
    assert.equal((await list(donor)).status, 403);
    assert.equal((await verify(ngo, ngo.id, { decision: 'APPROVE' })).status, 403); // cannot approve itself
    const { Authorization } = authHeaders(admin);
    const noCsrf = await request(app)
      .patch(`/api/admin/users/${ngo.id}/verify`)
      .set({ Authorization })
      .send({ decision: 'APPROVE' });
    assert.equal(noCsrf.status, 403);
    assert.equal((await User.findById(ngo._id).lean()).verificationStatus, V.PENDING);
  });
});
