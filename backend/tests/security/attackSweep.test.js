import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation, donationBody } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { useFakeStorage, restoreStorage } from '../helpers/fakeStorage.js';
import { JPEG } from '../helpers/images.js';
import { collectRoutes, isWrite, isPublic } from './routeInventory.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { Notification } from '../../src/models/Notification.js';
import { User } from '../../src/models/User.js';
import { generatePickupOtp } from '../../src/services/pickupOtp.service.js';
import {
  createDonationLimiter,
  photoUploadLimiter,
  otpLimiter,
  writeLimiter,
  DONOR_RATE_LIMITS,
} from '../../src/middlewares/donorLimits.middleware.js';
import { resetPublicImpactLimiter, PUBLIC_IMPACT_LIMIT } from '../../src/middlewares/impactLimits.middleware.js';
import { adminWriteLimiter, ADMIN_RATE_LIMITS } from '../../src/middlewares/admin.middleware.js';
import { reportLimiter, REPORT_RATE_LIMIT } from '../../src/middlewares/reportLimits.middleware.js';
import { Report } from '../../src/models/Report.js';
import { ClaimRequest } from '../../src/models/ClaimRequest.js';
import {
  ROLES,
  USER_TYPES,
  VERIFICATION_STATUS,
  DONATION_STATUS as S,
  NOTIFICATION_TYPES as T,
} from '../../src/constants/index.js';

// Attack sweep over EVERY route in the inventory. A route without a fixture fails the suite,
// so new routes are covered automatically.

const ROUTES = collectRoutes();
const FORBIDDEN_FIELDS = [
  'status', 'donor', 'claimedBy', 'claimedAt', 'pickupOtpHash', 'otpAttempts', 'otpGeneratedAt',
  'impactRecordedAt', 'photos', '_id', 'createdAt', 'role', 'userType', 'verificationStatus', 'isActive',
];
const FORBIDDEN_RESPONSE_KEYS = ['password', 'refreshTokenHash', 'pickupOtpHash', 'otpAttempts', 'publicId'];

const ctx = {};
const responses = []; // every response of the sweep, for the leak scan

/**
 * Valid baseline request per route. `as` = which ctx.users account sends it (default donorA);
 * /api/admin routes use as: 'admin'.
 */
