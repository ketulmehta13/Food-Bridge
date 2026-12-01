import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Donation } from '../../src/models/Donation.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { generatePickupOtp } from '../../src/services/pickupOtp.service.js';
import { CLAIM_ACTIONS, REPORT_STATUS as RS } from '../../src/constants/index.js';
import { createCast, userReport, donationReport, DESCRIPTION } from './fixtures.js';

const url = (id) => `/api/admin/reports/${id}`;
const FORBIDDEN_KEYS = ['password', 'refreshTokenHash', 'pickupOtpHash', 'otpAttempts', 'publicId', 'emailVerificationTokenHash', '__v'];

/** Every key anywhere in a JSON value. */
const keysIn = (v, out = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => keysIn(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysIn(x, out); }
  return out;
};

describe('GET /api/admin/reports/:id', () => {
  let c;
  let report;
  const get = (user, id = report._id, query = '') => {
    let req = request(app).get(`${url(id)}${query}`);
    if (user) req = req.set(authHeaders(user));
    return req;
  };

  before(async () => {
    await startDb();
    c = await createCast();
    await Donation.updateOne(
      { _id: c.donation._id },
      { $push: { photos: { url: 'https://fake.storage.test/food.jpg', publicId: 'storage/secret-photo' } } }
    );
    await generatePickupOtp(c.donor._id, c.donation._id); // an OTP hash exists on the donation
    await ClaimHistory.create({ donation: c.donation._id, ngo: c.ngo._id, actor: c.ngo._id, action: CLAIM_ACTIONS.CLAIMED });
    report = await userReport(c, { evidence: { url: 'https://fake.storage.test/proof.jpg', publicId: 'storage/secret-evidence' } });
    // Other reports about the same target (the NGO), by other reporters.
    await userReport(c, { reporter: c.otherDonor._id, reason: 'MISBEHAVIOUR', status: RS.RESOLVED });
    await userReport(c, { reporter: c.otherDonor._id, reason: 'OTHER' });
    // A report about someone else must not count.
    await donationReport(c);
    await User.updateOne({ _id: c.ngo._id }, { strikes: 2 });
  });
  after(stopDb);

  it('returns the full context for a decision', async () => {
    const res = await get(c.admin);
    assert.equal(res.status, 200, res.text);
    const d = res.body.data;
    assert.equal(d.description, DESCRIPTION);
    assert.equal(d.evidenceUrl, 'https://fake.storage.test/proof.jpg');
    assert.deepEqual(d.reporter, { _id: String(c.donor._id), name: c.donor.name, email: c.donor.email, phone: '9400000001', userType: 'DONOR' });
    assert.equal(d.targetUser.email, c.ngo.email);
    assert.equal(d.targetUser.phone, '9400000002');
    assert.equal(d.targetUser.displayName, c.ngo.ngoProfile.orgName);
    assert.equal(d.targetUser.isActive, true);
    assert.equal(d.targetUser.strikes, 2);
    assert.equal(d.targetUser.verificationStatus, 'VERIFIED');
    assert.equal(d.donation.summary, 'Veg pulao, Raita');
    assert.equal(d.donation.status, 'CLAIMED');
    assert.deepEqual(d.donation.photos.map((p) => p.url), ['https://fake.storage.test/food.jpg']);
    assert.equal(d.donation.claimedBy.name, c.ngo.ngoProfile.orgName);
    assert.equal(d.donation.claimHistory[0].action, CLAIM_ACTIONS.CLAIMED);
    assert.equal(d.donation.claimHistory[0].ngo.name, c.ngo.ngoProfile.orgName);
    assert.ok(d.donation.times.bestBefore);
    assert.equal(d.otherReports.count, 2);
    assert.equal(d.otherReports.latest.length, 2);
    assert.equal(d.resolution, null);
    assert.deepEqual(d.audit, []);
  });

  it('deep scan: no password / token / OTP / storage-id fields or values anywhere', async () => {
    const res = await get(c.admin);
    const keys = keysIn(res.body);
    for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `has key ${k}`);
    const users = await User.find().select('+password +refreshTokenHash').lean();
    const donation = await Donation.findById(c.donation._id).select('+pickupOtpHash').lean();
    for (const secret of [...users.map((u) => u.password), donation.pickupOtpHash, 'storage/secret-evidence', 'storage/secret-photo'].filter(Boolean)) {
      assert.ok(!res.text.includes(secret), 'leaked a secret value');
    }
  });

  it('after a decision: resolution (with the admin name) and the audit trail appear', async () => {
    const other = await userReport(c, { reporter: c.admin2._id, targetUser: c.donor._id, targetId: c.donor._id });
    await request(app)
      .patch(`${url(other._id)}/resolve`)
      .set(authHeaders(c.admin))
      .send({ note: 'Talked to the donor about it.', action: 'WARN_USER' });
    const d = (await get(c.admin, other._id)).body.data;
    assert.equal(d.status, RS.RESOLVED);
    assert.equal(d.resolution.note, 'Talked to the donor about it.');
    assert.equal(d.resolution.action, 'WARN_USER');
    assert.equal(d.resolution.by.name, c.admin.name);
    assert.equal(d.audit.length, 1);
    assert.equal(d.audit[0].action, 'REPORT_RESOLVED');
    assert.equal(d.audit[0].actor.name, c.admin.name);
  });

  it('malformed id -> 400, unknown id -> 404, any query -> 400', async () => {
    assert.equal((await get(c.admin, 'abc')).status, 400);
    assert.equal((await get(c.admin, '64b7f0c2a1b2c3d4e5f60718')).status, 404);
    assert.equal((await get(c.admin, report._id, '?populate=password')).status, 400);
  });

  it('access: no token 401, donor (even the reporter) 403, NGO 403, suspended admin 403', async () => {
    assert.equal((await get(null)).status, 401);
    assert.equal((await get(c.donor)).status, 403);
    assert.equal((await get(c.ngo)).status, 403);
    assert.equal((await get(c.suspendedAdmin)).status, 403);
  });
});
