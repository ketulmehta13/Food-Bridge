import { registerJob, startJobs, stopJobs, listJobs } from './scheduler.js';
import { expireDonationsJob } from './expireDonations.job.js';
import { detectNoShowsJob } from './detectNoShows.job.js';

// All scheduled jobs are registered here (one line per job).
registerJob(expireDonationsJob);
registerJob(detectNoShowsJob);

export { startJobs, stopJobs, listJobs };
