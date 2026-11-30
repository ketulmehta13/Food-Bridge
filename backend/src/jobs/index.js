import { registerJob, startJobs, stopJobs, listJobs } from './scheduler.js';
import { expireDonationsJob } from './expireDonations.job.js';

// All scheduled jobs are registered here (one line per job).
registerJob(expireDonationsJob);
// Ketul: register the NGO no-show job here the same way (see scheduler.js JSDoc).

export { startJobs, stopJobs, listJobs };
