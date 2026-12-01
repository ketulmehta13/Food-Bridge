import '../helpers/env.js';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { startDb, stopDb } from '../helpers/db.js';
import { createUser } from '../helpers/factories.js';
import { authHeaders } from '../helpers/auth.js';
import app from '../../src/app.js';
import { ImpactStat } from '../../src/models/ImpactStat.js';
import { Notification } from '../../src/models/Notification.js';
import { MonthlyImpactRun } from '../../src/models/MonthlyImpactRun.js';
import { MonthlyDigest } from '../../src/models/MonthlyDigest.js';
import {
  runMonthlyLeaderboard,
  resolveMonth,
  buildDigestEmail,
  setMonthlyMailerForTests,
} from '../../src/services/monthlyImpact.service.js';
import { listJobs } from '../../src/jobs/index.js';
import { IMPACT_SCOPES as SCOPE, NOTIFICATION_TYPES as T, ROLES, USER_TYPES } from '../../src/constants/index.js';

const MONTH = '2026-11';
const NOW = new Date('2026-12-01T00:30:00Z'); // 06:00 IST on 1 Dec
const VERIFIED = { emailVerifiedAt: new Date('2026-01-01T00:00:00Z') };
const EVIL = '<script>alert(1)</script>';

describe('monthly leaderboard + impact digests', () => {
  let u;
  let sent; // emails sent by the fake mailer

  /** Fake mailer: records every message; `failOn(i)` makes the i-th send (0-based) throw. */
  const useMailer = ({ enabled = true, failOn = () => null } = {}) => {
    sent = [];
    setMonthlyMailerForTests({
      enabled,
      send: async (message, index) => {
        const error = failOn(index);
        if (error) throw error;
        sent.push(message);
      },
    });
  };
  const monthly = (userId) => Notification.find({ user: userId, type: T.MONTHLY_IMPACT }).lean();

  before(async () => {
    await startDb();
    const donor = (extra = {}) => createUser(USER_TYPES.DONOR, { ...VERIFIED, ...extra });
    const ngo = (extra = {}) => createUser(USER_TYPES.NGO, { ...VERIFIED, ...extra });
    u = {
      d1: await donor({ donorProfile: { donorCategory: 'RESTAURANT', businessName: EVIL } }),
      d2: await donor({ donorProfile: { donorCategory: 'HOTEL', businessName: 'Hotel Two' } }),
      household: await donor({ donorProfile: { donorCategory: 'HOUSEHOLD' } }),
      d4: await donor(),
      n1: await ngo(),
      n2: await ngo(),
      n3: await ngo(),
      suspended: await donor({ isActive: false }),
      unverified: await createUser(USER_TYPES.DONOR), // no emailVerifiedAt
      zero: await donor(),
      admin: await createUser(ROLES.ADMIN),
      admin2: await createUser(ROLES.ADMIN),
      inactiveAdmin: await createUser(ROLES.ADMIN, { isActive: false }),
    };
    // November 2026 (meals): suspended has the most but is excluded everywhere.
    const rows = [
      ['d1', 'DONOR', 100], ['d2', 'DONOR', 80], ['household', 'DONOR', 60], ['d4', 'DONOR', 50],
      ['n1', 'NGO', 90], ['n2', 'NGO', 70], ['n3', 'NGO', 40],
      ['suspended', 'DONOR', 200], ['unverified', 'DONOR', 30], ['zero', 'DONOR', 0],
    ];
    await ImpactStat.insertMany([
      ...rows.map(([key, userType, meals]) => ({
        scope: SCOPE.USER, refId: String(u[key]._id), userType, month: MONTH,
        mealsSaved: meals, kgSaved: meals / 5, co2AvoidedKg: meals / 2, donationsCount: 1,
      })),
      ...rows.map(([key, userType, meals]) => ({
        scope: SCOPE.USER, refId: String(u[key]._id), userType, month: 'ALL',
        mealsSaved: meals * 3, kgSaved: (meals * 3) / 5, co2AvoidedKg: (meals * 3) / 2, donationsCount: 3,
      })),
      { scope: SCOPE.GLOBAL, refId: 'global', month: MONTH, mealsSaved: 720, kgSaved: 144, co2AvoidedKg: 360, donationsCount: 9 },
      { scope: SCOPE.CITY, refId: 'navi mumbai', month: MONTH, mealsSaved: 400 },
      { scope: SCOPE.CITY, refId: 'ahmedabad', month: MONTH, mealsSaved: 320 },
    ]);
  });
  after(async () => {
    setMonthlyMailerForTests(null);
    await stopDb();
  });
  beforeEach(async () => {
    await Promise.all([MonthlyImpactRun.deleteMany({}), MonthlyDigest.deleteMany({}), Notification.deleteMany({})]);
    useMailer();
  });

  // ---------------- month ----------------
  it('reports the previous month in India time', () => {
    assert.equal(resolveMonth({ now: NOW }), MONTH);
    assert.equal(resolveMonth({ now: new Date('2026-11-30T19:00:00Z') }), MONTH, '00:30 IST on 1 Dec is already December');
    assert.equal(resolveMonth({ now: new Date('2026-11-30T18:00:00Z') }), '2026-10', '23:30 IST on 30 Nov is still November');
    assert.equal(resolveMonth({ now: new Date('2027-01-01T00:30:00Z') }), '2026-12', 'across the year boundary');
  });

  it('a current, future or malformed month is rejected (nothing is sent)', async () => {
    for (const month of ['2026-12', '2027-01', '2026-13', 'last']) {
      await assert.rejects(runMonthlyLeaderboard({ now: NOW, month }), /Month must be|finished month/);
    }
    assert.equal(await MonthlyImpactRun.countDocuments(), 0);
  });

  // ---------------- a full run ----------------
  it('a full run: top 3 per type, digests only for active + email-confirmed contributors, admin summary', async () => {
    const stats = await runMonthlyLeaderboard({ now: NOW });
    assert.equal(stats.month, MONTH);
    assert.equal(stats.topNotified, 6);
    assert.equal(stats.digestsSent, 7, 'd1 d2 household d4 n1 n2 n3 (not the unverified donor)');
    assert.equal(stats.emailsSent, 7);
    assert.equal(stats.skippedUnverified, 1);
    assert.equal(stats.emailsFailed, 0);
    assert.equal(stats.adminsNotified, 2);
    assert.equal(stats.skippedAlreadySent, 0);

    const titles = async (key) => (await monthly(u[key]._id)).map((n) => n.title).sort();
    assert.deepEqual(await titles('d1'), ['You were #1 donor in November 2026', 'Your impact in November 2026']);
    assert.deepEqual(await titles('household'), ['You were #3 donor in November 2026', 'Your impact in November 2026']);
    assert.deepEqual(await titles('n2'), ['You were #2 NGO in November 2026', 'Your impact in November 2026']);
    assert.deepEqual(await titles('d4'), ['Your impact in November 2026'], 'rank 4: digest only');
    const top = (await monthly(u.household._id)).find((n) => n.title.startsWith('You were'));
    assert.equal(top.message, 'You were #3 donor on FoodBridge in November 2026 — 60 meals saved. Thank you!');
    assert.match((await monthly(u.d4._id))[0].message, /You were #4 this month/);

    assert.equal((await monthly(u.unverified._id)).length, 0, 'unverified email: no digest at all (strict rule)');
    assert.ok(!sent.some((m) => m.to === u.unverified.email), 'unverified: no email');
    assert.equal((await monthly(u.suspended._id)).length, 0, 'suspended: nothing');
    assert.ok(!sent.some((m) => m.to === u.suspended.email));
    assert.equal((await monthly(u.zero._id)).length, 0, '0 meals: nothing');

    const summary = await monthly(u.admin._id);
    assert.equal(summary.length, 1);
    assert.equal(summary[0].title, 'FoodBridge in November 2026');
    assert.match(summary[0].message, /720 meals/);
    assert.match(summary[0].message, /Active donors: 6, active NGOs: 3/);
    assert.match(summary[0].message, /Top city: Navi Mumbai/);
    assert.equal((await monthly(u.inactiveAdmin._id)).length, 0);

    const run = await MonthlyImpactRun.findOne({ month: MONTH }).lean();
    assert.equal(run.status, 'DONE');
    assert.equal(run.stats.digestsSent, 7);
    assert.ok(run.finishedAt);
  });

  it('email content: month numbers, all-time totals, rank; HTML escapes names', async () => {
    await runMonthlyLeaderboard({ now: NOW });
    const mail = sent.find((m) => m.to === u.d1.email);
    assert.equal(mail.subject, 'Your FoodBridge impact for November 2026');
    assert.match(mail.text, /Meals saved: 100/);
    assert.match(mail.text, /All time: 300 meals/);
    assert.match(mail.text, /You were #1 donor/);
    assert.ok(!mail.html.includes(EVIL), 'raw script tag must not appear in the HTML');
    assert.ok(mail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    const html = buildDigestEmail({
      user: { name: '"Bob" & <b>', userType: 'DONOR' }, month: MONTH,
      stat: { mealsSaved: 1, kgSaved: 1, co2AvoidedKg: 1 }, allTime: { mealsSaved: 1, kgSaved: 1, co2AvoidedKg: 1 },
    }).html;
    assert.ok(html.includes('&quot;Bob&quot; &amp; &lt;b&gt;'));
  });

  // ---------------- idempotency ----------------
  it('a second run is skipped: no new notifications or emails', async () => {
    await runMonthlyLeaderboard({ now: NOW });
    const notifications = await Notification.countDocuments();
    const emails = sent.length;
    const again = await runMonthlyLeaderboard({ now: NOW });
    assert.deepEqual(again, { skipped: true, month: MONTH, status: 'DONE' });
    assert.equal(await Notification.countDocuments(), notifications);
    assert.equal(sent.length, emails);
  });

  it('two parallel runs: exactly one does the work', async () => {
    const results = await Promise.all([runMonthlyLeaderboard({ now: NOW }), runMonthlyLeaderboard({ now: NOW })]);
    assert.equal(results.filter((r) => r.skipped).length, 1);
    assert.equal(sent.length, 7);
    assert.equal((await monthly(u.d1._id)).length, 2);
  });

  it('a RUNNING run younger than 1 hour blocks; an older one is taken over', async () => {
    await MonthlyImpactRun.create({ month: MONTH, status: 'RUNNING', startedAt: new Date(Date.now() - 10 * 60 * 1000) });
    assert.equal((await runMonthlyLeaderboard({ now: NOW })).skipped, true);
    await MonthlyImpactRun.updateOne({ month: MONTH }, { startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) });
    const stats = await runMonthlyLeaderboard({ now: NOW });
    assert.equal(stats.digestsSent, 7);
    assert.equal((await MonthlyImpactRun.findOne({ month: MONTH }).lean()).attempts, 2);
  });

  it('crash mid-run -> FAILED; the re-run reaches only people not reached yet (no duplicates)', async () => {
    useMailer({ failOn: (i) => (i === 2 ? Object.assign(new Error('process crashed'), { abortRun: true }) : null) });
    await assert.rejects(runMonthlyLeaderboard({ now: NOW }), /process crashed/);
    const failed = await MonthlyImpactRun.findOne({ month: MONTH }).lean();
    assert.equal(failed.status, 'FAILED');
    assert.equal(failed.error, 'process crashed');
    const reachedFirst = await MonthlyDigest.countDocuments({ month: MONTH, kind: 'MONTHLY_IMPACT' });
    assert.ok(reachedFirst >= 3 && reachedFirst < 7, `reached before the crash: ${reachedFirst}`);
    const firstEmails = sent.map((m) => m.to);

    useMailer();
    const stats = await runMonthlyLeaderboard({ now: NOW });
    assert.equal(stats.digestsSent, 7 - reachedFirst, 'only the people not reached before');
    assert.equal(stats.skippedAlreadySent, reachedFirst + 6, 'digests already sent + the 6 top-performer notices');
    const allEmails = [...firstEmails, ...sent.map((m) => m.to)];
    assert.equal(new Set(allEmails).size, allEmails.length, 'nobody emailed twice');
    for (const key of ['d1', 'd2', 'household', 'd4', 'n1', 'n2', 'n3']) {
      const digests = (await monthly(u[key]._id)).filter((n) => n.title.startsWith('Your impact'));
      assert.equal(digests.length, 1, `${key}: exactly one digest`);
    }
    assert.equal((await MonthlyImpactRun.findOne({ month: MONTH }).lean()).status, 'DONE');
  });

  it('one email failing (not a crash): the others are still sent; emailsFailed counted', async () => {
    useMailer({ failOn: (i) => (i === 1 ? new Error('mailbox full') : null) });
    const stats = await runMonthlyLeaderboard({ now: NOW });
    assert.equal(stats.emailsSent, 6);
    assert.equal(stats.emailsFailed, 1);
    assert.equal(stats.digestsSent, 7);
  });

  it('SMTP disabled: in-app notifications only, emailsSent 0', async () => {
    useMailer({ enabled: false });
    const stats = await runMonthlyLeaderboard({ now: NOW });
    assert.equal(stats.digestsSent, 7);
    assert.equal(stats.emailsSent, 0);
    assert.equal(sent.length, 0);
  });

  it('a month without any impact: DONE with zeros (admins still get the summary)', async () => {
    const stats = await runMonthlyLeaderboard({ now: NOW, month: '2026-05' });
    assert.equal(stats.topNotified, 0);
    assert.equal(stats.digestsSent, 0);
    assert.equal(stats.emailsSent, 0);
    assert.equal((await MonthlyImpactRun.findOne({ month: '2026-05' }).lean()).status, 'DONE');
    assert.match((await monthly(u.admin._id))[0].message, /^0 meals/);
  });

  // ---------------- wiring ----------------
  it('scheduler: existing jobs unchanged, monthly job at 06:00 on the 1st in Asia/Kolkata', () => {
    assert.deepEqual(listJobs({ details: true }), [
      { name: 'expireDonations', schedule: '*/5 * * * *', timezone: null },
      { name: 'detectNoShows', schedule: '*/5 * * * *', timezone: null },
      { name: 'pickupReminders', schedule: '*/5 * * * *', timezone: null },
      { name: 'monthlyLeaderboard', schedule: '0 6 1 * *', timezone: 'Asia/Kolkata' },
    ]);
  });

  it('admin overview shows the last run; still admin-only', async () => {
    await runMonthlyLeaderboard({ now: NOW });
    const res = await request(app).get('/api/admin/overview').set(authHeaders(u.admin));
    assert.equal(res.status, 200, res.text);
    const run = res.body.data.lastMonthlyRun;
    assert.equal(run.month, MONTH);
    assert.equal(run.status, 'DONE');
    assert.equal(run.stats.digestsSent, 7);
    assert.equal((await request(app).get('/api/admin/overview').set(authHeaders(u.d1))).status, 403);
    assert.equal((await request(app).get('/api/admin/overview')).status, 401);
  });
});
