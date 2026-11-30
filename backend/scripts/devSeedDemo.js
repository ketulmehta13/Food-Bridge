// Development only: (re)create a realistic DEMO dataset in the dev database.
// Usage: npm run dev:seed-demo
//
// Only demo data is touched: users whose email ends with DEMO_DOMAIN, their donations, the
// claim history and notifications of those donations. Everything else is left alone.
// Uses the real services (createDonation, transitionDonation, logClaimAction, pickup OTP,
// recordImpact, donationEvents) so the data follows the same rules as the app.
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { Donation } from '../src/models/Donation.js';
import { ClaimHistory } from '../src/models/ClaimHistory.js';
import { Notification } from '../src/models/Notification.js';
import { toPoint } from '../src/utils/geo.js';
import { createDonation } from '../src/services/donor.service.js';
import { transitionDonation, logClaimAction } from '../src/services/donationStatus.service.js';
import { generatePickupOtp, verifyPickupOtp } from '../src/services/pickupOtp.service.js';
import { recordImpact, rebuildImpactStats } from '../src/services/impact.service.js';
import * as donationEvents from '../src/services/donationEvents.service.js';
import {
  CLAIM_ACTIONS,
  DONATION_STATUS as S,
  DONOR_CATEGORIES,
  FOOD_CATEGORIES,
  FOOD_TYPES,
  FOOD_UNITS,
  USER_TYPES,
  VERIFICATION_STATUS,
} from '../src/constants/index.js';

const DEMO_DOMAIN = '@demo.foodbridge.dev';
const PASSWORD = 'Password@123';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ---- Demo people (around Ahmedabad) ----
const DONORS = [
  { key: 'restaurant', name: 'Rakesh Shah', businessName: 'Spice Garden Restaurant', donorCategory: DONOR_CATEGORIES.RESTAURANT, area: 'Navrangpura', lat: 23.0365, lng: 72.5611, phone: '9825000001' },
  { key: 'hotel', name: 'Meera Iyer', businessName: 'Hotel Sabarmati Residency', donorCategory: DONOR_CATEGORIES.HOTEL, area: 'Ashram Road', lat: 23.0395, lng: 72.5703, phone: '9825000002' },
  { key: 'caterer', name: 'Imran Shaikh', businessName: 'Shree Krishna Caterers', donorCategory: DONOR_CATEGORIES.CATERER, area: 'Maninagar', lat: 22.9962, lng: 72.6036, phone: '9825000003' },
  { key: 'household', name: 'Priya Patel', businessName: '', donorCategory: DONOR_CATEGORIES.HOUSEHOLD, area: 'Satellite', lat: 23.03, lng: 72.517, phone: '9825000004' },
];
const NGOS = [
  { key: 'akshaya', name: 'Anil Desai', orgName: 'Akshaya Seva Trust', area: 'Paldi', lat: 23.0123, lng: 72.5636, status: VERIFICATION_STATUS.VERIFIED, phone: '9825100001' },
  { key: 'annapurna', name: 'Kavita Joshi', orgName: 'Annapurna Foundation', area: 'Naranpura', lat: 23.057, lng: 72.556, status: VERIFICATION_STATUS.VERIFIED, phone: '9825100002' },
  { key: 'rotibank', name: 'Harsh Mehta', orgName: 'Roti Bank Ahmedabad', area: 'Ghatlodia', lat: 23.0629, lng: 72.5389, status: VERIFICATION_STATUS.VERIFIED, phone: '9825100003' },
  { key: 'sevapending', name: 'Neha Trivedi', orgName: 'Seva Sankalp (pending)', area: 'Thaltej', lat: 23.0496, lng: 72.5124, status: VERIFICATION_STATUS.PENDING, phone: '9825100004' },
];

