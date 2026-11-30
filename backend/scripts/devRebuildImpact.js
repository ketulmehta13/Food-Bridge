// Development / repair only: recompute all impact stats from DISTRIBUTED donations.
// Usage: npm run dev:rebuild-impact
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { rebuildImpactStats } from '../src/services/impact.service.js';

const main = async () => {
  if (env.IS_PROD) throw new Error('Refusing to run dev:rebuild-impact with NODE_ENV=production');
  if (!env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  const result = await rebuildImpactStats();
  console.log(`Rebuilt impact from ${result.donations} distributed donation(s) into ${result.documents} stat document(s).`);
  console.log(`Global totals: ${JSON.stringify(result.global)}`);
};

main()
  .catch((err) => {
    console.error(`dev:rebuild-impact failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
