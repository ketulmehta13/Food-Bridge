// Email verification (task 15): signup link, verify once, expiry, resend, SMTP fallback.
import './helpers/env.js';
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from './helpers/db.js';
import { createUser, donationBody } from './helpers/factories.js';
import { authHeaders } from './helpers/auth.js';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { setVerificationMailerForTests } from '../src/services/emailVerification.service.js';
import { USER_TYPES, VERIFICATION_STATUS as V } from '../src/constants/index.js';

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const post = (path, body) => request(app).post(`/api/auth${path}`).set(H).send(body);

const donorBody = (overrides = {}) => ({
  name: 'Ravi',
  email: 'ravi@cafe.com',
  password: 'secret123',
  userType: 'DONOR',
  donorProfile: { donorCategory: 'RESTAURANT', businessName: 'Ravi Cafe' },
  ...overrides,
});
const ngoBody = () => ({
  name: 'Asha',
  email: 'asha@ngo.org',
  password: 'secret123',
  phone: '9876543210',
  userType: 'NGO',
  location: { lat: 23.0225, lng: 72.5714 },
  ngoProfile: { orgName: 'Asha Foundation', registrationNumber: 'REG-1' },
});

describe('Email verification (task 15)', () => {
  let sent;

  before(startDb);
  after(async () => {
    setVerificationMailerForTests(null);
    await stopDb();
  });
  beforeEach(async () => {
    await clearDb();
    sent = [];
    setVerificationMailerForTests({ enabled: true, send: (m) => sent.push(m) });
  });
  afterEach(() => setVerificationMailerForTests(null));

  const tokenFrom = (message) => message.text.match(/verify-email\?token=([a-f0-9]{64})/)[1];

  describe('with email set up (verification required)', () => {
    it('signup: donor stays PENDING, gets one email with a link; only the hash is stored; cannot post yet', async () => {
      const res = await post('/register', donorBody());
      assert.equal(res.status, 201);
      assert.equal(res.body.data.emailVerificationRequired, true);
      assert.equal(res.body.data.user.verificationStatus, V.PENDING);
      assert.ok(!JSON.stringify(res.body).includes('emailVerifyTokenHash'));

      assert.equal(sent.length, 1);
      assert.equal(sent[0].to, 'ravi@cafe.com');
      const token = tokenFrom(sent[0]);
      const saved = await User.findOne({ email: 'ravi@cafe.com' }).select('+emailVerifyTokenHash +emailVerifyExpiresAt').lean();
      assert.notEqual(saved.emailVerifyTokenHash, token); // stored hashed
      assert.ok(saved.emailVerifyExpiresAt > new Date(Date.now() + 23 * 60 * 60 * 1000));

      const cookie = res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
      const blocked = await request(app).post('/api/donor/donations').set(H).set('Cookie', cookie).send(donationBody());
      assert.equal(blocked.status, 403);
    });

    it('clicking the link: donor VERIFIED + emailVerifiedAt, can post; the link works only once', async () => {
      await post('/register', donorBody());
      const token = tokenFrom(sent[0]);

      const ok = await post('/verify-email', { token });
      assert.equal(ok.status, 200);
      assert.deepEqual(ok.body.data, { userType: USER_TYPES.DONOR, verificationStatus: V.VERIFIED });

      const saved = await User.findOne({ email: 'ravi@cafe.com' }).select('+emailVerifyTokenHash').lean();
      assert.ok(saved.emailVerifiedAt && saved.verifiedAt);
      assert.equal(saved.emailVerifyTokenHash, undefined);

      const donor = await User.findById(saved._id);
      assert.equal((await request(app).post('/api/donor/donations').set(authHeaders(donor)).send(donationBody())).status, 201);

      assert.equal((await post('/verify-email', { token })).status, 400); // second click
    });

    it('NGO: email confirmed, but still PENDING until an admin approves', async () => {
      const res = await post('/register', ngoBody());
      assert.equal(res.body.data.user.verificationStatus, V.PENDING);
      const ok = await post('/verify-email', { token: tokenFrom(sent[0]) });
      assert.equal(ok.body.data.verificationStatus, V.PENDING);
      const saved = await User.findOne({ email: 'asha@ngo.org' }).lean();
      assert.ok(saved.emailVerifiedAt);
      assert.equal(saved.verificationStatus, V.PENDING);
    });

    it('expired, unknown or malformed links -> 400; nothing changes', async () => {
      await post('/register', donorBody());
      const token = tokenFrom(sent[0]);
      await User.updateOne({ email: 'ravi@cafe.com' }, { emailVerifyExpiresAt: new Date(Date.now() - 1000) });
      assert.equal((await post('/verify-email', { token })).status, 400);
      assert.equal((await post('/verify-email', { token: 'a'.repeat(64) })).status, 400);
      assert.equal((await post('/verify-email', { token: 'not-a-token' })).status, 400);
      assert.equal((await post('/verify-email', { token: { $ne: null } })).status, 400);
      assert.equal((await post('/verify-email', { token, extra: 1 })).status, 400);
      const saved = await User.findOne({ email: 'ravi@cafe.com' }).lean();
      assert.equal(saved.verificationStatus, V.PENDING);
      assert.equal(saved.emailVerifiedAt, undefined);
    });

    it('resend: new link replaces the old one; same answer for unknown / verified emails; 60 s cooldown', async () => {
      await post('/register', donorBody());
      const oldToken = tokenFrom(sent[0]);
      await User.updateOne({ email: 'ravi@cafe.com' }, { emailVerifySentAt: new Date(Date.now() - 2 * 60 * 1000) });

      const res = await post('/resend-verification', { email: 'ravi@cafe.com' });
      assert.equal(res.status, 200);
      assert.equal(sent.length, 2);
      const newToken = tokenFrom(sent[1]);
      assert.notEqual(newToken, oldToken);
      assert.equal((await post('/verify-email', { token: oldToken })).status, 400); // old link dead

      // Cooldown: an immediate second resend sends nothing (same answer).
      const again = await post('/resend-verification', { email: 'ravi@cafe.com' });
      assert.equal(again.status, 200);
      assert.equal(sent.length, 2);

      // Unknown email: identical answer, nothing sent.
      const unknown = await post('/resend-verification', { email: 'nobody@nowhere.dev' });
      assert.equal(unknown.status, 200);
      assert.equal(unknown.body.message, res.body.message);
      assert.equal(sent.length, 2);

      // Already verified: nothing sent.
      assert.equal((await post('/verify-email', { token: newToken })).status, 200);
      await User.updateOne({ email: 'ravi@cafe.com' }, { emailVerifySentAt: new Date(0) });
      await post('/resend-verification', { email: 'ravi@cafe.com' });
      assert.equal(sent.length, 2);

      assert.equal((await post('/resend-verification', { email: 'not-an-email' })).status, 400);
    });

    it('suspended accounts get no new link', async () => {
      await createUser(USER_TYPES.DONOR, { email: 'off@x.dev', isActive: false, verificationStatus: V.PENDING });
      await post('/resend-verification', { email: 'off@x.dev' });
      assert.equal(sent.length, 0);
    });

    it('CSRF header required on both endpoints', async () => {
      assert.equal((await request(app).post('/api/auth/verify-email').send({ token: 'a'.repeat(64) })).status, 403);
      assert.equal((await request(app).post('/api/auth/resend-verification').send({ email: 'a@b.dev' })).status, 403);
    });
  });

  describe('without email (fallback)', () => {
    it('donors are VERIFIED at signup as before, and the response says no verification is needed', async () => {
      setVerificationMailerForTests({ enabled: false, send: (m) => sent.push(m) });
      const res = await post('/register', donorBody());
      assert.equal(res.status, 201);
      assert.equal(res.body.data.emailVerificationRequired, false);
      assert.equal(res.body.data.user.verificationStatus, V.VERIFIED);
    });
  });
});
