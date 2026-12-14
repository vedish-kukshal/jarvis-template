// Stress test 9 Dec, fail 1: relay serve listened on every network address (0.0.0.0 and [::]).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MockChannel } from '../src/mock.mjs';
import { SafeChannel } from '../src/channel.mjs';
import { emptyState } from '../src/state.mjs';
import { createWebhookServer, listenLocal, MAX_BODY_BYTES } from '../src/webhook.mjs';
import { tmpVault, clock } from './helpers.mjs';

const config = { timezone: 'UTC', assistantName: 'Jarvis', relay: { maxSendsPerHour: 30, minSecondsBetweenSends: 0 } };
const relayBin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'relay.mjs');

function mockSetup() {
  const vault = tmpVault();
  const state = emptyState();
  const now = clock('2026-11-23T08:52:00Z');
  const inner = new MockChannel({ state, dir: path.join(vault, '.private', 'mock'), now });
  const channel = new SafeChannel(inner, state, config.relay, { now: () => now().getTime() });
  return { vault, state, now, inner, channel };
}

const post = (port, pathAndQuery, body) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: pathAndQuery, method: 'POST' }, (res) => {
    res.resume();
    res.on('end', () => resolve(res.statusCode));
  });
  req.on('error', (e) => (e.code === 'ECONNRESET' || e.code === 'EPIPE' ? resolve(413) : reject(e)));
  req.end(body);
});

test('the webhook server listens on 127.0.0.1 only', async () => {
  const { vault, state, inner } = mockSetup();
  const server = createWebhookServer({ secret: 's3cret', inner, vault, state, config });
  try {
    const addr = await listenLocal(server, 0);
    assert.equal(addr.address, '127.0.0.1');
    assert.equal(await post(addr.port, '/?secret=wrong', '{}'), 404);
    assert.equal(await post(addr.port, '/?secret=s3cret', 'x'.repeat(MAX_BODY_BYTES + 10)), 413);
  } finally {
    server.close();
  }
});

test('relay serve, run for real, says it is on 127.0.0.1', async () => {
  const vault = tmpVault();
  const child = spawn(process.execPath, [relayBin, 'serve', '--port', '0', '--vault', vault, '--backend', 'whatsapp'], {
    env: { ...process.env, RELAY_WEBHOOK_SECRET: 's3cret', UNIPILE_DSN: 'relay-test.unipile.example:13443', UNIPILE_API_KEY: 'test-key' },
  });
  try {
    const line = await new Promise((resolve, reject) => {
      let out = '';
      const timer = setTimeout(() => reject(new Error(`no listening line; got: ${out}`)), 10000);
      child.stdout.on('data', (d) => { out += d; if (/Listening/.test(out)) { clearTimeout(timer); resolve(out); } });
      child.stderr.on('data', (d) => { out += d; });
      child.on('exit', () => { clearTimeout(timer); reject(new Error(`exited early: ${out}`)); });
    });
    assert.match(line, /http:\/\/127\.0\.0\.1:\d+\//);
    assert.doesNotMatch(line, /0\.0\.0\.0|\[::\]|localhost/);
  } finally {
    child.kill();
  }
});
