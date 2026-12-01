import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { spyEmitter } from '../helpers/spyEmitter.js';
import { useFakeStorage, restoreStorage } from '../helpers/fakeStorage.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { ClaimRequest } from '../../src/models/ClaimRequest.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { Notification } from '../../src/models/Notification.js';
import { claimRequestLimiter, CLAIM_REQUEST_RATE_LIMIT } from '../../src/middlewares/claimRequestLimits.middleware.js';
import { writeLimiter } from '../../src/middlewares/donorLimits.middleware.js';
import { expireClaimRequests, applyRequestedItems, splitTotals } from '../../src/services/claimRequest.service.js';
import { runExpireDonations } from '../../src/services/donationExpiry.service.js';
import {
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS as S,
  CLAIM_REQUEST_STATUS as R,
  CLAIM_ACTIONS,
  NGO_LIMITS,
  NOTIFICATION_TYPES as T,
  SOCKET_EVENTS as E,
} from '../../src/constants/index.js';

// Partial claims: an NGO asks for part of a donation, the donor approves / rejects.

const MIN = 60 * 1000;
const FAKE_ID = '64b7f0c2a1b2c3d4e5f60718';

const ITEMS = [
  { name: 'Soup', quantity: 10, unit: 'BOXES' },
  { name: 'Pizza', quantity: 10, unit: 'PIECES' },
  { name: 'Macaroni', quantity: 10, unit: 'PLATES' },
];
const TWO_EACH = [
  { index: 0, quantity: 2 },
  { index: 1, quantity: 2 },
  { index: 2, quantity: 2 },
];

const ask = (user, donationId, items = TWO_EACH, headers = authHeaders(user)) =>
  request(app).post(`/api/ngo/donations/${donationId}/requests`).set(headers).send({ items });
const approve = (user, id, body = {}) =>
  request(app).patch(`/api/donor/requests/${id}/approve`).set(authHeaders(user)).send(body);
const reject = (user, id, body = {}) =>
  request(app).patch(`/api/donor/requests/${id}/reject`).set(authHeaders(user)).send(body);
const withdraw = (user, id) => request(app).delete(`/api/ngo/requests/${id}`).set(authHeaders(user));
const listForDonor = (user, donationId, query = {}) =>
  request(app).get(`/api/donor/donations/${donationId}/requests`).query(query).set(authHeaders(user));
const myRequests = (user, query = {}) => request(app).get('/api/ngo/requests').query(query).set(authHeaders(user));

const sumOf = (items, name) => items.filter((i) => i.name === name).reduce((s, i) => s + i.quantity, 0);