// ---- Realistic food ----
const MENUS = [
  { items: [['Veg biryani', 6, FOOD_UNITS.KG], ['Raita', 3, FOOD_UNITS.LITRE]], servings: 40, kg: 9, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Dal makhani', 5, FOOD_UNITS.LITRE], ['Jeera rice', 4, FOOD_UNITS.KG], ['Rotis', 80, FOOD_UNITS.PIECES]], servings: 50, kg: 11, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Paneer butter masala', 4, FOOD_UNITS.KG], ['Butter naan', 60, FOOD_UNITS.PIECES]], servings: 35, kg: 7.5, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Gujarati thali', 30, FOOD_UNITS.PLATES]], servings: 30, kg: 12, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Khichdi', 5, FOOD_UNITS.KG], ['Kadhi', 3, FOOD_UNITS.LITRE]], servings: 30, kg: 8, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Chicken biryani', 7, FOOD_UNITS.KG]], servings: 35, kg: 7, type: FOOD_TYPES.NON_VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Poha', 3, FOOD_UNITS.KG], ['Jalebi', 2, FOOD_UNITS.KG]], servings: 25, kg: 5, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Bread loaves', 20, FOOD_UNITS.PACKETS], ['Buns', 40, FOOD_UNITS.PIECES]], servings: 40, kg: 6, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.BAKERY },
  { items: [['Bananas', 10, FOOD_UNITS.KG], ['Apples', 6, FOOD_UNITS.KG]], servings: 60, kg: 16, type: FOOD_TYPES.VEGAN, cat: FOOD_CATEGORIES.FRUITS_VEGETABLES },
  { items: [['Thepla', 100, FOOD_UNITS.PIECES], ['Chundo', 1, FOOD_UNITS.KG]], servings: 30, kg: 4.5, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
  { items: [['Packaged buttermilk', 40, FOOD_UNITS.PACKETS]], servings: 40, kg: 8, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.DAIRY },
  { items: [['Undhiyu', 4, FOOD_UNITS.KG], ['Puri', 80, FOOD_UNITS.PIECES]], servings: 32, kg: 6.5, type: FOOD_TYPES.VEG, cat: FOOD_CATEGORIES.COOKED },
];

// Past months: per month, the statuses to create (oldest month first). Current month is separate.
const PAST_PLAN = [
  [S.DISTRIBUTED, S.DISTRIBUTED, S.DISTRIBUTED, S.EXPIRED, S.CANCELLED],
  [S.DISTRIBUTED, S.DISTRIBUTED, S.EXPIRED, S.DISTRIBUTED, S.CANCELLED],
  [S.DISTRIBUTED, S.DISTRIBUTED, S.DISTRIBUTED, S.DISTRIBUTED, S.EXPIRED],
  [S.DISTRIBUTED, S.CANCELLED, S.DISTRIBUTED, S.DISTRIBUTED, S.DISTRIBUTED],
  [S.DISTRIBUTED, S.DISTRIBUTED, S.EXPIRED, S.DISTRIBUTED, S.DISTRIBUTED],
];

const pick = (arr, i) => arr[i % arr.length];

const addressOf = (p) => ({ line1: `${12 + p.lat.toFixed(3).slice(-2) * 1} Main Road, ${p.area}`, city: 'Ahmedabad', state: 'Gujarat', pincode: '380009' });

const donationFields = (menu, donor) => ({
  items: menu.items.map(([name, quantity, unit]) => ({ name, quantity, unit })),
  totalServings: menu.servings,
  estimatedWeightKg: menu.kg,
  foodType: menu.type,
  category: menu.cat,
  location: toPoint(donor.lat, donor.lng),
  address: addressOf(donor),
  contactPhone: donor.phone,
  safetyChecklist: { preparedHygienically: true, storedAtSafeTemperature: true, packedAndCovered: true, notSpoiled: true },
});

/** Set ClaimHistory.at of the entry just written to the real event time (history reads well). */
const backdate = (entry, at) => ClaimHistory.updateOne({ _id: entry._id }, { $set: { at } });

/** Remove the previous demo data only. */
const clearDemo = async () => {
  const demoUsers = await User.find({ email: { $regex: `${DEMO_DOMAIN.replace(/\./g, '\\.')}$` } }).select('_id').lean();
  const userIds = demoUsers.map((u) => u._id);
  const donationIds = (await Donation.find({ donor: { $in: userIds } }).select('_id').lean()).map((d) => d._id);
  const [h, n, d, u] = await Promise.all([
    ClaimHistory.deleteMany({ donation: { $in: donationIds } }),
    Notification.deleteMany({ $or: [{ user: { $in: userIds } }, { 'data.donationId': { $in: donationIds } }] }),
    Donation.deleteMany({ _id: { $in: donationIds } }),
    User.deleteMany({ _id: { $in: userIds } }),
  ]);
  console.log(`Cleared old demo data: ${u.deletedCount} users, ${d.deletedCount} donations, ${h.deletedCount} history, ${n.deletedCount} notifications.`);
};

