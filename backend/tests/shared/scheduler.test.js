import '../helpers/env.js';
import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import {
  registerJob,
  runJobNow,
  startJobs,
  stopJobs,
  listJobs,
  resetJobsForTests,
} from '../../src/jobs/scheduler.js';

describe('jobs/scheduler', () => {
  beforeEach(resetJobsForTests);
  after(resetJobsForTests);

  it('runs a job and returns its result', async () => {
    registerJob({ name: 'ok', schedule: '*/5 * * * *', task: async () => ({ expired: 2 }) });
    const res = await runJobNow('ok');
    assert.deepEqual(res.result, { expired: 2 });
    assert.equal(typeof res.durationMs, 'number');
  });

  it('overlap guard: a second run while the first is still going is skipped', async () => {
    let release;
    let runs = 0;
    registerJob({
      name: 'slow',
      schedule: '*/5 * * * *',
      task: () => {
        runs += 1;
        return new Promise((r) => (release = r));
      },
    });
    const first = runJobNow('slow');
    const second = await runJobNow('slow');
    assert.deepEqual(second, { skipped: true });
    release({ done: true });
    assert.deepEqual((await first).result, { done: true });
    assert.equal(runs, 1);
    // After it finished, it can run again.
    const third = runJobNow('slow');
    release({ again: true });
    assert.deepEqual((await third).result, { again: true });
  });

  it('errors inside a task are caught (never thrown) and the job can run again', async () => {
    let calls = 0;
    registerJob({
      name: 'boom',
      schedule: '*/5 * * * *',
      task: async () => {
        calls += 1;
        if (calls === 1) throw new Error('kaboom');
        return { ok: true };
      },
    });
    assert.deepEqual(await runJobNow('boom'), { error: 'kaboom' });
    assert.deepEqual((await runJobNow('boom')).result, { ok: true });
  });

  it('unknown job name returns an error instead of throwing', async () => {
    assert.deepEqual(await runJobNow('nope'), { error: 'Unknown job "nope"' });
  });

  it('registerJob rejects bad input', () => {
    assert.throws(() => registerJob({ name: 'x', schedule: 'not cron', task: () => {} }), /invalid cron/);
    assert.throws(() => registerJob({ name: '', schedule: '*/5 * * * *', task: () => {} }), /required/);
    registerJob({ name: 'dup', schedule: '*/5 * * * *', task: () => {} });
    assert.throws(() => registerJob({ name: 'dup', schedule: '*/5 * * * *', task: () => {} }), /already registered/);
  });

  it('startJobs starts nothing under NODE_ENV=test or ENABLE_JOBS=false', () => {
    registerJob({ name: 'a', schedule: '*/5 * * * *', task: () => {} });
    assert.deepEqual(startJobs(), []); // real env: NODE_ENV=test
    assert.deepEqual(startJobs({ nodeEnv: 'development', enabled: false }), []);
  });

  it('startJobs schedules every registered job when enabled, and stopJobs stops them', () => {
    registerJob({ name: 'a', schedule: '*/5 * * * *', task: () => {} });
    registerJob({ name: 'b', schedule: '0 * * * *', task: () => {} });
    const handles = startJobs({ nodeEnv: 'development', enabled: true });
    assert.deepEqual(handles.map((h) => h.name), ['a', 'b']);
    stopJobs();
  });
});

describe('jobs/index', () => {
  it('registers all four jobs (expiry, no-shows, pickup reminders, monthly leaderboard)', async () => {
    resetJobsForTests();
    // Re-import with a cache-busting query so registration runs on a clean registry.
    await import(`../../src/jobs/index.js?fresh=${Date.now()}`);
    assert.deepEqual(listJobs(), [
      { name: 'expireDonations', schedule: '*/5 * * * *' },
      { name: 'detectNoShows', schedule: '*/5 * * * *' },
      { name: 'pickupReminders', schedule: '*/5 * * * *' },
      { name: 'monthlyLeaderboard', schedule: '0 6 1 * *' },
    ]);
    resetJobsForTests();
  });
});
