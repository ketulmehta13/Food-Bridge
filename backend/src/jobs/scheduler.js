import cron from 'node-cron';
import { env } from '../config/env.js';

/**
 * Tiny job scheduler on top of node-cron. Shared by donor and NGO jobs.
 * - Never starts under NODE_ENV=test or ENABLE_JOBS=false.
 * - Overlap guard: a run is skipped while the previous run of the same job is still going.
 * - Every error is caught and logged: a job can never crash the server.
 *
 * @example
 * // jobs/index.js
 * import { registerJob } from './scheduler.js';
 * import { runDetectNoShows } from '../services/noShow.service.js';
 * registerJob({ name: 'detectNoShows', schedule: '*\/5 * * * *', task: () => runDetectNoShows() });
 */

const jobs = new Map(); // name -> { name, schedule, task, running }
let handles = [];

/**
 * Register a job (does not start it).
 * @param {object} job
 * @param {string} job.name      unique name, used in logs
 * @param {string} job.schedule  cron expression, e.g. '*\/5 * * * *' (every 5 minutes)
 * @param {() => Promise<object>|object} job.task  the work; its return value is logged
 * @param {string} [job.timezone] IANA zone for the schedule, e.g. 'Asia/Kolkata'
 *                                (optional; default = the server's time zone, as before)
 */
export const registerJob = ({ name, schedule, task, timezone }) => {
  if (!name || typeof task !== 'function') throw new Error('registerJob: name and task are required');
  if (jobs.has(name)) throw new Error(`registerJob: "${name}" is already registered`);
  if (!cron.validate(schedule)) throw new Error(`registerJob: invalid cron schedule "${schedule}"`);
  if (timezone !== undefined && (typeof timezone !== 'string' || !timezone)) {
    throw new Error('registerJob: timezone must be a non-empty string');
  }
  jobs.set(name, { name, schedule, task, timezone, running: false });
};

/** Registered jobs (for tests / diagnostics). */
export const listJobs = ({ details = false } = {}) =>
  [...jobs.values()].map(({ name, schedule, timezone }) => (details ? { name, schedule, timezone: timezone ?? null } : { name, schedule }));

/**
 * Run a registered job once, with the overlap guard, error catching and logging.
 * Used by the cron timer; tests call it directly. Never throws.
 * @param {string} name
 * @returns {Promise<{ skipped: true } | { error: string } | { result: any, durationMs: number }>}
 */
export const runJobNow = async (name) => {
  const job = jobs.get(name);
  if (!job) return { error: `Unknown job "${name}"` };
  if (job.running) {
    console.warn(`[job] ${name} skipped: previous run still in progress`);
    return { skipped: true };
  }
  job.running = true;
  const started = Date.now();
  try {
    const result = await job.task();
    const durationMs = Date.now() - started;
    console.info(`[job] ${name} done in ${durationMs}ms ${JSON.stringify(result ?? {})}`);
    return { result, durationMs };
  } catch (err) {
    console.error(`[job] ${name} failed after ${Date.now() - started}ms: ${err.message}`);
    return { error: err.message };
  } finally {
    job.running = false;
  }
};

/**
 * Schedule all registered jobs. Does nothing in tests or when ENABLE_JOBS=false.
 * @param {{ nodeEnv?: string, enabled?: boolean }} [opts] overrides for tests
 * @returns {Array<{ name: string, stop: () => void }>} handles (empty when disabled)
 */
export const startJobs = ({ nodeEnv = env.NODE_ENV, enabled = env.ENABLE_JOBS } = {}) => {
  if (nodeEnv === 'test' || !enabled) return [];
  stopJobs();
  handles = [...jobs.values()].map(({ name, schedule, timezone }) => {
    const task = cron.schedule(schedule, () => runJobNow(name), { name, ...(timezone && { timezone }) });
    return { name, stop: () => task.stop() };
  });
  if (handles.length) {
    console.info(`[jobs] started: ${listJobs().map((j) => `${j.name} (${j.schedule})`).join(', ')}`);
  }
  return handles;
};

/** Stop all scheduled jobs (shutdown / tests). */
export const stopJobs = () => {
  for (const h of handles) h.stop();
  handles = [];
};

/** Test seam: forget all registered jobs. */
export const resetJobsForTests = () => {
  stopJobs();
  jobs.clear();
};
