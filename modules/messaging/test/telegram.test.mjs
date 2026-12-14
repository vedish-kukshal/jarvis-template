import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TelegramChannel } from '../src/telegram.mjs';
import { SafeChannel, SendRefused } from '../src/channel.mjs';
import { collect } from '../src/service.mjs';
import { makeAsk } from '../src/relay-core.mjs';
import { emptyState } from '../src/state.mjs';
import { fakeFetch, fixture, raw, tmpVault, read, clock } from './helpers.mjs';

const TOKEN = 'TEST_TOKEN';
const method = (name) => (u) => u.endsWith(`/bot${TOKEN}/${name}`);

test('connect: links only the chat that sends the one-time code', async () => {
  const state = emptyState();
  let updatesCalls = 0;
  const fetch = fakeFetch([
    { match: method('getMe'), reply: () => fixture('telegram/getMe.json') },
    { match: method('getUpdates'), reply: () => (updatesCalls++ === 0 ? fixture('telegram/getUpdates-start.json') : fixture('telegram/getUpdates-empty.json')) },
    { match: method('sendMessage'), reply: () => fixture('telegram/sendMessage.json') },
  ]);
  const printed = [];
  const ch = new TelegramChannel({ token: TOKEN, state, attachmentsDir: '/unused', fetch });
  const r = await ch.connect({ wait: 30, code: 'testcode123', print: (s) => printed.push(s) });

  assert.equal(r.chatId, 200000002);
  assert.equal(r.as, '@relay_test_bot');
  assert.equal(state.telegram.chatId, 200000002);
  assert.equal(state.telegram.ownerName, 'Test Owner');
  assert.equal(state.telegram.offset, 500000003);
  assert.ok(printed.join('\n').includes('https://t.me/relay_test_bot?start=testcode123'));
  const sent = fetch.calls.find((c) => c.url.endsWith('/sendMessage'));
  assert.equal(JSON.parse(sent.body).chat_id, 200000002);
});

test('collect: owner text, button and voice are recorded; a stranger is ignored', async () => {
  const vault = tmpVault();
  const state = emptyState();
  state.telegram = { chatId: 200000002, offset: 500000010, ownerName: 'Test Owner' };
  const ask = makeAsk(['Send the change order? [Yes|No]', 'Print run on 2 Dec? [Yes|No]', 'Which paper stock?'], {
    askId: 'abcd', askedAt: new Date('2026-11-23T10:50:00Z'),
  });
  ask.file = '2026-11-23-abcd';
  state.active = ask;
  fs.mkdirSync(path.join(vault, 'Decisions', 'Relay'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Decisions', 'Relay', '2026-11-23-abcd.md'),
    '---\ndate: 2026-11-23\nask_id: abcd\nchannel: telegram\ntags: [relay]\n---\n# Relay\n\n## Questions\n1. a\n\n## Answers\n\n## Related\n- [[2026-11-23]]\n');

  const fetch = fakeFetch([
    { match: method('getUpdates'), reply: () => fixture('telegram/getUpdates-replies.json') },
    { match: method('answerCallbackQuery'), reply: () => fixture('telegram/answerCallbackQuery.json') },
    { match: method('getFile'), reply: () => fixture('telegram/getFile.json') },
    { match: (u) => u.endsWith(`/file/bot${TOKEN}/voice/file_7.oga`), reply: () => raw(new Uint8Array([79, 103, 103, 83]).buffer) },
  ]);
  // A button press carries no timestamp, so it is stamped when collected.
  const now = clock('2026-11-23T11:30:30Z');
  const ch = new TelegramChannel({ token: TOKEN, state, attachmentsDir: path.join(vault, '05_Attachments', 'relay'), fetch, now });
  const report = await collect({ channel: ch, vault, state, config: { timezone: 'UTC', assistantName: 'Jarvis' } });

  assert.equal(report.received, 3);
  assert.equal(report.ignored, 1);
  assert.deepEqual(report.answers.map((a) => [a.n, a.kind, a.text]), [
    [1, 'text', '1 yes, send it today'],
    [2, 'button', 'No'],
    [3, 'voice', '3 listen to this'],
  ]);
  assert.equal(state.telegram.offset, 500000014);
  assert.deepEqual(report.open, []);

  const relay = read(path.join(vault, 'Decisions', 'Relay', '2026-11-23-abcd.md'));
  assert.match(relay, /- \*\*1\*\* · 2026-11-23 11:30 · text · "1 yes, send it today"/);
  assert.match(relay, /- \*\*2\*\* · 2026-11-23 11:30 · button · "No"/);
  assert.match(relay, /- \*\*3\*\* · 2026-11-23 11:31 · voice · voice note !\[\[05_Attachments\/relay\/20261123113140-tg23\.oga\]\], not transcribed; caption: "3 listen to this"/);
  assert.ok(!relay.includes('2 no'), 'the stranger\'s "2 no" must not be recorded');

  const daily = read(path.join(vault, 'Daily Notes', '2026-11-23.md'));
  assert.match(daily, /## Relay\n- 11:30 · \[\[2026-11-23-abcd\]\] item 1 \("Send the change order\?"\) · owner: "1 yes, send it today" \(text, telegram\)/);
  assert.match(daily, /## Related[\s\S]*\[\[2026-11-23-abcd\]\]/);
  assert.ok(fs.existsSync(path.join(vault, '05_Attachments', 'relay', '20261123113140-tg23.oga')));
});

test('send: buttons become an inline keyboard', async () => {
  const state = emptyState();
  state.telegram = { chatId: 200000002 };
  const fetch = fakeFetch([{ match: method('sendMessage'), reply: () => fixture('telegram/sendMessage.json') }]);
  const ch = new TelegramChannel({ token: TOKEN, state, attachmentsDir: '/unused', fetch });
  const r = await ch.send(200000002, 'Pick one', { buttons: [[{ label: '1: Yes', data: 'r:abcd:1:0' }, { label: '1: No', data: 'r:abcd:1:1' }]] });
  assert.equal(r.id, '20');
  const body = JSON.parse(fetch.calls[0].body);
  assert.deepEqual(body.reply_markup.inline_keyboard, [[{ text: '1: Yes', callback_data: 'r:abcd:1:0' }, { text: '1: No', callback_data: 'r:abcd:1:1' }]]);
});

test('API errors surface with Telegram\'s description', async () => {
  const fetch = fakeFetch([{ match: method('getMe'), reply: () => fixture('telegram/error-unauthorized.json') }]);
  const ch = new TelegramChannel({ token: TOKEN, state: emptyState(), attachmentsDir: '/unused', fetch });
  await assert.rejects(() => ch.api('getMe'), /Unauthorized/);
});

test('safe channel: refuses anyone but the owner without the owner\'s words', async () => {
  const state = emptyState();
  state.telegram = { chatId: 200000002 };
  const fetch = fakeFetch([{ match: method('sendMessage'), reply: () => fixture('telegram/sendMessage.json') }]);
  const ch = new SafeChannel(new TelegramChannel({ token: TOKEN, state, attachmentsDir: '/unused', fetch }), state, { minSecondsBetweenSends: 0 });
  await assert.rejects(() => ch.send(300000003, 'hello'), SendRefused);
  assert.equal(fetch.calls.length, 0);
  await ch.send(null, 'to the owner');
  await ch.send(300000003, 'the proofs are ready', { confirmedByOwner: 'send "the proofs are ready" to the printer' });
  assert.equal(fetch.calls.length, 2);
});

test('missing token gives a plain instruction', () => {
  assert.throws(() => new TelegramChannel({ token: '', state: emptyState() }), /BotFather/);
});
