// Development only: mark a PICKED_UP donation as DISTRIBUTED as the dev NGO "ngoA", exactly the
// way the real NGO distribute endpoint will: one transaction (status change + history + impact),
// then the donor alert after commit.
// Usage: npm run dev:distribute -- <donationId>      (run `npm run dev:users` first)
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { transitionDonation, logClaimAction } from '../src/services/donationStatus.service.js';
import { recordImpact } from '../src/services/impact.service.js';
import * as donationEvents from '../src/services/donationEvents.service.js';
import { ApiError } from '../src/utils/ApiError.js';
import { DONATION_STATUS, CLAIM_ACTIONS, USER_TYPES } from '../src/constants/index.js';

const NGO_EMAIL = 'ngoa@foodbridge.dev';

const main = async () => {
  if (env.IS_PROD) throw new Error('Refusing to run dev:distribute with NODE_ENV=production');
  const donationId = process.argv[2];
  if (!donationId || !mongoose.isValidObjectId(donationId)) {
    throw new Error(`"${donationId ?? ''}" is not a valid donation id. Usage: npm run dev:distribute -- <donationId>`);
  }
  if (!env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  const ngo = await User.findOne({ email: NGO_EMAIL, userType: USER_TYPES.NGO }).select('_id').lean();
  if (!ngo) throw new Error(`${NGO_EMAIL} not found. Run "npm run dev:users" first.`);

  let donation;
  let impact;
  await mongoose.connection.transaction(async (session) => {
    donation = await transitionDonation({
      donationId,
      from: [DONATION_STATUS.PICKED_UP],
      to: DONATION_STATUS.DISTRIBUTED,
      extraFilter: { claimedBy: ngo._id },
      set: { distributedAt: new Date() },
      session,
    });
    await logClaimAction({
      donation: donation._id,
      ngo: ngo._id,
      actor: ngo._id,
      action: CLAIM_ACTIONS.DISTRIBUTED,
      session,
    });
    impact = await recordImpact(donation, { session });
  });

  // After commit (a script cannot push live events; the saved notification is enough here).
  await donationEvents.distributed(donation);

  console.log(`Donation ${donation._id} is now ${donation.status}. Impact: ${JSON.stringify(impact)}`);
};

main()
  .catch((err) => {
    const prefix = err instanceof ApiError ? `${err.statusCode} ` : '';
    console.error(`dev:distribute failed: ${prefix}${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
