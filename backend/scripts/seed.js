// Creates sample users and sample donations for local development. Run with: npm run seed
// Safe to run many times: sample users (same email) and their sample donations are replaced.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { Donation } from '../src/models/Donation.js';
import { toPoint } from '../src/utils/geo.js';
import { ROLES, USER_TYPES, VERIFICATION_STATUS } from '../src/constants/index.js';

if (env.IS_PROD) {
  console.error('Refusing to seed in production.');
  process.exit(1);
}

const PASSWORD = 'Password@123'; // dev-only password for every sample user
const DONOR_EMAIL = 'donor@foodbridge.dev';

const users = [
  {
    name: 'Admin',
    email: 'admin@foodbridge.dev',
    role: ROLES.ADMIN,
  },
  {
    name: 'Asha (verified NGO)',
    email: 'ngo@foodbridge.dev',
    userType: USER_TYPES.NGO,
    verificationStatus: VERIFICATION_STATUS.VERIFIED,
    phone: '9876543210',
    address: { line1: 'CG Road', city: 'Ahmedabad', state: 'Gujarat', pincode: '380009' },
    location: { type: 'Point', coordinates: [72.5714, 23.0225] },
    ngoProfile: {
      orgName: 'Asha Food Foundation',
      registrationNumber: 'NGO-GJ-0001',
      contactPerson: 'Asha Patel',
      serviceRadiusKm: 10,
      capacityMealsPerDay: 300,
    },
  },
  {
    name: 'Seva (pending NGO)',
    email: 'ngo-pending@foodbridge.dev',
    userType: USER_TYPES.NGO,
    location: { type: 'Point', coordinates: [72.5293, 23.0300] },
    ngoProfile: { orgName: 'Seva Trust', registrationNumber: 'NGO-GJ-0002' },
  },
  {
    name: 'Ravi (verified donor)',
    email: DONOR_EMAIL,
    userType: USER_TYPES.DONOR,
    verificationStatus: VERIFICATION_STATUS.VERIFIED,
    phone: '9123456780',
    address: { line1: 'SG Highway', city: 'Ahmedabad', state: 'Gujarat', pincode: '380054' },
    donorProfile: { businessName: 'Ravi Restaurant', donorCategory: 'RESTAURANT' },
  },
];

// ---- Sample donations (times are relative to "now", so they are always fresh) ----

const MIN = 60 * 1000;
const at = (minutesFromNow) => new Date(Date.now() + minutesFromNow * MIN);
const SAFE = {
  preparedHygienically: true,
  storedAtSafeTemperature: true,
  packedAndCovered: true,
  notSpoiled: true,
};

// [lat, lng, area, foodType, category, items, servings, kg, best-before (min from now), notes]
const sampleDonations = [
  [23.0300, 72.5800, 'Navrangpura', 'VEG', 'COOKED', [['Veg biryani', 6, 'KG'], ['Raita', 2, 'LITRE']], 40, 8, 5 * 60, 'Please bring your own containers.'],
  [23.0395, 72.5660, 'Vijay Cross Roads', 'NON_VEG', 'COOKED', [['Chicken curry', 4, 'KG'], ['Rotis', 60, 'PIECES']], 30, 6, 3 * 60, null],
  [23.0120, 72.5620, 'Paldi', 'VEG', 'BAKERY', [['Bread loaves', 25, 'PIECES'], ['Buns', 40, 'PIECES']], 50, 5, 20 * 60, 'Baked this morning.'],
  [23.0500, 72.5300, 'Thaltej', 'VEGAN', 'FRUITS_VEGETABLES', [['Bananas', 10, 'KG'], ['Apples', 6, 'KG']], 60, 16, 30 * 60, null],
  [23.0258, 72.5873, 'Ellis Bridge', 'VEG', 'PACKAGED', [['Biscuit packets', 80, 'PACKETS']], 80, 6, 40 * 60, 'Sealed packets, long shelf life.'],
  // ~25 km away: hidden with the default 10 km radius, visible with 50 km.
  [23.2156, 72.6369, 'Gandhinagar', 'VEG', 'COOKED', [['Dal rice', 8, 'KG']], 45, 8, 6 * 60, null],
];

const buildDonation = (donorId, [lat, lng, area, foodType, category, items, servings, kg, bestBeforeMin, notes]) => {
  const bestBefore = at(bestBeforeMin);
  return {
    donor: donorId,
    items: items.map(([name, quantity, unit]) => ({ name, quantity, unit })),
    totalServings: servings,
    estimatedWeightKg: kg,
    foodType,
    category,
    preparedAt: at(-60),
    bestBefore,
    // Pickup from now until 30 min before best-before (max 4 hours).
    pickupWindow: { start: at(0), end: new Date(Math.min(bestBefore - 30 * MIN, at(4 * 60))) },
    location: toPoint(lat, lng),
    address: { line1: `12 Main Road, ${area}`, city: 'Ahmedabad', state: 'Gujarat', pincode: '380009' },
    contactPhone: '9123456780',
    safetyChecklist: SAFE,
    notes: notes ?? undefined,
  };
};

const run = async () => {
  await mongoose.connect(env.MONGO_URI);
  await Promise.all([User.syncIndexes(), Donation.createIndexes()]); // unique + 2dsphere indexes

  // Remove the previous sample donor's donations first (the donor gets a new _id below).
  const oldDonor = await User.findOne({ email: DONOR_EMAIL }).select('_id').lean();
  if (oldDonor) await Donation.deleteMany({ donor: oldDonor._id });

  const created = {};
  for (const data of users) {
    await User.deleteOne({ email: data.email });
    created[data.email] = await User.create({ ...data, password: PASSWORD }); // hooks hash the password
    console.log(`  user      ${data.email}`);
  }

  const donorId = created[DONOR_EMAIL]._id;
  await Donation.insertMany(sampleDonations.map((d) => buildDonation(donorId, d)));
  console.log(`  donations ${sampleDonations.length} sample donations from ${DONOR_EMAIL}`);

  console.log(`\nDone. All sample users use the password: ${PASSWORD}`);
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error('Seeding failed:', err.message);
  await mongoose.disconnect();
  process.exit(1);
});
