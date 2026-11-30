import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import {
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS,
  CLAIM_ACTIONS,
  NGO_LIMITS,
} from '../../src/constants/index.js';

const MIN = 60 * 1000;
const ago = (m) => new Date(Date.now() - m * MIN);
const fromNow = (m) => new Date(Date.now() + m * MIN);

const claim = (user, id) => request(app).post(`/api/ngo/donations/${id}/claim`).set(authHeaders(user));
const release = (user, id, body) =>
  request(app).post(`/api/ngo/donations/${id}/release`).set(authHeaders(user)).send(body ?? {});
const myClaims = (user, query = {}) => request(app).get('/api/ngo/claims').query(query).set(authHeaders(user));

describe('POST /api/ngo/donations/:id/claim', () => {
  let ngo;
  let donor;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    ngo = await createUser(USER_TYPES.NGO);
    donor = await createUser(USER_TYPES.DONOR);
  });

  it('claims an available donation, reveals pickup details and logs history', async () => {
    const d = await createDonation(donor, { contactPhone: '9876543210' });
    const res = await claim(ngo, d.id);

    assert.equal(res.status, 200);
    const { donation } = res.body.data;
    assert.equal(donation.status, DONATION_STATUS.CLAIMED);
    assert.equal(donation.claimedByMe, true);
    assert.equal(donation.contactPhone, '9876543210');
    assert.equal(donation.address.line1, '12 Test Road');
    assert.equal(donation.pickupOtpReady, false);

    const saved = await Donation.findById(d._id).lean();
    assert.equal(saved.claimedBy.toString(), ngo.id);
    assert.ok(saved.claimedAt);
    const history = await ClaimHistory.find({ donation: d._id }).lean();
    assert.equal(history.length, 1);
    assert.equal(history[0].action, CLAIM_ACTIONS.CLAIMED);
    assert.equal(history[0].ngo.toString(), ngo.id);
  });

  it('two NGOs claiming at the same moment: exactly one wins', async () => {
    const other = await createUser(USER_TYPES.NGO);
    const d = await createDonation(donor);

    const [a, b] = await Promise.all([claim(ngo, d.id), claim(other, d.id)]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const loser = a.status === 409 ? a : b;
    assert.match(loser.body.message, /another NGO/);
    assert.equal(await ClaimHistory.countDocuments({ donation: d._id }), 1);
  });

  it('claiming your own claim again -> 409 "already claimed"', async () => {
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    const res = await claim(ngo, d.id);
    assert.equal(res.status, 409);
    assert.match(res.body.message, /already claimed/);
  });

  it('unverified NGO -> 403', async () => {
    const pending = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    const d = await createDonation(donor);
    assert.equal((await claim(pending, d.id)).status, 403);
    assert.equal((await Donation.findById(d._id).lean()).status, DONATION_STATUS.AVAILABLE);
  });

  it('donor -> 403', async () => {
    const d = await createDonation(donor);
    assert.equal((await claim(donor, d.id)).status, 403);
  });

  it('pickup window already over -> 409, donation unchanged', async () => {
    const d = await createDonation(donor, {
      preparedAt: ago(3 * 60),
      bestBefore: fromNow(3 * 60),
      pickupWindow: { start: ago(2 * 60), end: ago(5) },
    });
    const res = await claim(ngo, d.id);
    assert.equal(res.status, 409);
    assert.match(res.body.message, /pickup time/);
    assert.equal((await Donation.findById(d._id).lean()).status, DONATION_STATUS.AVAILABLE);
  });

  it('cancelled donation -> 409; unknown id -> 404; bad id -> 400', async () => {
    const cancelled = await createDonation(donor, { status: DONATION_STATUS.CANCELLED });
    assert.equal((await claim(ngo, cancelled.id)).status, 409);
    assert.equal((await claim(ngo, '64b7f0c2a1b2c3d4e5f60718')).status, 404);
    assert.equal((await claim(ngo, 'nope')).status, 400);
  });

  it(`limit: at most ${NGO_LIMITS.MAX_ACTIVE_CLAIMS} active claims`, async () => {
    for (let i = 0; i < NGO_LIMITS.MAX_ACTIVE_CLAIMS; i += 1) {
      const d = await createDonation(donor);
      assert.equal((await claim(ngo, d.id)).status, 200);
    }
    const extra = await createDonation(donor);
    const res = await claim(ngo, extra.id);
    assert.equal(res.status, 409);
    assert.match(res.body.message, /active claims/);
  });

  it('CSRF header missing -> 403', async () => {
    const d = await createDonation(donor);
    const { Authorization } = authHeaders(ngo);
    const res = await request(app).post(`/api/ngo/donations/${d.id}/claim`).set({ Authorization });
    assert.equal(res.status, 403);
  });

  it('a body is not allowed (strict) -> 400', async () => {
    const d = await createDonation(donor);
    const res = await claim(ngo, d.id).send({ claimedBy: 'someone-else' });
    assert.equal(res.status, 400);
  });
});