const createUsers = async () => {
  const donors = {};
  for (const p of DONORS) {
    donors[p.key] = await User.create({
      name: p.name, email: `${p.key}${DEMO_DOMAIN}`, password: PASSWORD, phone: p.phone,
      userType: USER_TYPES.DONOR, verificationStatus: VERIFICATION_STATUS.VERIFIED,
      address: { city: 'Ahmedabad', state: 'Gujarat' }, location: toPoint(p.lat, p.lng),
      donorProfile: { donorCategory: p.donorCategory, ...(p.businessName && { businessName: p.businessName }) },
    });
    donors[p.key].profile = p;
  }
  const ngos = {};
  for (const p of NGOS) {
    ngos[p.key] = await User.create({
      name: p.name, email: `${p.key}${DEMO_DOMAIN}`, password: PASSWORD, phone: p.phone,
      userType: USER_TYPES.NGO, verificationStatus: p.status,
      address: { city: 'Ahmedabad', state: 'Gujarat' }, location: toPoint(p.lat, p.lng),
      ngoProfile: { orgName: p.orgName, registrationNumber: `DEMO-${p.key.toUpperCase()}`, contactPerson: p.name, serviceRadiusKm: 15 },
    });
  }
  return { donors, ngos };
};

/** A past donation walked through the real status service to its final status. */
const pastDonation = async ({ donor, ngo, menu, day, status }) => {
  const preparedAt = new Date(day.getTime() + 10 * HOUR);
  const created = await Donation.create({
    ...donationFields(menu, donor.profile),
    donor: donor._id,
    preparedAt,
    bestBefore: new Date(preparedAt.getTime() + 8 * HOUR),
    pickupWindow: { start: new Date(preparedAt.getTime() + HOUR), end: new Date(preparedAt.getTime() + 6 * HOUR) },
    createdAt: new Date(preparedAt.getTime() + 15 * 60 * 1000),
  });
  const id = created._id;

  if (status === S.EXPIRED) {
    await transitionDonation({ donationId: id, from: [S.AVAILABLE], to: S.EXPIRED, set: { expiredAt: created.bestBefore } });
    return;
  }
  if (status === S.CANCELLED) {
    await transitionDonation({ donationId: id, from: [S.AVAILABLE], to: S.CANCELLED, set: { cancelledAt: new Date(preparedAt.getTime() + 30 * 60 * 1000), cancelReason: 'Event plans changed, food reused in-house' } });
    return;
  }

  // DISTRIBUTED: claim -> pick up -> distribute, with history at the real times.
  const claimedAt = new Date(preparedAt.getTime() + 40 * 60 * 1000);
  const pickedUpAt = new Date(preparedAt.getTime() + 2 * HOUR);
  const distributedAt = new Date(preparedAt.getTime() + 4 * HOUR);
  await transitionDonation({ donationId: id, from: [S.AVAILABLE], to: S.CLAIMED, set: { claimedBy: ngo._id, claimedAt } });
  await backdate(await logClaimAction({ donation: id, ngo: ngo._id, actor: ngo._id, action: CLAIM_ACTIONS.CLAIMED }), claimedAt);
  await transitionDonation({ donationId: id, from: [S.CLAIMED], to: S.PICKED_UP, extraFilter: { claimedBy: ngo._id }, set: { pickedUpAt } });
  await backdate(await logClaimAction({ donation: id, ngo: ngo._id, actor: ngo._id, action: CLAIM_ACTIONS.PICKED_UP }), pickedUpAt);
  await mongoose.connection.transaction(async (session) => {
    const done = await transitionDonation({ donationId: id, from: [S.PICKED_UP], to: S.DISTRIBUTED, extraFilter: { claimedBy: ngo._id }, set: { distributedAt }, session });
    const entry = await logClaimAction({ donation: id, ngo: ngo._id, actor: ngo._id, action: CLAIM_ACTIONS.DISTRIBUTED, session });
    await ClaimHistory.updateOne({ _id: entry._id }, { $set: { at: distributedAt } }, { session });
    await recordImpact(done, { session });
  });
};

/** A donation posted now through the real API service (alerts nearby NGOs). */
const liveDonation = async ({ donor, menu, offsetMin = 0 }) => {
  const now = Date.now() + offsetMin * 60 * 1000;
  const input = {
    ...donationFields(menu, donor.profile),
    location: { lat: donor.profile.lat, lng: donor.profile.lng },
    preparedAt: new Date(Date.now() - 30 * 60 * 1000),
    bestBefore: new Date(now + 6 * HOUR),
    pickupWindow: { start: new Date(now + HOUR), end: new Date(now + 4 * HOUR) },
  };
  return createDonation(String(donor._id), input);
};

