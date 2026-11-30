import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { useFakeStorage, restoreStorage } from '../helpers/fakeStorage.js';
import { PNG, JPEG, GIF, SVG, PDF } from '../helpers/images.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { Notification } from '../../src/models/Notification.js';
import { generatePickupOtp } from '../../src/services/pickupOtp.service.js';
import { USER_TYPES, DONATION_STATUS, CLAIM_ACTIONS, NOTIFICATION_TYPES } from '../../src/constants/index.js';

const post = (user, path) => request(app).post(`/api/ngo/donations/${path}`).set(authHeaders(user));
const distribute = (user, id, body) => post(user, `${id}/distribute`).send(body);
const uploadPhoto = (user, id, buffer, name = 'photo.png') =>
  post(user, `${id}/distribution-photo`).attach('photo', buffer, name);

/** Claim + donor OTP + pickup: leaves the donation PICKED_UP by `ngo`. */
const pickUp = async (ngo, donor, donation) => {
  assert.equal((await post(ngo, `${donation.id}/claim`)).status, 200);
  const { otp } = await generatePickupOtp(donor.id, donation.id);
  assert.equal((await post(ngo, `${donation.id}/pickup`).send({ otp })).status, 200);
};

describe('POST /api/ngo/donations/:id/distribute', () => {
  let ngo;
  let donor;
  let donation;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    ngo = await createUser(USER_TYPES.NGO);
    donor = await createUser(USER_TYPES.DONOR);
    donation = await createDonation(donor);
  });

  it('records the distribution: DISTRIBUTED, count + note saved, history + donor thanked', async () => {
    await pickUp(ngo, donor, donation);
    const res = await distribute(ngo, donation.id, { beneficiariesCount: 42, note: 'Served at the shelter' });

    assert.equal(res.status, 200);
    const view = res.body.data.donation;
    assert.equal(view.status, DONATION_STATUS.DISTRIBUTED);
    assert.equal(view.beneficiariesCount, 42);
    assert.equal(view.distributionNote, 'Served at the shelter');
    assert.ok(view.distributedAt);

    const actions = (await ClaimHistory.find({ donation: donation._id }).sort({ at: 1, _id: 1 }).lean()).map((h) => h.action);
    assert.deepEqual(actions, [CLAIM_ACTIONS.CLAIMED, CLAIM_ACTIONS.PICKED_UP, CLAIM_ACTIONS.DISTRIBUTED]);

    const thanks = await Notification.findOne({ user: donor._id, type: NOTIFICATION_TYPES.DONATION_DISTRIBUTED }).lean();
    assert.match(thanks.message, /42 people/);
  });

  it('before pickup -> 409 with a clear message', async () => {
    await post(ngo, `${donation.id}/claim`);
    const res = await distribute(ngo, donation.id, { beneficiariesCount: 10 });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /Confirm the pickup/);
  });

  it('twice -> 409 "already marked"', async () => {
    await pickUp(ngo, donor, donation);
    await distribute(ngo, donation.id, { beneficiariesCount: 10 });
    const res = await distribute(ngo, donation.id, { beneficiariesCount: 11 });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /already/);
    assert.equal((await Donation.findById(donation._id).lean()).beneficiariesCount, 10);
  });

  it("another NGO can't record it -> 404", async () => {
    const other = await createUser(USER_TYPES.NGO);
    await pickUp(ngo, donor, donation);
    assert.equal((await distribute(other, donation.id, { beneficiariesCount: 5 })).status, 404);
  });

  it('validates the body', async () => {
    await pickUp(ngo, donor, donation);
    for (const body of [
      {},
      { beneficiariesCount: 0 },
      { beneficiariesCount: 2.5 },
      { beneficiariesCount: '10' },
      { beneficiariesCount: 10, note: 'x'.repeat(501) },
      { beneficiariesCount: 10, status: 'DISTRIBUTED' },
    ]) {
      assert.equal((await distribute(ngo, donation.id, body)).status, 400, JSON.stringify(body).slice(0, 60));
    }
  });

  it('dashboard totals: peopleFed adds up distributed donations', async () => {
    const second = await createDonation(donor);
    await pickUp(ngo, donor, donation);
    await pickUp(ngo, donor, second);
    await distribute(ngo, donation.id, { beneficiariesCount: 30 });
    await distribute(ngo, second.id, { beneficiariesCount: 12 });

    const res = await request(app).get('/api/ngo/claims').set(authHeaders(ngo));
    assert.equal(res.body.data.totals.peopleFed, 42);
    assert.equal(res.body.data.counts.DISTRIBUTED, 2);
  });
});

