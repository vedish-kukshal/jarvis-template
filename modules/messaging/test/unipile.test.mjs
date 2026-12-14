import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { UnipileChannel } from '../src/unipile.mjs';
import { collect } from '../src/service.mjs';
import { makeAsk } from '../src/relay-core.mjs';
import { emptyState } from '../src/state.mjs';
import { fakeFetch, fixture, raw, tmpVault, read, clock } from './helpers.mjs';

const DSN = 'relay-test.unipile.example:13443';
const KEY = 'TEST_KEY';
const route = (m, p) => (u, init) => (init.method || 'GET') === m && new URL(u).pathname === p;
const noWait = async () => {};

test('hosted auth link asks for WhatsApp, short expiry, our name and the notify URL', () => {
  const now = clock('2026-11-23T08:30:00Z');
  const ch = new UnipileChannel({ dsn: DSN, apiKey: KEY, state: emptyState(), now });
  const body = ch.hostedLinkBody({ notifyUrl: 'https://tunnel.example/unipile' });
  assert.equal(body.type, 'create');
  assert.deepEqual(body.providers, ['WHATSAPP']);
  assert.equal(body.api_url, 'https://relay-test.unipile.example:13443');
  assert.equal(body.expiresOn, '2026-11-23T09:00:00.000Z');
  assert.equal(body.name, 'relay-owner');
  assert.equal(body.notify_url, 'https://tunnel.example/unipile');
  assert.equal('notify_url' in ch.hostedLinkBody(), false);
});

test('connect: new account found by polling, then the self-chat found by its code', async () => {
  const state = emptyState();
  let accountsCalls = 0;
  const fetch = fakeFetch([
    { match: route('GET', '/api/v1/accounts'), reply: () => (accountsCalls++ === 0 ? fixture('unipile/accounts-before.json') : fixture('unipile/accounts-after.json')) },
    { match: route('POST', '/api/v1/hosted/accounts/link'), reply: () => fixture('unipile/hosted-link.json') },
    { match: route('GET', '/api/v1/chats'), reply: () => fixture('unipile/chats.json') },
    { match: route('GET', '/api/v1/chats/chat_friend/messages'), reply: () => fixture('unipile/messages-friend.json') },
    { match: route('GET', '/api/v1/chats/chat_self/messages'), reply: () => fixture('unipile/messages-self-link.json') },
    { match: route('POST', '/api/v1/chats/chat_self/messages'), reply: () => fixture('unipile/send.json') },
  ]);
  const printed = [];
  const ch = new UnipileChannel({ dsn: DSN, apiKey: KEY, state, fetch, wait: noWait, now: clock('2026-11-23T08:40:00Z') });
  const r = await ch.connect({ code: 'link-abc123', print: (s) => printed.push(s), wait: 60 });

  assert.equal(state.whatsapp.accountId, 'acc_wa_owner');
  // The friend sent the same code, but is_sender is 0, so their chat is not linked.
  assert.equal(state.whatsapp.chatId, 'chat_self');
  assert.equal(r.chatId, 'chat_self');
  assert.ok(printed.join('\n').includes('https://account.unipile.example/hosted/fixture-link'));
  assert.ok(printed.join('\n').includes('link-abc123'));
  assert.deepEqual(state.whatsapp.sentIds, ['msg_sent_1']);
  const linkCall = fetch.calls.find((c) => c.url.endsWith('/api/v1/hosted/accounts/link'));
  assert.equal(linkCall.headers['X-API-KEY'], KEY);
});

