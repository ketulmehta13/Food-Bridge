import { Donation } from '../models/Donation.js';
import { ClaimHistory } from '../models/ClaimHistory.js';
import { User } from '../models/User.js';
import { CLAIM_ACTIONS, DONATION_STATUS as S, ROLES, USER_TYPES } from '../constants/index.js';

// Admin analytics. Owner: Jay. Aggregation pipelines only (never loads whole collections).
// Buckets are calendar days / Monday-weeks / months in India time (Asia/Kolkata), with empty
// buckets filled with 0 in code so charts always get a complete series.

export const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60 * 1000; // India has no daylight saving: always UTC+05:30
const MINUTE_MS = 60 * 1000;
const pad = (n) => String(n).padStart(2, '0');

/** Calendar parts of an instant in India time (month 0-based, weekday 0 = Sunday). */
const istParts = (date) => {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth(),
    d: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
};

/** The instant of midnight in India for a calendar day (month 0-based; overflow allowed). */
export const istMidnight = (y, m, d) => new Date(Date.UTC(y, m, d) - IST_OFFSET_MS);

/** Midnight (India time) of the day that contains `date`. */
export const istDayStart = (date = new Date()) => {
  const p = istParts(date);
  return istMidnight(p.y, p.m, p.d);
};

/** "YYYY-MM-DD" of an instant in India time. */
export const istDayKey = (date) => {
  const p = istParts(date);
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
};

/** "YYYY-MM-DD" (an India-time day) -> the instant that day starts. */
export const istDayFromKey = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return istMidnight(y, m - 1, d);
};

const RANGES = {
  '30d': { unit: 'day', count: 30 },
  '90d': { unit: 'week', count: 13 },
  '12m': { unit: 'month', count: 12 },
};

/**
 * The buckets of a range, oldest first: [{ key: 'YYYY-MM-DD', start: Date }], plus the unit.
 * 30d = the last 30 days incl. today; 90d = the last 13 Monday-weeks incl. this one;
 * 12m = the last 12 months incl. this one.
 */
export const bucketsFor = (range, now = new Date()) => {
  const { unit, count } = RANGES[range];
  const p = istParts(now);
  const starts = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    if (unit === 'day') starts.push(istMidnight(p.y, p.m, p.d - i));
    else if (unit === 'week') {
      const mondayOffset = (p.weekday + 6) % 7;
      starts.push(istMidnight(p.y, p.m, p.d - mondayOffset - 7 * i));
    } else starts.push(istMidnight(p.y, p.m - i, 1));
  }
  return { unit, buckets: starts.map((start) => ({ key: istDayKey(start), start })) };
};

/** Mongo expression: the bucket key ("YYYY-MM-DD" of the bucket start, India time) of a date field. */
const bucketKey = (field, unit) => ({
  $dateToString: {
    format: '%Y-%m-%d',
    timezone: TIMEZONE,
    date: { $dateTrunc: { date: field, unit, binSize: 1, timezone: TIMEZONE, startOfWeek: 'monday' } },
  },
});

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Everything the analytics page shows for one range.
 * @param {{ range: '30d'|'90d'|'12m' }} query validated query
 * @param {Date} [now] for tests
 */
