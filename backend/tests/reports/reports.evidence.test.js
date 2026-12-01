import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { useFakeStorage, restoreStorage } from '../helpers/fakeStorage.js';
import { JPEG, PNG, WEBP, GIF, TEXT, PDF, bigJpeg } from '../helpers/images.js';
import app from '../../src/app.js';
import { Report } from '../../src/models/Report.js';
import { createReport } from '../../src/services/report.service.js';
import { reportLimiter, REPORT_RATE_LIMIT } from '../../src/middlewares/reportLimits.middleware.js';
import { ROLES, USER_TYPES, DONATION_STATUS as S, REPORT_STATUS } from '../../src/constants/index.js';

const url = (id) => `/api/reports/${id}/evidence`;
const jpg = (name = 'proof.jpg') => [JPEG, { filename: name, contentType: 'image/jpeg' }];

describe('POST /api/reports/:id/evidence', () => {
  let u;
  let donation;
  let report; // donorA's open report about u.ngo
  let storage;

  const upload = (user, files = [jpg()], { id = report._id, field = 'evidence' } = {}) => {
    let req = request(app).post(url(id));
    if (user) req = req.set(authHeaders(user));
    for (const [buf, opts] of files) req = req.attach(field, buf, opts);
    return req;
  };
  const stored = async () => Report.findById(report._id).lean();

  before(async () => {
    await startDb();
    const [donorA, donorB, ngo, inactive, admin] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.NGO),
      createUser(USER_TYPES.DONOR, { isActive: false }),
      createUser(ROLES.ADMIN),
    ]);
    u = { donorA, donorB, ngo, inactive, admin };
    donation = await createDonation(donorA, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() });
  });
  after(async () => {
    restoreStorage();
    await stopDb();
  });
  beforeEach(async () => {
    await Report.deleteMany({});
    report = await createReport(
      { id: String(u.donorA._id), userType: USER_TYPES.DONOR },
      {
        targetType: 'USER',
        donationId: String(donation._id),
        targetUserId: String(u.ngo._id),
        reason: 'NO_SHOW',
        description: 'They never arrived for the pickup.',
      }
    );
    storage = useFakeStorage();
    for (const user of Object.values(u)) await reportLimiter.resetKey(`report:${user._id}`);
  });

  it('success: 201, url returned, publicId stored but never returned, folder per report', async () => {
    const res = await upload(u.donorA);
    assert.equal(res.status, 201, res.text);
    assert.match(res.body.data.evidence.url, /^https:\/\/fake\.storage\.test\//);
    assert.equal(res.body.data.evidence.publicId, undefined);
    assert.ok(!res.text.includes('publicId'));
    const doc = await stored();
    assert.equal(doc.evidence.publicId, `foodbridge/test/reports/${report._id}/fake-1`);
    assert.equal(storage.uploads[0].folder, `foodbridge/test/reports/${report._id}`);
  });

  it('png and webp are accepted too', async () => {
    assert.equal((await upload(u.donorA, [[PNG, { filename: 'a.png', contentType: 'image/png' }]])).status, 201);
    await Report.updateOne({ _id: report._id }, { $unset: { evidence: 1 } });
    assert.equal((await upload(u.donorA, [[WEBP, { filename: 'a.webp', contentType: 'image/webp' }]])).status, 201);
  });

  it('second photo -> 409, and the file is never uploaded', async () => {
    assert.equal((await upload(u.donorA)).status, 201);
    const res = await upload(u.donorA);
    assert.equal(res.status, 409);
    assert.equal(storage.uploadCalls, 1);
  });

  it("someone else's report -> 404 (donor and NGO), nothing uploaded", async () => {
    assert.equal((await upload(u.donorB)).status, 404);
    assert.equal((await upload(u.ngo)).status, 404);
    assert.equal(storage.uploadCalls, 0);
    assert.equal((await stored()).evidence, undefined);
  });

  it('unknown report id -> 404, malformed id -> 400', async () => {
    assert.equal((await upload(u.donorA, [jpg()], { id: '64b7f0c2a1b2c3d4e5f60718' })).status, 404);
    assert.equal((await upload(u.donorA, [jpg()], { id: 'abc' })).status, 400);
  });

  it('report no longer open -> 409', async () => {
    for (const status of [REPORT_STATUS.IN_REVIEW, REPORT_STATUS.RESOLVED, REPORT_STATUS.DISMISSED]) {
      await Report.updateOne({ _id: report._id }, { status });
      await reportLimiter.resetKey(`report:${u.donorA._id}`);
      assert.equal((await upload(u.donorA)).status, 409, status);
    }
    assert.equal(storage.uploadCalls, 0);
  });

  it('a text file named .jpg, a GIF or a PDF -> 400 (magic bytes, not the name)', async () => {
    for (const [buf, name] of [[TEXT, 'proof.jpg'], [GIF, 'proof.gif'], [PDF, 'proof.jpg']]) {
      await reportLimiter.resetKey(`report:${u.donorA._id}`);
      const res = await upload(u.donorA, [[buf, { filename: name, contentType: 'image/jpeg' }]]);
      assert.equal(res.status, 400, name);
    }
    assert.equal(storage.uploadCalls, 0);
  });

  it('6 MB file -> 413', async () => {
    const res = await upload(u.donorA, [[bigJpeg(6), { filename: 'big.jpg', contentType: 'image/jpeg' }]]);
    assert.equal(res.status, 413);
    assert.equal(storage.uploadCalls, 0);
  });

  it('two files, wrong field or extra text field -> 400; no multipart body at all -> 415', async () => {
    assert.equal((await upload(u.donorA, [jpg('a.jpg'), jpg('b.jpg')])).status, 400);
    await reportLimiter.resetKey(`report:${u.donorA._id}`);
    assert.equal((await upload(u.donorA, [])).status, 415);
    await reportLimiter.resetKey(`report:${u.donorA._id}`);
    assert.equal((await upload(u.donorA, [jpg()], { field: 'photos' })).status, 400);
    await reportLimiter.resetKey(`report:${u.donorA._id}`);
    const withField = await request(app)
      .post(url(report._id))
      .set(authHeaders(u.donorA))
      .field('url', 'https://evil.example/x.jpg')
      .attach('evidence', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
    assert.equal(withField.status, 400);
    assert.equal(storage.uploadCalls, 0);
  });

  it('JSON instead of multipart (e.g. a client-sent URL) -> 415', async () => {
    const res = await request(app)
      .post(url(report._id))
      .set(authHeaders(u.donorA))
      .send({ evidence: { url: 'https://evil.example/x.jpg', publicId: 'x' } });
    assert.equal(res.status, 415);
    assert.equal((await stored()).evidence, undefined);
  });

  it('storage failure -> 502 and nothing saved', async () => {
    storage = useFakeStorage({ failUploadOn: 1 });
    const res = await upload(u.donorA);
    assert.equal(res.status, 502);
    assert.equal((await stored()).evidence, undefined);
  });

  it('race: two parallel uploads -> one 201, one 409; the losing file is deleted', async () => {
    storage = useFakeStorage({ uploadDelayMs: 50 });
    const results = await Promise.all([upload(u.donorA), upload(u.donorA)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const doc = await stored();
    assert.equal(storage.uploads.length, 2);
    assert.equal(storage.deleted.length, 1);
    assert.notEqual(storage.deleted[0], doc.evidence.publicId, 'the saved file is kept');
  });

  it('access: no token 401, admin 403, inactive 403, missing CSRF 403', async () => {
    assert.equal((await upload(null).set('X-Requested-With', 'XMLHttpRequest')).status, 401);
    assert.equal((await upload(u.admin)).status, 403);
    assert.equal((await upload(u.inactive)).status, 403);
    const noCsrf = await request(app)
      .post(url(report._id))
      .set('Authorization', authHeaders(u.donorA).Authorization)
      .attach('evidence', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
    assert.equal(noCsrf.status, 403);
    assert.equal(storage.uploadCalls, 0);
  });

  it(`rate limit: more than ${REPORT_RATE_LIMIT.limit} requests per hour -> 429`, async () => {
    for (let i = 0; i < REPORT_RATE_LIMIT.limit; i += 1) {
      await upload(u.donorA, [jpg()], { id: '64b7f0c2a1b2c3d4e5f60718' });
    }
    assert.equal((await upload(u.donorA)).status, 429);
  });
});
