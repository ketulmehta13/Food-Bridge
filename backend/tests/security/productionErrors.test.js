import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Runs the app in a separate process with NODE_ENV=production and no database, then checks
// that error responses contain no stack traces and no internal messages.

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = join(here, '..', '..');

const childScript = `
import mongoose from 'mongoose';
mongoose.set('bufferTimeoutMS', 300);
const { default: request } = await import('supertest');
const { default: app } = await import('./src/app.js');
const out = [];
const hit = async (label, req) => { const r = await req; out.push({ label, status: r.status, text: r.text }); };
await hit('unknown route', request(app).get('/api/nope'));
await hit('malformed json', request(app).post('/api/donor/donations').set('Content-Type', 'application/json').send('{"a":'));
await hit('no token', request(app).get('/api/donor/donations'));
await hit('bad token', request(app).get('/api/donor/donations').set('Authorization', 'Bearer x.y.z'));
await hit('validation 400', request(app).get('/api/impact/leaderboard?type=X'));
await hit('db down 500', request(app).get('/api/impact/global'));
console.log(JSON.stringify(out));
process.exit(0);
`;

describe('production error responses', () => {
  it('no stack traces and no internal error messages when NODE_ENV=production', () => {
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', childScript], {
      cwd: backendDir,
      env: { ...process.env, NODE_ENV: 'production', JWT_ACCESS_SECRET: 'prod-test-secret', MONGO_URI: '' },
      encoding: 'utf8',
      timeout: 60000,
    });
    const line = res.stdout.trim().split('\n').pop();
    let results;
    try {
      results = JSON.parse(line);
    } catch {
      assert.fail(`child failed: ${res.stderr || res.stdout}`);
    }
    assert.equal(results.length, 6);
    for (const r of results) {
      assert.ok(r.status >= 400, `${r.label}: ${r.status}`);
      assert.ok(!/"stack"\s*:/.test(r.text), `${r.label} includes a stack`);
      assert.ok(!/at .*\.js:\d+/.test(r.text), `${r.label} includes a file path`);
    }
    const db = results.find((r) => r.label === 'db down 500');
    assert.equal(db.status, 500);
    assert.equal(JSON.parse(db.text).message, 'Internal server error');
  });
});
