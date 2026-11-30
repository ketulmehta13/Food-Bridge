import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Notification } from '../../src/models/Notification.js';
import { NOTIFICATION_TYPES as T, USER_TYPES, ROLES } from '../../src/constants/index.js';

const BASE = '/api/notifications';

describe('/api/notifications', () => {
  let userA, userB, ngo, admin, inactive, aIds;

  const get = (user, path = '') => request(app).get(`${BASE}${path}`).set(authHeaders(user));
  const patch = (user, path, body) => {
    const req = request(app).patch(`${BASE}${path}`).set(authHeaders(user));
    return body === undefined ? req : req.send(body);
  };

  before(async () => {
    await startDb();
    [userA, userB, ngo, admin, inactive] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO),
      createUser(ROLES.ADMIN),
      createUser(USER_TYPES.DONOR, { isActive: false }),
    ]);
  });
  after(stopDb);
  beforeEach(async () => {
    await Notification.deleteMany({});
    const now = Date.now();
    const docs = await Notification.insertMany([
      ...Array.from({ length: 5 }, (_, i) => ({
        user: userA._id, type: T.GENERAL, title: `A${i}`, message: 'm', isRead: i >= 3, createdAt: new Date(now - i * 1000),
      })),
      { user: userB._id, type: T.GENERAL, title: 'B0', message: 'm' },
      { user: ngo._id, type: T.DONATION_NEW, title: 'N0', message: 'm' },
    ]);
    aIds = docs.filter((d) => String(d.user) === String(userA._id)).map((d) => String(d._id));
  });

  // ---- list ----

  it('lists only my notifications, newest first', async () => {
    const res = await get(userA);
    assert.equal(res.status, 200);
    const { items, pagination } = res.body.data;
    assert.deepEqual(items.map((n) => n.title), ['A0', 'A1', 'A2', 'A3', 'A4']);
    assert.equal(pagination.total, 5);
    assert.ok(!res.text.includes('B0') && !res.text.includes('N0'));
    assert.ok(!('user' in items[0]) && !('__v' in items[0]));
  });

  it('unreadOnly=true lists only unread; pagination works', async () => {
    const unread = await get(userA, '?unreadOnly=true');
    assert.deepEqual(unread.body.data.items.map((n) => n.title), ['A0', 'A1', 'A2']);
    const all = await get(userA, '?unreadOnly=false&limit=2&page=2');
    assert.deepEqual(all.body.data.items.map((n) => n.title), ['A2', 'A3']);
  });

  it('works for an NGO and an admin too', async () => {
    assert.deepEqual((await get(ngo)).body.data.items.map((n) => n.title), ['N0']);
    assert.equal((await get(admin)).status, 200);
  });

  for (const [label, q] of [
    ['limit=51', '?limit=51'],
    ['unknown key', '?user=x'],
    ['unreadOnly=yes', '?unreadOnly=yes'],
    ['operator in key', '?isRead[$ne]=true'],
    ['sort param', '?sort=-createdAt'],
  ]) {
    it(`400 for ${label}`, async () => {
      assert.equal((await get(userA, q)).status, 400);
    });
  }

  // ---- unread count ----

  it('unread-count counts only mine; unknown query -> 400', async () => {
    assert.deepEqual((await get(userA, '/unread-count')).body.data, { count: 3 });
    assert.deepEqual((await get(userB, '/unread-count')).body.data, { count: 1 });
    assert.equal((await get(userA, '/unread-count?x=1')).status, 400);
  });

  // ---- mark one ----

  it('marks one of mine as read', async () => {
    const res = await patch(userA, `/${aIds[0]}/read`, {});
    assert.equal(res.status, 200);
    assert.equal(res.body.data.notification.isRead, true);
    assert.equal((await Notification.findById(aIds[0])).isRead, true);
  });

  it("404 when userB marks userA's notification (unchanged); 404 for unknown id", async () => {
    assert.equal((await patch(userB, `/${aIds[0]}/read`, {})).status, 404);
    assert.equal((await Notification.findById(aIds[0])).isRead, false);
    assert.equal((await patch(userA, `/${new mongoose.Types.ObjectId()}/read`, {})).status, 404);
  });

  it('400 for a malformed id or any body field', async () => {
    assert.equal((await patch(userA, '/abc/read', {})).status, 400);
    assert.equal((await patch(userA, `/${aIds[0]}/read`, { isRead: false })).status, 400);
    assert.equal((await patch(userA, `/${aIds[0]}/read`, { user: String(userB._id) })).status, 400);
  });

  it('no body at all is fine', async () => {
    assert.equal((await patch(userA, `/${aIds[1]}/read`)).status, 200);
  });

  // ---- mark all ----

  it('read-all touches only mine', async () => {
    const res = await patch(userA, '/read-all', {});
    assert.equal(res.status, 200);
    assert.equal(res.body.data.updated, 3);
    assert.equal(await Notification.countDocuments({ user: userA._id, isRead: false }), 0);
    assert.equal(await Notification.countDocuments({ user: userB._id, isRead: false }), 1);
    assert.equal(await Notification.countDocuments({ user: ngo._id, isRead: false }), 1);
  });

  it('read-all rejects a body field', async () => {
    assert.equal((await patch(userA, '/read-all', { user: String(userB._id) })).status, 400);
  });

  // ---- auth / request matrix ----

  it('401 without a token', async () => {
    assert.equal((await request(app).get(BASE)).status, 401);
    assert.equal((await request(app).patch(`${BASE}/read-all`).set('X-Requested-With', 'XMLHttpRequest')).status, 401);
  });

  it('403 for an inactive user', async () => {
    assert.equal((await get(inactive)).status, 403);
  });

  it('403 without the CSRF header on PATCH', async () => {
    const { Authorization } = authHeaders(userA);
    const res = await request(app).patch(`${BASE}/read-all`).set('Authorization', Authorization).send({});
    assert.equal(res.status, 403);
    assert.equal(await Notification.countDocuments({ user: userA._id, isRead: false }), 3);
  });

  it('415 for a non-JSON body', async () => {
    const res = await patch(userA, '/read-all').set('Content-Type', 'text/plain').send('x');
    assert.equal(res.status, 415);
  });
});
