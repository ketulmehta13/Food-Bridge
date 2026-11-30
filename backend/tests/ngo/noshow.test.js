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
import { runDetectNoShows } from '../../src/services/ngoNoShow.service.js';
import { generatePickupOtp } from '../../src/services/pickupOtp.service.js';
import { listJobs } from '../../src/jobs/index.js';
import {
  USER_TYPES,
  DONATION_STATUS,
  CLAIM_ACTIONS,
  NOTIFICATION_TYPES,
  NGO_LIMITS,
} from '../../src/constants/index.js';

const MIN = 60 * 1000;
const claim = (ngo, id) => request(app).post(`/api/ngo/donations/${id}/claim`).set(authHeaders(ngo));

describe('No-show job', () => {
  let ngo;
  let donor;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    ngo = await createUser(USER_TYPES.NGO);
    donor = await createUser(USER_TYPES.DONOR);
  });

  it('is registered with the scheduler (every 5 minutes)', () => {
    assert.ok(listJobs().some((j) => j.name === 'detectNoShows' && j.schedule === '*/5 * * * *'));
  });

  it('releases a claim whose pickup window ended (after the grace time) and tells both sides', async () => {
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    await generatePickupOtp(donor.id, d.id);
    // Pretend we are well after the pickup window + grace.
    const now = new Date(d.pickupWindow.end.getTime() + (NGO_LIMITS.NO_SHOW_GRACE_MINUTES + 1) * MIN);

    const result = await runDetectNoShows({ now });
    assert.equal(result.released, 1);

    const saved = await Donation.findById(d._id).select('+pickupOtpHash').lean();
    assert.equal(saved.status, DONATION_STATUS.AVAILABLE);
    assert.equal(saved.claimedBy, undefined);
    assert.equal(saved.pickupOtpHash, undefined);
    assert.equal(saved.otpGeneratedAt, undefined);

    const last = await ClaimHistory.findOne({ donation: d._id, action: CLAIM_ACTIONS.NO_SHOW }).lean();
    assert.equal(last.ngo.toString(), ngo.id);
    assert.equal(last.actor, undefined); // done by the system

    const types = (user) => Notification.find({ user, type: NOTIFICATION_TYPES.DONATION_RELEASED }).lean();
    assert.match((await types(donor._id))[0].title, /did not pick up/);
    assert.match((await types(ngo._id))[0].title, /claim was released/);
  });

  it('does nothing within the grace time', async () => {
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    const now = new Date(d.pickupWindow.end.getTime() + (NGO_LIMITS.NO_SHOW_GRACE_MINUTES - 5) * MIN);
    const result = await runDetectNoShows({ now });
    assert.equal(result.released, 0);
    assert.equal((await Donation.findById(d._id).lean()).status, DONATION_STATUS.CLAIMED);
  });

  it('never touches picked-up, available or cancelled donations', async () => {
    const late = (overrides) =>
      createDonation(donor, { claimedBy: ngo._id, claimedAt: new Date(), ...overrides });
    await late({ status: DONATION_STATUS.PICKED_UP, pickedUpAt: new Date() });
    await late({ status: DONATION_STATUS.CANCELLED });
    await createDonation(donor);
    const farFuture = new Date(Date.now() + 2 * 24 * 60 * MIN);
    const result = await runDetectNoShows({ now: farFuture });
    assert.equal(result.released, 0);
  });

  it('the ngo can no longer pick it up afterwards (OTP cleared, not its claim)', async () => {
    const d = await createDonation(donor);
    await claim(ngo, d.id);
    const { otp } = await generatePickupOtp(donor.id, d.id);
    await runDetectNoShows({ now: new Date(d.pickupWindow.end.getTime() + 60 * MIN) });

    const res = await request(app)
      .post(`/api/ngo/donations/${d.id}/pickup`)
      .set(authHeaders(ngo))
      .send({ otp });
    assert.equal(res.status, 404);
  });
});

describe('Releasing a claim notifies the donor', () => {
  before(startDb);
  after(stopDb);
  beforeEach(clearDb);

  it('donor gets DONATION_RELEASED with the reason', async () => {
    const ngo = await createUser(USER_TYPES.NGO);
    const donor = await createUser(USER_TYPES.DONOR);
    const d = await createDonation(donor);
    await claim(ngo, d.id);

    const res = await request(app)
      .post(`/api/ngo/donations/${d.id}/release`)
      .set(authHeaders(ngo))
      .send({ reason: 'Our van broke down' });
    assert.equal(res.status, 200);

    const note = await Notification.findOne({ user: donor._id, type: NOTIFICATION_TYPES.DONATION_RELEASED }).lean();
    assert.equal(note.title, 'An NGO released your donation');
    assert.match(note.message, /Our van broke down/);
  });
});
