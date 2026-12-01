import { ImpactStat } from '../models/ImpactStat.js';
import { User } from '../models/User.js';
import { MonthlyImpactRun, MONTHLY_RUN_STATUS as RUN } from '../models/MonthlyImpactRun.js';
import { MonthlyDigest, DIGEST_KINDS as KIND } from '../models/MonthlyDigest.js';
import { ApiError } from '../utils/ApiError.js';
import { sendEmail, isEmailEnabled } from '../utils/email.js';
import { notify, notifyMany } from './notification.service.js';
import { currentImpactMonth, getTopPerformersInternal, lastMonths } from './impact.service.js';
import { IMPACT_SCOPES as SCOPE, NOTIFICATION_TYPES, ROLES, USER_TYPES } from '../constants/index.js';

// Monthly leaderboard + impact digests (task 14). Owner: Jay.
//
// Runs once a month (06:00 IST on the 1st) for the PREVIOUS calendar month (India time).
// Safe to run twice and safe after a crash:
//   - MonthlyImpactRun (unique month) is the run lock: a DONE month is skipped, a FAILED or
//     stale RUNNING month (older than 1 hour) can be taken over.
//   - MonthlyDigest (unique month + user + kind) is written BEFORE anything is sent, so a re-run
//     only reaches people who were not reached yet. Nobody is ever told twice.
// Monthly impact digests (in-app + email) go ONLY to active contributors with a confirmed email
// (emailVerifiedAt, task 15); unconfirmed accounts get no digest at all. Top-3 thank-yous are
// in-app only and go to every active top performer.

const STALE_RUN_MS = 60 * 60 * 1000;
const BATCH_SIZE = 50;
const EMAIL_CONCURRENCY = 5;
const TOP_NOTIFIED = 3;
const RANK_SHOWN = 10;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// ---- Mail delivery (test seam, like setVerificationMailerForTests) ----
let testMailer = null;

/**
 * Tests only: { enabled: boolean, send: (message, index) => any }. Pass null for real email.
 * A send that throws an error with `abortRun: true` simulates a crash (the run stops).
 */
export const setMonthlyMailerForTests = (mailer) => {
  testMailer = mailer;
};

const mailer = () => testMailer ?? { enabled: isEmailEnabled(), send: (message) => sendEmail(message) };

// ---- Small helpers ----

const fmt = (n, digits = 0) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: digits });

/** "2026-11" -> "November 2026". */
export const monthLabel = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** Escape a user-provided value for HTML email bodies. */
export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const isDuplicateKey = (err) => err?.code === 11000;

/** Title case for the normalized (lowercase) city key: "navi mumbai" -> "Navi Mumbai". */
const cityLabel = (key) => String(key ?? '').replace(/\b\w/g, (c) => c.toUpperCase());

const greetingName = (user) => user.ngoProfile?.orgName || user.donorProfile?.businessName || user.name;

/**
 * Which month to report on: the previous calendar month (India time), or `month` (dev script),
 * which must be a finished month (before the current one).
 * @throws {ApiError} 400 bad or not-yet-finished month
 */
export const resolveMonth = ({ now = new Date(), month } = {}) => {
  if (month === undefined) return lastMonths(2, now)[0];
  if (!MONTH_RE.test(month)) throw ApiError.badRequest('Month must be YYYY-MM');
  if (month >= currentImpactMonth(now)) throw ApiError.badRequest('Only a finished month can be reported (not the current or a future one)');
  return month;
};

/**
 * Claim the month: insert the run, or take over a FAILED / stale RUNNING one.
 * @returns {Promise<object|null>} the run, or null when another run holds it or it is DONE
 */
