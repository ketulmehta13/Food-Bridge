import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { USER_TYPES, ROLES, VERIFICATION_STATUS, DONATION_STATUS as S } from '../../src/constants/index.js';

const URL = '/api/donor/summary';
const HOUR = 60 * 60 * 1000;

describe('GET /api/donor/summary', () => {
  let donorA, donorB, pending, ngo, admin;

  before(async () => {
    await startDb();
    [donorA, donorB, pending, ngo, admin] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR, { verificationStatus: VERIFICATION_STATUS.PENDING }),
      createUser(USER_TYPES.NGO),
      createUser(ROLES.ADMIN),
    ]);
    const now = Date.now();
    // donorA: 6 AVAILABLE (different best-before), 1 CLAIMED, 2 CANCELLED, 1 DISTRIBUTED
    for (let i = 0; i < 6; i += 1) {
      await createDonation(donorA, {
        totalServings: 10 + i,
        bestBefore: new Date(now + (10 - i) * HOUR),
        pickupWindow: { start: new Date(now + 0.5 * HOUR), end: new Date(now + 2 * HOUR) },
      });
    }
    await createDonation(donorA, {
      status: S.CLAIMED,
      claimedBy: ngo._id,
      totalServings: 99,
      bestBefore: new Date(now + 3 * HOUR),
      pickupWindow: { start: new Date(now + 0.5 * HOUR), end: new Date(now + 2 * HOUR) },
    });
    await createDonation(donorA, { status: S.CANCELLED });
    await createDonation(donorA, { status: S.CANCELLED });
    await createDonation(donorA, { status: S.DISTRIBUTED, claimedBy: ngo._id });
    // donorB: lots, never counted for A
    for (let i = 0; i < 4; i += 1) await createDonation(donorB, { status: S.EXPIRED });
  });
  after(stopDb);

  it('200: only my counts, every status present', async () => {
    const res = await request(app).get(URL).set(authHeaders(donorA));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.countsByStatus, {
      AVAILABLE: 6, CLAIMED: 1, PICKED_UP: 0, DISTRIBUTED: 1, EXPIRED: 0, CANCELLED: 2,
    });
  });

  it('activeDonations: AVAILABLE/CLAIMED only, max 5, soonest best-before first, summary fields', async () => {
    const { activeDonations } = (await request(app).get(URL).set(authHeaders(donorA))).body.data;
    assert.equal(activeDonations.length, 5);
    assert.deepEqual(activeDonations.map((d) => d.totalServings), [99, 15, 14, 13, 12]);
    for (const d of activeDonations) {
      assert.ok([S.AVAILABLE, S.CLAIMED].includes(d.status));
      for (const hidden of ['notes', 'contactPhone', 'photos', 'pickupOtpHash', 'otpAttempts', 'donor']) {
        assert.ok(!(hidden in d), `${hidden} should not be in summary items`);
      }
      assert.ok('coverPhoto' in d);
    }
  });

  it("donorB sees only donorB's donations", async () => {
    const res = await request(app).get(URL).set(authHeaders(donorB));
    assert.equal(res.body.data.countsByStatus.EXPIRED, 4);
    assert.equal(res.body.data.countsByStatus.AVAILABLE, 0);
    assert.deepEqual(res.body.data.activeDonations, []);
  });

  it('a pending donor can read their (empty) summary', async () => {
    const res = await request(app).get(URL).set(authHeaders(pending));
    assert.equal(res.status, 200);
    assert.equal(Object.values(res.body.data.countsByStatus).reduce((a, b) => a + b, 0), 0);
  });

  it('401 without a token; 403 for NGO and admin', async () => {
    assert.equal((await request(app).get(URL)).status, 401);
    assert.equal((await request(app).get(URL).set(authHeaders(ngo))).status, 403);
    assert.equal((await request(app).get(URL).set(authHeaders(admin))).status, 403);
  });

  it('400 for any query key (e.g. trying to pass a donor id)', async () => {
    assert.equal((await request(app).get(`${URL}?donor=${donorB._id}`).set(authHeaders(donorA))).status, 400);
    assert.equal((await request(app).get(`${URL}?status[$ne]=X`).set(authHeaders(donorA))).status, 400);
  });
});
