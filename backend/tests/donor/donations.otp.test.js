import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { hashOtp } from '../../src/utils/otp.js';
import { otpLimiter, DONOR_RATE_LIMITS } from '../../src/middlewares/donorLimits.middleware.js';
import { verifyPickupOtp } from '../../src/services/pickupOtp.service.js';
import { ROLES, USER_TYPES, VERIFICATION_STATUS, DONATION_STATUS as S } from '../../src/constants/index.js';

const otpUrl = (id) => `/api/donor/donations/${id}/otp`;

describe('POST /api/donor/donations/:id/otp', () => {
  let donorA, donorB, pending, inactive, ngo, admin, donation;

  const generate = (user = donorA, id = donation._id, body) => {
    const req = request(app).post(otpUrl(id)).set(authHeaders(user));
    return body === undefined ? req : req.send(body);
  };
  const stored = () => Donation.findById(donation._id).select('+pickupOtpHash').lean();
  /** Move the last generation time back so the cooldown has passed. */
  const passCooldown = () =>
    Donation.updateOne({ _id: donation._id }, { otpGeneratedAt: new Date(Date.now() - 60 * 1000) });

  before(async () => {
    await startDb();
    [donorA, donorB, pending, inactive, ngo, admin] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR, { verificationStatus: VERIFICATION_STATUS.PENDING }),
      createUser(USER_TYPES.DONOR, { isActive: false }),
      createUser(USER_TYPES.NGO),
      createUser(ROLES.ADMIN),
    ]);
  });
  after(stopDb);
  beforeEach(async () => {
    await Donation.deleteMany({});
    donation = await createDonation(donorA, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() });
    for (const u of [donorA, donorB]) await otpLimiter.resetKey(`user:${u._id}`);
  });

  // ---- success ----

  it('200: a 6-digit string; the DB stores only sha256(otp); no-store', async () => {
    const res = await generate();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { otp, generatedAt, maxAttempts } = res.body.data;
    assert.match(otp, /^\d{6}$/);
    assert.equal(typeof otp, 'string');
    assert.equal(maxAttempts, 5);
    assert.ok(generatedAt);
    assert.match(res.headers['cache-control'], /no-store/);

    const doc = await stored();
    assert.equal(doc.pickupOtpHash, hashOtp(otp));
    assert.equal(doc.otpAttempts, 0);
    assert.ok(!JSON.stringify(doc).includes(`"${otp}"`), 'plain OTP must not be stored');
    assert.ok(!res.text.includes(doc.pickupOtpHash), 'hash must not be returned');
  });

  it('works with no body and with an empty JSON body', async () => {
    assert.equal((await generate(donorA, donation._id)).status, 200);
    await passCooldown();
    assert.equal((await generate(donorA, donation._id, {})).status, 200);
  });

  // ---- cooldown / regenerate ----

  it('429 for a second generate within 30s, with the seconds left', async () => {
    assert.equal((await generate()).status, 200);
    const res = await generate();
    assert.equal(res.status, 429);
    assert.match(res.body.message, /Please wait \d+ seconds/);
    const secs = Number(res.body.errors.find((e) => e.field === 'retryAfterSeconds').message);
    assert.ok(secs >= 1 && secs <= 30);
  });

  it('after the cooldown: new OTP, old one no longer verifies, attempts reset to 0', async () => {
    const first = (await generate()).body.data.otp;
    // one wrong NGO attempt -> attempts 1
    await assert.rejects(verifyPickupOtp({ donationId: donation._id, ngoId: ngo._id, otp: first === '000000' ? '111111' : '000000' }));
    assert.equal((await stored()).otpAttempts, 1);

    await passCooldown();
    const second = (await generate()).body.data.otp;
    assert.equal((await stored()).otpAttempts, 0);
    assert.equal((await stored()).pickupOtpHash, hashOtp(second));

    if (first !== second) {
      await assert.rejects(
        verifyPickupOtp({ donationId: donation._id, ngoId: ngo._id, otp: first }),
        (err) => err.statusCode === 400
      );
    }
    const done = await verifyPickupOtp({ donationId: donation._id, ngoId: ngo._id, otp: second });
    assert.equal(done.status, S.PICKED_UP);
  });

  // ---- state / ownership ----

  for (const status of [S.AVAILABLE, S.PICKED_UP, S.CANCELLED, S.DISTRIBUTED, S.EXPIRED]) {
    it(`409 when the donation is ${status}`, async () => {
      await Donation.updateOne({ _id: donation._id }, { status });
      const res = await generate();
      assert.equal(res.status, 409);
      assert.equal(res.body.message, 'OTP can only be generated after an NGO claims the donation');
      assert.equal((await stored()).pickupOtpHash, undefined);
    });
  }

  it("404 when donorB generates for donorA's donation (nothing stored)", async () => {
    const theirs = await generate(donorB);
    const missing = await generate(donorB, new mongoose.Types.ObjectId());
    assert.equal(theirs.status, 404);
    assert.equal(missing.status, 404);
    assert.equal(theirs.body.message, missing.body.message);
    assert.equal((await stored()).pickupOtpHash, undefined);
  });

  it('400 for a malformed id', async () => {
    assert.equal((await generate(donorA, 'abc')).status, 400);
  });

  // ---- auth / request matrix ----

  it('401 without a token', async () => {
    const res = await request(app).post(otpUrl(donation._id)).set('X-Requested-With', 'XMLHttpRequest');
    assert.equal(res.status, 401);
  });

  for (const [label, who] of [['NGO (even the claimer)', () => ngo], ['admin', () => admin], ['pending donor', () => pending], ['inactive donor', () => inactive]]) {
    it(`403 for ${label}`, async () => {
      assert.equal((await generate(who())).status, 403);
      assert.equal((await stored()).pickupOtpHash, undefined);
    });
  }

  it('403 without the CSRF header', async () => {
    const { Authorization } = authHeaders(donorA);
    const res = await request(app).post(otpUrl(donation._id)).set('Authorization', Authorization);
    assert.equal(res.status, 403);
  });

  it('415 for a non-JSON body', async () => {
    const res = await request(app)
      .post(otpUrl(donation._id))
      .set(authHeaders(donorA))
      .set('Content-Type', 'text/plain')
      .send('otp=123456');
    assert.equal(res.status, 415);
  });

  for (const body of [{ otp: '123456' }, { attempts: 0 }, { status: S.PICKED_UP }]) {
    it(`400 for body ${JSON.stringify(body)}`, async () => {
      const res = await generate(donorA, donation._id, body);
      assert.equal(res.status, 400);
      assert.equal((await stored()).pickupOtpHash, undefined);
    });
  }

  it(`429 after ${DONOR_RATE_LIMITS.OTP_GENERATE.limit} requests (rate limit)`, async () => {
    const { limit } = DONOR_RATE_LIMITS.OTP_GENERATE;
    for (let i = 0; i < limit; i += 1) {
      assert.equal((await generate(donorB, new mongoose.Types.ObjectId())).status, 404);
    }
    const res = await generate(donorB);
    assert.equal(res.status, 429);
    assert.equal(res.body.message, 'Too many requests, please try again later');
  });

  // ---- detail view ----

  it('detail shows OTP status while CLAIMED, never the hash, OTP or raw attempts', async () => {
    const before = await request(app).get(`/api/donor/donations/${donation._id}`).set(authHeaders(donorA));
    assert.deepEqual(before.body.data.pickupOtp, {
      generated: false, generatedAt: null, attemptsUsed: 0, attemptsLeft: 5, locked: false,
    });

    const otp = (await generate()).body.data.otp;
    await assert.rejects(verifyPickupOtp({ donationId: donation._id, ngoId: ngo._id, otp: otp === '999999' ? '888888' : '999999' }));

    const res = await request(app).get(`/api/donor/donations/${donation._id}`).set(authHeaders(donorA));
    const status = res.body.data.pickupOtp;
    assert.equal(status.generated, true);
    assert.equal(status.attemptsUsed, 1);
    assert.equal(status.attemptsLeft, 4);
    assert.equal(status.locked, false);
    const hash = (await stored()).pickupOtpHash;
    for (const secret of [hash, 'pickupOtpHash', 'otpAttempts', `"${otp}"`]) {
      assert.ok(!res.text.includes(secret), `detail leaked ${secret}`);
    }
  });

  it('detail: pickupOtp is null when not CLAIMED', async () => {
    await Donation.updateOne({ _id: donation._id }, { status: S.AVAILABLE });
    const res = await request(app).get(`/api/donor/donations/${donation._id}`).set(authHeaders(donorA));
    assert.equal(res.body.data.pickupOtp, null);
  });

  it('cancelling clears the OTP; the old OTP can no longer be used', async () => {
    const otp = (await generate()).body.data.otp;
    const res = await request(app)
      .patch(`/api/donor/donations/${donation._id}/cancel`)
      .set(authHeaders(donorA))
      .send({ reason: 'Event cancelled' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.pickupOtp, null);

    const doc = await stored();
    assert.equal(doc.pickupOtpHash, undefined);
    assert.equal(doc.otpGeneratedAt, undefined);
    assert.equal(doc.otpAttempts, 0);
    await assert.rejects(
      verifyPickupOtp({ donationId: donation._id, ngoId: ngo._id, otp }),
      (err) => err.statusCode === 409
    );
  });
});