const claimRun = async (month) => {
  const startedAt = new Date();
  try {
    return await MonthlyImpactRun.create({ month, status: RUN.RUNNING, startedAt });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
  return MonthlyImpactRun.findOneAndUpdate(
    {
      month,
      $or: [{ status: RUN.FAILED }, { status: RUN.RUNNING, startedAt: { $lt: new Date(startedAt.getTime() - STALE_RUN_MS) } }],
    },
    { $set: { status: RUN.RUNNING, startedAt }, $unset: { finishedAt: 1, error: 1 }, $inc: { attempts: 1 } },
    { returnDocument: 'after' }
  );
};

/** Record that `user` gets `kind` for `month`. false = already done earlier (skip). */
const claimDigest = async (month, user, kind) => {
  try {
    await MonthlyDigest.create({ month, user, kind });
    return true;
  } catch (err) {
    if (isDuplicateKey(err)) return false;
    throw err;
  }
};

/**
 * Run `worker` over `items` with at most `limit` in flight. After the first error no new item
 * starts; the ones already running finish, then the error is rethrown (nothing keeps running
 * in the background after a failed run).
 */
const withConcurrency = async (items, limit, worker) => {
  let next = 0;
  let firstError = null;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !firstError) {
      const index = next;
      next += 1;
      try {
        await worker(items[index], index);
      } catch (err) {
        firstError ??= err;
      }
    }
  });
  await Promise.all(runners);
  if (firstError) throw firstError;
};

// ---- Email content ----

/**
 * Plain-text + HTML monthly email. Every user-provided value is escaped in the HTML.
 * @returns {{ subject: string, text: string, html: string }}
 */
