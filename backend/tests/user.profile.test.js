import './helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from './helpers/db.js';
import { createUser } from './helpers/factories.js';
import { authHeaders } from './helpers/auth.js';
import app from '../src/app.js';
import { User } from '../src/models/User.js';
import { ROLES, USER_TYPES, VERIFICATION_STATUS as V } from '../src/constants/index.js';

const patchMe = (user, body, headers = authHeaders(user)) =>
  request(app).patch('/api/users/me').set(headers).send(body);

describe('PATCH /api/users/me (task 10)', () => {
  let donor;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    donor = await createUser(USER_TYPES.DONOR, { phone: '9876500000' });
  });

  it('donor changes name, phone, address, location and donor profile; only sent fields change', async () => {
    const res = await patchMe(donor, {
      name: 'Ravi Patel',
      phone: '9123456789',
      address: { line1: 'CG Road', city: 'Ahmedabad', pincode: '380009' },
      location: { lat: 23.03, lng: 72.56 },
      donorProfile: { businessName: 'Ravi Restaurant', donorCategory: 'CATERER' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.name, 'Ravi Patel');
    assert.ok(!JSON.stringify(res.body).includes('"password"'));

    const saved = await User.findById(donor._id).lean();
    assert.equal(saved.phone, '9123456789');
    assert.equal(saved.address.city, 'Ahmedabad');
    assert.deepEqual(saved.location.coordinates, [72.56, 23.03]); // GeoJSON is [lng, lat]
    assert.equal(saved.donorProfile.businessName, 'Ravi Restaurant');
    assert.equal(saved.donorProfile.donorCategory, 'CATERER');

    // A second edit of one field leaves the rest alone.
    await patchMe(donor, { address: { state: 'Gujarat' } });
    const again = await User.findById(donor._id).lean();
    assert.equal(again.address.city, 'Ahmedabad');
    assert.equal(again.address.state, 'Gujarat');
    assert.equal(again.donorProfile.donorCategory, 'CATERER');
  });

  it('null clears optional fields (phone, business name, address line)', async () => {
    await patchMe(donor, { address: { line1: 'Old road' }, donorProfile: { businessName: 'Old name' } });
    const res = await patchMe(donor, { phone: null, address: { line1: null }, donorProfile: { businessName: null } });
    assert.equal(res.status, 200);
    const saved = await User.findById(donor._id).lean();
    assert.equal(saved.phone, undefined);
    assert.equal(saved.address?.line1, undefined);
    assert.equal(saved.donorProfile.businessName, undefined);
    assert.equal(saved.donorProfile.donorCategory, 'RESTAURANT'); // required field kept
  });

  it('email, password, role, userType, verification, isActive, strikes can never be changed', async () => {
    for (const field of ['email', 'password', 'role', 'userType', 'verificationStatus', 'isActive', 'strikes', 'ngoProfile', 'suspendedAt']) {
      const value = field === 'isActive' ? false : field === 'strikes' ? 0 : field === 'ngoProfile' ? {} : 'ATTACK';
      const res = await patchMe(donor, { name: 'Valid Name', [field]: value });
      assert.equal(res.status, 400, `${field} -> ${res.status}`);
    }
    const saved = await User.findById(donor._id).lean();
    assert.equal(saved.name, donor.name);
    assert.equal(saved.role, ROLES.USER);
    assert.equal(saved.verificationStatus, V.VERIFIED);
  });

  it('bad values -> 400: empty body, short name, bad phone, bad pincode, string coordinates, unknown category, $ operators', async () => {
    const bad = [
      {},
      { name: 'A' },
      { phone: '12345' },
      { address: { pincode: '12' } },
      { location: { lat: '23', lng: '72' } },
      { location: { lat: 123, lng: 72 } },
      { donorProfile: { donorCategory: 'SPACESHIP' } },
      { name: { $ne: null } },
      { address: { city: 'X', country: 'IN' } },
    ];
    for (const body of bad) assert.equal((await patchMe(donor, body)).status, 400, JSON.stringify(body));
  });

  it('NGOs: shared fields only; donor profile -> 400; cannot clear the phone; verification untouched', async () => {
    const ngo = await createUser(USER_TYPES.NGO, { phone: '9000000001' });
    const ok = await patchMe(ngo, { name: 'Asha Team', address: { city: 'Surat' }, location: { lat: 21.17, lng: 72.83 } });
    assert.equal(ok.status, 200);
    assert.equal((await patchMe(ngo, { donorProfile: { businessName: 'X' } })).status, 400);
    assert.equal((await patchMe(ngo, { phone: null })).status, 400);
    const saved = await User.findById(ngo._id).lean();
    assert.equal(saved.phone, '9000000001');
    assert.equal(saved.verificationStatus, V.VERIFIED);
    assert.equal(saved.ngoProfile.orgName, ngo.ngoProfile.orgName);
  });

  it('admin can change name and phone, not a location or donor profile', async () => {
    const admin = await createUser(ROLES.ADMIN);
    assert.equal((await patchMe(admin, { name: 'Head Admin', phone: '9111111111' })).status, 200);
    assert.equal((await patchMe(admin, { location: { lat: 23, lng: 72 } })).status, 400);
    assert.equal((await patchMe(admin, { donorProfile: { businessName: 'X' } })).status, 400);
  });

  it('security: 401 without login, 403 suspended, 403 without the CSRF header, 415 non-JSON', async () => {
    assert.equal((await request(app).patch('/api/users/me').send({ name: 'Valid Name' })).status, 401);

    const { Authorization } = authHeaders(donor);
    assert.equal((await patchMe(donor, { name: 'Valid Name' }, { Authorization })).status, 403);

    const text = await request(app)
      .patch('/api/users/me')
      .set(authHeaders(donor))
      .set('Content-Type', 'text/plain')
      .send('name=Hacker');
    assert.equal(text.status, 415);

    const suspended = await createUser(USER_TYPES.DONOR, { isActive: false });
    assert.equal((await patchMe(suspended, { name: 'Valid Name' })).status, 403);
    assert.equal((await User.findById(donor._id).lean()).name, donor.name);
  });

  it('GET /api/users/me shows the change', async () => {
    await patchMe(donor, { name: 'Changed Name' });
    const me = await request(app).get('/api/users/me').set(authHeaders(donor));
    assert.equal(me.body.data.user.name, 'Changed Name');
  });
});
