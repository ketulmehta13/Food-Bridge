import '../helpers/env.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createEmailSender, sendEmail, isEmailEnabled } from '../../src/utils/email.js';
import {
  createCloudinaryAccessor,
  isStorageConfigured,
  getCloudinary,
} from '../../src/config/cloudinary.js';
import { ApiError } from '../../src/utils/ApiError.js';

const SMTP = { nodeEnv: 'development', host: 'smtp.test', port: 587, user: 'me@test.dev', pass: 'pw', from: '' };
const msg = { to: 'you@test.dev', subject: 'Hi', text: 'Hello' };

/** Fake nodemailer.createTransport that records calls (no network). */
const fakeTransportFactory = ({ fail = false } = {}) => {
  const calls = { created: [], sent: [] };
  const factory = (options) => {
    calls.created.push(options);
    return {
      sendMail: async (m) => {
        if (fail) throw new Error('SMTP down');
        calls.sent.push(m);
      },
    };
  };
  return { factory, calls };
};

describe('utils/email', () => {
  it('default sender: disabled and a no-op under NODE_ENV=test', async () => {
    assert.equal(isEmailEnabled(), false);
    assert.deepEqual(await sendEmail(msg), { sent: false, reason: 'test' });
  });

  it('sends with the configured SMTP settings and creates the transport once', async () => {
    const { factory, calls } = fakeTransportFactory();
    const stats = { transportsCreated: 0, sent: 0, failed: 0 };
    const sender = createEmailSender({ getConfig: () => SMTP, createTransport: factory, stats });
    assert.equal(sender.isEnabled(), true);
    assert.deepEqual(await sender.send(msg), { sent: true });
    assert.deepEqual(await sender.send(msg), { sent: true });
    assert.equal(calls.created.length, 1);
    assert.deepEqual(calls.created[0], { host: 'smtp.test', port: 587, secure: false, auth: { user: 'me@test.dev', pass: 'pw' } });
    assert.equal(calls.sent[0].from, 'me@test.dev'); // falls back to SMTP_USER
    assert.deepEqual(stats, { transportsCreated: 1, sent: 2, failed: 0 });
  });

  it('port 465 uses TLS; SMTP_FROM is used when set', async () => {
    const { factory, calls } = fakeTransportFactory();
    const sender = createEmailSender({ getConfig: () => ({ ...SMTP, port: 465, from: 'FoodBridge <no-reply@test.dev>' }), createTransport: factory, stats: { transportsCreated: 0, sent: 0, failed: 0 } });
    await sender.send(msg);
    assert.equal(calls.created[0].secure, true);
    assert.equal(calls.sent[0].from, 'FoodBridge <no-reply@test.dev>');
  });

  it('not configured: skips quietly and never creates a transport', async () => {
    const { factory, calls } = fakeTransportFactory();
    const sender = createEmailSender({ getConfig: () => ({ ...SMTP, pass: '' }), createTransport: factory, stats: { transportsCreated: 0, sent: 0, failed: 0 } });
    assert.equal(sender.isEnabled(), false);
    assert.deepEqual(await sender.send(msg), { sent: false, reason: 'not-configured' });
    assert.deepEqual(await sender.send(msg), { sent: false, reason: 'not-configured' }); // warns once
    assert.equal(calls.created.length, 0);
  });

  it('an SMTP failure never throws: returns { sent: false, reason: "error" }', async () => {
    const { factory } = fakeTransportFactory({ fail: true });
    const stats = { transportsCreated: 0, sent: 0, failed: 0 };
    const sender = createEmailSender({ getConfig: () => SMTP, createTransport: factory, stats });
    assert.deepEqual(await sender.send(msg), { sent: false, reason: 'error' });
    assert.equal(stats.failed, 1);
  });

  it('test mode wins even with SMTP configured', async () => {
    const { factory, calls } = fakeTransportFactory();
    const sender = createEmailSender({ getConfig: () => ({ ...SMTP, nodeEnv: 'test' }), createTransport: factory });
    assert.equal(sender.isEnabled(), false);
    assert.deepEqual(await sender.send(msg), { sent: false, reason: 'test' });
    assert.equal(calls.created.length, 0);
  });
});

describe('config/cloudinary', () => {
  const KEYS = { cloudName: 'demo', apiKey: '123', apiSecret: 'shh' };

  it('default accessor: not configured in tests -> clear 500 on use, never at import', () => {
    assert.equal(isStorageConfigured(), false);
    assert.throws(getCloudinary, (err) => err instanceof ApiError && err.statusCode === 500 && /not configured/.test(err.message));
  });

  it('configures the SDK once from the keys (secure URLs) and returns it', () => {
    const configs = [];
    const sdk = { config: (c) => configs.push(c), uploader: {} };
    const acc = createCloudinaryAccessor({ getKeys: () => KEYS, sdk });
    assert.equal(acc.isConfigured(), true);
    assert.equal(acc.get(), sdk);
    assert.equal(acc.get(), sdk);
    assert.deepEqual(configs, [{ cloud_name: 'demo', api_key: '123', api_secret: 'shh', secure: true }]);
  });

  it('any missing key -> 500 and the SDK is never configured', () => {
    for (const missing of ['cloudName', 'apiKey', 'apiSecret']) {
      const sdk = { config: () => assert.fail('must not configure') };
      const acc = createCloudinaryAccessor({ getKeys: () => ({ ...KEYS, [missing]: '' }), sdk });
      assert.equal(acc.isConfigured(), false);
      assert.throws(() => acc.get(), (err) => err.statusCode === 500);
    }
  });
});
