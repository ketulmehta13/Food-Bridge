import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { spyEmitter } from '../helpers/spyEmitter.js';
import { JPEG } from '../helpers/images.js';
import { useFakeStorage, restoreStorage } from '../helpers/fakeStorage.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { Notification } from '../../src/models/Notification.js';
import { toPoint } from '../../src/utils/geo.js';
import { runExpireDonations } from '../../src/services/donationExpiry.service.js';
import { transitionDonation } from '../../src/services/donationStatus.service.js';
import {
  USER_TYPES,
  DONATION_STATUS as S,
  NOTIFICATION_TYPES as T,
  SOCKET_EVENTS as E,
} from '../../src/constants/index.js';

const HOUR = 60 * 60 * 1000;
const AHMEDABAD = [23.0225, 72.5714];

describe('runExpireDonations', () => {
  let donor, ngo, far, spy;
  // "now" for the run is 1 day after the fixtures' times, so every factory donation is past best-before.
  const NOW = () => new Date(Date.now() + 24 * HOUR);

  /** Donation in Ahmedabad (factory best-before = real now + 6h, so it is past NOW()). */
  const make = (overrides = {}) => createDonation(donor, { location: toPoint(...AHMEDABAD), ...overrides });
  const status = async (d) => (await Donation.findById(d._id).lean()).status;
  const expiredNotes = (donationId) =>
    Notification.countDocuments({ type: T.DONATION_EXPIRED, 'data.donationId': donationId });

  before(async () => {
    await startDb();
    [donor, ngo, far] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO, { location: toPoint(...AHMEDABAD) }),
      createUser(USER_TYPES.NGO, { location: toPoint(19.076, 72.8777) }),
    ]);
  });
  after(async () => {
    spy?.restore();
    await stopDb();
  });
  beforeEach(async () => {
    spy?.restore();
    spy = spyEmitter();
    await Donation.deleteMany({});
    await Notification.deleteMany({});
  });

  it('AVAILABLE past best-before -> EXPIRED, expiredAt = now, donor notified, NGOs told', async () => {
    const d = await make();
    const now = NOW();
    const res = await runExpireDonations({ now });
    assert.equal(res.expired, 1);
    assert.equal(res.skipped, 0);
    assert.equal(res.failed, 0);
    assert.equal(typeof res.durationMs, 'number');

    const saved = await Donation.findById(d._id).lean();
    assert.equal(saved.status, S.EXPIRED);
    assert.equal(saved.expiredAt.getTime(), now.getTime());

    const note = await Notification.findOne({ type: T.DONATION_EXPIRED }).lean();
    assert.equal(String(note.user), String(donor._id));
    assert.match(note.message, /Your donation of .* expired before pickup/);

    assert.ok(spy.to(donor._id).some((e) => e.event === E.DONATION_EXPIRED));
    assert.ok(spy.to(ngo._id).some((e) => e.event === E.DONATION_REMOVED && e.payload.id === String(d._id)));
    assert.ok(!spy.to(far._id).some((e) => e.event === E.DONATION_REMOVED));
  });

  it('AVAILABLE with best-before in the future -> untouched', async () => {
    const d = await make();
    const res = await runExpireDonations({ now: new Date() }); // factory best-before = now + 6h
    assert.equal(res.expired, 0);
    assert.equal(await status(d), S.AVAILABLE);
    assert.equal(await expiredNotes(d._id), 0);
  });

  for (const st of [S.CLAIMED, S.PICKED_UP, S.CANCELLED, S.DISTRIBUTED]) {
    it(`${st} past best-before -> untouched`, async () => {
      const d = await make({ status: st, claimedBy: ngo._id });
      const res = await runExpireDonations({ now: NOW() });
      assert.equal(res.expired, 0);
      assert.equal(await status(d), st);
      assert.equal(await expiredNotes(d._id), 0);
    });
  }

  it('running twice: the second run expires 0 and the donor got exactly ONE notification', async () => {
    const d = await make();
    const now = NOW();
    assert.equal((await runExpireDonations({ now })).expired, 1);
    const second = await runExpireDonations({ now });
    assert.equal(second.expired, 0);
    assert.equal(second.skipped, 0);
    assert.equal(await expiredNotes(d._id), 1);
  });

  it('RACE: claim and expiry in parallel -> exactly one effect, no notification for the loser', async () => {
    for (let round = 0; round < 8; round += 1) {
      await Donation.deleteMany({});
      await Notification.deleteMany({});
      const d = await make();
      const [claim, run] = await Promise.allSettled([
        transitionDonation({ donationId: d._id, from: [S.AVAILABLE], to: S.CLAIMED, set: { claimedBy: ngo._id } }),
        runExpireDonations({ now: NOW() }),
      ]);
      const final = await status(d);
      assert.ok([S.CLAIMED, S.EXPIRED].includes(final), `round ${round}: ${final}`);
      if (final === S.CLAIMED) {
        assert.equal(claim.status, 'fulfilled');
        assert.equal(run.value.expired, 0);
        assert.equal(await expiredNotes(d._id), 0);
      } else {
        assert.equal(claim.status, 'rejected');
        assert.equal(claim.reason.statusCode, 409);
        assert.equal(run.value.expired, 1);
        assert.equal(await expiredNotes(d._id), 1);
      }
    }
  });

  it('450 past-best-before donations with batchSize 200 -> all expired', async () => {
    const base = { ...(await make()).toObject() };
    await Donation.deleteMany({});
    delete base._id;
    await Donation.insertMany(Array.from({ length: 450 }, () => ({ ...base, photos: [] })));
    const res = await runExpireDonations({ now: NOW(), batchSize: 200 });
    assert.equal(res.expired, 450);
    assert.equal(await Donation.countDocuments({ status: S.AVAILABLE }), 0);
  });

  it('maxBatches caps one run; the next run continues', async () => {
    const base = { ...(await make()).toObject() };
    await Donation.deleteMany({});
    delete base._id;
    await Donation.insertMany(Array.from({ length: 25 }, () => ({ ...base, photos: [] })));
    const now = NOW();
    assert.equal((await runExpireDonations({ now, batchSize: 10, maxBatches: 2 })).expired, 20);
    assert.equal((await runExpireDonations({ now, batchSize: 10, maxBatches: 2 })).expired, 5);
  });

  it('a failing notification for one donation does not stop the others; failed counts it', async () => {
    const [a, b, c] = [await make(), await make(), await make()];
    const original = Notification.insertMany;
    Notification.insertMany = async function (docs, ...rest) {
      if (docs.some((x) => String(x.data?.donationId) === String(b._id))) throw new Error('db hiccup');
      return original.call(this, docs, ...rest);
    };
    try {
      const res = await runExpireDonations({ now: NOW() });
      assert.equal(res.expired, 3);
      assert.equal(res.failed, 1);
    } finally {
      Notification.insertMany = original;
    }
    for (const d of [a, b, c]) assert.equal(await status(d), S.EXPIRED);
    assert.equal(await expiredNotes(b._id), 0);
    assert.equal(await expiredNotes(a._id), 1);
  });

  it('an unexpected error on one donation is counted as failed and the run still ends', async () => {
    await make();
    await make();
    const original = Donation.findOneAndUpdate;
    let calls = 0;
    Donation.findOneAndUpdate = function (...args) {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error('boom'));
      return original.apply(this, args);
    };
    try {
      const res = await runExpireDonations({ now: NOW() });
      assert.equal(res.failed, 1);
      assert.equal(res.expired, 1);
    } finally {
      Donation.findOneAndUpdate = original;
    }
  });
});