describe('POST /api/ngo/donations/:id/distribution-photo', () => {
  let ngo;
  let donor;
  let donation;
  let storage;

  before(startDb);
  after(async () => {
    restoreStorage();
    await stopDb();
  });
  beforeEach(async () => {
    await clearDb();
    storage = useFakeStorage();
    ngo = await createUser(USER_TYPES.NGO);
    donor = await createUser(USER_TYPES.DONOR);
    donation = await createDonation(donor);
  });

  it('after pickup: uploads, saves only { url } in responses', async () => {
    await pickUp(ngo, donor, donation);
    const res = await uploadPhoto(ngo, donation.id, PNG);

    assert.equal(res.status, 200);
    const photo = res.body.data.donation.distributionPhoto;
    assert.match(photo.url, /^https:\/\/fake\.storage\.test\//);
    assert.deepEqual(Object.keys(photo), ['url']);
    assert.match(storage.uploads[0].folder, /donations\/.+\/distribution$/);
  });

  it('the donor sees the distribution photo as { url } only (no publicId)', async () => {
    await pickUp(ngo, donor, donation);
    await uploadPhoto(ngo, donation.id, PNG);
    const res = await request(app).get(`/api/donor/donations/${donation.id}`).set(authHeaders(donor));
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body.data.donation.distributionPhoto), ['url']);
  });

  it('replacing the photo deletes the old file', async () => {
    await pickUp(ngo, donor, donation);
    await uploadPhoto(ngo, donation.id, PNG);
    const first = (await Donation.findById(donation._id).lean()).distributionPhoto.publicId;
    await uploadPhoto(ngo, donation.id, JPEG, 'b.jpg');
    assert.deepEqual(storage.deleted, [first]);
  });

  it('also allowed after marking distributed', async () => {
    await pickUp(ngo, donor, donation);
    await distribute(ngo, donation.id, { beneficiariesCount: 5 });
    assert.equal((await uploadPhoto(ngo, donation.id, PNG)).status, 200);
  });

  it('before pickup -> 409 and nothing is uploaded', async () => {
    await post(ngo, `${donation.id}/claim`);
    assert.equal((await uploadPhoto(ngo, donation.id, PNG)).status, 409);
    assert.equal(storage.uploadCalls, 0);
  });

  it("another NGO -> 404 and nothing is uploaded", async () => {
    const other = await createUser(USER_TYPES.NGO);
    await pickUp(ngo, donor, donation);
    assert.equal((await uploadPhoto(other, donation.id, PNG)).status, 404);
    assert.equal(storage.uploadCalls, 0);
  });

  it('rejects non-images by their real bytes (gif, svg, pdf renamed .jpg) and a missing file', async () => {
    await pickUp(ngo, donor, donation);
    for (const [buf, name] of [[GIF, 'a.gif'], [SVG, 'evil.jpg'], [PDF, 'doc.jpg']]) {
      assert.equal((await uploadPhoto(ngo, donation.id, buf, name)).status, 400, name);
    }
    const noFile = await post(ngo, `${donation.id}/distribution-photo`).field('note', 'hi');
    assert.equal(noFile.status, 400);
    assert.equal(storage.uploadCalls, 0);
  });
});

describe('Photos never expose the storage publicId to NGOs', () => {
  before(startDb);
  after(stopDb);
  beforeEach(clearDb);

  it('nearby list, detail and my-claims return photos as { _id, url } only', async () => {
    const ngo = await createUser(USER_TYPES.NGO);
    const donor = await createUser(USER_TYPES.DONOR);
    const photos = [{ url: 'https://img.test/a.jpg', publicId: 'secret/a' }];
    const a = await createDonation(donor, { photos });
    const b = await createDonation(donor, { photos });
    await post(ngo, `${b.id}/claim`);

    const near = await request(app).get('/api/ngo/donations/nearby').set(authHeaders(ngo));
    const detail = await request(app).get(`/api/ngo/donations/${a.id}`).set(authHeaders(ngo));
    const claims = await request(app).get('/api/ngo/claims').set(authHeaders(ngo));

    for (const res of [near, detail, claims]) {
      assert.equal(res.status, 200);
      assert.ok(!JSON.stringify(res.body).includes('secret/a'), `publicId leaked in ${res.req.path}`);
    }
    assert.deepEqual(Object.keys(near.body.data.items[0].coverPhoto).sort(), ['_id', 'url']);
    assert.deepEqual(Object.keys(detail.body.data.donation.photos[0]).sort(), ['_id', 'url']);
  });
});


describe('Impact is counted once when distributing', () => {
  before(startDb);
  after(stopDb);
  beforeEach(clearDb);

  it('NGO and donor impact go up by exactly one donation (transaction + safety net)', async () => {
    const ngo = await createUser(USER_TYPES.NGO);
    const donor = await createUser(USER_TYPES.DONOR);
    const donation = await createDonation(donor); // factory: 25 servings, 5 kg
    await pickUp(ngo, donor, donation);
    assert.equal((await distribute(ngo, donation.id, { beneficiariesCount: 20 })).status, 200);

    const saved = await Donation.findById(donation._id).lean();
    assert.ok(saved.impactRecordedAt, 'impact marked inside the distribute transaction');

    for (const user of [ngo, donor]) {
      const res = await request(app).get('/api/impact/me').set(authHeaders(user));
      assert.equal(res.status, 200);
      assert.equal(res.body.data.allTime.donationsCount, 1, `counted once for ${user.userType}`);
      assert.equal(res.body.data.allTime.mealsSaved, 25);
      assert.equal(res.body.data.allTime.kgSaved, 5);
    }
  });
});
