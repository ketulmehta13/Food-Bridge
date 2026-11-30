import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation, donationBody } from '../helpers/factories.js';
import { authHeaders, tokenFor } from '../helpers/auth.js';
import { startSocketServer, connectClient, collectEvents, waitFor, settle } from '../helpers/socketServer.js';
import app from '../../src/app.js';
import { Notification } from '../../src/models/Notification.js';
import { Donation } from '../../src/models/Donation.js';
import { toPoint } from '../../src/utils/geo.js';
import { setIoForTests } from '../../src/sockets/emitter.js';
import * as donationEvents from '../../src/services/donationEvents.service.js';
import { transitionDonation } from '../../src/services/donationStatus.service.js';
import { createDonationLimiter } from '../../src/middlewares/donorLimits.middleware.js';
import {
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS as S,
  NOTIFICATION_TYPES as T,
  SOCKET_EVENTS as E,
} from '../../src/constants/index.js';

const AHMEDABAD = [23.0225, 72.5714];
const ngoAt = (lat, lng, overrides = {}) =>
  createUser(USER_TYPES.NGO, { location: toPoint(lat, lng), ...overrides });

describe('donation events (who hears about what)', () => {
  let srv, donor, near, nearWide, far, farSmallRadius, pending, inactive, otherDonor;
  let sockNear, sockFar, sockPending, sockDonor, sockOtherDonor;
  let evNear, evFar, evPending, evDonor, evOtherDonor;

  const post = (body = donationBody({ contactPhone: '9876501234' })) =>
    request(app).post('/api/donor/donations').set(authHeaders(donor)).send(body);

  before(async () => {
    await startDb();
    srv = await startSocketServer();
    [donor, otherDonor] = await Promise.all([
      createUser(USER_TYPES.DONOR, { phone: '9000000001' }),
      createUser(USER_TYPES.DONOR, { location: toPoint(...AHMEDABAD) }),
    ]);
    [near, nearWide, far, farSmallRadius, pending, inactive] = await Promise.all([
      ngoAt(...AHMEDABAD), // inside 10 km default
      ngoAt(23.4, 72.6, { ngoProfile: { orgName: 'Wide', registrationNumber: 'W-1', serviceRadiusKm: 60 } }), // ~42 km, radius 60
      ngoAt(19.076, 72.8777, { ngoProfile: { orgName: 'Mumbai', registrationNumber: 'M-1', serviceRadiusKm: 100 } }), // ~440 km
      ngoAt(23.3, 72.6, { ngoProfile: { orgName: 'Small', registrationNumber: 'S-1', serviceRadiusKm: 5 } }), // ~30 km, radius 5
      ngoAt(...AHMEDABAD, { verificationStatus: VERIFICATION_STATUS.PENDING }),
      ngoAt(...AHMEDABAD, { isActive: false }),
    ]);
    [sockNear, sockFar, sockPending, sockDonor, sockOtherDonor] = await Promise.all([
      connectClient(srv.url, { token: tokenFor(near) }),
      connectClient(srv.url, { token: tokenFor(far) }),
      connectClient(srv.url, { token: tokenFor(pending) }),
      connectClient(srv.url, { token: tokenFor(donor) }),
      connectClient(srv.url, { token: tokenFor(otherDonor) }),
    ]);
  });
  after(async () => {
    for (const s of [sockNear, sockFar, sockPending, sockDonor, sockOtherDonor]) s.close();
    await srv.close();
    await stopDb();
  });
  beforeEach(async () => {
    await Donation.deleteMany({});
    await Notification.deleteMany({});
    await createDonationLimiter.resetKey(`user:${donor._id}`);
    [evNear, evFar, evPending, evDonor, evOtherDonor] = [sockNear, sockFar, sockPending, sockDonor, sockOtherDonor].map(
      (s) => {
        s.offAny();
        return collectEvents(s);
      }
    );
  });

  const notified = async (type) =>
    (await Notification.find({ type }).select('user').lean()).map((n) => String(n.user)).sort();

  it('posting notifies only verified, active NGOs whose own radius covers the food', async () => {
    const res = await post();
    assert.equal(res.status, 201);

    const users = await notified(T.DONATION_NEW);
    assert.deepEqual(users, [String(near._id), String(nearWide._id)].sort());
    for (const u of [far, farSmallRadius, pending, inactive, donor, otherDonor]) {
      assert.ok(!users.includes(String(u._id)));
    }

    await waitFor(() => evNear.some((e) => e.event === E.DONATION_NEW));
    await settle();
    for (const ev of [evFar, evPending, evDonor, evOtherDonor]) {
      assert.ok(!ev.some((e) => e.event === E.DONATION_NEW));
    }
  });

  it('the live payload and the notification never contain contact details or coordinates', async () => {
    await post();
    await waitFor(() => evNear.some((e) => e.event === E.DONATION_NEW));
    const { payload } = evNear.find((e) => e.event === E.DONATION_NEW);

    assert.deepEqual(Object.keys(payload).sort(), [
      'bestBefore', 'category', 'city', 'distanceKm', 'foodType', 'id', 'items', 'photoUrl', 'pickupWindow', 'totalServings',
    ]);
    assert.equal(payload.city, 'Ahmedabad');
    assert.ok(payload.distanceKm >= 0.5);
    const text = JSON.stringify(payload) + JSON.stringify(await Notification.find().lean());
    for (const secret of ['9876501234', '9000000001', '12 CG Road', '380009', 'coordinates', 'contactPhone', donor.email]) {
      assert.ok(!text.includes(secret), `leaked ${secret}`);
    }
  });

  it('cancel of a CLAIMED donation notifies that NGO with the reason; others get donation:removed', async () => {
    const d = await createDonation(donor, { location: toPoint(...AHMEDABAD) });
    await transitionDonation({ donationId: d._id, from: [S.AVAILABLE], to: S.CLAIMED, set: { claimedBy: nearWide._id } });

    const res = await request(app)
      .patch(`/api/donor/donations/${d._id}/cancel`)
      .set(authHeaders(donor))
      .send({ reason: 'Function got cancelled' });
    assert.equal(res.status, 200);

    const n = await Notification.findOne({ type: T.DONATION_CANCELLED }).lean();
    assert.equal(String(n.user), String(nearWide._id));
    assert.match(n.message, /Function got cancelled/);
    assert.equal(await Notification.countDocuments({ type: T.DONATION_CANCELLED }), 1);

    await waitFor(() => evNear.some((e) => e.event === E.DONATION_REMOVED));
    assert.deepEqual(evNear.find((e) => e.event === E.DONATION_REMOVED).payload, { id: String(d._id) });
  });

  it('cancel of an AVAILABLE donation sends donation:removed and notifies nobody', async () => {
    const d = await createDonation(donor, { location: toPoint(...AHMEDABAD) });
    const res = await request(app).patch(`/api/donor/donations/${d._id}/cancel`).set(authHeaders(donor)).send({});
    assert.equal(res.status, 200);
    await waitFor(() => evNear.some((e) => e.event === E.DONATION_REMOVED));
    assert.equal(await Notification.countDocuments({ type: T.DONATION_CANCELLED }), 0);
    await settle();
    assert.ok(!evFar.some((e) => e.event === E.DONATION_REMOVED));
  });

  it('claimed(): notifies the donor and removes the food from other nearby NGOs only', async () => {
    const d = await createDonation(donor, { location: toPoint(...AHMEDABAD) });
    const claimedDoc = await transitionDonation({ donationId: d._id, from: [S.AVAILABLE], to: S.CLAIMED, set: { claimedBy: nearWide._id } });
    await donationEvents.claimed(claimedDoc);

    assert.deepEqual(await notified(T.DONATION_CLAIMED), [String(donor._id)]);
    await waitFor(() => evDonor.some((e) => e.event === E.DONATION_CLAIMED));
    await waitFor(() => evNear.some((e) => e.event === E.DONATION_REMOVED));
  });

  it('pickedUp() and expired(): notify the donor with the right event', async () => {
    const d = await createDonation(donor, { location: toPoint(...AHMEDABAD), status: S.PICKED_UP, pickedUpAt: new Date() });
    await donationEvents.pickedUp(d);
    await donationEvents.expired(d);
    assert.deepEqual(await notified(T.DONATION_PICKED_UP), [String(donor._id)]);
    assert.deepEqual(await notified(T.DONATION_EXPIRED), [String(donor._id)]);
    await waitFor(() => evDonor.some((e) => e.event === E.DONATION_PICKED_UP));
    await waitFor(() => evDonor.some((e) => e.event === E.DONATION_EXPIRED));
  });

  it('event functions never throw, even with bad input', async () => {
    await donationEvents.created(null);
    await donationEvents.cancelled(undefined, {});
    await donationEvents.claimed({});
    await donationEvents.pickedUp({});
  });

  it('POST still returns 201 when the notification insert throws', async () => {
    const original = Notification.insertMany;
    Notification.insertMany = async () => {
      throw new Error('db down');
    };
    try {
      const res = await post();
      assert.equal(res.status, 201);
      assert.equal(await Donation.countDocuments(), 1);
    } finally {
      Notification.insertMany = original;
    }
  });

  it('POST still returns 201 when the socket emitter throws', async () => {
    setIoForTests({
      to() {
        throw new Error('socket layer down');
      },
    });
    try {
      const res = await post();
      assert.equal(res.status, 201);
    } finally {
      setIoForTests(srv.io); // back to the real test server
    }
  });

  it('findNearbyNgoIds: nearest first with per-NGO radius', async () => {
    const d = await createDonation(donor, { location: toPoint(...AHMEDABAD) });
    const list = await donationEvents.findNearbyNgoIds(d);
    assert.deepEqual(list.map((n) => n.id), [String(near._id), String(nearWide._id)]);
    assert.ok(list[0].distanceKm < list[1].distanceKm);
  });
});
