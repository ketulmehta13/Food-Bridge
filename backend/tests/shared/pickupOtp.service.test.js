import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { Donation } from '../../src/models/Donation.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { Notification } from '../../src/models/Notification.js';
import { ApiError } from '../../src/utils/ApiError.js';
import { hashOtp } from '../../src/utils/otp.js';
import {
  generatePickupOtp,
  verifyPickupOtp,
  getOtpStatus,
  pickupOtpSchema,
  OTP_REGENERATE_COOLDOWN_SECONDS,
} from '../../src/services/pickupOtp.service.js';
import { USER_TYPES, DONATION_STATUS as S, CLAIM_ACTIONS } from '../../src/constants/index.js';

const isStatus = (code) => (err) => err instanceof ApiError && err.statusCode === code;
const wrongOf = (otp) => (otp === '000000' ? '000001' : '000000');

describe('pickupOtp.service', () => {
  let donor, ngo, otherNgo, donation;

  const stored = () => Donation.findById(donation._id).select('+pickupOtpHash').lean();
  const verify = (otp, ngoId = ngo._id) => verifyPickupOtp({ donationId: donation._id, ngoId, otp });
  const regenerate = async () => {
    await Donation.updateOne({ _id: donation._id }, { otpGeneratedAt: new Date(Date.now() - 60 * 1000) });
    return (await generatePickupOtp(donor._id, donation._id)).otp;
  };

  before(async () => {
    await startDb();
    [donor, ngo, otherNgo] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO),
      createUser(USER_TYPES.NGO),
    ]);
  });
  after(stopDb);
  beforeEach(async () => {
    await Donation.deleteMany({});
    await ClaimHistory.deleteMany({});
    donation = await createDonation(donor, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() });
  });

  // ---- correct OTP ----

  it('correct OTP -> PICKED_UP, pickedUpAt set, OTP cleared, history PICKED_UP', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    const result = await verify(otp);
    assert.equal(result.status, S.PICKED_UP);
    assert.ok(result.pickedUpAt instanceof Date);
    assert.equal(result.pickupOtpHash, undefined);
    assert.equal(result.otpAttempts, undefined);

    const doc = await stored();
    assert.equal(doc.status, S.PICKED_UP);
    assert.ok(!('pickupOtpHash' in doc));
    assert.ok(!('otpGeneratedAt' in doc));
    const entry = await ClaimHistory.findOne({ donation: donation._id }).lean();
    assert.equal(entry.action, CLAIM_ACTIONS.PICKED_UP);
    assert.equal(String(entry.ngo), String(ngo._id));
    assert.equal(String(entry.actor), String(ngo._id));
  });

  it('a confirmed pickup notifies the donor; a wrong OTP does not', async () => {
    await Notification.deleteMany({});
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    await assert.rejects(verify(wrongOf(otp)));
    assert.equal(await Notification.countDocuments(), 0);
    await verify(otp);
    const n = await Notification.findOne({ type: 'DONATION_PICKED_UP' }).lean();
    assert.equal(String(n.user), String(donor._id));
  });

  // ---- wrong OTP / lock ----

  it('wrong OTP -> 400 with attemptsLeft 4,3,2,1,0, then locked even for the right OTP', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    for (const expected of [4, 3, 2, 1, 0]) {
      await assert.rejects(verify(wrongOf(otp)), (err) =>
        isStatus(400)(err) && err.errors[0].attemptsLeft === expected && err.errors[0].field === 'otp'
      );
    }
    assert.equal((await stored()).otpAttempts, 5);
    await assert.rejects(verify(otp), (err) => isStatus(423)(err) && /Too many wrong attempts/.test(err.message));
    assert.equal((await stored()).otpAttempts, 5, 'locked attempts are not counted further');
    assert.equal((await stored()).status, S.CLAIMED);
  });

  it('regenerating unlocks', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    for (let i = 0; i < 5; i += 1) await assert.rejects(verify(wrongOf(otp)));
    const fresh = await regenerate();
    assert.equal((await stored()).otpAttempts, 0);
    assert.equal((await verify(fresh)).status, S.PICKED_UP);
  });

  // ---- who / state ----

  it('a different NGO -> 404 and otpAttempts unchanged', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    await assert.rejects(verify(otp, otherNgo._id), isStatus(404));
    await assert.rejects(verify(wrongOf(otp), otherNgo._id), isStatus(404));
    assert.equal((await stored()).otpAttempts, 0);
    assert.equal((await stored()).status, S.CLAIMED);
  });

  it('missing donation or malformed ids -> 404', async () => {
    await assert.rejects(verifyPickupOtp({ donationId: new mongoose.Types.ObjectId(), ngoId: ngo._id, otp: '123456' }), isStatus(404));
    await assert.rejects(verifyPickupOtp({ donationId: 'x', ngoId: ngo._id, otp: '123456' }), isStatus(404));
  });

  it('no OTP generated yet -> 409', async () => {
    await assert.rejects(verify('123456'), (err) => isStatus(409)(err) && /generate the pickup OTP/.test(err.message));
    assert.equal((await stored()).otpAttempts, 0);
  });

  it('not CLAIMED (already picked up) -> 409', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    await verify(otp);
    await assert.rejects(verify(otp), (err) => isStatus(409)(err) && /PICKED_UP/.test(err.message));
  });

  // ---- races ----

  it('RACE: 10 parallel wrong guesses -> otpAttempts never exceeds 5', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => verify(wrongOf(otp))));
    const codes = results.map((r) => r.reason?.statusCode).sort();
    assert.equal(codes.filter((c) => c === 400).length, 5);
    assert.equal(codes.filter((c) => c === 423).length, 5);
    assert.equal((await stored()).otpAttempts, 5);
  });

  it('RACE: correct OTP sent twice in parallel -> exactly one success, one 409', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    const results = await Promise.allSettled([verify(otp), verify(otp)]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    assert.equal(ok.length, 1);
    assert.equal(failed.length, 1);
    assert.equal(failed[0].reason.statusCode, 409);
    assert.equal(await ClaimHistory.countDocuments({ action: CLAIM_ACTIONS.PICKED_UP }), 1);
  });

  it('OTP regenerated between step A and step C -> old OTP fails (409), still CLAIMED', async () => {
    const { otp } = await generatePickupOtp(donor._id, donation._id);
    const original = Donation.findOneAndUpdate;
    let calls = 0;
    Donation.findOneAndUpdate = async function (...args) {
      calls += 1;
      if (calls === 2) {
        // Step C is about to run: the donor regenerates in between.
        await Donation.collection.updateOne({ _id: donation._id }, { $set: { pickupOtpHash: hashOtp('424242') } });
      }
      return original.apply(this, args);
    };
    try {
      await assert.rejects(verify(otp), (err) => isStatus(409)(err) && /OTP regenerated/.test(err.message));
    } finally {
      Donation.findOneAndUpdate = original;
    }
    const doc = await stored();
    assert.equal(doc.status, S.CLAIMED);
    assert.equal(doc.pickupOtpHash, hashOtp('424242'));
    assert.equal(await ClaimHistory.countDocuments(), 0);
  });

  // ---- generate (service level) ----

  it('generate: cooldown 429; after cooldown a different hash and attempts reset', async () => {
    const first = await generatePickupOtp(donor._id, donation._id);
    await assert.rejects(generatePickupOtp(donor._id, donation._id), isStatus(429));
    await Donation.updateOne({ _id: donation._id }, { otpAttempts: 3 });
    const second = await regenerate();
    const doc = await stored();
    assert.equal(doc.pickupOtpHash, hashOtp(second));
    assert.equal(doc.otpAttempts, 0);
    assert.equal(OTP_REGENERATE_COOLDOWN_SECONDS, 30);
    assert.match(first.otp, /^\d{6}$/);
  });

  it('generate: two parallel requests -> exactly one OTP issued', async () => {
    const results = await Promise.allSettled([
      generatePickupOtp(donor._id, donation._id),
      generatePickupOtp(donor._id, donation._id),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    assert.equal(ok.length, 1);
    assert.equal(results.find((r) => r.status === 'rejected').reason.statusCode, 429);
    assert.equal((await stored()).pickupOtpHash, hashOtp(ok[0].value.otp));
  });
});

describe('pickupOtpSchema and getOtpStatus', () => {
  it('pickupOtpSchema accepts exactly 6 digits as a string', () => {
    for (const ok of ['000000', '123456', '999999']) assert.ok(pickupOtpSchema.safeParse(ok).success, ok);
    for (const bad of [123456, '12345', '1234567', '12 456', 'abcdef', '', ' 123456', { $ne: '' }, null]) {
      assert.equal(pickupOtpSchema.safeParse(bad).success, false, JSON.stringify(bad));
    }
  });

  it('getOtpStatus', () => {
    assert.deepEqual(getOtpStatus({}), { generated: false, generatedAt: null, attemptsUsed: 0, attemptsLeft: 5, locked: false });
    const at = new Date();
    assert.deepEqual(getOtpStatus({ otpGeneratedAt: at, otpAttempts: 2 }), { generated: true, generatedAt: at, attemptsUsed: 2, attemptsLeft: 3, locked: false });
    assert.deepEqual(getOtpStatus({ otpGeneratedAt: at, otpAttempts: 5 }), { generated: true, generatedAt: at, attemptsUsed: 5, attemptsLeft: 0, locked: true });
  });
});
