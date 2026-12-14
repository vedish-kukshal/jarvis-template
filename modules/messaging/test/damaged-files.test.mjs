// Stress test 9 Dec, fail 3: a damaged state, inbox or config file gave a raw JSON error.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MockChannel } from '../src/mock.mjs';
import { SafeChannel } from '../src/channel.mjs';
import { emptyState, loadState, statePath } from '../src/state.mjs';
import { ask, collect } from '../src/service.mjs';
import { tmpVault, read, clock } from './helpers.mjs';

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

test('a damaged state file is named, with how to fix it', () => {
  const vault = tmpVault();
  fs.mkdirSync(path.dirname(statePath(vault)), { recursive: true });
  fs.writeFileSync(statePath(vault), '{"telegram": {"chatId": 4');
  assert.throws(() => loadState(vault), /\.private\/relay-state\.json is damaged.*rename it to relay-state\.broken\.json/);
  const r = runRelay(vault, 'status', '--backend', 'mock');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /relay-state\.json is damaged/);
  assert.doesNotMatch(r.stderr, /SyntaxError|at JSON\.parse|\n\s+at /);

  fs.writeFileSync(statePath(vault), '[1, 2]');
  assert.throws(() => loadState(vault), /does not hold relay state/);
});

test('a damaged line in the mock inbox is named by file and line', async () => {
  const { vault, state, inner, channel } = mockSetup();
  await channel.connect({ print: () => {} });
  await ask({ channel, vault, state, config, questions: ['Send it? [Yes|No]'] });
  inner.reply('1 yes');
  fs.appendFileSync(inner.inbox, '{"id": "in-broken", "kind": \n');
  await assert.rejects(collect({ channel, vault, state, config }), /inbox\.jsonl, line 2, is damaged.*Delete that line/);
  // The good line before it was taken, and fixing the file lets collect carry on.
  assert.equal(state.active.items[0].answers.length, 1);
  fs.writeFileSync(inner.inbox, read(inner.inbox).split('\n').slice(0, 1).join('\n') + '\n');
  inner.reply('1 no, wait');
  const r = await collect({ channel, vault, state, config });
  assert.equal(r.answers.length, 1);
});

test('a damaged config.json is named, with how to fix it', () => {
  const vault = tmpVault();
  fs.writeFileSync(path.join(vault, '06_Metadata', 'config.json'), '{ "relay": ');
  const r = runRelay(vault, 'status', '--backend', 'mock');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /06_Metadata\/config\.json isn't valid JSON/);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
});
