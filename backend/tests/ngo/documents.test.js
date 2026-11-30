import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import { PNG, JPEG, PDF, GIF, SVG, TEXT } from '../helpers/images.js';
import { setStorageProvider, resetStorageProvider } from '../../src/services/storage.service.js';
import app from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { USER_TYPES, VERIFICATION_STATUS, NGO_LIMITS } from '../../src/constants/index.js';

// In-memory private storage (no network).
const useFakePrivateStorage = () => {
  const state = { uploads: [], deleted: [] };
  setStorageProvider({
    upload: async () => { throw new Error('public upload not expected'); },
    destroy: async () => {},
    uploadPrivate: async (buffer, { folder }) => {
      const publicId = `${folder}/doc-${state.uploads.length + 1}`;
      state.uploads.push({ publicId, folder, size: buffer.length });
      return { publicId, url: `https://fake.storage.test/authenticated/s--sig--/${publicId}` };
    },
    destroyPrivate: async (publicId) => {
      state.deleted.push(publicId);
    },
  });
  return state;
};

const upload = (user, buffer, type = 'REGISTRATION_CERTIFICATE', name = 'cert.pdf') =>
  request(app)
    .post('/api/ngo/documents')
    .query({ type })
    .set(authHeaders(user))
    .attach('document', buffer, name);
const remove = (user, id) => request(app).delete(`/api/ngo/documents/${id}`).set(authHeaders(user));

describe('NGO verification documents', () => {
  let storage;

  before(startDb);
  after(async () => {
    resetStorageProvider();
    await stopDb();
  });
  beforeEach(async () => {
    await clearDb();
    storage = useFakePrivateStorage();
  });

  it('uploads a PDF privately; the response never contains the storage publicId', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    const res = await upload(ngo, PDF);

    assert.equal(res.status, 201);
    const [doc] = res.body.data.user.ngoProfile.documents;
    assert.equal(doc.name, 'Registration certificate');
    assert.equal(doc.docType, 'REGISTRATION_CERTIFICATE');
    assert.equal(doc.fileType, 'pdf');
    assert.match(doc.url, /authenticated/);
    // The signed URL contains the file path (unavoidable, harmless: deleting needs the API
    // secret), but the separate publicId field is never sent.
    assert.ok(!('publicId' in doc));
    assert.ok(!JSON.stringify(res.body).includes('"publicId"'), 'publicId must not leak');
    assert.match(storage.uploads[0].folder, new RegExp(`ngo-documents/${ngo.id}$`));

    // Also hidden from the profile endpoint and /users/me.
    for (const url of ['/api/ngo/profile', '/api/users/me']) {
      const body = JSON.stringify((await request(app).get(url).set(authHeaders(ngo))).body);
      assert.ok(body.includes('Registration certificate'));
      assert.ok(!body.includes('"publicId"'), `publicId leaked from ${url}`);
    }
  });

  it('accepts JPEG/PNG; rejects GIF, SVG, text and an unknown type', async () => {
    const ngo = await createUser(USER_TYPES.NGO);
    assert.equal((await upload(ngo, JPEG, 'PAN_CARD', 'pan.jpg')).status, 201);
    assert.equal((await upload(ngo, PNG, 'OTHER', 'x.png')).status, 201);
    for (const [buf, name] of [[GIF, 'a.gif'], [SVG, 'evil.pdf'], [TEXT, 'fake.pdf']]) {
      assert.equal((await upload(ngo, buf, 'OTHER', name)).status, 400, name);
    }
    assert.equal((await upload(ngo, PDF, 'PASSPORT')).status, 400);
    assert.equal(storage.uploads.length, 2);
  });

  it(`at most ${NGO_LIMITS.MAX_DOCUMENTS} documents; the extra one is rejected before uploading`, async () => {
    const ngo = await createUser(USER_TYPES.NGO);
    for (let i = 0; i < NGO_LIMITS.MAX_DOCUMENTS; i += 1) assert.equal((await upload(ngo, PDF)).status, 201);
    const res = await upload(ngo, PDF);
    assert.equal(res.status, 400);
    assert.match(res.body.message, /at most/);
    assert.equal(storage.uploads.length, NGO_LIMITS.MAX_DOCUMENTS);
  });

  it('a REJECTED NGO that uploads a document goes back to PENDING', async () => {
    const ngo = await createUser(USER_TYPES.NGO, {
      verificationStatus: VERIFICATION_STATUS.REJECTED,
      rejectionReason: 'Certificate missing',
    });
    const res = await upload(ngo, PDF);
    assert.equal(res.body.data.verificationReset, true);
    const saved = await User.findById(ngo._id).lean();
    assert.equal(saved.verificationStatus, VERIFICATION_STATUS.PENDING);
    assert.equal(saved.rejectionReason, undefined);
  });

  it('a VERIFIED NGO stays verified when adding a document', async () => {
    const ngo = await createUser(USER_TYPES.NGO); // factory default: VERIFIED
    const res = await upload(ngo, PDF);
    assert.equal(res.body.data.verificationReset, false);
    assert.equal(res.body.data.user.verificationStatus, VERIFICATION_STATUS.VERIFIED);
  });

  it('deletes a document (and its file) while PENDING', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    const doc = (await upload(ngo, PDF)).body.data.user.ngoProfile.documents[0];
    const res = await remove(ngo, doc._id);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.ngoProfile.documents.length, 0);
    assert.deepEqual(storage.deleted, [storage.uploads[0].publicId]);
  });

  it('a VERIFIED NGO cannot delete documents -> 409', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    const doc = (await upload(ngo, PDF)).body.data.user.ngoProfile.documents[0];
    await User.updateOne({ _id: ngo._id }, { verificationStatus: VERIFICATION_STATUS.VERIFIED });
    assert.equal((await remove(ngo, doc._id)).status, 409);
    assert.equal(storage.deleted.length, 0);
  });

  it("can't delete another NGO's document (404); bad id -> 400", async () => {
    const owner = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    const other = await createUser(USER_TYPES.NGO, { verificationStatus: VERIFICATION_STATUS.PENDING });
    const doc = (await upload(owner, PDF)).body.data.user.ngoProfile.documents[0];
    assert.equal((await remove(other, doc._id)).status, 404);
    assert.equal((await remove(owner, 'nope')).status, 400);
  });

  it('donors cannot use NGO documents (403); no file -> 400; CSRF header required', async () => {
    const donor = await createUser(USER_TYPES.DONOR);
    assert.equal((await upload(donor, PDF)).status, 403);

    const ngo = await createUser(USER_TYPES.NGO);
    const noFile = await request(app)
      .post('/api/ngo/documents')
      .query({ type: 'OTHER' })
      .set(authHeaders(ngo))
      .field('x', 'y');
    assert.equal(noFile.status, 400);

    const { Authorization } = authHeaders(ngo);
    const noCsrf = await request(app)
      .post('/api/ngo/documents')
      .query({ type: 'OTHER' })
      .set({ Authorization })
      .attach('document', PDF, 'a.pdf');
    assert.equal(noCsrf.status, 403);
  });
});
