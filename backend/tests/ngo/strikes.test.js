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
import { runDetectNoShows } from '../../src/services/ngoNoShow.service.js';
import { restoreUser } from '../../src/services/admin.users.service.js';
import {
  ROLES,
  USER_TYPES,
  DONATION_STATUS as S,
  NGO_LIMITS,
  AUDIT_ACTIONS,
  NOTIFICATION_TYPES as T,
} from '../../src/constants/index.js';

const MIN = 60 * 1000;
// Well after every test donation's pickup window (+ grace), still before best-before.
const LATER = () => new Date(Date.now() + 5 * 60 * MIN);

/** A donation claimed by the NGO and never picked up. */
const missedPickup = (donor, ngo) =>
  createDonation(donor, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() });

const titles = async (user, type) =>
  (await Notification.find({ user: user._id, type }).sort({ createdAt: 1 }).lean()).map((n) => n.title);

describe('No-show strikes + auto-suspend (task 8)', () => {
  let donor;
  let ngo;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    donor = await createUser(USER_TYPES.DONOR);
    ngo = await createUser(USER_TYPES.NGO);
  });

  it('one no-show = one strike and a warning; the NGO stays active', async () => {
    await missedPickup(donor, ngo);
    const result = await runDetectNoShows({ now: LATER() });
    assert.equal(result.released, 1);
    assert.equal(result.strikes, 1);
    assert.equal(result.suspended, 0);

    const saved = await User.findById(ngo._id).lean();
    assert.equal(saved.strikes, 1);
    assert.ok(saved.lastStrikeAt);
    assert.equal(saved.isActive, true);
    assert.deepEqual(await titles(ngo, T.GENERAL), [`No-show strike 1 of ${NGO_LIMITS.MAX_STRIKES}`]);
  });

  it(`at ${NGO_LIMITS.MAX_STRIKES} strikes: suspended by the system, admins told, NGO blocked`, async () => {
    const admin = await createUser(ROLES.ADMIN);
    const inactiveAdmin = await createUser(ROLES.ADMIN, { isActive: false });
    const headers = authHeaders(ngo);
    for (let i = 0; i < NGO_LIMITS.MAX_STRIKES; i += 1) await missedPickup(donor, ngo);

    const result = await runDetectNoShows({ now: LATER() });
    assert.equal(result.strikes, NGO_LIMITS.MAX_STRIKES);
    assert.equal(result.suspended, 1);

    const saved = await User.findById(ngo._id).lean();
    assert.equal(saved.strikes, NGO_LIMITS.MAX_STRIKES);
    assert.equal(saved.isActive, false);
    assert.equal(saved.suspendedBy, undefined); // the system, not an admin
    assert.match(saved.suspensionReason, /Automatic: 3 no-shows/);

    const audit = await AuditLog.find({ entityId: ngo._id }).lean();
    assert.equal(audit.length, 1);
    assert.equal(audit[0].action, AUDIT_ACTIONS.USER_SUSPENDED);
    assert.equal(audit[0].actor, undefined);

    assert.deepEqual(await titles(ngo, T.ACCOUNT_SUSPENDED), ['Your account has been suspended']);
    assert.deepEqual(await titles(admin, T.GENERAL), ['NGO suspended automatically']);
    assert.deepEqual(await titles(inactiveAdmin, T.GENERAL), []);

    assert.equal((await request(app).get('/api/ngo/profile').set(headers)).status, 403);
  });

  it('more no-shows after the suspension: strikes count up, no second suspension or audit entry', async () => {
    for (let i = 0; i < NGO_LIMITS.MAX_STRIKES + 1; i += 1) await missedPickup(donor, ngo);
    const result = await runDetectNoShows({ now: LATER() });
    assert.equal(result.suspended, 1);
    assert.equal((await User.findById(ngo._id).lean()).strikes, NGO_LIMITS.MAX_STRIKES + 1);
    assert.equal(await AuditLog.countDocuments({ entityId: ngo._id }), 1);
  });

  it('restore resets the strikes, so the next no-show is strike 1 again', async () => {
    for (let i = 0; i < NGO_LIMITS.MAX_STRIKES; i += 1) await missedPickup(donor, ngo);
    await runDetectNoShows({ now: LATER() });
    const admin = await createUser(ROLES.ADMIN);
    await restoreUser(ngo.id, { actor: admin.id });

    let saved = await User.findById(ngo._id).lean();
    assert.equal(saved.isActive, true);
    assert.equal(saved.strikes, 0);
    assert.equal(saved.lastStrikeAt, undefined);

    await missedPickup(donor, ngo);
    const result = await runDetectNoShows({ now: LATER() });
    assert.equal(result.suspended, 0);
    saved = await User.findById(ngo._id).lean();
    assert.equal(saved.strikes, 1);
    assert.equal(saved.isActive, true);
  });

  it('no strike when the pickup was confirmed or the claim is still within its window', async () => {
    await createDonation(donor, { status: S.PICKED_UP, claimedBy: ngo._id, claimedAt: new Date(), pickedUpAt: new Date() });
    await missedPickup(donor, ngo);
    const result = await runDetectNoShows({ now: new Date() }); // window not over yet
    assert.equal(result.strikes, 0);
    assert.equal((await User.findById(ngo._id).lean()).strikes, 0);
  });

  it('strikes are per NGO', async () => {
    const other = await createUser(USER_TYPES.NGO);
    await missedPickup(donor, ngo);
    await missedPickup(donor, ngo);
    await missedPickup(donor, other);
    await runDetectNoShows({ now: LATER() });
    assert.equal((await User.findById(ngo._id).lean()).strikes, 2);
    assert.equal((await User.findById(other._id).lean()).strikes, 1);
  });
});