const main = async () => {
  if (env.IS_PROD) throw new Error('Refusing to run dev:seed-demo with NODE_ENV=production');
  if (!env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');
  if (!env.JWT_ACCESS_SECRET) throw new Error('JWT_ACCESS_SECRET is not set in backend/.env');
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  await clearDemo();
  const { donors, ngos } = await createUsers();
  const donorList = Object.values(donors);
  const verifiedNgos = [ngos.akshaya, ngos.annapurna, ngos.rotibank];

  // Past 5 months (5 donations each).
  let n = 0;
  const today = new Date();
  for (const [m, plan] of PAST_PLAN.entries()) {
    const monthsAgo = PAST_PLAN.length - m;
    for (const [i, status] of plan.entries()) {
      const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - monthsAgo, 3 + i * 5));
      await pastDonation({ donor: pick(donorList, n), ngo: pick(verifiedNgos, n), menu: pick(MENUS, n), day, status });
      n += 1;
    }
  }

  // Current month: 2 AVAILABLE, 1 CLAIMED, 1 PICKED_UP (real OTP flow), 1 DISTRIBUTED (real flow).
  await liveDonation({ donor: donors.restaurant, menu: MENUS[0] });
  await liveDonation({ donor: donors.household, menu: MENUS[9], offsetMin: 60 });

  const claim = async (donation, ngo) => {
    const d = await transitionDonation({ donationId: donation._id, from: [S.AVAILABLE], to: S.CLAIMED, set: { claimedBy: ngo._id, claimedAt: new Date() } });
    await logClaimAction({ donation: d._id, ngo: ngo._id, actor: ngo._id, action: CLAIM_ACTIONS.CLAIMED });
    await donationEvents.claimed(d);
    return d;
  };
  await claim(await liveDonation({ donor: donors.hotel, menu: MENUS[2] }), ngos.annapurna);

  const pickup = async (donation, ngo) => {
    await claim(donation, ngo);
    const { otp } = await generatePickupOtp(String(donation.donor), String(donation._id));
    return verifyPickupOtp({ donationId: String(donation._id), ngoId: String(ngo._id), otp });
  };
  await pickup(await liveDonation({ donor: donors.caterer, menu: MENUS[3] }), ngos.rotibank);

  const picked = await pickup(await liveDonation({ donor: donors.restaurant, menu: MENUS[1] }), ngos.akshaya);
  let distributed;
  await mongoose.connection.transaction(async (session) => {
    distributed = await transitionDonation({ donationId: picked._id, from: [S.PICKED_UP], to: S.DISTRIBUTED, extraFilter: { claimedBy: ngos.akshaya._id }, set: { distributedAt: new Date() }, session });
    await logClaimAction({ donation: picked._id, ngo: ngos.akshaya._id, actor: ngos.akshaya._id, action: CLAIM_ACTIONS.DISTRIBUTED, session });
    await recordImpact(distributed, { session });
  });
  await donationEvents.distributed(distributed);

  // Make all impact numbers consistent (repair tool recomputes from every distributed donation).
  const impact = await rebuildImpactStats();

  const demoDonations = await Donation.find({ donor: { $in: donorList.map((d) => d._id) } }).select('status').lean();
  const byStatus = Object.fromEntries(Object.values(S).map((s) => [s, demoDonations.filter((d) => d.status === s).length]));
  console.log(`\nDemo data ready: ${demoDonations.length} donations ${JSON.stringify(byStatus)}`);
  console.log(`Impact (all distributed donations in this DB): ${JSON.stringify(impact.global)}`);
  console.log(`\nLogin with any of these (password: ${PASSWORD}). Dev tokens are valid for 12h:\n`);
  for (const u of [...donorList, ...Object.values(ngos)]) {
    const token = jwt.sign(u.toTokenPayload(), env.JWT_ACCESS_SECRET, { expiresIn: '12h' });
    console.log(`${u.userType.padEnd(5)} ${u.email.padEnd(36)} [${u.verificationStatus}]\n${token}\n`);
  }
};

main()
  .catch((err) => {
    console.error(`dev:seed-demo failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