const FIXTURES = {
  'GET /api/donor/summary': () => ({}),
  'POST /api/donor/donations': () => ({ body: donationBody() }),
  'GET /api/donor/donations': () => ({}),
  'GET /api/donor/donations/:id': () => ({ id: ctx.dAvail }),
  'PATCH /api/donor/donations/:id': () => ({ id: ctx.dAvail, body: { totalServings: 12 } }),
  'PATCH /api/donor/donations/:id/cancel': () => ({ id: ctx.dAvail, body: {} }),
  'POST /api/donor/donations/:id/photos': () => ({ id: ctx.dAvail, files: [JPEG] }),
  'DELETE /api/donor/donations/:id/photos/:photoId': () => ({ id: ctx.dAvail, photoId: ctx.photoId }),
  'POST /api/donor/donations/:id/otp': () => ({ id: ctx.dClaimed, body: {} }),
  // ---- Part requests (Jay) ----
  'GET /api/donor/donations/:id/requests': () => ({ id: ctx.dAvail }),
  'PATCH /api/donor/requests/:id/approve': () => ({ id: ctx.reqA, body: {} }),
  'PATCH /api/donor/requests/:id/reject': () => ({ id: ctx.reqA, body: { reason: 'Not today' } }),
  'GET /api/notifications/': () => ({}),
  'GET /api/notifications/unread-count': () => ({}),
  'PATCH /api/notifications/read-all': () => ({ body: {} }),
  'PATCH /api/notifications/:id/read': () => ({ id: ctx.notifA, body: {} }),
  'GET /api/impact/global': () => ({}),
  'GET /api/impact/leaderboard': () => ({ query: 'type=DONOR' }),
  'GET /api/impact/me': () => ({}),
  // ---- Admin (Ketul) ----
  'GET /api/admin/verifications': () => ({ as: 'admin' }),
  'PATCH /api/admin/users/:id/verify': () => ({
    as: 'admin',
    id: String(ctx.users.stranger._id),
    body: { decision: 'REJECT', remarks: 'Attack sweep baseline' },
  }),
  'GET /api/admin/users': () => ({ as: 'admin', query: 'type=DONOR&status=ACTIVE&q=test' }),
  'PATCH /api/admin/users/:id/suspend': () => ({
    as: 'admin',
    id: String(ctx.users.donorB._id),
    body: { reason: 'Attack sweep baseline' },
  }),
  'PATCH /api/admin/users/:id/restore': () => ({ as: 'admin', id: String(ctx.users.inactive._id), body: {} }),
  // ---- Admin overview, donations monitor, analytics (Jay) ----
  'GET /api/admin/overview': () => ({ as: 'admin' }),
  'GET /api/admin/donations': () => ({ as: 'admin', query: 'status=AVAILABLE&q=rice&sort=newest' }),
  'GET /api/admin/donations/:id': () => ({ as: 'admin', id: ctx.dAvail }),
  'PATCH /api/admin/donations/:id/cancel': () => ({ as: 'admin', id: ctx.dAvail, body: { reason: 'Attack sweep baseline reason' } }),
  'GET /api/admin/analytics': () => ({ as: 'admin', query: 'range=30d' }),
  // ---- Admin reports queue (Jay) ----
  'GET /api/admin/reports': () => ({ as: 'admin', query: 'status=OPEN&sort=newest' }),
  'GET /api/admin/reports/:id': () => ({ as: 'admin', id: ctx.reportA }),
  'PATCH /api/admin/reports/:id/review': () => ({ as: 'admin', id: ctx.reportA, body: {} }),
  'PATCH /api/admin/reports/:id/resolve': () => ({ as: 'admin', id: ctx.reportA, body: { note: 'Attack sweep baseline', action: 'NONE' } }),
  'PATCH /api/admin/reports/:id/dismiss': () => ({ as: 'admin', id: ctx.reportA, body: { note: 'Attack sweep baseline' } }),
  // ---- Reports (Jay) ----
  'POST /api/reports/': () => ({ body: { ...ctx.reportBody, reason: 'MISBEHAVIOUR' } }),
  'POST /api/reports/:id/evidence': () => ({ id: ctx.reportA, files: [JPEG], field: 'evidence' }),
  'GET /api/reports/mine': () => ({ query: 'page=1&limit=10' }),
};

const key = (r) => `${r.method} ${r.path}`;
const hasId = (r) => r.path.includes(':id');
const isDonor = (r) => r.path.startsWith('/api/donor');
const isAdmin = (r) => r.path.startsWith('/api/admin');
const isJsonWrite = (r) => r.chain.includes('requireJson');
const isUpload = (r) => r.chain.includes('upload');

const resetLimits = async () => {
  for (const u of Object.values(ctx.users)) {
    for (const l of [createDonationLimiter, photoUploadLimiter, otpLimiter, writeLimiter]) await l.resetKey(`user:${u._id}`);
    await adminWriteLimiter.resetKey(`admin-write:${u._id}`);
    await reportLimiter.resetKey(`report:${u._id}`);
  }
  resetPublicImpactLimiter();
};

/**
 * Send one request for a route. opts: user (null = no token), headers, csrf (default true),
 * body (object | string), query (string), contentType, files, fields, id/photoId overrides.
 */
