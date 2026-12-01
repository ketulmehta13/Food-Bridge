import '../helpers/env.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createDonation } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { Donation } from '../../src/models/Donation.js';
import { User } from '../../src/models/User.js';
import { ClaimHistory } from '../../src/models/ClaimHistory.js';
import { Report } from '../../src/models/Report.js';
import { generatePickupOtp } from '../../src/services/pickupOtp.service.js';
import { CLAIM_ACTIONS, DONATION_STATUS as S } from '../../src/constants/index.js';
import { createCast, backdate, keysIn, FORBIDDEN_KEYS } from './fixtures.js';

// GET /api/admin/donations (list + filters) and GET /api/admin/donations/:id (detail).

describe('admin donations monitor', () => {
  let c;
  let d; // named fixtures
  const get = (path, user = c.admin) => {
    let req = request(app).get(path);
    if (user) req = req.set(authHeaders(user));
    return req;
  };
  const list = (query = '') => get(`/api/admin/donations${query}`);
  const ids = (res) => res.body.data.items.map((i) => String(i._id));

  before(async () => {
    await startDb();
    c = await createCast();
    const items = (name) => [{ name, quantity: 2, unit: 'KG' }];
    d = {
      biryani: await createDonation(c.donor, { items: items('Veg biryani') }),
      rice: await createDonation(c.donor, {
        items: items('Jeera rice'),
        status: S.CLAIMED,
        claimedBy: c.ngo._id,
        claimedAt: new Date(),
        photos: [{ url: 'https://fake.storage.test/rice.jpg', publicId: 'storage/secret-rice' }],
      }),
      surat: await createDonation(c.donor2, {
        items: items('Dal (a+)+ special .*'),
        address: { line1: '1 Ring Road', city: 'Surat', state: 'Gujarat', pincode: '395001' },
        status: S.DISTRIBUTED,
        claimedBy: c.ngo2._id,
        claimedAt: new Date(),
        pickedUpAt: new Date(),
        distributedAt: new Date(),
        beneficiariesCount: 40,
        distributionNote: 'Served at the night shelter',
        distributionPhoto: { url: 'https://fake.storage.test/served.jpg', publicId: 'storage/secret-served' },
      }),
      old: await createDonation(c.donor2, { items: items('Old poha'), status: S.EXPIRED }),
    };
    // Fixed creation days (India time) for the date filters.
    await backdate(Donation, d.biryani._id, { createdAt: new Date('2026-11-10T06:00:00Z') }); // 10 Nov IST
    await backdate(Donation, d.rice._id, { createdAt: new Date('2026-11-20T06:00:00Z') }); // 20 Nov IST
    await backdate(Donation, d.surat._id, { createdAt: new Date('2026-11-30T18:45:00Z') }); // 1 Dec 00:15 IST
    await backdate(Donation, d.old._id, { createdAt: new Date('2026-11-30T18:15:00Z') }); // 30 Nov 23:45 IST
    await generatePickupOtp(c.donor._id, d.rice._id);
    await ClaimHistory.create({ donation: d.rice._id, ngo: c.ngo._id, actor: c.ngo._id, action: CLAIM_ACTIONS.CLAIMED });
    await Report.create({
      reporter: c.ngo._id, reporterType: 'NGO', targetType: 'DONATION', targetId: d.rice._id, donation: d.rice._id,
      targetUser: c.donor._id, reason: 'SPOILED_FOOD', description: 'The rice smelled sour when opened.',
    });
    await User.updateOne({ _id: c.ngo._id }, { strikes: 1 });
  });
  after(stopDb);

  // ---------------- list ----------------
  it('lists every donation newest first with summary, donor, NGO, first photo, status and times', async () => {
    const res = await list();
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(ids(res), [d.surat, d.old, d.rice, d.biryani].map((x) => String(x._id)));
    const rice = res.body.data.items.find((i) => i.summary === 'Jeera rice');
    assert.deepEqual(rice.donor, { _id: String(c.donor._id), name: c.donor.name, businessName: 'Spice Hub' });
    assert.equal(rice.claimedBy.orgName, c.ngo.ngoProfile.orgName);
    assert.equal(rice.photo.url, 'https://fake.storage.test/rice.jpg');
    assert.ok(rice.times.createdAt && rice.times.bestBefore);
  });

  it('filters: status, city (case-insensitive), donorId, ngoId, q', async () => {
    assert.deepEqual(ids(await list('?status=CLAIMED')), [String(d.rice._id)]);
    assert.deepEqual(ids(await list('?city=surat')), [String(d.surat._id)]);
    assert.deepEqual(ids(await list(`?donorId=${c.donor2._id}`)).sort(), [d.surat, d.old].map((x) => String(x._id)).sort());
    assert.deepEqual(ids(await list(`?ngoId=${c.ngo._id}`)), [String(d.rice._id)]);
    assert.deepEqual(ids(await list('?q=BIRYANI')), [String(d.biryani._id)]);
  });

  it('q is matched literally: ".*" and "(a+)+" are text, not patterns', async () => {
    assert.deepEqual(ids(await list(`?q=${encodeURIComponent('.*')}`)), [String(d.surat._id)]);
    assert.deepEqual(ids(await list(`?q=${encodeURIComponent('(a+)+')}`)), [String(d.surat._id)]);
    assert.deepEqual(ids(await list(`?q=${encodeURIComponent('r.ce')}`)), []);
  });

  it('date range uses India-time days (from = start of day, to = end of day)', async () => {
    assert.deepEqual(ids(await list('?from=2026-12-01&to=2026-12-01')), [String(d.surat._id)]);
    assert.deepEqual(ids(await list('?from=2026-11-30&to=2026-11-30')), [String(d.old._id)]);
    assert.deepEqual(ids(await list('?from=2026-11-15&to=2026-11-30&sort=oldest')), [d.rice, d.old].map((x) => String(x._id)));
    assert.deepEqual(ids(await list('?to=2026-11-10')), [String(d.biryani._id)]);
  });

  it('sort=oldest and sort=bestBefore; pagination', async () => {
    assert.equal(ids(await list('?sort=oldest'))[0], String(d.biryani._id));
    assert.equal((await list('?sort=bestBefore')).status, 200);
    const page2 = (await list('?limit=3&page=2')).body.data;
    assert.equal(page2.items.length, 1);
    assert.equal(page2.pagination.totalPages, 2);
  });

  it('bad queries -> 400', async () => {
    for (const q of [
      '?from=2026-12-02&to=2026-12-01',
      '?from=2025-01-01&to=2026-01-02',
      '?from=2026-13-01',
      '?from=yesterday',
      '?limit=51',
      '?status=GONE',
      '?status[$ne]=x',
      '?donorId=abc',
      '?q=a',
      `?q=${'x'.repeat(51)}`,
      '?sort=-createdAt',
      '?unknown=1',
    ]) {
      assert.equal((await list(q)).status, 400, q);
    }
    assert.equal((await list('?from=2025-12-01&to=2026-12-01')).status, 200, '366 days is allowed');
  });

  // ---------------- detail ----------------
  it('detail: all moderation context, donor + NGO contact, claim history, reports, distribution', async () => {
    const res = await get(`/api/admin/donations/${d.rice._id}`);
    assert.equal(res.status, 200, res.text);
    const x = res.body.data;
    assert.equal(x.summary, 'Jeera rice');
    assert.equal(x.donor.email, c.donor.email);
    assert.equal(x.donor.phone, '9500000001');
    assert.equal(x.donor.category, 'RESTAURANT');
    assert.equal(x.ngo.orgName, c.ngo.ngoProfile.orgName);
    assert.equal(x.ngo.email, c.ngo.email);
    assert.equal(x.ngo.strikes, 1);
    assert.equal(x.ngo.isActive, true);
    assert.deepEqual(x.photos.map((p) => p.url), ['https://fake.storage.test/rice.jpg']);
    assert.equal(x.claimHistory[0].action, CLAIM_ACTIONS.CLAIMED);
    assert.equal(x.claimHistory[0].ngo.name, c.ngo.ngoProfile.orgName);
    assert.equal(x.reports.length, 1);
    assert.equal(x.reports[0].reason, 'SPOILED_FOOD');
    assert.ok(x.location.lat && x.location.lng);
    assert.equal(x.cancellation, null);

    const served = (await get(`/api/admin/donations/${d.surat._id}`)).body.data;
    assert.deepEqual(served.distribution, {
      beneficiariesCount: 40,
      note: 'Served at the night shelter',
      photo: { url: 'https://fake.storage.test/served.jpg' },
    });
  });

  it('deep scan: no OTP data, passwords, tokens or storage ids in list or detail', async () => {
    const users = await User.find().select('+password').lean();
    const rice = await Donation.findById(d.rice._id).select('+pickupOtpHash').lean();
    for (const res of [await list(), await get(`/api/admin/donations/${d.rice._id}`), await get(`/api/admin/donations/${d.surat._id}`)]) {
      const keys = keysIn(res.body);
      for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `has ${k}`);
      for (const secret of [rice.pickupOtpHash, ...users.map((u) => u.password), 'storage/secret-rice', 'storage/secret-served']) {
        assert.ok(!res.text.includes(secret), 'leaked a secret value');
      }
      assert.ok(!keys.has('otpGeneratedAt'));
    }
  });

  it('detail: unknown id 404, malformed id 400, any query 400', async () => {
    assert.equal((await get('/api/admin/donations/64b7f0c2a1b2c3d4e5f60718')).status, 404);
    assert.equal((await get('/api/admin/donations/abc')).status, 400);
    assert.equal((await get(`/api/admin/donations/${d.rice._id}?select=password`)).status, 400);
  });

  it('access: no token 401; donor / NGO / suspended admin 403 (list and detail)', async () => {
    for (const path of ['/api/admin/donations', `/api/admin/donations/${d.rice._id}`]) {
      assert.equal((await get(path, null)).status, 401);
      for (const user of [c.donor, c.ngo, c.suspendedAdmin]) assert.equal((await get(path, user)).status, 403);
    }
  });
});
