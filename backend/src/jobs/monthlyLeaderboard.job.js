import { runMonthlyLeaderboard } from '../services/monthlyImpact.service.js';

// Monthly leaderboard + monthly impact digests (task 14). Owner: Jay.
// 06:00 India time on the 1st: reports the month that just ended. Safe to run twice
// (a finished month is skipped) and safe after a crash (only people not reached yet).
export const monthlyLeaderboardJob = {
  name: 'monthlyLeaderboard',
  schedule: '0 6 1 * *',
  timezone: 'Asia/Kolkata',
  task: () => runMonthlyLeaderboard(),
};
