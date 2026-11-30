import '../helpers/env.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { collectRoutes, isWrite, isPublic } from './routeInventory.js';

// Guards future changes: fails if any audited route loses a required middleware.
// The inventory walks the real routers, so new routes are checked automatically.

const ROUTES = collectRoutes();
const name = (r) => `${r.method} ${r.path}`;
const has = (r, mw) => r.chain.includes(mw);
const hasPrefix = (r, prefix) => r.chain.some((c) => c.startsWith(prefix));
const indexOf = (r, mw) => r.chain.indexOf(mw);

describe('route security guards', () => {
  it('found the audited routes', () => {
    assert.ok(ROUTES.filter((r) => r.path.startsWith('/api/donor')).length >= 9);
    assert.ok(ROUTES.some((r) => r.path.startsWith('/api/notifications')));
    assert.ok(ROUTES.some((r) => r.path === '/api/impact/me'));
  });

  it('every middleware in every chain is recognised (no unknown functions)', () => {
    for (const r of ROUTES) {
      assert.ok(!hasPrefix(r, 'unknown'), `${name(r)}: ${r.chain.join(' -> ')}`);
      assert.equal(r.chain.at(-1), 'handler', `${name(r)} must end with its controller`);
    }
  });

  it('every /api/donor route: protect -> requireUserType -> loadCurrentUser -> csrfGuard, then validate', () => {
    for (const r of ROUTES.filter((x) => x.path.startsWith('/api/donor'))) {
      for (const mw of ['protect', 'requireUserType', 'loadCurrentUser', 'csrfGuard', 'validate']) {
        assert.ok(has(r, mw), `${name(r)} is missing ${mw}`);
      }
      assert.ok(indexOf(r, 'protect') < indexOf(r, 'requireUserType'), `${name(r)}: protect must come first`);
      assert.ok(indexOf(r, 'requireUserType') < indexOf(r, 'loadCurrentUser'), name(r));
      assert.ok(indexOf(r, 'loadCurrentUser') < indexOf(r, 'validate'), name(r));
    }
  });

  it('every /api/donor write has requireVerified, before any upload or validation', () => {
    for (const r of ROUTES.filter((x) => x.path.startsWith('/api/donor') && isWrite(x))) {
      assert.ok(has(r, 'requireVerified'), `${name(r)} is missing requireVerified`);
      assert.ok(indexOf(r, 'requireVerified') < indexOf(r, 'validate'), name(r));
      if (has(r, 'upload')) assert.ok(indexOf(r, 'requireVerified') < indexOf(r, 'upload'), name(r));
    }
  });

  it('every /api/notifications route and /api/impact/me: protect + loadCurrentUser', () => {
    for (const r of ROUTES.filter((x) => x.path.startsWith('/api/notifications') || x.path === '/api/impact/me')) {
      assert.ok(has(r, 'protect'), `${name(r)} is missing protect`);
      assert.ok(has(r, 'loadCurrentUser'), `${name(r)} is missing loadCurrentUser`);
      assert.ok(has(r, 'validate'), `${name(r)} is missing validate`);
    }
  });

  it('every protected route reloads the user from the DB', () => {
    for (const r of ROUTES.filter((x) => !isPublic(x))) {
      assert.ok(has(r, 'loadCurrentUser'), `${name(r)} is missing loadCurrentUser`);
    }
  });

  it('every write: csrfGuard + a rate limiter + a body-type check (requireJson / upload / rejectBody)', () => {
    for (const r of ROUTES.filter(isWrite)) {
      assert.ok(has(r, 'csrfGuard'), `${name(r)} is missing csrfGuard`);
      assert.ok(hasPrefix(r, 'limiter:'), `${name(r)} has no per-user rate limiter`);
      assert.ok(['requireJson', 'upload', 'rejectBody'].some((mw) => has(r, mw)), `${name(r)} has no body-type check`);
    }
  });

  it('upload routes check ownership/state BEFORE reading the files', () => {
    for (const r of ROUTES.filter((x) => has(x, 'upload'))) {
      assert.ok(indexOf(r, 'preCheck:editableDonation') !== -1, `${name(r)} has no pre-check`);
      assert.ok(indexOf(r, 'preCheck:editableDonation') < indexOf(r, 'upload'), name(r));
    }
  });

  it('every public route is rate limited and validated', () => {
    for (const r of ROUTES.filter(isPublic)) {
      assert.ok(hasPrefix(r, 'limiter:'), `${name(r)} is public without a rate limiter`);
      assert.ok(has(r, 'validate'), `${name(r)} is public without validate`);
      assert.equal(r.method, 'GET', `${name(r)}: public routes must be read-only`);
    }
  });
});