export const buildDigestEmail = ({ user, month, stat, allTime, rank }) => {
  const label = monthLabel(month);
  const name = greetingName(user);
  const who = user.userType === USER_TYPES.NGO ? 'NGO' : 'donor';
  const rankLine = rank ? `You were #${rank} ${who} on FoodBridge this month.` : '';
  const lines = [
    `Hello ${name},`,
    '',
    `Here is your FoodBridge impact for ${label}:`,
    `- Meals saved: ${fmt(stat.mealsSaved)}`,
    `- Food saved: ${fmt(stat.kgSaved, 2)} kg`,
    `- CO2 avoided (estimate): ${fmt(stat.co2AvoidedKg, 2)} kg`,
    rankLine,
    '',
    `All time: ${fmt(allTime.mealsSaved)} meals, ${fmt(allTime.kgSaved, 2)} kg of food, ${fmt(allTime.co2AvoidedKg, 2)} kg CO2 avoided.`,
    '',
    'Thank you for making sure good food reaches people, not bins.',
    'The FoodBridge team',
  ].filter((l, i, all) => !(l === '' && all[i - 1] === ''));
  const cell = 'padding:6px 12px;border-bottom:1px solid #e3e8e4';
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f1a14;line-height:1.5">
<p>Hello ${escapeHtml(name)},</p>
<p>Here is your FoodBridge impact for <strong>${escapeHtml(label)}</strong>:</p>
<table style="border-collapse:collapse">
<tr><td style="${cell}">Meals saved</td><td style="${cell};text-align:right"><strong>${escapeHtml(fmt(stat.mealsSaved))}</strong></td></tr>
<tr><td style="${cell}">Food saved</td><td style="${cell};text-align:right">${escapeHtml(fmt(stat.kgSaved, 2))} kg</td></tr>
<tr><td style="${cell}">CO&#8322; avoided (estimate)</td><td style="${cell};text-align:right">${escapeHtml(fmt(stat.co2AvoidedKg, 2))} kg</td></tr>
</table>
${rankLine ? `<p><strong>${escapeHtml(rankLine)}</strong></p>` : ''}
<p>All time: ${escapeHtml(fmt(allTime.mealsSaved))} meals, ${escapeHtml(fmt(allTime.kgSaved, 2))} kg of food, ${escapeHtml(fmt(allTime.co2AvoidedKg, 2))} kg CO&#8322; avoided.</p>
<p>Thank you for making sure good food reaches people, not bins.<br>The FoodBridge team</p>
</body></html>`;
  return { subject: `Your FoodBridge impact for ${label}`, text: lines.join('\n'), html };
};

// ---- The job ----

/**
 * Monthly leaderboard + impact digests for one finished month.
 * @param {{ now?: Date, month?: string }} [opts] month: dev script only (a finished month)
 * @returns {Promise<object>} { skipped: true, month, status } or the run stats
 * @throws {ApiError} 400 bad month; any unexpected error (the run is marked FAILED first)
 */
export const runMonthlyLeaderboard = async ({ now = new Date(), month } = {}) => {
  const target = resolveMonth({ now, month });
  const run = await claimRun(target);
  if (!run) {
    const existing = await MonthlyImpactRun.findOne({ month: target }).select('status').lean();
    return { skipped: true, month: target, status: existing?.status ?? null };
  }

  const started = Date.now();
  const stats = {
    month: target,
    topNotified: 0,
    digestsSent: 0,
    emailsSent: 0,
    emailsFailed: 0,
    skippedAlreadySent: 0,
    skippedUnverified: 0,
    adminsNotified: 0,
    durationMs: 0,
  };
  const label = monthLabel(target);

  try {
    const mail = mailer();

    // 1) Top 3 donors and top 3 NGOs ("you", so households are fine).
    const ranks = new Map(); // userId -> rank in the top 10 of their type
    for (const type of [USER_TYPES.DONOR, USER_TYPES.NGO]) {
      const top = await getTopPerformersInternal({ month: target, type, limit: RANK_SHOWN });
      for (const row of top) ranks.set(row.userId, row.rank);
      for (const row of top.slice(0, TOP_NOTIFIED)) {
        if (!(await claimDigest(target, row.userId, KIND.TOP_PERFORMER))) {
          stats.skippedAlreadySent += 1;
          continue;
        }
        await notify(row.userId, {
          type: NOTIFICATION_TYPES.MONTHLY_IMPACT,
          title: `You were #${row.rank} ${type === USER_TYPES.NGO ? 'NGO' : 'donor'} in ${label}`,
          message: `You were #${row.rank} ${type === USER_TYPES.NGO ? 'NGO' : 'donor'} on FoodBridge in ${label} — ${fmt(row.mealsSaved)} meals saved. Thank you!`,
        });
        stats.topNotified += 1;
      }
    }

    // 2) Everyone who saved food this month, is active and has a confirmed email: in-app digest + email.
    const cursor = ImpactStat.find({ scope: SCOPE.USER, month: target, mealsSaved: { $gt: 0 } })
      .select('refId userType mealsSaved kgSaved co2AvoidedKg')
      .sort({ mealsSaved: -1, refId: 1 })
      .lean()
      .cursor({ batchSize: BATCH_SIZE });

    let batch = [];
    let emailIndex = 0;
    const flush = async () => {
      if (!batch.length) return;
      const ids = batch.map((s) => s.refId);
      const [users, allTimeRows] = await Promise.all([
        User.find({ _id: { $in: ids }, role: ROLES.USER, isActive: true })
          .select('name email userType emailVerifiedAt ngoProfile.orgName donorProfile.businessName')
          .lean(),
        ImpactStat.find({ scope: SCOPE.USER, month: 'ALL', refId: { $in: ids } }).select('refId mealsSaved kgSaved co2AvoidedKg').lean(),
      ]);
      const usersById = new Map(users.map((u) => [String(u._id), u]));
      const allTimeById = new Map(allTimeRows.map((a) => [a.refId, a]));

      // One person at a time per worker (at most EMAIL_CONCURRENCY in flight):
      // claim ("already sent?") -> in-app digest -> email to a confirmed address.
      // Suspended / gone: nothing. Unconfirmed email: nothing either (strict rule), but counted.
      const people = [];
      for (const stat of batch) {
        const user = usersById.get(stat.refId);
        if (!user) continue;
        if (!user.emailVerifiedAt) {
          stats.skippedUnverified += 1;
          continue;
        }
        people.push({ stat, user });
      }
      batch = [];
      await withConcurrency(people, EMAIL_CONCURRENCY, async ({ stat, user }) => {
        if (!(await claimDigest(target, user._id, KIND.MONTHLY_IMPACT))) {
          stats.skippedAlreadySent += 1;
          return;
        }
        const rank = ranks.get(stat.refId);
        await notify(user._id, {
          type: NOTIFICATION_TYPES.MONTHLY_IMPACT,
          title: `Your impact in ${label}`,
          message: `${fmt(stat.mealsSaved)} meals and ${fmt(stat.kgSaved, 2)} kg of food saved, about ${fmt(stat.co2AvoidedKg, 2)} kg CO2 avoided.${rank ? ` You were #${rank} this month.` : ''} Thank you!`,
        });
        stats.digestsSent += 1;
        if (!mail.enabled || !user.email) return;

        const allTime = allTimeById.get(stat.refId) ?? stat;
        const message = { to: user.email, ...buildDigestEmail({ user, month: target, stat, allTime, rank }) };
        const index = emailIndex;
        emailIndex += 1;
        try {
          await mail.send(message, index);
          stats.emailsSent += 1;
          await MonthlyDigest.updateOne({ month: target, user: user._id, kind: KIND.MONTHLY_IMPACT }, { $set: { emailed: true } });
        } catch (err) {
          if (err?.abortRun) throw err; // tests only: simulated crash of the whole run
          stats.emailsFailed += 1;
          console.error(`monthly digest email failed for user ${user._id}: ${err.message}`);
        }
      });
    };

    for await (const stat of cursor) {
      batch.push(stat);
      if (batch.length >= BATCH_SIZE) await flush();
    }
    await flush();

    // 3) Admin summary.
    const [global, cities, active] = await Promise.all([
      ImpactStat.findOne({ scope: SCOPE.GLOBAL, month: target }).select('mealsSaved kgSaved co2AvoidedKg donationsCount').lean(),
      ImpactStat.find({ scope: SCOPE.CITY, month: target }).select('refId mealsSaved').sort({ mealsSaved: -1, refId: 1 }).limit(1).lean(),
      ImpactStat.aggregate([
        { $match: { scope: SCOPE.USER, month: target, mealsSaved: { $gt: 0 } } },
        { $group: { _id: '$userType', n: { $sum: 1 } } },
      ]),
    ]);
    const counts = Object.fromEntries(active.map((a) => [a._id, a.n]));
    const admins = await User.find({ role: ROLES.ADMIN, isActive: true }).select('_id').lean();
    const adminIds = [];
    for (const admin of admins) {
      if (await claimDigest(target, admin._id, KIND.ADMIN_SUMMARY)) adminIds.push(admin._id);
      else stats.skippedAlreadySent += 1;
    }
    if (adminIds.length) {
      await notifyMany(adminIds, {
        type: NOTIFICATION_TYPES.MONTHLY_IMPACT,
        title: `FoodBridge in ${label}`,
        message: `${fmt(global?.mealsSaved)} meals, ${fmt(global?.kgSaved, 2)} kg of food and about ${fmt(global?.co2AvoidedKg, 2)} kg CO2 saved from ${fmt(global?.donationsCount)} donations. Active donors: ${counts[USER_TYPES.DONOR] ?? 0}, active NGOs: ${counts[USER_TYPES.NGO] ?? 0}. Top city: ${cities[0] ? cityLabel(cities[0].refId) : 'none'}.`,
      });
      stats.adminsNotified = adminIds.length;
    }

    stats.durationMs = Date.now() - started;
    await MonthlyImpactRun.updateOne({ _id: run._id }, { $set: { status: RUN.DONE, finishedAt: new Date(), stats } });
    return stats;
  } catch (err) {
    stats.durationMs = Date.now() - started;
    await MonthlyImpactRun.updateOne(
      { _id: run._id },
      { $set: { status: RUN.FAILED, finishedAt: new Date(), stats, error: String(err.message).slice(0, 500) } }
    ).catch(() => {});
    throw err;
  }
};

/** The most recently started run (RUNNING, DONE or FAILED), for the admin overview. */
export const getLastMonthlyRun = async () => {
  const run = await MonthlyImpactRun.findOne().sort({ startedAt: -1 }).select('month status startedAt finishedAt stats error').lean();
  return run
    ? { month: run.month, status: run.status, startedAt: run.startedAt, finishedAt: run.finishedAt ?? null, stats: run.stats ?? null, error: run.error ?? null }
    : null;
};

