// Stress test 9 Dec, fail 2: ask "" sent an empty list and logged "Sent 0 questions".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MockChannel } from '../src/mock.mjs';
import { SafeChannel } from '../src/channel.mjs';
import { emptyState } from '../src/state.mjs';
import { ask } from '../src/service.mjs';
import { tmpVault, clock } from './helpers.mjs';

const config = { timezone: 'UTC', assistantName: 'Jarvis', relay: { maxSendsPerHour: 30, minSecondsBetweenSends: 0 } };
const relayBin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'relay.mjs');
const runRelay = (vault, ...args) => spawnSync(process.execPath, [relayBin, ...args, '--vault', vault], { encoding: 'utf8', env: { ...process.env, RELAY_BACKEND: '' } });

function mockSetup() {
  const vault = tmpVault();
  const state = emptyState();
  const now = clock('2026-11-23T08:52:00Z');
  const inner = new MockChannel({ state, dir: path.join(vault, '.private', 'mock'), now });
  const channel = new SafeChannel(inner, state, config.relay, { now: () => now().getTime() });
  return { vault, state, now, inner, channel };
}

test('an empty ask is refused, and nothing is sent or written', async () => {
  const { vault, state, channel } = mockSetup();
  await channel.connect({ print: () => {} });
  for (const questions of [[''], ['   '], [], ['[Yes|No]']]) {
    await assert.rejects(ask({ channel, vault, state, config, questions }), /No question to send/);
  }
  assert.equal(state.active, null);
  assert.equal(fs.existsSync(path.join(vault, '.private', 'mock', 'outbox.jsonl')), false);
  assert.equal(fs.existsSync(path.join(vault, 'Decisions')), false);

  assert.equal(runRelay(vault, 'connect', '--backend', 'mock').status, 0);
  const r = runRelay(vault, 'ask', '', '--backend', 'mock');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^No question to send\./);
  assert.doesNotMatch(r.stdout, /Sent 0/);
});
