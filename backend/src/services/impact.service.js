import mongoose from 'mongoose';
import { Donation } from '../models/Donation.js';
import { ImpactStat } from '../models/ImpactStat.js';
import { User } from '../models/User.js';
import {
  DONATION_STATUS,
  DONOR_CATEGORIES,
  IMPACT_FACTORS,
  IMPACT_SCOPES as SCOPE,
  USER_TYPES,
} from '../constants/index.js';

// Impact numbers (meals, kg, CO2) for users, cities and the whole platform.
// Shared by donor and NGO code. Counting happens once per DISTRIBUTED donation (recordImpact);
// dashboards only read the pre-computed ImpactStat documents.

const TIME_ZONE = 'Asia/Kolkata';
const ALL = 'ALL';
const GLOBAL_REF = 'global';

const monthFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
});

/** "YYYY-MM" of a date in India time (the calendar month users see). */
export const toImpactMonth = (date) => {
  const parts = monthFormat.formatToParts(new Date(date));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}`;
};

/** Current "YYYY-MM" in India time. */
export const currentImpactMonth = (now = new Date()) => toImpactMonth(now);

/** The last `n` months ending with the current one, oldest first. */
export const lastMonths = (n, now = new Date()) => {
  const [year, month] = currentImpactMonth(now).split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (n - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
};

/** City key for grouping: trimmed, single spaces, lowercase. */
export const normalizeCity = (city) =>
  String(city ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Impact of one donation (estimates, see IMPACT_FACTORS). */
const impactOf = (donation) => {
  const kg = round2(donation.estimatedWeightKg);
  return {
    mealsSaved: donation.totalServings ?? 0,
    kgSaved: kg,
    co2AvoidedKg: round2(kg * IMPACT_FACTORS.CO2_KG_PER_KG_FOOD),
    donationsCount: 1,
  };
};

/**
 * The (up to) 8 ImpactStat keys a distributed donation counts towards:
 * donor, NGO, city and global, each for its month and for "ALL".
 * Shared by recordImpact (incremental) and rebuildImpactStats (full recompute).
 */
const impactTargets = (donation) => {
  const months = [toImpactMonth(donation.distributedAt ?? donation.updatedAt ?? new Date()), ALL];
  const owners = [{ scope: SCOPE.GLOBAL, refId: GLOBAL_REF }];
  if (donation.donor) owners.push({ scope: SCOPE.USER, refId: String(donation.donor), userType: USER_TYPES.DONOR });
  if (donation.claimedBy) owners.push({ scope: SCOPE.USER, refId: String(donation.claimedBy), userType: USER_TYPES.NGO });
  const city = normalizeCity(donation.address?.city);
  if (city) owners.push({ scope: SCOPE.CITY, refId: city });
  return owners.flatMap((owner) => months.map((month) => ({ ...owner, month })));
};

const IMPACT_FIELDS = 'donor claimedBy totalServings estimatedWeightKg address.city distributedAt updatedAt status';

/**
 * Count a DISTRIBUTED donation in the impact stats, exactly once.
 * First atomically marks the donation (impactRecordedAt); only the caller that wins the mark
 * writes the counters (one bulkWrite of upserts). Pass the distribute transaction's session so
 * the status change and the counters commit together.
 *
 * @param {{ _id: string }} donation  the distributed donation (only _id is trusted; values are re-read)
 * @param {{ session?: import('mongoose').ClientSession }} [opts]
 * @returns {Promise<{ recorded: false } | { recorded: true, month: string, mealsSaved: number,
 *   kgSaved: number, co2AvoidedKg: number }>} never throws for "already counted / not distributed"
 */
export const recordImpact = async (donation, { session } = {}) => {
  if (!donation?._id || !mongoose.isValidObjectId(donation._id)) return { recorded: false };

  const marked = await Donation.findOneAndUpdate(
    { _id: donation._id, status: DONATION_STATUS.DISTRIBUTED, impactRecordedAt: { $exists: false } },
    { $set: { impactRecordedAt: new Date() } },
    { returnDocument: 'after', projection: IMPACT_FIELDS, session }
  ).lean();
  if (!marked) return { recorded: false };

  const inc = impactOf(marked);
  const targets = impactTargets(marked);
  await ImpactStat.bulkWrite(
    targets.map(({ scope, refId, userType, month }) => ({
      updateOne: {
        filter: { scope, refId, month },
        update: { $inc: inc, ...(userType && { $setOnInsert: { userType } }) },
        upsert: true,
      },
    })),
    { session, ordered: true }
  );

  return { recorded: true, month: targets[0].month, ...inc };
};

const emptyTotals = () => ({ mealsSaved: 0, kgSaved: 0, co2AvoidedKg: 0, donationsCount: 0 });

/** Public totals of an ImpactStat document (rounded; no ids). */
const toTotals = (doc) =>
  doc
    ? {
        mealsSaved: doc.mealsSaved,
        kgSaved: round2(doc.kgSaved),
        co2AvoidedKg: round2(doc.co2AvoidedKg),
        donationsCount: doc.donationsCount,
      }
    : emptyTotals();

/**
 * A user's own impact (works for donors and NGOs).
 * @param {string} userId
 * @returns {Promise<{ allTime, thisMonth, last6Months: Array<{ month } & totals> }>}
 */
export const getMyImpact = async (userId) => {
  const months = lastMonths(6);
  const docs = await ImpactStat.find({
    scope: SCOPE.USER,
    refId: String(userId),
    month: { $in: [ALL, ...months] },
  }).lean();
  const byMonth = new Map(docs.map((d) => [d.month, d]));
  return {
    allTime: toTotals(byMonth.get(ALL)),
    thisMonth: toTotals(byMonth.get(months[months.length - 1])),
    last6Months: months.map((month) => ({ month, ...toTotals(byMonth.get(month)) })),
  };
};

/**
 * Platform-wide impact for the public landing page. Contains no user data.
 * @returns {Promise<{ allTime, thisMonth, citiesServed: number }>}
 */
export const getGlobalImpact = async () => {
  const month = currentImpactMonth();
  const [docs, citiesServed] = await Promise.all([
    ImpactStat.find({ scope: SCOPE.GLOBAL, refId: GLOBAL_REF, month: { $in: [ALL, month] } }).lean(),
    ImpactStat.countDocuments({ scope: SCOPE.CITY, month: ALL }),
  ]);
  const byMonth = new Map(docs.map((d) => [d.month, d]));
  return { allTime: toTotals(byMonth.get(ALL)), thisMonth: toTotals(byMonth.get(month)), citiesServed };
};

/** Public name: NGO org name; donor business name, or anonymous for households. */
const displayNameOf = (user, type) => {
  if (type === USER_TYPES.NGO) return user.ngoProfile?.orgName || 'NGO';
  const { businessName, donorCategory } = user.donorProfile ?? {};
  if (donorCategory === DONOR_CATEGORIES.HOUSEHOLD || !businessName) return 'Anonymous household';
  return businessName;
};

/**
 * Monthly leaderboard of donors or NGOs by meals saved. Public: returns ONLY rank, display
 * name, category (donors) / city (NGOs) and totals. Never ids, emails or phones.
 * Inactive users are excluded.
 * @param {{ month: string, type: 'DONOR'|'NGO', limit: number }} q
 */
export const getLeaderboard = async ({ month, type, limit }) => {
  const rows = await ImpactStat.aggregate([
    { $match: { scope: SCOPE.USER, userType: type, month } },
    { $sort: { mealsSaved: -1, kgSaved: -1, refId: 1 } },
    {
      $lookup: {
        from: User.collection.name,
        let: { uid: { $convert: { input: '$refId', to: 'objectId', onError: null, onNull: null } } },
        pipeline: [
          { $match: { $expr: { $eq: ['$_id', '$$uid'] } } },
          {
            $project: {
              _id: 0,
              isActive: 1,
              'ngoProfile.orgName': 1,
              'donorProfile.businessName': 1,
              'donorProfile.donorCategory': 1,
              'address.city': 1,
            },
          },
        ],
        as: 'user',
      },
    },
    { $unwind: '$user' },
    { $match: { 'user.isActive': true } },
    { $limit: limit },
    { $project: { _id: 0, mealsSaved: 1, kgSaved: 1, user: 1 } },
  ]);

  return rows.map((row, index) => ({
    rank: index + 1,
    displayName: displayNameOf(row.user, type),
    category: type === USER_TYPES.DONOR ? row.user.donorProfile?.donorCategory ?? null : null,
    city: type === USER_TYPES.NGO ? row.user.address?.city ?? null : null,
    mealsSaved: row.mealsSaved,
    kgSaved: round2(row.kgSaved),
  }));
};

/**
 * INTERNAL (never return this from an endpoint): the top users of a month WITH their ids, for
 * the monthly leaderboard job (task 14). Same ordering and "active users only" rule as
 * getLeaderboard(), which stays public and id-free.
 * @param {{ month: string, type: 'DONOR'|'NGO', limit: number }} q
 * @returns {Promise<Array<{ rank: number, userId: string, mealsSaved: number, kgSaved: number }>>}
 */
export const getTopPerformersInternal = async ({ month, type, limit }) => {
  const rows = await ImpactStat.aggregate([
    { $match: { scope: SCOPE.USER, userType: type, month, mealsSaved: { $gt: 0 } } },
    { $sort: { mealsSaved: -1, kgSaved: -1, refId: 1 } },
    {
      $lookup: {
        from: User.collection.name,
        let: { uid: { $convert: { input: '$refId', to: 'objectId', onError: null, onNull: null } } },
        pipeline: [{ $match: { $expr: { $eq: ['$_id', '$$uid'] } } }, { $project: { _id: 1, isActive: 1 } }],
        as: 'user',
      },
    },
    { $unwind: '$user' },
    { $match: { 'user.isActive': true } },
    { $limit: limit },
    { $project: { _id: 0, mealsSaved: 1, kgSaved: 1, userId: '$user._id' } },
  ]);
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: String(row.userId),
    mealsSaved: row.mealsSaved,
    kgSaved: round2(row.kgSaved),
  }));
};

/**
 * Repair / dev tool: recompute ALL impact stats from DISTRIBUTED donations, replace the
 * ImpactStat collection in one transaction, and mark those donations as counted.
 * Uses the same month / city / rounding rules as recordImpact. Not for use under traffic.
 * @returns {Promise<{ donations: number, documents: number, global: object }>}
 */
export const rebuildImpactStats = async () => {
  const totals = new Map();
  let donations = 0;
  const cursor = Donation.find({ status: DONATION_STATUS.DISTRIBUTED }).select(IMPACT_FIELDS).lean().cursor();
  for await (const donation of cursor) {
    donations += 1;
    const inc = impactOf(donation);
    for (const { scope, refId, userType, month } of impactTargets(donation)) {
      const key = `${scope}|${refId}|${month}`;
      const doc = totals.get(key) ?? { scope, refId, month, ...(userType && { userType }), ...emptyTotals() };
      for (const field of Object.keys(inc)) doc[field] += inc[field];
      totals.set(key, doc);
    }
  }

  const docs = [...totals.values()];
  await mongoose.connection.transaction(async (session) => {
    await ImpactStat.deleteMany({}, { session });
    if (docs.length) await ImpactStat.insertMany(docs, { session });
    await Donation.updateMany(
      { status: DONATION_STATUS.DISTRIBUTED, impactRecordedAt: { $exists: false } },
      { $set: { impactRecordedAt: new Date() } },
      { session }
    );
  });

  return {
    donations,
    documents: docs.length,
    global: toTotals(totals.get(`${SCOPE.GLOBAL}|${GLOBAL_REF}|${ALL}`)),
  };
};
