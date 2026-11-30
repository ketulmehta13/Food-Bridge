import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { useFakeStorage, restoreStorage } from '../helpers/fakeStorage.js';
import { JPEG, PNG, WEBP, GIF, SVG, TEXT, PDF, bigJpeg } from '../helpers/images.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { photoUploadLimiter, DONOR_RATE_LIMITS } from '../../src/middlewares/donorLimits.middleware.js';
import { detectFileType, FILE_SIGNATURES } from '../../src/middlewares/upload.middleware.js';
import { ROLES, USER_TYPES, VERIFICATION_STATUS, DONATION_STATUS as S } from '../../src/constants/index.js';

const photosUrl = (id) => `/api/donor/donations/${id}/photos`;
const photoUrl = (id, photoId) => `/api/donor/donations/${id}/photos/${photoId}`;
const MIN = 60 * 1000;

const jpg = (name = 'food.jpg') => [JPEG, { filename: name, contentType: 'image/jpeg' }];

/** Stored photos (with publicId) straight from the DB. */
const storedPhotos = async (id) => (await Donation.findById(id).lean()).photos;

describe('donation photos', () => {
  let donorA, donorB, pending, inactive, ngo, admin, donation, storage;

  /** POST with the given [buffer, opts] files under field "photos" (or another field). */
  const upload = (user, files, { id = donation._id, field = 'photos' } = {}) => {
    let req = request(app).post(photosUrl(id)).set(authHeaders(user));
    for (const [buf, opts] of files) req = req.attach(field, buf, opts);
    return req;
  };

  before(async () => {
    await startDb();
    [donorA, donorB, pending, inactive, ngo, admin] = await Promise.all([
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR),
      createUser(USER_TYPES.DONOR, { verificationStatus: VERIFICATION_STATUS.PENDING }),
      createUser(USER_TYPES.DONOR, { isActive: false }),
      createUser(USER_TYPES.NGO),
      createUser(ROLES.ADMIN),
    ]);
  });
  after(async () => {
    restoreStorage();
    await stopDb();
  });
  beforeEach(async () => {
    await Donation.deleteMany({});
    donation = await createDonation(donorA);
    storage = useFakeStorage();
    for (const u of [donorA, donorB]) await photoUploadLimiter.resetKey(`user:${u._id}`);
  });

  // ================= upload =================

  describe('POST /donations/:id/photos', () => {
    it('201: one jpg stored with the fake url; response has no publicId', async () => {
      const res = await upload(donorA, [jpg()]);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.data.photos.length, 1);
      const photo = res.body.data.photos[0];
      assert.deepEqual(Object.keys(photo).sort(), ['_id', 'url']);
      assert.match(photo.url, /^https:\/\/fake\.storage\.test\//);
      assert.ok(!res.text.includes('publicId'));

      const [saved] = await storedPhotos(donation._id);
      assert.equal(saved.publicId, storage.uploads[0].publicId);
      assert.equal(storage.uploads[0].folder, `foodbridge/test/donations/${donation._id}`);
    });

    it('201: png and webp in one request', async () => {
      const res = await upload(donorA, [
        [PNG, { filename: 'a.png', contentType: 'image/png' }],
        [WEBP, { filename: 'b.webp', contentType: 'image/webp' }],
      ]);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.data.photos.length, 2);
    });

    it('detail and list never expose publicId', async () => {
      await upload(donorA, [jpg()]);
      const detail = await request(app).get(`/api/donor/donations/${donation._id}`).set(authHeaders(donorA));
      const list = await request(app).get('/api/donor/donations').set(authHeaders(donorA));
      assert.deepEqual(Object.keys(detail.body.data.donation.photos[0]).sort(), ['_id', 'url']);
      assert.deepEqual(Object.keys(list.body.data.items[0].coverPhoto).sort(), ['_id', 'url']);
      assert.ok(!detail.text.includes('publicId') && !list.text.includes('publicId'));
    });

    // ---- file content ----

    for (const [label, buf, opts] of [
      ['a text file sent as image/jpeg named x.jpg', TEXT, { filename: 'x.jpg', contentType: 'image/jpeg' }],
      ['an SVG', SVG, { filename: 'x.svg', contentType: 'image/svg+xml' }],
      ['an SVG renamed to .png', SVG, { filename: 'x.png', contentType: 'image/png' }],
      ['a GIF', GIF, { filename: 'x.gif', contentType: 'image/gif' }],
      ['a PDF (not allowed for photos)', PDF, { filename: 'x.pdf', contentType: 'application/pdf' }],
    ]) {
      it(`400 for ${label}; nothing uploaded`, async () => {
        const res = await upload(donorA, [[buf, opts]]);
        assert.equal(res.status, 400, JSON.stringify(res.body));
        assert.equal(storage.uploadCalls, 0);
        assert.equal((await storedPhotos(donation._id)).length, 0);
      });
    }

    it('400 when one of two files is fake; nothing uploaded', async () => {
      const res = await upload(donorA, [jpg(), [TEXT, { filename: 'b.jpg', contentType: 'image/jpeg' }]]);
      assert.equal(res.status, 400);
      assert.ok(res.body.errors.some((e) => e.field === 'photos.1'));
      assert.equal(storage.uploadCalls, 0);
    });

    it('413 for a 6 MB file', async () => {
      const res = await upload(donorA, [[bigJpeg(6), { filename: 'big.jpg', contentType: 'image/jpeg' }]]);
      assert.equal(res.status, 413);
      assert.equal(storage.uploadCalls, 0);
    });

    it('400 for 4 files at once', async () => {
      const res = await upload(donorA, [jpg('1.jpg'), jpg('2.jpg'), jpg('3.jpg'), jpg('4.jpg')]);
      assert.equal(res.status, 400);
      assert.equal(storage.uploadCalls, 0);
    });

    it('400 for 2 existing + 2 new; nothing uploaded', async () => {
      await upload(donorA, [jpg('1.jpg'), jpg('2.jpg')]);
      storage = useFakeStorage();
      const res = await upload(donorA, [jpg('3.jpg'), jpg('4.jpg')]);
      assert.equal(res.status, 400);
      assert.equal(res.body.message, 'A donation can have at most 3 photos');
      assert.equal(storage.uploadCalls, 0);
      assert.equal((await storedPhotos(donation._id)).length, 2);
    });

    it('400 when already full (rejected before reading the files)', async () => {
      await upload(donorA, [jpg('1.jpg'), jpg('2.jpg'), jpg('3.jpg')]);
      storage = useFakeStorage();
      const res = await upload(donorA, [jpg('4.jpg')]);
      assert.equal(res.status, 400);
      assert.equal(storage.uploadCalls, 0);
    });

    it('400 for a wrong field name', async () => {
      const res = await upload(donorA, [jpg()], { field: 'image' });
      assert.equal(res.status, 400);
      assert.equal(storage.uploadCalls, 0);
    });

    it('400 for an extra text field', async () => {
      const res = await request(app)
        .post(photosUrl(donation._id))
        .set(authHeaders(donorA))
        .field('status', 'DISTRIBUTED')
        .attach('photos', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
      assert.equal(res.status, 400);
      assert.equal(storage.uploadCalls, 0);
    });

    it('400 for multipart with no files', async () => {
      const res = await request(app)
        .post(photosUrl(donation._id))
        .set(authHeaders(donorA))
        .set('Content-Type', 'multipart/form-data; boundary=xyz')
        .send('--xyz--\r\n');
      assert.equal(res.status, 400);
    });

    it('415 for a JSON body (e.g. a URL instead of a file)', async () => {
      const res = await request(app)
        .post(photosUrl(donation._id))
        .set(authHeaders(donorA))
        .send({ photos: [{ url: 'https://evil.example/x.jpg', publicId: 'x' }] });
      assert.equal(res.status, 415);
      assert.equal((await storedPhotos(donation._id)).length, 0);
    });

    // ---- auth / ownership / state ----

    it('403 without the CSRF header', async () => {
      const { Authorization } = authHeaders(donorA);
      const res = await request(app)
        .post(photosUrl(donation._id))
        .set('Authorization', Authorization)
        .attach('photos', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
      assert.equal(res.status, 403);
      assert.equal(storage.uploadCalls, 0);
    });

    it('401 without a token', async () => {
      const res = await request(app)
        .post(photosUrl(donation._id))
        .set('X-Requested-With', 'XMLHttpRequest')
        .attach('photos', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
      assert.equal(res.status, 401);
    });

    for (const [label, who] of [['pending donor', () => pending], ['inactive donor', () => inactive], ['NGO', () => ngo], ['admin', () => admin]]) {
      it(`403 for ${label}; zero uploads`, async () => {
        assert.equal((await upload(who(), [jpg()])).status, 403);
        assert.equal(storage.uploadCalls, 0);
      });
    }

    it("404 when donorB uploads to donorA's donation, and ZERO uploads", async () => {
      const res = await upload(donorB, [jpg()]);
      assert.equal(res.status, 404);
      assert.equal(storage.uploadCalls, 0);
      assert.equal((await storedPhotos(donation._id)).length, 0);
    });

    it('404 for a missing donation; 400 for a malformed id', async () => {
      assert.equal((await upload(donorA, [jpg()], { id: new mongoose.Types.ObjectId() })).status, 404);
      assert.equal((await upload(donorA, [jpg()], { id: 'abc' })).status, 400);
      assert.equal(storage.uploadCalls, 0);
    });

    for (const status of [S.CLAIMED, S.CANCELLED, S.PICKED_UP]) {
      it(`409 when ${status}; zero uploads`, async () => {
        await Donation.updateOne({ _id: donation._id }, { status });
        assert.equal((await upload(donorA, [jpg()])).status, 409);
        assert.equal(storage.uploadCalls, 0);
      });
    }

    it('409 when past best-before (still AVAILABLE); zero uploads', async () => {
      await Donation.collection.updateOne(
        { _id: donation._id },
        { $set: { bestBefore: new Date(Date.now() - MIN) } }
      );
      const res = await upload(donorA, [jpg()]);
      assert.equal(res.status, 409);
      assert.equal(res.body.message, 'Donation has expired');
      assert.equal(storage.uploadCalls, 0);
    });

    // ---- storage failures / races ----

    it('502 when the 2nd of 2 uploads fails: nothing saved, the 1st file deleted', async () => {
      storage = useFakeStorage({ failUploadOn: 2 });
      const res = await upload(donorA, [jpg('1.jpg'), jpg('2.jpg')]);
      assert.equal(res.status, 502);
      assert.equal((await storedPhotos(donation._id)).length, 0);
      assert.equal(storage.uploads.length, 1);
      assert.deepEqual(storage.deleted, [storage.uploads[0].publicId]);
    });

    it('race: two parallel 2-file uploads -> never more than 3; loser files deleted', async () => {
      storage = useFakeStorage({ uploadDelayMs: 30 });
      const results = await Promise.all([
        upload(donorA, [jpg('a1.jpg'), jpg('a2.jpg')]),
        upload(donorA, [jpg('b1.jpg'), jpg('b2.jpg')]),
      ]);
      const codes = results.map((r) => r.status).sort();
      assert.deepEqual(codes, [201, 400]);

      const stored = await storedPhotos(donation._id);
      assert.ok(stored.length <= 3);
      assert.equal(stored.length, 2);
      // Every uploaded file is either stored or was deleted again.
      const storedIds = new Set(stored.map((p) => p.publicId));
      for (const { publicId } of storage.uploads) {
        assert.ok(storedIds.has(publicId) || storage.deleted.includes(publicId), `${publicId} leaked`);
      }
      for (const id of storage.deleted) assert.ok(!storedIds.has(id));
    });

    it('409 if the donation is claimed while files upload; uploads deleted', async () => {
      storage = useFakeStorage({ uploadDelayMs: 40 });
      const pending = upload(donorA, [jpg()]);
      await new Promise((r) => setTimeout(r, 20));
      await Donation.updateOne({ _id: donation._id }, { status: S.CLAIMED, claimedBy: ngo._id });
      const res = await pending;
      assert.equal(res.status, 409);
      assert.equal((await storedPhotos(donation._id)).length, 0);
      assert.deepEqual(storage.deleted, storage.uploads.map((u) => u.publicId));
    });

    it(`429 after ${DONOR_RATE_LIMITS.PHOTO_UPLOAD.limit} upload requests`, async () => {
      const { limit } = DONOR_RATE_LIMITS.PHOTO_UPLOAD;
      for (let i = 0; i < limit; i += 1) {
        const res = await upload(donorB, [jpg()], { id: new mongoose.Types.ObjectId() });
        assert.equal(res.status, 404); // counted even though the donation is not found
      }
      assert.equal((await upload(donorB, [jpg()])).status, 429);
    });
  });

  // ================= delete =================

  describe('DELETE /donations/:id/photos/:photoId', () => {
    let photoIds;

    const del = (user, id = donation._id, photoId = photoIds[0]) =>
      request(app).delete(photoUrl(id, photoId)).set(authHeaders(user));

    beforeEach(async () => {
      const res = await upload(donorA, [jpg('1.jpg'), jpg('2.jpg')]);
      photoIds = res.body.data.photos.map((p) => p._id);
    });

    it('200: removes the photo and deletes the right file', async () => {
      const [first] = await storedPhotos(donation._id);
      const res = await del(donorA);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.data.photos.map((p) => p._id), [photoIds[1]]);
      assert.ok(!res.text.includes('publicId'));
      assert.deepEqual(storage.deleted, [first.publicId]);
      assert.equal((await storedPhotos(donation._id)).length, 1);
    });

    it('200 and removed from the DB even if the storage delete fails', async () => {
      useFakeStorage({ failDelete: true });
      const res = await del(donorA);
      assert.equal(res.status, 200);
      assert.equal((await storedPhotos(donation._id)).length, 1);
    });

    it("404 on another donor's donation (unchanged)", async () => {
      const res = await del(donorB);
      assert.equal(res.status, 404);
      assert.equal((await storedPhotos(donation._id)).length, 2);
      assert.equal(storage.deleted.length, 0);
    });

    it('404 for a photoId from another donation', async () => {
      const other = await createDonation(donorA);
      const res = await del(donorA, other._id, photoIds[0]);
      assert.equal(res.status, 404);
      assert.equal(res.body.message, 'Photo not found');
      assert.equal((await storedPhotos(donation._id)).length, 2);
    });

    it('404 for an unknown photoId; deleting twice -> second is 404', async () => {
      assert.equal((await del(donorA, donation._id, new mongoose.Types.ObjectId())).status, 404);
      assert.equal((await del(donorA)).status, 200);
      assert.equal((await del(donorA)).status, 404);
    });

    it('400 for a malformed photoId or donation id', async () => {
      assert.equal((await del(donorA, donation._id, 'nope')).status, 400);
      assert.equal((await del(donorA, 'nope', photoIds[0])).status, 400);
    });

    it('400 when a body is sent', async () => {
      const res = await request(app)
        .delete(photoUrl(donation._id, photoIds[0]))
        .set(authHeaders(donorA))
        .send({ publicId: 'someone-elses-file' });
      assert.equal(res.status, 400);
      assert.equal(storage.deleted.length, 0);
    });

    it('409 when the donation is CLAIMED (photo kept)', async () => {
      await Donation.updateOne({ _id: donation._id }, { status: S.CLAIMED });
      assert.equal((await del(donorA)).status, 409);
      assert.equal((await storedPhotos(donation._id)).length, 2);
    });

    it('403 without the CSRF header; 403 for pending donor and NGO', async () => {
      const { Authorization } = authHeaders(donorA);
      const noCsrf = await request(app).delete(photoUrl(donation._id, photoIds[0])).set('Authorization', Authorization);
      assert.equal(noCsrf.status, 403);
      assert.equal((await del(pending)).status, 403);
      assert.equal((await del(ngo)).status, 403);
      assert.equal((await storedPhotos(donation._id)).length, 2);
    });

    it('cancelling keeps the photos', async () => {
      const res = await request(app)
        .patch(`/api/donor/donations/${donation._id}/cancel`)
        .set(authHeaders(donorA))
        .send({});
      assert.equal(res.status, 200);
      assert.equal((await storedPhotos(donation._id)).length, 2);
      assert.equal(storage.deleted.length, 0);
    });
  });
});

describe('file signatures', () => {
  it('detects jpeg, png and webp; rejects the rest', () => {
    const photo = ['jpeg', 'png', 'webp'];
    assert.equal(detectFileType(JPEG, photo), 'jpeg');
    assert.equal(detectFileType(PNG, photo), 'png');
    assert.equal(detectFileType(WEBP, photo), 'webp');
    for (const bad of [GIF, SVG, TEXT, PDF, Buffer.alloc(0), Buffer.from('RIFF0000WAVE')]) {
      assert.equal(detectFileType(bad, photo), null);
    }
  });

  it('PDF signature exists but only matches when enabled', () => {
    assert.ok(FILE_SIGNATURES.pdf);
    assert.equal(detectFileType(PDF, ['pdf']), 'pdf');
    assert.equal(detectFileType(PDF, ['jpeg', 'png', 'webp']), null);
  });
});