export const getAnalytics = async ({ range }, now = new Date()) => {
  const { unit, buckets } = bucketsFor(range, now);
  const start = buckets[0].start;
  const keys = buckets.map((b) => b.key);
  const finalStatuses = [S.DISTRIBUTED, S.EXPIRED, S.CANCELLED];

  const [posted, saved, outcomes, claimTimes, pickupTimes, cities, newUsers, noShows] = await Promise.all([
    // Donations posted per bucket, split by their current (final) status.
    Donation.aggregate([
      { $match: { createdAt: { $gte: start, $lte: now } } },
      { $group: { _id: { b: bucketKey('$createdAt', unit), s: '$status' }, n: { $sum: 1 } } },
    ]),
    // Meals and kg saved per bucket (distributed food, same rule as the impact counters).
    Donation.aggregate([
      { $match: { status: S.DISTRIBUTED, distributedAt: { $gte: start, $lte: now } } },
      {
        $group: {
          _id: bucketKey('$distributedAt', unit),
          meals: { $sum: '$totalServings' },
          kg: { $sum: '$estimatedWeightKg' },
          count: { $sum: 1 },
        },
      },
    ]),
    // Final outcomes of the donations posted in the range (fulfilment rate).
    Donation.aggregate([
      { $match: { createdAt: { $gte: start, $lte: now }, status: { $in: finalStatuses } } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    // Posted -> FIRST claim, for donations posted in the range.
    Donation.aggregate([
      { $match: { createdAt: { $gte: start, $lte: now } } },
      {
        $lookup: {
          from: ClaimHistory.collection.name,
          let: { id: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$donation', '$$id'] }, action: CLAIM_ACTIONS.CLAIMED } },
            { $sort: { at: 1 } },
            { $limit: 1 },
            { $project: { _id: 0, at: 1 } },
          ],
          as: 'firstClaim',
        },
      },
      { $unwind: '$firstClaim' },
      { $group: { _id: null, avgMs: { $avg: { $subtract: ['$firstClaim.at', '$createdAt'] } }, n: { $sum: 1 } } },
    ]),
    // Claim -> pickup, for pickups in the range.
    Donation.aggregate([
      { $match: { pickedUpAt: { $gte: start, $lte: now }, claimedAt: { $exists: true } } },
      { $group: { _id: null, avgMs: { $avg: { $subtract: ['$pickedUpAt', '$claimedAt'] } }, n: { $sum: 1 } } },
    ]),
    // Top 5 cities by meals saved.
    Donation.aggregate([
      { $match: { status: S.DISTRIBUTED, distributedAt: { $gte: start, $lte: now } } },
      { $group: { _id: { $ifNull: ['$address.city', 'Unknown'] }, meals: { $sum: '$totalServings' }, kg: { $sum: '$estimatedWeightKg' } } },
      { $sort: { meals: -1, _id: 1 } },
      { $limit: 5 },
    ]),
    // New donor / NGO accounts per bucket.
    User.aggregate([
      { $match: { role: ROLES.USER, createdAt: { $gte: start, $lte: now } } },
      { $group: { _id: { b: bucketKey('$createdAt', unit), t: '$userType' }, n: { $sum: 1 } } },
    ]),
    // NGO no-shows per bucket.
    ClaimHistory.aggregate([
      { $match: { action: CLAIM_ACTIONS.NO_SHOW, at: { $gte: start, $lte: now } } },
      { $group: { _id: bucketKey('$at', unit), n: { $sum: 1 } } },
    ]),
  ]);

  // ---- Fill every bucket (0 when there is no data) ----
  const statusList = Object.values(S);
  const donationsByStatus = keys.map((key) => ({
    bucket: key,
    ...Object.fromEntries(statusList.map((s) => [s, 0])),
    total: 0,
  }));
  const byKey = new Map(donationsByStatus.map((row) => [row.bucket, row]));
  for (const { _id, n } of posted) {
    const row = byKey.get(_id.b);
    if (!row) continue;
    row[_id.s] += n;
    row.total += n;
  }

  const savedByKey = new Map(saved.map((r) => [r._id, r]));
  const savedSeries = keys.map((key) => ({
    bucket: key,
    meals: savedByKey.get(key)?.meals ?? 0,
    kg: round2(savedByKey.get(key)?.kg ?? 0),
    distributed: savedByKey.get(key)?.count ?? 0,
  }));

  const usersSeries = keys.map((key) => ({ bucket: key, [USER_TYPES.DONOR]: 0, [USER_TYPES.NGO]: 0 }));
  const usersByKey = new Map(usersSeries.map((row) => [row.bucket, row]));
  for (const { _id, n } of newUsers) {
    const row = usersByKey.get(_id.b);
    if (row && _id.t in row) row[_id.t] += n;
  }

  const noShowsByKey = new Map(noShows.map((r) => [r._id, r.n]));
  const noShowSeries = keys.map((key) => ({ bucket: key, noShows: noShowsByKey.get(key) ?? 0 }));

  const outcome = Object.fromEntries(finalStatuses.map((s) => [s, 0]));
  for (const { _id, n } of outcomes) outcome[_id] = n;
  const closed = outcome[S.DISTRIBUTED] + outcome[S.EXPIRED] + outcome[S.CANCELLED];

  return {
    range,
    unit,
    timezone: TIMEZONE,
    from: start,
    to: now,
    buckets: keys,
    donationsByStatus,
    saved: savedSeries,
    totals: {
      posted: donationsByStatus.reduce((sum, r) => sum + r.total, 0),
      meals: savedSeries.reduce((sum, r) => sum + r.meals, 0),
      kg: round2(savedSeries.reduce((sum, r) => sum + r.kg, 0)),
      noShows: noShowSeries.reduce((sum, r) => sum + r.noShows, 0),
    },
    fulfilment: {
      distributed: outcome[S.DISTRIBUTED],
      expired: outcome[S.EXPIRED],
      cancelled: outcome[S.CANCELLED],
      rate: closed ? round2(outcome[S.DISTRIBUTED] / closed) : null,
    },
    averages: {
      minutesToClaim: claimTimes[0] ? round1(claimTimes[0].avgMs / MINUTE_MS) : null,
      claimsMeasured: claimTimes[0]?.n ?? 0,
      minutesToPickup: pickupTimes[0] ? round1(pickupTimes[0].avgMs / MINUTE_MS) : null,
      pickupsMeasured: pickupTimes[0]?.n ?? 0,
    },
    topCities: cities.map((c) => ({ city: c._id, meals: c.meals, kg: round2(c.kg) })),
    newUsers: usersSeries,
    noShows: noShowSeries,
  };
};
