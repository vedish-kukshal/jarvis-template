import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MockChannel } from '../src/mock.mjs';
import { SafeChannel, SendRefused } from '../src/channel.mjs';
import { ask, collect, notify } from '../src/service.mjs';
import { emptyState, loadState } from '../src/state.mjs';
import { appendToSection, ensureDailyNote } from '../src/vault.mjs';
import { tmpVault, read, clock } from './helpers.mjs';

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

test('end to end on the mock: ask, reply, collect, and the vault holds the owner\'s words', async () => {
  const { vault, state, now, inner, channel } = mockSetup();
  await channel.connect({ print: () => {} });

  const a = await ask({ channel, vault, state, config, now, questions: ['Send the change order? [Yes|No]', 'Print run on 2 Dec, or wait a week?'], random: () => Buffer.from([0, 1, 2, 3]) });
  assert.equal(a.askId, 'abcd');
  assert.equal(a.file, '2026-11-23-abcd');

  const out = read(path.join(vault, '.private', 'mock', 'outbox.jsonl'));
  assert.match(out, /Jarvis needs 2 decisions/);

  const relayFile = path.join(vault, 'Decisions', 'Relay', '2026-11-23-abcd.md');
  assert.match(read(relayFile), /^---\ndate: 2026-11-23\nask_id: abcd\nchannel: mock\ntags: \[relay\]\n---/);
  assert.match(read(relayFile), /## Questions\n1\. Send the change order\? \[Yes\|No\]\n2\. Print run on 2 Dec, or wait a week\?/);

  now.advance(22 * 60_000);
  inner.reply('1 yes');
  now.advance(6 * 60_000);
  inner.reply('2 wait a week, I want to see the proofs first');
  const r = await collect({ channel, vault, state, config });
  assert.deepEqual(r.answers.map((x) => [x.n, x.time]), [[1, '09:14'], [2, '09:20']]);
  assert.deepEqual(r.open, []);

  const relay = read(relayFile);
  assert.match(relay, /## Answers\n- \*\*1\*\* · 2026-11-23 09:14 · text · "1 yes"\n- \*\*2\*\* · 2026-11-23 09:20 · text · "2 wait a week, I want to see the proofs first"\n\n## Related/);

  const daily = read(path.join(vault, 'Daily Notes', '2026-11-23.md'));
  assert.match(daily, /## Relay\n- 08:52 · sent 2 questions on mock: \[\[2026-11-23-abcd\]\]\n- 09:14 · \[\[2026-11-23-abcd\]\] item 1/);
  // The daily note was made from the template and links back to the relay log. This vault
  // has no earlier daily note, so the template's link to the previous day is left out.
  assert.match(daily, /^---\ndate: 2026-11-23\n/);
  assert.match(daily, /## Related\n- \[\[00_Index\]\]\n- \[\[2026-11-23-abcd\]\]/);
  assert.doesNotMatch(daily, /\{\{yesterday\}\}|\[\[2026-11-22\]\]/);

  // Collecting again finds nothing new.
  const again = await collect({ channel, vault, state, config });
  assert.equal(again.answers.length, 0);
});

test('a new daily note links the latest earlier one, even across a gap', () => {
  const vault = tmpVault();
  fs.mkdirSync(path.join(vault, 'Daily Notes'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Daily Notes', '2026-11-18.md'), '# 2026-11-18\n');
  fs.writeFileSync(path.join(vault, 'Daily Notes', '2026-11-20.md'), '# 2026-11-20\n');
  fs.writeFileSync(path.join(vault, 'Daily Notes', '2026-11-30.md'), '# a later day, not linked\n');
  const file = ensureDailyNote(vault, '2026-11-23');
  assert.match(read(file), /## Related\n- \[\[00_Index\]\]\n- \[\[2026-11-20\]\]/);
  // ...and the earlier note links back, because links go both ways.
  assert.match(read(path.join(vault, 'Daily Notes', '2026-11-20.md')), /## Related\n- \[\[2026-11-23\]\]/);
  assert.doesNotMatch(read(path.join(vault, 'Daily Notes', '2026-11-18.md')), /2026-11-23/);
  // Making the same note again changes nothing.
  ensureDailyNote(vault, '2026-11-23');
  assert.equal(read(path.join(vault, 'Daily Notes', '2026-11-20.md')).match(/\[\[2026-11-23\]\]/g).length, 1);
});

test('a new ask carries the unanswered items forward', async () => {
  const { vault, state, now, inner, channel } = mockSetup();
  await channel.connect({ print: () => {} });
  await ask({ channel, vault, state, config, now, questions: ['First?', 'Second?'], random: () => Buffer.from([0, 0, 0, 0]) });
  inner.reply('1 done');
  await collect({ channel, vault, state, config });
  now.advance(24 * 3600_000);
  const b = await ask({ channel, vault, state, config, now, questions: ['Third?'], random: () => Buffer.from([1, 1, 1, 1]) });
  assert.deepEqual(b.items.map((it) => [it.n, it.text]), [[1, 'Second?'], [2, 'Third?']]);
  assert.match(read(path.join(vault, 'Decisions', 'Relay', `${b.file}.md`)), /1\. Second\? \(carried from \[\[2026-11-23-aaaa\]\]\)/);
  assert.equal(state.history.length, 1);
});

test('notify sends one line and logs it', async () => {
  const { vault, state, now, channel } = mockSetup();
  await channel.connect({ print: () => {} });
  const line = await notify({ channel, vault, config, now, text: 'Proofs are\nin your inbox' });
  assert.equal(line, 'Proofs are in your inbox');
  assert.match(read(path.join(vault, 'Daily Notes', '2026-11-23.md')), /- 08:52 · notified the owner on mock: "Proofs are in your inbox"/);
  assert.ok(state.sendLog.length === 1);
});

test('rate limit: refuses past the hourly cap, waits out the minimum gap', async () => {
  const state = emptyState();
  let t = 1_000_000;
  const waits = [];
  const inner = { backend: 'x', ownerChatId: () => 'me', send: async () => ({ id: '1' }) };
  const ch = new SafeChannel(inner, state, { maxSendsPerHour: 3, minSecondsBetweenSends: 2 }, {
    now: () => t, wait: async (ms) => { waits.push(ms); t += ms; },
  });
  await ch.send(null, 'a');
  t += 500;
  await ch.send(null, 'b');
  assert.deepEqual(waits, [1500]);
  t += 10_000;
  await ch.send(null, 'c');
  await assert.rejects(() => ch.send(null, 'd'), SendRefused);
  t += 3600_000;
  await ch.send(null, 'e');
});

test('appendToSection keeps other sections and drops an empty template bullet', () => {
  const text = '# x\n\n## Done\n- \n\n## Related\n- [[a]]\n';
  const out = appendToSection(text, 'Done', ['- shipped']);
  assert.equal(out, '# x\n\n## Done\n- shipped\n\n## Related\n- [[a]]\n');
  const added = appendToSection(out, 'Relay', ['- 09:00 · something']);
  assert.match(added, /## Done\n- shipped\n\n## Relay\n- 09:00 · something\n\n## Related/);
});

test('command line, mock backend: connect, ask, reply, collect, status', () => {
  const vault = tmpVault();
  const run = (...args) => {
    const r = spawnSync(process.execPath, [relayBin, ...args, '--vault', vault, '--backend', 'mock'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.match(run('connect'), /Connected through mock/);
  assert.match(run('ask', 'Send it? [Yes|No]'), /Sent 1 question on mock/);
  run('mock-reply', 'yes, today');
  assert.match(run('collect'), /item 1: "yes, today" \(text\)[\s\S]*Every item has an answer/);
  assert.match(run('status'), /Connected through mock[\s\S]*0 of 1 item still open/);
  const state = loadState(vault);
  assert.equal(state.active.items[0].answers[0].text, 'yes, today');
  assert.equal(fs.existsSync(path.join(vault, '.private', 'relay-state.json')), true);
});

test('command line refuses a send before anything is linked', () => {
  const vault = tmpVault();
  const r = spawnSync(process.execPath, [relayBin, 'notify', 'hello', '--vault', vault, '--backend', 'mock'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /No owner chat is linked yet/);
});