const send = async (route, opts = {}) => {
  const base = FIXTURES[key(route)]();
  const id = 'id' in opts ? opts.id : base.id;
  const photoId = 'photoId' in opts ? opts.photoId : base.photoId;
  let url = route.path.replace(':id', id).replace(':photoId', photoId);
  const query = 'query' in opts ? opts.query : base.query;
  if (query) url += `?${query}`;

  if (!opts.keepLimits) await resetLimits();
  let req = request(app)[route.method.toLowerCase()](url);
  const user = 'user' in opts ? opts.user : ctx.users[base.as ?? 'donorA'];
  if (user) {
    const { Authorization } = authHeaders(user);
    req = req.set('Authorization', Authorization);
  }
  if (opts.csrf !== false) req = req.set('X-Requested-With', 'XMLHttpRequest');
  for (const [h, v] of Object.entries(opts.headers ?? {})) req = req.set(h, v);

  const files = 'files' in opts ? opts.files : base.files;
  if (files && !('body' in opts) && !opts.contentType) {
    for (const [k, v] of Object.entries(opts.fields ?? {})) req = req.field(k, typeof v === 'string' ? v : JSON.stringify(v));
    for (const f of files) req = req.attach(base.field ?? 'photos', f, { filename: 'food.jpg', contentType: 'image/jpeg' });
  } else {
    const body = 'body' in opts ? opts.body : base.body;
    if (opts.contentType) req = req.set('Content-Type', opts.contentType);
    if (body !== undefined) req = req.send(body);
  }
  const res = await req;
  responses.push({ route: key(route), status: res.status, text: res.text, body: res.body });
  return res;
};

/** Stored state that must never change because of a rejected request. */
const snapshot = async () => {
  const pick = async (id) => {
    const d = await Donation.findById(id).select('+pickupOtpHash').lean();
    if (!d) return null;
    const { updatedAt, ...rest } = d;
    return JSON.stringify(rest);
  };
  return {
    avail: await pick(ctx.dAvail),
    claimed: await pick(ctx.dClaimed),
    notif: JSON.stringify(await Notification.findById(ctx.notifA).lean()),
    users: JSON.stringify(await User.find().select('+password role userType verificationStatus isActive').sort({ _id: 1 }).lean()),
    donations: await Donation.countDocuments(),
    reports: JSON.stringify(await Report.find().sort({ _id: 1 }).lean()),
    requests: JSON.stringify(await ClaimRequest.find().sort({ _id: 1 }).lean()),
    uploads: ctx.storage.uploadCalls,
  };
};

