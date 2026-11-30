import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { tokenFor } from '../helpers/auth.js';
import { startSocketServer, connectClient, collectEvents, waitFor, settle } from '../helpers/socketServer.js';
import { emitToUser, emitToAdmins } from '../../src/sockets/emitter.js';
import { User } from '../../src/models/User.js';
import { ROLES, USER_TYPES } from '../../src/constants/index.js';

describe('Socket.io auth and rooms', () => {
  let srv, userA, userB, admin, inactive;
  const open = [];
  const connect = async (opts) => {
    const s = await connectClient(srv.url, opts);
    open.push(s);
    return s;
  };

  before(async () => {
    await startDb();
    srv = await startSocketServer();
    [userA, userB, admin, inactive] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO),
      createUser(ROLES.ADMIN),
      createUser(USER_TYPES.DONOR, { isActive: false }),
    ]);
  });
  after(async () => {
    for (const s of open) s.close();
    await srv.close();
    await stopDb();
  });

  it('rejects a connection without a token', async () => {
    await assert.rejects(connectClient(srv.url), /Unauthorized/);
  });

  it('rejects a bad token and an expired token', async () => {
    await assert.rejects(connectClient(srv.url, { token: 'not.a.jwt' }), /Unauthorized/);
    const expired = jwt.sign({ ...userA.toTokenPayload(), exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_ACCESS_SECRET);
    await assert.rejects(connectClient(srv.url, { token: expired }), /Unauthorized/);
    const wrongSecret = jwt.sign(userA.toTokenPayload(), 'some-other-secret');
    await assert.rejects(connectClient(srv.url, { token: wrongSecret }), /Unauthorized/);
  });

  it('rejects an inactive user and a deleted user', async () => {
    await assert.rejects(connectClient(srv.url, { token: tokenFor(inactive) }), /Unauthorized/);
    const gone = await createUser(USER_TYPES.DONOR);
    const token = tokenFor(gone);
    await User.deleteOne({ _id: gone._id });
    await assert.rejects(connectClient(srv.url, { token }), /Unauthorized/);
  });

  it('accepts the accessToken cookie', async () => {
    const s = await connect({ cookie: `accessToken=${tokenFor(userA)}` });
    assert.ok(s.connected);
  });

  it("a user receives only its own room's events", async () => {
    const a = await connect({ token: tokenFor(userA) });
    const b = await connect({ token: tokenFor(userB) });
    const aEvents = collectEvents(a);
    const bEvents = collectEvents(b);

    emitToUser(userA._id, 'notification:new', { title: 'for A' });
    await waitFor(() => aEvents.length === 1);
    await settle();
    assert.equal(bEvents.length, 0);
    assert.equal(aEvents[0].payload.title, 'for A');
  });

  it("emitting 'join' for another user's room does nothing", async () => {
    const a = await connect({ token: tokenFor(userA) });
    const b = await connect({ token: tokenFor(userB) });
    const bEvents = collectEvents(b);
    b.emit('join', `user:${userA._id}`);
    b.emit('subscribe', { room: `user:${userA._id}` });
    await settle();

    emitToUser(userA._id, 'notification:new', { secret: 'A only' });
    await settle(300);
    assert.equal(bEvents.length, 0);
    assert.ok(a.connected);
  });

  it('only admins receive admin broadcasts', async () => {
    const adm = await connect({ token: tokenFor(admin) });
    const a = await connect({ token: tokenFor(userA) });
    const admEvents = collectEvents(adm);
    const aEvents = collectEvents(a);
    emitToAdmins('report:new', { id: 1 });
    await waitFor(() => admEvents.length === 1);
    await settle();
    assert.equal(aEvents.length, 0);
  });

  it('disconnects the socket when its token expires', async () => {
    const shortLived = jwt.sign(userA.toTokenPayload(), process.env.JWT_ACCESS_SECRET, { expiresIn: 1 });
    const s = await connect({ token: shortLived });
    const reason = await new Promise((resolve) => s.on('disconnect', resolve));
    assert.equal(reason, 'io server disconnect');
  });
});
