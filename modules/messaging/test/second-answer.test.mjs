// A second answer to the same item is recorded on purpose: both stay on record, in order,
// each with its own time, and the later one stands. The README and CLAUDE.md say so.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { MockChannel } from '../src/mock.mjs';
import { SafeChannel } from '../src/channel.mjs';
import { emptyState } from '../src/state.mjs';
import { ask, collect } from '../src/service.mjs';
import { tmpVault, read, clock } from './helpers.mjs';

const config = { timezone: 'UTC', assistantName: 'Jarvis', relay: { maxSendsPerHour: 30, minSecondsBetweenSends: 0 } };

test('answering the same item twice keeps both answers, in order', async () => {
  const vault = tmpVault();
  const state = emptyState();
  const now = clock('2026-11-23T08:52:00Z');
  const inner = new MockChannel({ state, dir: path.join(vault, '.private', 'mock'), now });
  const channel = new SafeChannel(inner, state, config.relay, { now: () => now().getTime() });
  await channel.connect({ print: () => {} });
  const a = await ask({ channel, vault, state, config, questions: ['Send the proposal today? [Yes|No]', 'Book the printer?'] });

  now.advance(60_000);
  inner.reply('1 yes');
  await collect({ channel, vault, state, config });
  now.advance(10 * 60_000);
  inner.reply('1 no, wait for Rui');
  const r = await collect({ channel, vault, state, config });

  assert.equal(r.answers.length, 1);
  // Word for word, number included, and each reply once: collect drops its handler after each poll.
  assert.deepEqual(state.active.items[0].answers.map((x) => x.text), ['1 yes', '1 no, wait for Rui']);
  assert.deepEqual(r.open, [2], 'item 2 is still open; item 1 has answers');

  const log = read(path.join(vault, 'Decisions', 'Relay', `${a.file}.md`));
  const first = log.indexOf('08:53 · text · "1 yes"');
  const second = log.indexOf('09:03 · text · "1 no, wait for Rui"');
  assert.ok(first > 0 && second > first, log);
  assert.equal(log.split('no, wait for Rui').length, 2, 'the second answer is written once');
  const daily = read(path.join(vault, 'Daily Notes', '2026-11-23.md'));
  assert.ok(daily.indexOf('09:03') > daily.indexOf('08:53'), daily);
});