describe('attack sweep over every route', () => {
  before(async () => {
    await startDb();
    ctx.storage = useFakeStorage();
    const [donorA, donorB, pending, inactive, ngo, stranger, admin] = await Promise.all([
      createUser(USER_TYPES.DONOR, { phone: '9100000001' }),
      createUser(USER_TYPES.DONOR, { phone: '9100000002' }),
      createUser(USER_TYPES.DONOR, { verificationStatus: VERIFICATION_STATUS.PENDING }),
      createUser(USER_TYPES.DONOR, { isActive: false }),
      createUser(USER_TYPES.NGO, { phone: '9100000003' }),
      createUser(USER_TYPES.NGO, { phone: '9100000009' }),
      createUser(ROLES.ADMIN),
    ]);
    ctx.users = { donorA, donorB, pending, inactive, ngo, stranger, admin };

    ctx.dAvail = String((await createDonation(donorA))._id);
    ctx.dClaimed = String((await createDonation(donorA, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() }))._id);
    const up = await request(app)
      .post(`/api/donor/donations/${ctx.dAvail}/photos`)
      .set(authHeaders(donorA))
      .attach('photos', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
    ctx.photoId = up.body.data.photos[0]._id;
    await generatePickupOtp(donorA._id, ctx.dClaimed);
    // donorA reports the NGO that claimed dClaimed (an open report, no evidence yet).
    ctx.reportBody = { targetType: 'USER', donationId: ctx.dClaimed, targetUserId: String(ngo._id), reason: 'NO_SHOW', description: 'The NGO did not come at the agreed time.' };
    const rep = await request(app).post('/api/reports').set(authHeaders(donorA)).send(ctx.reportBody);
    ctx.reportA = rep.body.data._id;
    ctx.notifA = String((await Notification.create({ user: donorA._id, type: T.GENERAL, title: 'A', message: 'for A' }))._id);
    await Notification.create({ user: donorB._id, type: T.GENERAL, title: 'B', message: 'for B' });
    // An open part request from the NGO for donorA's available donation.
    ctx.reqA = String(
      (
        await ClaimRequest.create({
          donation: ctx.dAvail,
          donor: donorA._id,
          ngo: ngo._id,
          items: [{ index: 0, name: 'Veg biryani', unit: 'KG', quantity: 1 }],
          expiresAt: new Date(Date.now() + 20 * 60 * 1000),
        })
      )._id
    );
    ctx.storage.uploadCalls = 0;
  });
  after(async () => {
    restoreStorage();
    await stopDb();
  });

  it('every inventoried route has a fixture (new routes must be added here)', () => {
    const missing = ROUTES.map(key).filter((k) => !FIXTURES[k]);
    assert.deepEqual(missing, []);
    assert.equal(ROUTES.length, Object.keys(FIXTURES).length);
  });

  it('baseline: every fixture request succeeds for its owner (proves the attacks below are meaningful)', async () => {
    // Read-only baselines only; writes are proven by the feature tests.
    for (const r of ROUTES.filter((x) => !isWrite(x))) {
      const res = await send(r);
      assert.equal(res.status, 200, `${key(r)} -> ${res.status} ${res.text.slice(0, 200)}`);
    }
  });

  it('no token -> 401 on every protected route', async () => {
    for (const r of ROUTES.filter((x) => !isPublic(x))) {
      assert.equal((await send(r, { user: null })).status, 401, key(r));
    }
  });

  it('NGO and admin tokens -> 403 on every donor route', async () => {
    for (const r of ROUTES.filter(isDonor)) {
      assert.equal((await send(r, { user: ctx.users.ngo })).status, 403, `${key(r)} ngo`);
      assert.equal((await send(r, { user: ctx.users.admin })).status, 403, `${key(r)} admin`);
    }
  });

  it('donor and NGO tokens -> 403 on every admin route, nothing changed', async () => {
    const before = await snapshot();
    for (const r of ROUTES.filter(isAdmin)) {
      assert.equal((await send(r, { user: ctx.users.donorA })).status, 403, `${key(r)} donor`);
      assert.equal((await send(r, { user: ctx.users.ngo })).status, 403, `${key(r)} ngo`);
    }
    assert.deepEqual(await snapshot(), before);
  });

  it('pending donor -> 403 on every donor write', async () => {
    const before = await snapshot();
    for (const r of ROUTES.filter((x) => isDonor(x) && isWrite(x))) {
      assert.equal((await send(r, { user: ctx.users.pending })).status, 403, key(r));
    }
    assert.deepEqual(await snapshot(), before);
  });

  it('inactive user -> 403 on every protected route', async () => {
    for (const r of ROUTES.filter((x) => !isPublic(x))) {
      assert.equal((await send(r, { user: ctx.users.inactive })).status, 403, key(r));
    }
  });

  it("IDOR: donorB on donorA's resources -> 404 (admin routes: 403) and nothing changed", async () => {
    const before = await snapshot();
    for (const r of ROUTES.filter((x) => hasId(x) && !isPublic(x))) {
      const res = await send(r, { user: ctx.users.donorB });
      assert.equal(res.status, isAdmin(r) ? 403 : 404, `${key(r)} -> ${res.status}`);
    }
    assert.deepEqual(await snapshot(), before);
  });

  it('malformed ids -> 400', async () => {
    for (const r of ROUTES.filter(hasId)) {
      for (const bad of ['abc', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz', '%24ne']) {
        assert.equal((await send(r, { id: bad })).status, 400, `${key(r)} id=${bad}`);
        if (r.path.includes(':photoId')) {
          assert.equal((await send(r, { photoId: bad })).status, 400, `${key(r)} photoId=${bad}`);
        }
      }
    }
  });

  it('mass assignment: every forbidden field on every write route -> 400, nothing changed', async () => {
    const before = await snapshot();
    for (const r of ROUTES.filter(isWrite)) {
      const base = FIXTURES[key(r)]();
      for (const field of FORBIDDEN_FIELDS) {
        const value = field === 'isActive' ? true : field === 'photos' ? [{ url: 'https://evil/x.jpg', publicId: 'x' }] : 'ATTACK';
        const res = isUpload(r)
          ? await send(r, { fields: { [field]: value } })
          : await send(r, { body: { ...(base.body ?? {}), [field]: value } });
        assert.equal(res.status, 400, `${key(r)} + ${field} -> ${res.status}`);
      }
    }
    assert.deepEqual(await snapshot(), before);
  });

  it('NoSQL operators in the query -> 400 on every route', async () => {
    for (const r of ROUTES) {
      const base = FIXTURES[key(r)]().query;
      for (const q of ['a[$ne]=1', 'status[$ne]=x', '$where=1', 'user.id=1']) {
        const res = await send(r, { query: base ? `${base}&${q}` : q });
        assert.equal(res.status, 400, `${key(r)} ?${q} -> ${res.status}`);
      }
    }
  });

  it('NoSQL operators and dotted/$ keys in JSON bodies -> 400', async () => {
    const before = await snapshot();
    for (const r of ROUTES.filter(isJsonWrite)) {
      const base = FIXTURES[key(r)]().body ?? {};
      const firstField = Object.keys(base)[0];
      const attacks = [{ $set: { status: 'DISTRIBUTED' } }, { 'a.b': 1 }, { $where: '1' }];
      if (firstField) attacks.push({ ...base, [firstField]: { $ne: null } }, { ...base, [firstField]: { $gt: '' } });
      if (key(r) === 'PATCH /api/donor/donations/:id/cancel') attacks.push({ reason: { $ne: null } });
      for (const body of attacks) {
        const res = await send(r, { body });
        assert.equal(res.status, 400, `${key(r)} ${JSON.stringify(body)} -> ${res.status}`);
      }
    }
    assert.deepEqual(await snapshot(), before);
  });

  it('CSRF: every write without X-Requested-With -> 403', async () => {
    const before = await snapshot();
    for (const r of ROUTES.filter(isWrite)) {
      assert.equal((await send(r, { csrf: false })).status, 403, key(r));
    }
    assert.deepEqual(await snapshot(), before);
  });

  it('JSON routes reject text/plain and urlencoded bodies (415); upload rejects them too', async () => {
    for (const r of ROUTES.filter((x) => isJsonWrite(x) || isUpload(x))) {
      assert.equal((await send(r, { contentType: 'text/plain', body: 'a=1' })).status, 415, `${key(r)} text/plain`);
      assert.equal(
        (await send(r, { contentType: 'application/x-www-form-urlencoded', body: 'a=1' })).status,
        415,
        `${key(r)} urlencoded`
      );
    }
  });

  it('oversized JSON body -> 413', async () => {
    for (const r of ROUTES.filter(isJsonWrite)) {
      const huge = JSON.stringify({ notes: 'x'.repeat(1.2 * 1024 * 1024) });
      const res = await send(r, { body: huge, contentType: 'application/json' });
      assert.equal(res.status, 413, `${key(r)} -> ${res.status}`);
    }
  });

  it('very long strings -> 400', async () => {
    const long = 'x'.repeat(5000);
    const post = ROUTES.find((r) => key(r) === 'POST /api/donor/donations');
    const edit = ROUTES.find((r) => key(r) === 'PATCH /api/donor/donations/:id');
    const cancel = ROUTES.find((r) => key(r) === 'PATCH /api/donor/donations/:id/cancel');
    const board = ROUTES.find((r) => key(r) === 'GET /api/impact/leaderboard');
    assert.equal((await send(post, { body: donationBody({ notes: long }) })).status, 400);
    assert.equal((await send(post, { body: donationBody({ items: [{ name: long, quantity: 1, unit: 'KG' }] }) })).status, 400);
    assert.equal((await send(edit, { body: { allergenInfo: long } })).status, 400);
    assert.equal((await send(cancel, { body: { reason: long } })).status, 400);
    assert.equal((await send(board, { query: `type=DONOR&month=${long}` })).status, 400);
  });

  it('every rate limiter returns 429', async () => {
    const limited = ROUTES.filter((r) => r.chain.some((c) => c.startsWith('limiter')));
    const limitFor = (r) =>
      r.chain.includes('limiter:createDonation') ? DONOR_RATE_LIMITS.CREATE_DONATION.limit
        : r.chain.includes('limiter:photoUpload') ? DONOR_RATE_LIMITS.PHOTO_UPLOAD.limit
          : r.chain.includes('limiter:otp') ? DONOR_RATE_LIMITS.OTP_GENERATE.limit
            : r.chain.includes('limiter:write') ? DONOR_RATE_LIMITS.WRITE.limit
            : r.chain.includes('limiter:adminWrite') ? ADMIN_RATE_LIMITS.WRITE.limit
            : r.chain.includes('limiter:report') ? REPORT_RATE_LIMIT.limit
            : PUBLIC_IMPACT_LIMIT.limit;
    for (const r of limited) {
      await resetLimits();
      // Cheap requests that still pass the limiter: invalid body / unknown id where possible.
      const cheap = r.method === 'GET' ? {} : r.path.includes(':id') ? { id: '64b7f0c2a1b2c3d4e5f60718' } : { body: {} };
      for (let i = 0; i < limitFor(r); i += 1) await send(r, { ...cheap, keepLimits: true });
      const res = await send(r, { ...cheap, keepLimits: true });
      assert.equal(res.status, 429, `${key(r)} -> ${res.status}`);
    }
    await resetLimits();
  });

  it('LEAK SCAN: no secret values or private keys in ANY response of the sweep', async () => {
    assert.ok(responses.length > 300, `only ${responses.length} responses recorded`);
    const users = await User.find().select('+password +refreshTokenHash email phone').lean();
    const donations = await Donation.find().select('+pickupOtpHash').lean();
    const alwaysSecret = [
      ...users.map((u) => u.password),
      ...donations.map((d) => d.pickupOtpHash).filter(Boolean),
    ].filter(Boolean);
    // Contact details: private to everyone except admins (the admin users / verification lists show them).
    const contactDetails = [
      ...users.map((u) => u.email),
      // Storage ids (publicId) are not secret on their own (Cloudinary delivery URLs contain the
      // path); the key scan below still proves the publicId FIELD is never returned.
      ctx.users.donorB.phone,
      ctx.users.stranger.phone,
    ].filter(Boolean);

    const keysIn = (v, out = new Set()) => {
      if (Array.isArray(v)) v.forEach((x) => keysIn(x, out));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysIn(x, out); }
      return out;
    };

    for (const r of responses) {
      const secretValues = r.route.includes(' /api/admin') ? alwaysSecret : [...alwaysSecret, ...contactDetails];
      for (const secret of secretValues) {
        assert.ok(!r.text.includes(secret), `${r.route} (${r.status}) leaked a secret value`);
      }
      const keys = keysIn(r.body);
      for (const k of FORBIDDEN_RESPONSE_KEYS) assert.ok(!keys.has(k), `${r.route} (${r.status}) has key "${k}"`);
    }
  });

  // Stack traces: error responses include a stack only outside production (error handler
  // behaviour, owned by the auth/error module). productionErrors.test.js proves production
  // responses contain no stack and no internal messages.
});