test('collect: reads only the owner\'s new messages in the linked chat', async () => {
  const vault = tmpVault();
  const state = emptyState();
  state.whatsapp = { accountId: 'acc_wa_owner', chatId: 'chat_self', sentIds: ['msg_sent_1'], lastSeenAt: '2026-11-23T08:50:00.000Z' };
  const ask = makeAsk(['Send the change order? [Yes|No]', 'Print run on 2 Dec, or wait a week?'], { askId: 'k3f9', askedAt: new Date('2026-11-23T08:52:00Z') });
  ask.file = '2026-11-23-k3f9';
  state.active = ask;

  const fetch = fakeFetch([
    { match: route('GET', '/api/v1/chats/chat_self/messages'), reply: () => fixture('unipile/messages-self-replies.json') },
    { match: route('GET', '/api/v1/messages/msg_s4/attachments/att_voice_1'), reply: () => raw(new Uint8Array([1, 2, 3]).buffer) },
  ]);
  const ch = new UnipileChannel({ dsn: DSN, apiKey: KEY, state, fetch, attachmentsDir: path.join(vault, '05_Attachments', 'relay') });
  const report = await collect({ channel: ch, vault, state, config: { timezone: 'Europe/Lisbon' } });

  // The old note to self is before lastSeenAt; the relay's own message is in sentIds.
  assert.equal(report.received, 3);
  assert.equal(report.ignored, 1);
  assert.deepEqual(report.answers.map((a) => [a.n, a.text]), [
    [1, '1 yes'],
    [2, '2 wait a week; I want to see the proofs first'],
  ]);
  // The voice note came after both items were answered and has no caption: unassigned.
  assert.equal(report.unassigned.length, 1);
  assert.equal(report.unassigned[0].kind, 'voice');
  assert.equal(state.whatsapp.lastSeenAt, '2026-11-23T09:30:00.000Z');

  const daily = read(path.join(vault, 'Daily Notes', '2026-11-23.md'));
  assert.match(daily, /- 09:14 · \[\[2026-11-23-k3f9\]\] item 1 .* owner: "1 yes" \(text, whatsapp\)/);
  assert.match(daily, /- 09:20 · .* owner: "2 wait a week; I want to see the proofs first"/);
  assert.match(daily, /- 09:30 · unassigned reply on whatsapp .* voice note !\[\[05_Attachments\/relay\/20261123093000-wamsgs4\.ogg\]\]/);
  assert.ok(fs.existsSync(path.join(vault, '05_Attachments', 'relay', '20261123093000-wamsgs4.ogg')));
});

test('webhook: the owner\'s message is taken, anyone else\'s is ignored', async () => {
  const state = emptyState();
  state.whatsapp = { accountId: 'acc_wa_owner', chatId: 'chat_self', sentIds: [] };
  const ch = new UnipileChannel({ dsn: DSN, apiKey: KEY, state, fetch: fakeFetch([]) });
  const got = [];
  ch.onMessage((m) => got.push(m));
  assert.deepEqual(await ch.handleWebhook(fixture('unipile/webhook-owner.json')), { received: 1, ignored: 0 });
  assert.deepEqual(await ch.handleWebhook(fixture('unipile/webhook-other.json')), { received: 0, ignored: 1 });
  assert.deepEqual(await ch.handleWebhook({ event: 'message_read' }), { received: 0, ignored: 1 });
  assert.equal(got.length, 1);
  assert.equal(got[0].text, '1 yes');
});

test('send: multipart text, buttons written out as text, API key header', async () => {
  const state = emptyState();
  state.whatsapp = { accountId: 'acc_wa_owner', chatId: 'chat_self', sentIds: [] };
  const fetch = fakeFetch([{ match: route('POST', '/api/v1/chats/chat_self/messages'), reply: () => fixture('unipile/send.json') }]);
  const ch = new UnipileChannel({ dsn: DSN, apiKey: KEY, state, fetch });
  const r = await ch.send('chat_self', 'Jarvis needs one decision.', { buttons: [[{ label: '1: Yes', data: 'x' }, { label: '1: No', data: 'y' }]] });
  assert.equal(r.id, 'msg_sent_1');
  const call = fetch.calls[0];
  assert.ok(call.body instanceof FormData);
  assert.match(call.body.get('text'), /Or reply with one of:\n1: Yes {3}1: No/);
  assert.equal(call.headers['X-API-KEY'], KEY);
  assert.deepEqual(state.whatsapp.sentIds, ['msg_sent_1']);
});

test('status reports a disconnected source plainly', async () => {
  const state = emptyState();
  state.whatsapp = { accountId: 'acc_wa_owner', chatId: 'chat_self', sentIds: [] };
  const acct = { ...fixture('unipile/account.json'), sources: [{ id: 's', status: 'CREDENTIALS' }] };
  const ch = new UnipileChannel({ dsn: DSN, apiKey: KEY, state, fetch: fakeFetch([{ match: route('GET', '/api/v1/accounts/acc_wa_owner'), reply: () => acct }]) });
  const s = await ch.status();
  assert.equal(s.connected, false);
  assert.match(s.error, /reconnecting/);
});
