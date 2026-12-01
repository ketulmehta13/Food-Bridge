import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, clearDb, stopDb } from '../helpers/db.js';
import { createUser, createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { adminCancelDonation } from '../../src/services/admin.donations.service.js';
import { ROLES, USER_TYPES, DONATION_STATUS as S } from '../../src/constants/index.js';

// NGO views of a cancelled claim: who cancelled it (FoodBridge or the donor), the reason,
// and never the admin's identity.

const REASON = 'Unsafe food reported by several people';
const claims = (ngo) => request(app).get('/api/ngo/claims').query({ status: S.CANCELLED }).set(authHeaders(ngo));
const detail = (ngo, id) => request(app).get(`/api/ngo/donations/${id}`).set(authHeaders(ngo));

describe('NGO: admin-cancelled claims are labelled "Cancelled by FoodBridge"', () => {
  let donor;
  let ngo;
  let admin;

  before(startDb);
  after(stopDb);
  beforeEach(async () => {
    await clearDb();
    donor = await createUser(USER_TYPES.DONOR);
    ngo = await createUser(USER_TYPES.NGO);
    admin = await createUser(ROLES.ADMIN, { name: 'Moderator Meera' });
  });

  const claimed = () => createDonation(donor, { status: S.CLAIMED, claimedBy: ngo._id, claimedAt: new Date() });

  it('admin cancel: My claims and the donation view say FOODBRIDGE with the reason, no admin id or name', async () => {
    const d = await claimed();
    await adminCancelDonation(admin.id, d.id, REASON);

    const list = await claims(ngo);
    assert.equal(list.status, 200);
    const [item] = list.body.data.items;
    assert.equal(item._id, d.id);
    assert.equal(item.cancelledBy, 'FOODBRIDGE');
    assert.equal(item.cancelReason, REASON);
    assert.ok(!('cancelledByAdmin' in item));

    const view = await detail(ngo, d.id);
    assert.equal(view.status, 200);
    assert.equal(view.body.data.donation.status, S.CANCELLED);
    assert.equal(view.body.data.donation.cancelledBy, 'FOODBRIDGE');
    assert.equal(view.body.data.donation.cancelReason, REASON);

    for (const body of [list.text, view.text]) {
      assert.ok(!body.includes(admin.id), 'admin id leaked');
      assert.ok(!body.includes('Moderator Meera'), 'admin name leaked');
      assert.ok(!body.includes('cancelledByAdmin'), 'admin field leaked');
    }
  });

  it('donor cancel: DONOR; not cancelled: null', async () => {
    const cancelled = await createDonation(donor, {
      status: S.CANCELLED,
      claimedBy: ngo._id,
      claimedAt: new Date(),
      cancelledAt: new Date(),
      cancelReason: 'Event got cancelled',
    });
    const [item] = (await claims(ngo)).body.data.items;
    assert.equal(item.cancelledBy, 'DONOR');
    assert.equal((await detail(ngo, cancelled.id)).body.data.donation.cancelledBy, 'DONOR');

    const active = await claimed();
    const all = (await request(app).get('/api/ngo/claims').set(authHeaders(ngo))).body.data.items;
    assert.equal(all.find((x) => x._id === active.id).cancelledBy, null);
    assert.equal((await detail(ngo, active.id)).body.data.donation.cancelledBy, null);
  });
});
