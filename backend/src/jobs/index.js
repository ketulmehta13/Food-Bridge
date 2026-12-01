import { registerJob, startJobs, stopJobs, listJobs } from './scheduler.js';
import { expireDonationsJob } from './expireDonations.job.js';
import { detectNoShowsJob } from './detectNoShows.job.js';
import { pickupRemindersJob } from './pickupReminders.job.js';
import { monthlyLeaderboardJob } from './monthlyLeaderboard.job.js';

// All scheduled jobs are registered here (one line per job).
registerJob(expireDonationsJob);
registerJob(detectNoShowsJob);
registerJob(pickupRemindersJob); //    Ketul (task 13)
registerJob(monthlyLeaderboardJob); // Jay (task 14)

export { startJobs, stopJobs, listJobs };
