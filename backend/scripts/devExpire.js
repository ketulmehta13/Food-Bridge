// Development only: run the donation expiry once, or push one donation's best-before into the past.
// Usage:
//   npm run dev:expire                              run runExpireDonations() once
//   npm run dev:expire -- --force-past <donationId>  set that AVAILABLE donation's best-before to 1 min ago
// A script runs outside the API server: notifications are saved, but live socket events
// are only sent when the real job runs inside the server.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { Donation } from '../src/models/Donation.js';
import { runExpireDonations } from '../src/services/donationExpiry.service.js';
import { DONATION_STATUS } from '../src/constants/index.js';

const MIN = 60 * 1000;

const forcePast = async (donationId) => {
  if (!mongoose.isValidObjectId(donationId)) {
    throw new Error(`"${donationId ?? ''}" is not a valid donation id (24 characters)`);
  }
  const now = Date.now();
  // Raw collection update: dev-only shortcut that skips the model's "future time" rules.
  const res = await Donation.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(donationId), status: DONATION_STATUS.AVAILABLE },
    {
      $set: {
        bestBefore: new Date(now - MIN),
        'pickupWindow.start': new Date(now - 3 * MIN),
        'pickupWindow.end': new Date(now - 2 * MIN),
      },
    }
  );
  if (res.matchedCount === 0) throw new Error('No AVAILABLE donation with that id');
  console.log(`Donation ${donationId}: best-before set to 1 minute ago. Now run: npm run dev:expire`);
};

const main = async () => {
  if (env.IS_PROD) throw new Error('Refusing to run dev:expire with NODE_ENV=production');
  if (!env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  const args = process.argv.slice(2);
  const flag = args.indexOf('--force-past');
  if (flag !== -1) return forcePast(args[flag + 1]);

  const result = await runExpireDonations();
  console.log(`Expiry run: ${JSON.stringify(result)}`);
};

main()
  .catch((err) => {
    console.error(`dev:expire failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