describe('partial claim requests', () => {
  let donor, donorB, ngo, ngo2, spy, storage;
  let donation;

  /** Create a pending request straight through the API and return its id. */
  const open = async (who = ngo, items = TWO_EACH, id = donation._id) => {
    const res = await ask(who, id, items);
    assert.equal(res.status, 201, res.text);
    return res.body.data.request._id;
  };

  before(startDb);
  after(async () => {
    restoreStorage();
    await stopDb();
  });
  beforeEach(async () => {
    await clearDb();
    spy?.restore();
    spy = spyEmitter();
    storage = useFakeStorage();
    [donor, donorB, ngo, ngo2] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO, { phone: '9222222222' }),
      createUser(USER_TYPES.NGO),
    ]);
    for (const u of [donor, donorB, ngo, ngo2]) {
      await claimRequestLimiter.resetKey(`claim-request:${u._id}`);
      await writeLimiter.resetKey(`user:${u._id}`);
    }
    donation = await createDonation(donor, {
      items: ITEMS,
      totalServings: 30,
      estimatedWeightKg: 9,
      photos: [{ url: 'https://fake.storage.test/p1.jpg', publicId: 'donations/p1' }],
    });
  });

  // ---------------- pure helpers ----------------

  describe('helpers', () => {
    it('applyRequestedItems: remaining, takesAll, and refusals', () => {
      const ok = applyRequestedItems(ITEMS, [{ index: 1, quantity: 10 }, { index: 0, quantity: 2.5 }]);
      assert.equal(ok.ok, true);
      assert.equal(ok.takesAll, false);
      assert.deepEqual(ok.remaining, [
        { oldIndex: 0, name: 'Soup', unit: 'BOXES', quantity: 7.5 },
        { oldIndex: 2, name: 'Macaroni', unit: 'PLATES', quantity: 10 },
      ]);
      const all = applyRequestedItems(ITEMS, ITEMS.map((i, index) => ({ index, quantity: i.quantity })));
      assert.equal(all.takesAll, true);
      assert.equal(applyRequestedItems(ITEMS, [{ index: 5, quantity: 1 }]).ok, false);
      assert.equal(applyRequestedItems(ITEMS, [{ index: 0, quantity: 11 }]).ok, false);
      assert.equal(applyRequestedItems(ITEMS, [{ index: 0, quantity: 1, name: 'Rice' }]).ok, false);
    });

    it('splitTotals always conserves servings and kg, each part keeps at least 1 serving', () => {
      for (const [servings, kg, qty] of [[30, 9, 2], [2, 0.02, 1], [5, 1, 9.99], [1000, 333.33, 0.01]]) {
        const d = { items: [{ quantity: 10 }], totalServings: servings, estimatedWeightKg: kg };
        const { part, rest } = splitTotals(d, [{ index: 0, quantity: qty }]);
        assert.equal(part.totalServings + rest.totalServings, servings);
        assert.equal(Math.round((part.estimatedWeightKg + rest.estimatedWeightKg) * 100) / 100, kg);
        assert.ok(part.totalServings >= 1 && rest.totalServings >= 1);
        assert.ok(part.estimatedWeightKg > 0 && rest.estimatedWeightKg > 0);
      }
    });
  });

  // ---------------- NGO: ask ----------------

  describe('POST /api/ngo/donations/:id/requests', () => {
    it('201: request is PENDING, snapshots names/units, donor alerted in-app and live', async () => {
      const res = await ask(ngo, donation._id);
      assert.equal(res.status, 201, res.text);
      const r = res.body.data.request;
      assert.equal(r.status, R.PENDING);
      assert.deepEqual(r.items.map((i) => i.name), ['Soup', 'Pizza', 'Macaroni']);
      assert.ok(new Date(r.expiresAt) > new Date());
      assert.equal(r.resultDonation, null);
      assert.ok(!res.text.includes(String(donor._id)), 'donor id must not reach the NGO');
      const n = await Notification.findOne({ user: donor._id, type: T.CLAIM_REQUEST_NEW }).lean();
      assert.ok(n, 'donor notified');
      assert.match(n.message, /2 boxes Soup/);
      assert.ok(spy.to(donor._id).some((e) => e.event === E.CLAIM_REQUEST_NEW));
      // Nothing changed on the donation yet.
      assert.equal((await Donation.findById(donation._id).lean()).items[0].quantity, 10);
    });

    it('expiry is capped by the pickup window end', async () => {
      const soon = await createDonation(donor, {
        items: ITEMS,
        pickupWindow: { start: new Date(Date.now() - 30 * MIN), end: new Date(Date.now() + 5 * MIN) },
      });
      const res = await ask(ngo, soon._id);
      assert.equal(res.status, 201, res.text);
      assert.ok(new Date(res.body.data.request.expiresAt) <= soon.pickupWindow.end);
    });

    it('401 no token / 403 donor token / 403 unverified or inactive NGO / 403 no CSRF', async () => {
      const unverified = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
      const inactive = await createUser(USER_TYPES.NGO, { isActive: false });
      assert.equal((await request(app).post(`/api/ngo/donations/${donation._id}/requests`).set('X-Requested-With', 'XMLHttpRequest').send({ items: TWO_EACH })).status, 401);
      assert.equal((await ask(donor, donation._id)).status, 403);
      assert.equal((await ask(unverified, donation._id)).status, 403);
      assert.equal((await ask(inactive, donation._id)).status, 403);
      const { Authorization } = authHeaders(ngo);
      assert.equal((await ask(ngo, donation._id, TWO_EACH, { Authorization })).status, 403);
      assert.equal(await ClaimRequest.countDocuments(), 0);
    });

    it('400 malformed id, 404 unknown donation', async () => {
      assert.equal((await ask(ngo, 'abc')).status, 400);
      assert.equal((await ask(ngo, FAKE_ID)).status, 404);
    });

    it('400 invalid bodies and forbidden fields', async () => {
      const bad = [
        [],
        [{ index: 0, quantity: 0 }],
        [{ index: 0, quantity: -1 }],
        [{ index: 0, quantity: 1.234 }],
        [{ index: -1, quantity: 1 }],
        [{ index: 0, quantity: 1 }, { index: 0, quantity: 1 }],
        [{ index: 0, quantity: '1' }],
        [{ index: 0, quantity: 1, name: 'Soup' }],
        [{ index: 0, quantity: { $gt: 0 } }],
      ];
      for (const items of bad) assert.equal((await ask(ngo, donation._id, items)).status, 400, JSON.stringify(items));
      for (const field of ['status', 'ngo', 'donor', 'expiresAt', 'resultDonation']) {
        const res = await request(app)
          .post(`/api/ngo/donations/${donation._id}/requests`)
          .set(authHeaders(ngo))
          .send({ items: TWO_EACH, [field]: 'ATTACK' });
        assert.equal(res.status, 400, field);
      }
      const q = await request(app).post(`/api/ngo/donations/${donation._id}/requests?x=1`).set(authHeaders(ngo)).send({ items: TWO_EACH });
      assert.equal(q.status, 400);
      assert.equal(await ClaimRequest.countDocuments(), 0);
    });

    it('400 more than is available, an unknown item, or everything (use Claim instead)', async () => {
      assert.equal((await ask(ngo, donation._id, [{ index: 0, quantity: 11 }])).status, 400);
      assert.equal((await ask(ngo, donation._id, [{ index: 3, quantity: 1 }])).status, 400);
      const all = await ask(ngo, donation._id, ITEMS.map((i, index) => ({ index, quantity: i.quantity })));
      assert.equal(all.status, 400);
      assert.match(all.body.message, /Claim/);
    });

    it('409: not AVAILABLE, too small to split, duplicate open request, too many claims', async () => {
      const claimed = await createDonation(donor, { items: ITEMS, status: S.CLAIMED, claimedBy: ngo2._id, claimedAt: new Date() });
      assert.equal((await ask(ngo, claimed._id)).status, 409);

      const tiny = await createDonation(donor, { items: ITEMS, totalServings: 1 });
      assert.equal((await ask(ngo, tiny._id)).status, 409);

      await open();
      const dup = await ask(ngo, donation._id);
      assert.equal(dup.status, 409);
      assert.match(dup.body.message, /already have an open request/);

      for (let i = 0; i < NGO_LIMITS.MAX_ACTIVE_CLAIMS; i += 1) {
        await createDonation(donor, { status: S.CLAIMED, claimedBy: ngo2._id, claimedAt: new Date() });
      }
      assert.equal((await ask(ngo2, donation._id)).status, 409);
    });

    it('a decided request does not block a new one', async () => {
      const id = await open();
      assert.equal((await reject(donor, id)).status, 200);
      assert.equal((await ask(ngo, donation._id)).status, 201);
    });

    it('429 after the per-NGO limit', async () => {
      for (let i = 0; i < CLAIM_REQUEST_RATE_LIMIT.limit; i += 1) await ask(ngo, FAKE_ID);
      assert.equal((await ask(ngo, FAKE_ID)).status, 429);
    });

    it('auto-approve: the donor allowed it, so the request is approved at once and the donor is told', async () => {
      await Donation.updateOne({ _id: donation._id }, { autoApprovePartial: true });
      const res = await ask(ngo, donation._id);
      assert.equal(res.status, 201, res.text);
      const r = res.body.data.request;
      assert.equal(r.status, R.APPROVED);
      assert.equal(r.autoApproved, true);
      const child = await Donation.findById(r.resultDonation).lean();
      assert.equal(child.status, S.CLAIMED);
      assert.equal(String(child.claimedBy), String(ngo._id));
      assert.ok(await Notification.exists({ user: donor._id, type: T.DONATION_CLAIMED }));
      assert.ok(await Notification.exists({ user: ngo._id, type: T.CLAIM_REQUEST_ANSWERED }));
    });
  });

  // ---------------- donor: list ----------------

  describe('GET /api/donor/donations/:id/requests', () => {
    it("200: the donor's requests, NGO org name only (no phone, email or id)", async () => {
      await open();
      const res = await listForDonor(donor, donation._id);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.items.length, 1);
      assert.equal(res.body.data.items[0].ngo.name, ngo.ngoProfile.orgName);
      assert.ok(!res.text.includes(ngo.phone) && !res.text.includes(ngo.email) && !res.text.includes(String(ngo._id)));
    });

    it('404 for another donor, 403 for an NGO, 400 malformed id / unknown query', async () => {
      assert.equal((await listForDonor(donorB, donation._id)).status, 404);
      assert.equal((await listForDonor(ngo, donation._id)).status, 403);
      assert.equal((await listForDonor(donor, 'abc')).status, 400);
      assert.equal((await listForDonor(donor, donation._id, { status: 'PENDING' })).status, 400);
    });
  });

  // ---------------- donor: approve ----------------

  describe('PATCH /api/donor/requests/:id/approve', () => {
    it('200: splits the donation — the NGO gets a new CLAIMED donation, the rest stays AVAILABLE', async () => {
      const id = await open();
      const res = await approve(donor, id);
      assert.equal(res.status, 200, res.text);
      const r = res.body.data.request;
      assert.equal(r.status, R.APPROVED);

      const parent = await Donation.findById(donation._id).lean();
      const child = await Donation.findById(r.resultDonation).select('+pickupOtpHash').lean();
      assert.equal(parent.status, S.AVAILABLE);
      assert.deepEqual(parent.items.map((i) => i.quantity), [8, 8, 8]);
      assert.equal(child.status, S.CLAIMED);
      assert.equal(String(child.claimedBy), String(ngo._id));
      assert.equal(String(child.parentDonation), String(donation._id));
      assert.deepEqual(child.items.map((i) => [i.name, i.quantity]), [['Soup', 2], ['Pizza', 2], ['Macaroni', 2]]);
      // Totals conserved, both parts > 0.
      assert.equal(parent.totalServings + child.totalServings, 30);
      assert.equal(Math.round((parent.estimatedWeightKg + child.estimatedWeightKg) * 100) / 100, 9);
      assert.equal(child.photos.length, 1);
      assert.equal(child.pickupOtpHash, undefined);
      // History on the new donation, NGO told.
      assert.ok(await ClaimHistory.exists({ donation: child._id, action: CLAIM_ACTIONS.CLAIMED, ngo: ngo._id }));
      assert.ok(await Notification.exists({ user: ngo._id, type: T.CLAIM_REQUEST_ANSWERED }));
      assert.ok(spy.to(ngo._id).some((e) => e.event === E.CLAIM_REQUEST_UPDATED && e.payload.status === R.APPROVED));
      // The donor didn't get a "claimed" notification for something they approved themselves.
      assert.ok(!(await Notification.exists({ user: donor._id, type: T.DONATION_CLAIMED })));

      // The donor sees the part on the original; the NGO can open its part.
      const detail = await request(app).get(`/api/donor/donations/${donation._id}`).set(authHeaders(donor));
      assert.equal(detail.body.data.parts.length, 1);
      assert.equal(String(detail.body.data.parts[0]._id), String(child._id));
      const ngoView = await request(app).get(`/api/ngo/donations/${child._id}`).set(authHeaders(ngo));
      assert.equal(ngoView.status, 200, ngoView.text);
      assert.equal(ngoView.body.data.donation?.claimedByMe ?? ngoView.body.data.claimedByMe, true);

      // The normal flow continues: the donor can generate the pickup OTP for the part.
      const otp = await request(app).post(`/api/donor/donations/${child._id}/otp`).set(authHeaders(donor)).send({});
      assert.equal(otp.status, 200, otp.text);
    });

    it('a request for everything left claims the original itself (no new donation)', async () => {
      // Neither request is everything when it is sent; the second becomes "all that is left".
      const first = await open(ngo, [{ index: 0, quantity: 10 }, { index: 1, quantity: 5 }]);
      const rest = await open(ngo2, [{ index: 1, quantity: 5 }, { index: 2, quantity: 10 }]);
      assert.equal((await approve(donor, first)).status, 200);
      const res = await approve(donor, rest);
      assert.equal(res.status, 200, res.text);
      assert.equal(String(res.body.data.request.resultDonation), String(donation._id));
      const parent = await Donation.findById(donation._id).lean();
      assert.equal(parent.status, S.CLAIMED);
      assert.equal(String(parent.claimedBy), String(ngo2._id));
      assert.equal(await Donation.countDocuments({ parentDonation: donation._id }), 1);
    });

    it('other open requests are re-pointed when an item runs out, or closed when they no longer fit', async () => {
      const a = await open(ngo, [{ index: 0, quantity: 10 }]); // takes all the soup
      const b = await open(ngo2, [{ index: 2, quantity: 3 }]); // macaroni: still fits, index moves 2 -> 1
      const ngo3 = await createUser(USER_TYPES.NGO);
      const c = await open(ngo3, [{ index: 0, quantity: 1 }]); // soup: no longer fits
      assert.equal((await approve(donor, a)).status, 200);

      const bDoc = await ClaimRequest.findById(b).lean();
      assert.equal(bDoc.status, R.PENDING);
      assert.deepEqual(bDoc.items.map((i) => [i.index, i.name]), [[1, 'Macaroni']]);
      const cDoc = await ClaimRequest.findById(c).lean();
      assert.equal(cDoc.status, R.REJECTED);
      assert.ok(await Notification.exists({ user: ngo3._id, type: T.CLAIM_REQUEST_ANSWERED }));

      assert.equal((await approve(donor, b)).status, 200);
      const parent = await Donation.findById(donation._id).lean();
      assert.deepEqual(parent.items.map((i) => [i.name, i.quantity]), [['Pizza', 10], ['Macaroni', 7]]);
    });

    it('404 another donor, 403 NGO token, 403 unverified / inactive donor, 400 bad id / body, 403 no CSRF', async () => {
      const id = await open();
      const unverified = await createUser(USER_TYPES.DONOR, { verificationStatus: VERIFICATION_STATUS.PENDING });
      assert.equal((await approve(donorB, id)).status, 404);
      assert.equal((await approve(ngo, id)).status, 403);
      assert.equal((await approve(unverified, id)).status, 403);
      await donor.updateOne({ isActive: false });
      assert.equal((await approve(donor, id)).status, 403);
      await donor.updateOne({ isActive: true });
      assert.equal((await approve(donor, 'abc')).status, 400);
      assert.equal((await approve(donor, FAKE_ID)).status, 404);
      for (const field of ['status', 'items', 'resultDonation', 'ngo']) {
        assert.equal((await approve(donor, id, { [field]: 'ATTACK' })).status, 400, field);
      }
      const { Authorization } = authHeaders(donor);
      assert.equal((await request(app).patch(`/api/donor/requests/${id}/approve`).set({ Authorization }).send({})).status, 403);
      assert.equal((await ClaimRequest.findById(id).lean()).status, R.PENDING);
      assert.equal(await Donation.countDocuments(), 1);
    });

    it('409 when already decided', async () => {
      const id = await open();
      assert.equal((await approve(donor, id)).status, 200);
      assert.equal((await approve(donor, id)).status, 409);
      assert.equal((await reject(donor, id)).status, 409);
    });

    it('409 and closed as EXPIRED when the request ran out', async () => {
      const id = await open();
      await ClaimRequest.updateOne({ _id: id }, { expiresAt: new Date(Date.now() - 1000) });
      const res = await approve(donor, id);
      assert.equal(res.status, 409);
      assert.equal((await ClaimRequest.findById(id).lean()).status, R.EXPIRED);
      assert.equal(await Donation.countDocuments(), 1);
    });

    it('409 and closed when the NGO reached its claim limit meanwhile', async () => {
      const id = await open();
      for (let i = 0; i < NGO_LIMITS.MAX_ACTIVE_CLAIMS; i += 1) {
        await createDonation(donorB, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() });
      }
      const res = await approve(donor, id);
      assert.equal(res.status, 409);
      const doc = await ClaimRequest.findById(id).lean();
      assert.equal(doc.status, R.REJECTED);
      assert.match(doc.reason, /active claims/);
      assert.deepEqual((await Donation.findById(donation._id).lean()).items.map((i) => i.quantity), [10, 10, 10]);
    });
  });

  // ---------------- donor: reject ----------------

  describe('PATCH /api/donor/requests/:id/reject', () => {
    it('200 with a reason; the NGO is told', async () => {
      const id = await open();
      const res = await reject(donor, id, { reason: 'Keeping it for a shelter' });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.request.status, R.REJECTED);
      const n = await Notification.findOne({ user: ngo._id, type: T.CLAIM_REQUEST_ANSWERED }).lean();
      assert.match(n.message, /Keeping it for a shelter/);
    });

    it('404 another donor, 400 bad body', async () => {
      const id = await open();
      assert.equal((await reject(donorB, id)).status, 404);
      assert.equal((await reject(donor, id, { reason: 'x'.repeat(301) })).status, 400);
      assert.equal((await reject(donor, id, { status: 'APPROVED' })).status, 400);
      assert.equal((await ClaimRequest.findById(id).lean()).status, R.PENDING);
    });
  });

  // ---------------- NGO: withdraw + list ----------------

  describe('NGO withdraw and list', () => {
    it('withdraw: 200 by the NGO, 404 by another NGO, 409 once decided', async () => {
      const id = await open();
      assert.equal((await withdraw(ngo2, id)).status, 404);
      assert.equal((await withdraw(donor, id)).status, 403);
      const res = await withdraw(ngo, id);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.request.status, R.WITHDRAWN);
      assert.equal((await withdraw(ngo, id)).status, 409);
      assert.equal((await approve(donor, id)).status, 409);
    });

    it('withdraw rejects a body and a malformed id', async () => {
      const id = await open();
      const res = await request(app).delete(`/api/ngo/requests/${id}`).set(authHeaders(ngo)).send({ a: 1 });
      assert.equal(res.status, 400);
      assert.equal((await withdraw(ngo, 'abc')).status, 400);
    });

    it('list: only my requests, filters by status and donation, rejects bad filters', async () => {
      await open();
      await open(ngo2);
      const res = await myRequests(ngo);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.items.length, 1);
      assert.equal((await myRequests(ngo, { status: R.APPROVED })).body.data.items.length, 0);
      assert.equal((await myRequests(ngo, { donationId: String(donation._id) })).body.data.items.length, 1);
      assert.equal((await myRequests(ngo, { status: 'NOPE' })).status, 400);
      assert.equal((await myRequests(ngo, { 'status[$ne]': 'x' })).status, 400);
      assert.equal((await myRequests(ngo, { donationId: 'abc' })).status, 400);
    });
  });

  // ---------------- closing open requests ----------------

  describe('open requests are closed when the donation changes', () => {
    it('donor cancels -> open requests REJECTED and NGOs told', async () => {
      const id = await open();
      const res = await request(app).patch(`/api/donor/donations/${donation._id}/cancel`).set(authHeaders(donor)).send({});
      assert.equal(res.status, 200, res.text);
      assert.equal((await ClaimRequest.findById(id).lean()).status, R.REJECTED);
      assert.ok(await Notification.exists({ user: ngo._id, type: T.CLAIM_REQUEST_ANSWERED }));
    });

    it('another NGO claims everything -> open requests closed', async () => {
      const id = await open();
      const res = await request(app).post(`/api/ngo/donations/${donation._id}/claim`).set(authHeaders(ngo2)).send({});
      assert.equal(res.status, 200, res.text);
      assert.equal((await ClaimRequest.findById(id).lean()).status, R.REJECTED);
    });

    it('editing the items closes open requests; editing other fields keeps them', async () => {
      const id = await open();
      const keep = await request(app).patch(`/api/donor/donations/${donation._id}`).set(authHeaders(donor)).send({ notes: 'Ring the bell' });
      assert.equal(keep.status, 200, keep.text);
      assert.equal((await ClaimRequest.findById(id).lean()).status, R.PENDING);
      const change = await request(app)
        .patch(`/api/donor/donations/${donation._id}`)
        .set(authHeaders(donor))
        .send({ items: [{ name: 'Soup', quantity: 4, unit: 'BOXES' }] });
      assert.equal(change.status, 200, change.text);
      assert.equal((await ClaimRequest.findById(id).lean()).status, R.REJECTED);
    });

    it('donor can turn auto-approve on and off by editing', async () => {
      const res = await request(app).patch(`/api/donor/donations/${donation._id}`).set(authHeaders(donor)).send({ autoApprovePartial: true });
      assert.equal(res.status, 200, res.text);
      assert.equal((await Donation.findById(donation._id).lean()).autoApprovePartial, true);
    });

    it('unanswered requests expire (also from the donation expiry job)', async () => {
      const a = await open();
      const b = await open(ngo2);
      await ClaimRequest.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
      assert.equal(await expireClaimRequests({ limit: 1 }), 1);
      const res = await runExpireDonations();
      assert.equal(res.requestsExpired, 1);
      assert.deepEqual(
        (await ClaimRequest.find({ _id: { $in: [a, b] } }).lean()).map((r) => r.status),
        [R.EXPIRED, R.EXPIRED]
      );
      assert.ok(await Notification.exists({ user: ngo2._id, type: T.CLAIM_REQUEST_ANSWERED }));
    });
  });

  // ---------------- shared photo files ----------------

  it('removing a photo the split-off part still shows keeps the stored file', async () => {
    const id = await open();
    assert.equal((await approve(donor, id)).status, 200);
    const parent = await Donation.findById(donation._id).lean();
    const res = await request(app)
      .delete(`/api/donor/donations/${donation._id}/photos/${parent.photos[0]._id}`)
      .set(authHeaders(donor));
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(storage.deleted, []);
  });

  // ---------------- races ----------------

  describe('races', () => {
    it('the same request approved twice at once: exactly one success, one new donation', async () => {
      const id = await open();
      const results = await Promise.all([approve(donor, id), approve(donor, id)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(await Donation.countDocuments({ parentDonation: donation._id }), 1);
      assert.deepEqual((await Donation.findById(donation._id).lean()).items.map((i) => i.quantity), [8, 8, 8]);
    });

    it('two requests that do not both fit, approved at once: one wins, quantities never go negative', async () => {
      const a = await open(ngo, [{ index: 1, quantity: 7 }]);
      const b = await open(ngo2, [{ index: 1, quantity: 7 }]);
      const results = await Promise.all([approve(donor, a), approve(donor, b)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      const parent = await Donation.findById(donation._id).lean();
      const parts = await Donation.find({ parentDonation: donation._id }).lean();
      assert.equal(parts.length, 1);
      assert.equal(sumOf(parent.items, 'Pizza') + sumOf(parts.flatMap((p) => p.items), 'Pizza'), 10);
      assert.equal(parent.totalServings + parts[0].totalServings, 30);
    });

    it('approve vs another NGO claiming everything: never both', async () => {
      const id = await open();
      const [ap, cl] = await Promise.all([
        approve(donor, id),
        request(app).post(`/api/ngo/donations/${donation._id}/claim`).set(authHeaders(ngo2)).send({}),
      ]);
      const parent = await Donation.findById(donation._id).lean();
      const parts = await Donation.countDocuments({ parentDonation: donation._id });
      if (ap.status === 200) {
        // Split first; the claim (if it also won) took only the rest.
        assert.equal(parts, 1);
        assert.deepEqual(parent.items.map((i) => i.quantity), [8, 8, 8]);
      } else {
        // Claimed whole first: no part may exist and nothing was taken from it.
        assert.equal(ap.status, 409);
        assert.equal(cl.status, 200);
        assert.equal(parts, 0);
        assert.deepEqual(parent.items.map((i) => i.quantity), [10, 10, 10]);
      }
    });

    it('approve vs donor cancel: never a part from a cancelled donation that lost its food', async () => {
      const id = await open();
      const [ap, cancel] = await Promise.all([
        approve(donor, id),
        request(app).patch(`/api/donor/donations/${donation._id}/cancel`).set(authHeaders(donor)).send({}),
      ]);
      assert.equal(cancel.status, 200);
      const parts = await Donation.find({ parentDonation: donation._id }).lean();
      if (ap.status === 200) {
        // Approved first: the NGO's part stands; the cancelled original kept the rest.
        assert.equal(parts.length, 1);
        assert.deepEqual((await Donation.findById(donation._id).lean()).items.map((i) => i.quantity), [8, 8, 8]);
      } else {
        assert.equal(ap.status, 409);
        assert.equal(parts.length, 0);
      }
    });
  });
});