describe('donor endpoints after expiry', () => {
  let donor, d;

  before(async () => {
    await startDb();
    donor = await createUser(USER_TYPES.DONOR);
    useFakeStorage();
    d = await createDonation(donor);
    await runExpireDonations({ now: new Date(Date.now() + 24 * HOUR) });
  });
  after(async () => {
    restoreStorage();
    await stopDb();
  });

  it('detail shows EXPIRED with expiredAt', async () => {
    const res = await request(app).get(`/api/donor/donations/${d._id}`).set(authHeaders(donor));
    assert.equal(res.body.data.donation.status, S.EXPIRED);
    assert.ok(res.body.data.donation.expiredAt);
  });

  it('edit, photo upload and OTP generation -> 409', async () => {
    const edit = await request(app).patch(`/api/donor/donations/${d._id}`).set(authHeaders(donor)).send({ totalServings: 5 });
    const photo = await request(app)
      .post(`/api/donor/donations/${d._id}/photos`)
      .set(authHeaders(donor))
      .attach('photos', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
    const otp = await request(app).post(`/api/donor/donations/${d._id}/otp`).set(authHeaders(donor));
    assert.deepEqual([edit.status, photo.status, otp.status], [409, 409, 409]);
  });

  it('cancel -> 409 (EXPIRED is final)', async () => {
    const res = await request(app).patch(`/api/donor/donations/${d._id}/cancel`).set(authHeaders(donor)).send({});
    assert.equal(res.status, 409);
  });
});
