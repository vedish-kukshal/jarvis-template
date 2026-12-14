// Stress test 9 Dec, fail 4: a 5 MB reply was written into the vault word for word.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MockChannel } from '../src/mock.mjs';
import { SafeChannel } from '../src/channel.mjs';
import { emptyState } from '../src/state.mjs';
import { ask, collect } from '../src/service.mjs';
import { capReply, MAX_REPLY_CHARS } from '../src/relay-core.mjs';
import { tmpVault, read, clock } from './helpers.mjs';

const config = { timezone: 'UTC', assistantName: 'Jarvis', relay: { maxSendsPerHour: 30, minSecondsBetweenSends: 0 } };

function mockSetup() {
  const vault = tmpVault();
  const state = emptyState();
  const now = clock('2026-11-23T08:52:00Z');
  const inner = new MockChannel({ state, dir: path.join(vault, '.private', 'mock'), now });
  const channel = new SafeChannel(inner, state, config.relay, { now: () => now().getTime() });
  return { vault, state, now, inner, channel };
}

test('a very long reply is cut, and the cut is said', async () => {
  assert.equal(capReply('short'), 'short');
  assert.equal(capReply(undefined), undefined);
  const capped = capReply('y'.repeat(MAX_REPLY_CHARS + 1234));
  assert.equal(capped.length < MAX_REPLY_CHARS + 60, true);
  assert.match(capped, /\[cut: 1,234 more characters not kept\]$/);

  const { vault, state, inner, channel } = mockSetup();
  await channel.connect({ print: () => {} });
  const a = await ask({ channel, vault, state, config, questions: ['Send it? [Yes|No]'] });
  inner.reply(`1 yes ${'x'.repeat(5_000_000)}`);
  const r = await collect({ channel, vault, state, config });
  assert.equal(r.answers.length, 1);
  const relayFile = path.join(vault, 'Decisions', 'Relay', `${a.file}.md`);
  const daily = path.join(vault, 'Daily Notes', '2026-11-23.md');
  assert.ok(fs.statSync(relayFile).size < 20_000, 'relay log stays small');
  assert.ok(fs.statSync(daily).size < 20_000, 'daily note stays small');
  assert.match(read(relayFile), /\[cut: 4,99\d,\d{3} more characters not kept\]/);
  assert.ok(JSON.stringify(state).length < 20_000, 'state stays small');
});
