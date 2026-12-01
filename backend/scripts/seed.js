// Creates sample users and sample donations for local development. Run with: npm run seed
// Optional: centre everything on another point: npm run seed -- --lat <lat> --lng <lng> [--city <name>]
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

// ---- Where the sample data is placed ----
// Default: CG Road, Ahmedabad. Centre it on your own location to test "Search around my
// current location":   npm run seed -- --lat 22.9908 --lng 72.4880 [--city Ahmedabad]
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const CENTER = {
  lat: Number(arg('lat') ?? 23.0225),
  lng: Number(arg('lng') ?? 72.5714),
};
const CITY = arg('city') ?? 'Ahmedabad';
if (![CENTER.lat, CENTER.lng].every(Number.isFinite) || Math.abs(CENTER.lat) > 90 || Math.abs(CENTER.lng) > 180) {
  console.error('Invalid --lat / --lng. Example: npm run seed -- --lat 22.9908 --lng 72.4880');
  process.exit(1);
}
const NGO_RADIUS_KM = 20;

/** The point `km` away from CENTER in compass direction `bearing` (0 = north, 90 = east). */
const offset = (km, bearing) => {
  const rad = (bearing * Math.PI) / 180;
  const dLat = (km * Math.cos(rad)) / 111.32;
  const dLng = (km * Math.sin(rad)) / (111.32 * Math.cos((CENTER.lat * Math.PI) / 180));
  return [Number((CENTER.lat + dLat).toFixed(6)), Number((CENTER.lng + dLng).toFixed(6))];
};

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
    address: { line1: 'CG Road', city: CITY, state: 'Gujarat', pincode: '380009' },
    location: toPoint(CENTER.lat, CENTER.lng),
    ngoProfile: {
      orgName: 'Asha Food Foundation',
      registrationNumber: 'NGO-GJ-0001',
      contactPerson: 'Asha Patel',
      serviceRadiusKm: NGO_RADIUS_KM, // finds food up to 20 km away by default
      capacityMealsPerDay: 300,
    },
  },
  {
    name: 'Seva (pending NGO)',
    email: 'ngo-pending@foodbridge.dev',
    userType: USER_TYPES.NGO,
    location: toPoint(...offset(4, 270)),
    ngoProfile: { orgName: 'Seva Trust', registrationNumber: 'NGO-GJ-0002', serviceRadiusKm: NGO_RADIUS_KM },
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

// Placed by distance (km) and compass direction from the NGO, so the 20 km radius is tested
// exactly: 8 donations inside 20 km, 2 outside (only visible with a larger Distance filter).
// [km, bearing, area, foodType, category, items, servings, kg, best-before (min from now), notes]
const sampleDonations = [
  [1.2, 40, 'Navrangpura', 'VEG', 'COOKED', [['Veg biryani', 6, 'KG'], ['Raita', 2, 'LITRE']], 40, 8, 5 * 60, 'Please bring your own containers.'],
  [3, 200, 'Paldi', 'VEG', 'BAKERY', [['Bread loaves', 25, 'PIECES'], ['Buns', 40, 'PIECES']], 50, 5, 20 * 60, 'Baked this morning.'],
  [5.5, 300, 'Thaltej', 'VEGAN', 'FRUITS_VEGETABLES', [['Bananas', 10, 'KG'], ['Apples', 6, 'KG']], 60, 16, 30 * 60, null],
  [8, 120, 'Maninagar', 'NON_VEG', 'COOKED', [['Chicken curry', 4, 'KG'], ['Rotis', 60, 'PIECES']], 30, 6, 3 * 60, 'Ask for the kitchen manager.'],
  [11, 20, 'Chandkheda', 'VEG', 'PACKAGED', [['Biscuit packets', 80, 'PACKETS']], 80, 6, 40 * 60, 'Sealed packets, long shelf life.'],
  [14, 250, 'Bopal', 'VEG', 'COOKED', [['Dal rice', 8, 'KG'], ['Kadhi', 4, 'LITRE']], 45, 12, 4 * 60, null],
  [17, 160, 'Vatva', 'VEG', 'DAIRY', [['Buttermilk', 20, 'LITRE'], ['Curd', 6, 'KG']], 70, 26, 8 * 60, 'Keep chilled.'],
  [19.5, 70, 'Naroda', 'VEGAN', 'RAW', [['Rice (uncooked)', 25, 'KG'], ['Toor dal', 10, 'KG']], 120, 35, 44 * 60, 'Dry ration, good for a community kitchen.'],
  // Outside the 20 km service radius:
  [23, 10, 'Gandhinagar', 'VEG', 'COOKED', [['Khichdi', 7, 'KG']], 40, 7, 6 * 60, null],
  [35, 225, 'Sanand', 'NON_VEG', 'COOKED', [['Egg curry', 5, 'KG']], 35, 5, 5 * 60, null],
];

const buildDonation = (donorId, [km, bearing, area, foodType, category, items, servings, kg, bestBeforeMin, notes]) => {
  const [lat, lng] = offset(km, bearing);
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
    address: { line1: `12 Main Road, ${area}`, city: CITY, state: 'Gujarat', pincode: '380009' },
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
  const inside = sampleDonations.filter(([km]) => km <= NGO_RADIUS_KM).length;
  console.log(`  donations ${sampleDonations.length} from ${DONOR_EMAIL}: ${inside} within ${NGO_RADIUS_KM} km of the NGO, ${sampleDonations.length - inside} outside`);
  console.log(`  centre    ${CENTER.lat}, ${CENTER.lng} (${CITY})`);

  console.log(`\nDone. All sample users use the password: ${PASSWORD}`);
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error('Seeding failed:', err.message);
  await mongoose.disconnect();
  process.exit(1);
});
