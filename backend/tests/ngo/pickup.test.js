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
import { Notification } from '../../src/models/Notification.js';
import { generatePickupOtp } from '../../src/services/pickupOtp.service.js';
import {
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS,
  CLAIM_ACTIONS,
  DONATION_LIMITS,
  NOTIFICATION_TYPES,
} from '../../src/constants/index.js';

const claim = (user, id) => request(app).post(`/api/ngo/donations/${id}/claim`).set(authHeaders(user));
const pickup = (user, id, otp) =>
  request(app).post(`/api/ngo/donations/${id}/pickup`).set(authHeaders(user)).send({ otp });
const detail = (user, id) => request(app).get(`/api/ngo/donations/${id}`).set(authHeaders(user));

// A different 6-digit code than the real one.
const wrongOtp = (otp) => String((Number(otp) + 1) % 1000000).padStart(6, '0');

describe('POST /api/ngo/donations/:id/pickup', () => {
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
    assert.equal((await claim(ngo, donation.id)).status, 200);
  });

  it('claiming notifies the donor (in-app notification)', async () => {
    const notes = await Notification.find({ user: donor._id, type: NOTIFICATION_TYPES.DONATION_CLAIMED }).lean();
    assert.equal(notes.length, 1);
    assert.equal(notes[0].data.donationId.toString(), donation.id);
  });

  it('before the donor generates a code: detail says not generated, pickup -> 409', async () => {
    const view = (await detail(ngo, donation.id)).body.data.donation;
    assert.equal(view.pickupOtp.generated, false);

    const res = await pickup(ngo, donation.id, '123456');
    assert.equal(res.status, 409);
    assert.match(res.body.message, /generate the pickup OTP/);
  });

  it('correct code -> PICKED_UP, history + donor notified, OTP cleared', async () => {
    const { otp } = await generatePickupOtp(donor.id, donation.id);
    const view = (await detail(ngo, donation.id)).body.data.donation;
    assert.equal(view.pickupOtp.generated, true);
    assert.equal(view.pickupOtp.attemptsLeft, DONATION_LIMITS.MAX_OTP_ATTEMPTS);

    const res = await pickup(ngo, donation.id, otp);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.donation.status, DONATION_STATUS.PICKED_UP);
    assert.ok(res.body.data.donation.pickedUpAt);

    const saved = await Donation.findById(donation._id).select('+pickupOtpHash').lean();
    assert.equal(saved.status, DONATION_STATUS.PICKED_UP);
    assert.equal(saved.pickupOtpHash, undefined);

    const actions = (await ClaimHistory.find({ donation: donation._id }).sort({ at: 1, _id: 1 }).lean()).map((h) => h.action);
    assert.deepEqual(actions, [CLAIM_ACTIONS.CLAIMED, CLAIM_ACTIONS.PICKED_UP]);
    assert.equal(
      await Notification.countDocuments({ user: donor._id, type: NOTIFICATION_TYPES.DONATION_PICKED_UP }),
      1
    );
  });

  it('wrong code -> 400 with attempts left; after the limit -> 423 even for the right code', async () => {
    const { otp } = await generatePickupOtp(donor.id, donation.id);

    const first = await pickup(ngo, donation.id, wrongOtp(otp));
    assert.equal(first.status, 400);
    assert.equal(first.body.errors[0].attemptsLeft, DONATION_LIMITS.MAX_OTP_ATTEMPTS - 1);

    for (let i = 1; i < DONATION_LIMITS.MAX_OTP_ATTEMPTS; i += 1) await pickup(ngo, donation.id, wrongOtp(otp));
    const locked = await pickup(ngo, donation.id, otp);
    assert.equal(locked.status, 423);
    assert.equal((await Donation.findById(donation._id).lean()).status, DONATION_STATUS.CLAIMED);

    const view = (await detail(ngo, donation.id)).body.data.donation;
    assert.equal(view.pickupOtp.locked, true);
  });

  it('badly formatted code -> 400 and NO attempt is used', async () => {
    await generatePickupOtp(donor.id, donation.id);
    for (const otp of ['12345', '1234567', 'abcdef', '']) {
      assert.equal((await pickup(ngo, donation.id, otp)).status, 400, `for "${otp}"`);
    }
    assert.equal((await Donation.findById(donation._id).lean()).otpAttempts, 0);
  });

  it('a regenerated code replaces the old one', async () => {
    const { otp: oldOtp } = await generatePickupOtp(donor.id, donation.id);
    // Skip the 30 s regenerate cooldown for the test.
    await Donation.updateOne({ _id: donation._id }, { otpGeneratedAt: new Date(Date.now() - 60 * 1000) });
    const { otp: newOtp } = await generatePickupOtp(donor.id, donation.id);

    if (oldOtp !== newOtp) assert.equal((await pickup(ngo, donation.id, oldOtp)).status, 400);
    assert.equal((await pickup(ngo, donation.id, newOtp)).status, 200);
  });

  it("another NGO can't confirm (404) and its tries don't use attempts", async () => {
    const other = await createUser(USER_TYPES.NGO);
    const { otp } = await generatePickupOtp(donor.id, donation.id);
    assert.equal((await pickup(other, donation.id, otp)).status, 404);
    assert.equal((await Donation.findById(donation._id).lean()).otpAttempts, 0);
  });

  it('the claimer can still confirm pickup if its verification was withdrawn meanwhile', async () => {
    const { otp } = await generatePickupOtp(donor.id, donation.id);
    await ngo.updateOne({ verificationStatus: VERIFICATION_STATUS.PENDING });
    assert.equal((await pickup(ngo, donation.id, otp)).status, 200);
  });

  it('after pickup: cannot pick up again (409) or release (409)', async () => {
    const { otp } = await generatePickupOtp(donor.id, donation.id);
    await pickup(ngo, donation.id, otp);
    assert.equal((await pickup(ngo, donation.id, otp)).status, 409);
    const release = await request(app)
      .post(`/api/ngo/donations/${donation.id}/release`)
      .set(authHeaders(ngo))
      .send({});
    assert.equal(release.status, 409);
  });

  it('unknown fields in the body -> 400', async () => {
    const res = await request(app)
      .post(`/api/ngo/donations/${donation.id}/pickup`)
      .set(authHeaders(ngo))
      .send({ otp: '123456', status: 'PICKED_UP' });
    assert.equal(res.status, 400);
  });
});
