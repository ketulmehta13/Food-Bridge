// Development only: run the monthly leaderboard + impact digests (task 14) by hand.
// Usage (no npm script, package.json is frozen):
//   node scripts/devMonthly.js                    report the previous month (like the real job)
//   node scripts/devMonthly.js --month 2026-11    report a chosen finished month
//   node scripts/devMonthly.js --month 2026-11 --force
//       first deletes that month's run + "already sent" rows, so it can be tried again
// A script runs outside the API server: notifications are saved (users see them on their next
// page load), but live socket events are only sent when the real job runs inside the server.
// Emails are sent only if SMTP is configured in backend/.env, and only to confirmed addresses.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { MonthlyImpactRun } from '../src/models/MonthlyImpactRun.js';
import { MonthlyDigest } from '../src/models/MonthlyDigest.js';
import { resolveMonth, runMonthlyLeaderboard } from '../src/services/monthlyImpact.service.js';

const argValue = (name) => {
  const args = process.argv.slice(2);
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};

const main = async () => {
  if (env.IS_PROD) throw new Error('Refusing to run devMonthly with NODE_ENV=production');
  if (!env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');
  const month = resolveMonth({ month: argValue('--month') }); // validates before connecting
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  if (process.argv.includes('--force')) {
    const [runs, digests] = await Promise.all([MonthlyImpactRun.deleteMany({ month }), MonthlyDigest.deleteMany({ month })]);
    console.log(`--force: removed ${runs.deletedCount} run(s) and ${digests.deletedCount} "already sent" row(s) for ${month}`);
  }

  const result = await runMonthlyLeaderboard({ month });
  if (result.skipped) {
    console.log(`Skipped ${month}: a run for this month is ${result.status ?? 'in progress'}. Use --force to run it again.`);
  } else {
    console.log(`Monthly run for ${month} done:`);
    console.table(result);
  }
};

main()
  .catch((err) => {
    console.error(`devMonthly failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
