// Development only: enter a pickup OTP as the dev NGO "ngoA", exactly the way the real
// NGO verify-pickup route will (verifyPickupOtp), so the PICKED_UP state can be tested.
// Usage: npm run dev:pickup -- <donationId> <otp>      (run `npm run dev:users` first)
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { verifyPickupOtp, pickupOtpSchema } from '../src/services/pickupOtp.service.js';
import { ApiError } from '../src/utils/ApiError.js';
import { USER_TYPES } from '../src/constants/index.js';

const NGO_EMAIL = 'ngoa@foodbridge.dev';

const main = async () => {
  if (env.IS_PROD) throw new Error('Refusing to run dev:pickup with NODE_ENV=production');
  const [donationId, otp] = process.argv.slice(2);
  const usage = 'Usage: npm run dev:pickup -- <donationId> <6-digit otp>';
  if (!donationId || !mongoose.isValidObjectId(donationId)) {
    throw new Error(`"${donationId ?? ''}" is not a valid donation id (24 characters). ${usage}`);
  }
  if (!pickupOtpSchema.safeParse(otp).success) {
    throw new Error(`"${otp ?? ''}" is not a valid OTP: it must be exactly 6 digits. ${usage}`);
  }
  if (!env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');

  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  const ngo = await User.findOne({ email: NGO_EMAIL, userType: USER_TYPES.NGO }).select('_id').lean();
  if (!ngo) throw new Error(`${NGO_EMAIL} not found. Run "npm run dev:users" first.`);

  const donation = await verifyPickupOtp({ donationId, ngoId: String(ngo._id), otp });
  console.log(`Donation ${donation._id} is now ${donation.status} (picked up at ${donation.pickedUpAt.toISOString()}).`);
};

main()
  .catch((err) => {
    const prefix = err instanceof ApiError ? `${err.statusCode} ` : '';
    const left = err.errors?.[0]?.attemptsLeft;
    const suffix = left !== undefined ? ` (${left} attempts left)` : '';
    console.error(`dev:pickup failed: ${prefix}${err.message}${suffix}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