describe('POST /api/ngo/donations/:id/release', () => {
  let ngo;
  let donor;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    ngo = await createUser(USER_TYPES.NGO);
    donor = await createUser(USER_TYPES.DONOR);
  });

  it('releases my claim: AVAILABLE again, claim + OTP cleared, history logged with reason', async () => {
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    await Donation.updateOne({ _id: d._id }, { pickupOtpHash: 'x'.repeat(64), otpGeneratedAt: new Date() });

    const res = await release(ngo, d.id, { reason: 'Our van broke down' });
    assert.equal(res.status, 200);

    const saved = await Donation.findById(d._id).select('+pickupOtpHash').lean();
    assert.equal(saved.status, DONATION_STATUS.AVAILABLE);
    assert.equal(saved.claimedBy, undefined);
    assert.equal(saved.pickupOtpHash, undefined);
    assert.equal(saved.otpGeneratedAt, undefined);

    const last = await ClaimHistory.findOne({ donation: d._id }).sort({ at: -1, _id: -1 }).lean();
    assert.equal(last.action, CLAIM_ACTIONS.UNCLAIMED);
    assert.equal(last.reason, 'Our van broke down');
  });

  it('another NGO can claim it after release', async () => {
    const other = await createUser(USER_TYPES.NGO);
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    await release(ngo, d.id);
    assert.equal((await claim(other, d.id)).status, 200);
  });

  it("cannot release someone else's claim -> 404", async () => {
    const other = await createUser(USER_TYPES.NGO);
    const d = await createDonation(donor);
    await claim(other, d.id);
    assert.equal((await release(ngo, d.id)).status, 404);
    assert.equal((await Donation.findById(d._id).lean()).claimedBy.toString(), other.id);
  });

  it('cannot release after pickup -> 409', async () => {
    const d = await createDonation(donor, {
      status: DONATION_STATUS.PICKED_UP,
      claimedBy: ngo._id,
      claimedAt: new Date(),
      pickedUpAt: new Date(),
    });
    assert.equal((await release(ngo, d.id)).status, 409);
  });

  it('reason too short -> 400', async () => {
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    assert.equal((await release(ngo, d.id, { reason: 'no' })).status, 400);
  });
});

describe('GET /api/ngo/claims', () => {
  let ngo;
  let donor;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    ngo = await createUser(USER_TYPES.NGO);
    donor = await createUser(USER_TYPES.DONOR, {
      donorProfile: { donorCategory: 'RESTAURANT', businessName: 'Ravi Cafe' },
    });
  });

  it('lists my claims newest first with donor name, counts per status; not other NGOs claims', async () => {
    const other = await createUser(USER_TYPES.NGO);
    const first = await createDonation(donor);
    const second = await createDonation(donor);
    const notMine = await createDonation(donor);
    await claim(ngo, first.id);
    await claim(ngo, second.id);
    await claim(other, notMine.id);
    await Donation.updateOne(
      { _id: second._id },
      { status: DONATION_STATUS.CANCELLED, cancelReason: 'Food got spoiled', cancelledAt: new Date() }
    );
    await Donation.updateOne({ _id: first._id }, { otpGeneratedAt: new Date() });

    const res = await myClaims(ngo);
    assert.equal(res.status, 200);
    const { items, counts, pagination } = res.body.data;

    assert.deepEqual(items.map((d) => d._id), [second.id, first.id]);
    assert.equal(pagination.total, 2);
    assert.deepEqual(counts, { CLAIMED: 1, CANCELLED: 1 });
    assert.equal(items[0].donorName, 'Ravi Cafe');
    assert.equal(items[0].cancelReason, 'Food got spoiled');
    assert.equal(items[1].pickupOtpReady, true);
    assert.ok(!('donor' in items[0]), 'donor id must not leak');
    assert.ok(!('otpGeneratedAt' in items[0]));
  });

  it('filters by status', async () => {
    const a = await createDonation(donor);
    const b = await createDonation(donor);
    await claim(ngo, a.id);
    await claim(ngo, b.id);
    await Donation.updateOne({ _id: b._id }, { status: DONATION_STATUS.PICKED_UP, pickedUpAt: new Date() });

    const res = await myClaims(ngo, { status: 'PICKED_UP' });
    assert.deepEqual(res.body.data.items.map((d) => d._id), [b.id]);
    assert.equal((await myClaims(ngo, { status: 'AVAILABLE' })).status, 400);
  });

  it('a released claim disappears from my claims', async () => {
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    await release(ngo, d.id);
    const res = await myClaims(ngo);
    assert.equal(res.body.data.pagination.total, 0);
  });
});
