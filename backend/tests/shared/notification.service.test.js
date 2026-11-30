import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { tokenFor } from '../helpers/auth.js';
import { startSocketServer, connectClient, collectEvents, waitFor } from '../helpers/socketServer.js';
import { Notification } from '../../src/models/Notification.js';
import { notify, notifyMany } from '../../src/services/notification.service.js';
import { sendEmail, emailStats } from '../../src/utils/email.js';
import { NOTIFICATION_TYPES as T, SOCKET_EVENTS as E, USER_TYPES } from '../../src/constants/index.js';

const payload = { type: T.GENERAL, title: 'Hello', message: 'Test message' };

describe('notification.service', () => {
  let srv, userA, userB, sockA;

  before(async () => {
    await startDb();
    srv = await startSocketServer();
    [userA, userB] = await Promise.all([createUser(USER_TYPES.DONOR), createUser(USER_TYPES.NGO)]);
    sockA = await connectClient(srv.url, { token: tokenFor(userA) });
  });
  after(async () => {
    sockA.close();
    await srv.close();
    await stopDb();
  });
  beforeEach(() => Notification.deleteMany({}));

  it('notify saves the notification and pushes notification:new to the user', async () => {
    const events = collectEvents(sockA);
    assert.equal(await notify(userA._id, payload), 1);
    const saved = await Notification.findOne({ user: userA._id }).lean();
    assert.equal(saved.title, 'Hello');
    assert.equal(saved.isRead, false);
    await waitFor(() => events.some((e) => e.event === E.NOTIFICATION_NEW));
    assert.equal(events[0].payload.title, 'Hello');
    assert.ok(!('__v' in events[0].payload));
  });

  it('notifyMany inserts one per unique user', async () => {
    assert.equal(await notifyMany([userA._id, userB._id, String(userA._id)], payload), 2);
    assert.equal(await Notification.countDocuments(), 2);
  });

  it('never throws: invalid data or a failing insert returns 0', async () => {
    assert.equal(await notify(userA._id, { ...payload, type: 'NOT_A_TYPE' }), 0);
    const original = Notification.insertMany;
    Notification.insertMany = async () => {
      throw new Error('db down');
    };
    try {
      assert.equal(await notifyMany([userA._id], payload), 0);
    } finally {
      Notification.insertMany = original;
    }
  });

  it('notifyMany with no users does nothing', async () => {
    assert.equal(await notifyMany([], payload), 0);
  });

  it('email is a no-op in tests: no transport is ever created', async () => {
    await notify(userA._id, payload, { email: true });
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(await sendEmail({ to: 'x@test.dev', subject: 's', text: 't' }), { sent: false, reason: 'test' });
    assert.equal(emailStats.transportsCreated, 0);
    assert.equal(emailStats.sent, 0);
  });

  it('has the TTL (30 days) and list indexes', async () => {
    const indexes = await Notification.collection.indexes();
    const ttl = indexes.find((i) => i.key.createdAt === 1 && Object.keys(i.key).length === 1);
    assert.equal(ttl.expireAfterSeconds, 30 * 24 * 60 * 60);
    assert.ok(indexes.some((i) => JSON.stringify(i.key) === JSON.stringify({ user: 1, isRead: 1, createdAt: -1 })));
  });
});
