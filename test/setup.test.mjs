// The setup page's server side: each card goes green against fixtures (no outside network),
// keys stay out of every answer, Remove takes a key out of .env.local, the server answers
// this computer only, and the doctor and the Ready checklist give the same lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createSetup, demoFolder } from '../scripts/setup-api.mjs';
import { startSetupServer } from '../scripts/setup-server.mjs';
import { doctorLines } from '../scripts/doctor-lines.mjs';
import { loadState } from '../modules/messaging/src/state.mjs';
import { fakeFetch } from '../modules/messaging/test/helpers.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = '123456789:AAHfakefakefakefakefakefakefake-abcd';
const DSN = 'api9.unipile.example:13999';
const UNIPILE_KEY = 'fakeUnipileToken0123456789wxyz';
const probeResult = { node: '22.14.0', platform: 'linux', git: 'git version 2.50.1', top: null, claude: '2.1.0 (Claude Code)', bash: true };

/** A throwaway vault: the template's own notes and config, nothing else. */
function vault() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-setup-'));
  for (const f of ['CLAUDE.md', '00_Index.md', 'TODO.md', '06_Metadata', '.claude']) {
    fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
  }
  probeResult.top = dir;
  return dir;
}

const tg = (method, result) => ({ match: (u) => u.startsWith('https://api.telegram.org/') && u.endsWith(`/${method}`), reply: () => ({ ok: true, result }) });
const tgRefused = { match: (u) => u.includes('api.telegram.org'), reply: () => ({ __status: 401, ok: false, error_code: 401, description: 'Unauthorized' }) };
const up = (method, route, body) => ({ match: (u, init) => (init.method || 'GET') === method && new URL(u).pathname === route, reply: () => (typeof body === 'function' ? body() : body) });

function setupWith(dir, routes, extra = {}) {
  const fetch = fakeFetch(routes);
  const s = createSetup({ vault: dir, fetch, processEnv: {}, probeResult, returnTo: () => 'http://127.0.0.1:4301/setup/#keys', ...extra });
  return { s, fetch };
}

test('status lists both cards as missing, answers from the config, and the doctor lines', async () => {
  const dir = vault();
  const { s, fetch } = setupWith(dir, []);
  const st = await s.status();
  assert.deepEqual(st.cards.map((c) => [c.id, c.state]), [['telegram', 'missing'], ['whatsapp', 'missing']]);
  assert.equal(st.answers.assistantName, 'Jarvis');
  assert.equal(st.done, false);
  assert.equal(st.mode, null);
  assert.ok(st.doctor.every((l) => ['ok', 'missing', 'demo'].includes(l.state) && Object.keys(l).join() === 'state,text'));
  assert.equal(fetch.calls.length, 0, 'status makes no outside call for cards that are not waiting');
  assert.equal(st.manifest.art, undefined, 'no art in the manifest until the art exists');
});

test('Telegram: save, test, tap Start, green; the token never comes back', async () => {
  const dir = vault();
  let started = false;
  const { s, fetch } = setupWith(dir, [
    tg('getMe', { id: 1, is_bot: true, username: 'gaveta_jarvis_bot', first_name: 'Jarvis' }),
    { match: (u) => u.endsWith('/getUpdates'), reply: (u, init) => {
      const code = s.record().cards.telegram?.code;
      return { ok: true, result: started ? [{ update_id: 7, message: { chat: { id: 42, type: 'private' }, from: { first_name: 'Leonor' }, text: `/start ${code}` } }] : [] };
    } },
    tg('sendMessage', { message_id: 1 }),
  ]);
  const saved = await s.saveKey({ card: 'telegram', values: { TELEGRAM_BOT_TOKEN: ` ${TOKEN} ` } });
  assert.equal(saved.state, 'saved');
  assert.deepEqual(saved.masked, { TELEGRAM_BOT_TOKEN: '…abcd' });
  assert.match(fs.readFileSync(path.join(dir, '.env.local'), 'utf8'), new RegExp(`^TELEGRAM_BOT_TOKEN=${TOKEN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));

  const first = await s.test({ card: 'telegram' });
  assert.equal(first.state, 'saved');
  assert.match(first.link.url, /^https:\/\/t\.me\/gaveta_jarvis_bot\?start=[\w-]{8,}$/);

  started = true; // the owner taps Start in Telegram, then comes back to the page
  const st = await s.status();
  const card = st.cards.find((c) => c.id === 'telegram');
  assert.equal(card.state, 'ok');
  assert.equal(card.detail, 'Connected as @gaveta_jarvis_bot, linked to your chat.');
  assert.equal(loadState(dir).telegram.chatId, 42);
  assert.ok(st.doctor.some((l) => l.state === 'ok' && /Telegram, through @gaveta_jarvis_bot, linked/.test(l.text)));

  const everything = JSON.stringify([saved, first, st]) + fs.readFileSync(path.join(dir, '.private', 'setup.json'), 'utf8');
  assert.ok(!everything.includes(TOKEN), 'no answer and no record holds the token');
  assert.ok(fetch.calls.every((c) => c.url.startsWith('https://api.telegram.org/')), 'only Telegram is called');
});

test('Telegram: a refused token turns the card red with what to do, and the doctor says so', async () => {
  const dir = vault();
  const { s } = setupWith(dir, [tgRefused]);
  await s.saveKey({ card: 'telegram', values: { TELEGRAM_BOT_TOKEN: TOKEN } });
  const r = await s.test({ card: 'telegram' });
  assert.equal(r.state, 'failed');
  assert.match(r.detail, /Telegram doesn't accept that bot token/);
  const st = await s.status();
  assert.ok(st.doctor.some((l) => l.state === 'missing' && /last Telegram test failed/.test(l.text)));
});

test('a value of the wrong shape is refused with a sentence, and nothing is written', async () => {
  const dir = vault();
  const { s } = setupWith(dir, []);
  await assert.rejects(s.saveKey({ card: 'telegram', values: { TELEGRAM_BOT_TOKEN: 'hello' } }), /doesn't look like a bot token/);
  await assert.rejects(s.saveKey({ card: 'telegram', values: { OPENAI_API_KEY: 'x' } }), /isn't part of the Telegram bot card/);
  await assert.rejects(s.saveKey({ card: 'nope', values: {} }), /no such card/);
  assert.equal(fs.existsSync(path.join(dir, '.env.local')), false);
});

test('Remove takes the key out of .env.local and the card goes back to missing', async () => {
  const dir = vault();
  const { s } = setupWith(dir, []);
  fs.writeFileSync(path.join(dir, '.env.local'), '# mine\nOTHER=keep\n');
  await s.saveKey({ card: 'telegram', values: { TELEGRAM_BOT_TOKEN: TOKEN } });
  const removed = await s.saveKey({ card: 'telegram', values: { TELEGRAM_BOT_TOKEN: '' } });
  assert.equal(removed.state, 'missing');
  assert.deepEqual(removed.masked, {});
  const text = fs.readFileSync(path.join(dir, '.env.local'), 'utf8');
  assert.doesNotMatch(text, /TELEGRAM_BOT_TOKEN/);
  assert.match(text, /^# mine\nOTHER=keep\n$/);
});

test('Remove also clears a key an older relay wrote into .env', async () => {
  const dir = vault();
  const { s } = setupWith(dir, []);
  fs.writeFileSync(path.join(dir, '.env'), `TELEGRAM_BOT_TOKEN=${TOKEN}\nRELAY_WEBHOOK_SECRET=abc\n`);
  assert.equal((await s.status()).cards[0].state, 'saved');
  await s.saveKey({ card: 'telegram', values: { TELEGRAM_BOT_TOKEN: '' } });
  assert.equal((await s.status()).cards[0].state, 'missing');
  assert.equal(fs.readFileSync(path.join(dir, '.env'), 'utf8'), 'RELAY_WEBHOOK_SECRET=abc\n');
});

test('WhatsApp: save, test, scan the QR, send the code to yourself, green', async () => {
  const dir = vault();
  let scanned = false;
  let codeSent = false;
  const { s, fetch } = setupWith(dir, [
    up('GET', '/api/v1/accounts', () => ({ items: scanned ? [{ id: 'acc-1', type: 'WHATSAPP', name: 'Leonor Vaz' }] : [] })),
    up('POST', '/api/v1/hosted/accounts/link', { object: 'HostedAuthUrl', url: 'https://account.unipile.example/qr-abc' }),
    up('GET', '/api/v1/chats', { items: [{ id: 'chat-self' }] }),
    up('GET', '/api/v1/chats/chat-self/messages', () => ({ items: codeSent ? [{ is_sender: 1, text: s.record().cards.whatsapp?.code }] : [] })),
    up('POST', '/api/v1/chats/chat-self/messages', { message_id: 'm1' }),
  ]);
  await s.saveKey({ card: 'whatsapp', values: { UNIPILE_DSN: `https://${DSN}/`, UNIPILE_API_KEY: UNIPILE_KEY } });
  assert.match(fs.readFileSync(path.join(dir, '.env.local'), 'utf8'), new RegExp(`^UNIPILE_DSN=${DSN}$`, 'm'), 'the DSN is saved without https:// or a slash');

  const first = await s.test({ card: 'whatsapp' });
  assert.equal(first.state, 'saved');
  assert.deepEqual(first.link, { label: 'Connect WhatsApp', url: 'https://account.unipile.example/qr-abc' });
  const linkCall = fetch.calls.find((c) => c.url.endsWith('/hosted/accounts/link'));
  assert.equal(JSON.parse(linkCall.body).success_redirect_url, 'http://127.0.0.1:4301/setup/#keys');

  scanned = true; // Unipile sends the owner back to the page
  let card = (await s.status()).cards.find((c) => c.id === 'whatsapp');
  assert.equal(card.state, 'saved');
  assert.match(card.detail, /send exactly link-[0-9a-f]{6}/);

  codeSent = true;
  card = await s.test({ card: 'whatsapp' });
  assert.equal(card.state, 'ok');
  assert.equal(card.detail, 'Connected as Leonor Vaz, to the chat with yourself.');
  const st = loadState(dir).whatsapp;
  assert.equal(st.accountId, 'acc-1');
  assert.equal(st.chatId, 'chat-self');
  assert.ok(fetch.calls.every((c) => c.url.startsWith(`https://${DSN}/`)), 'only Unipile is called');
  assert.ok(!JSON.stringify(card).includes(UNIPILE_KEY));
});

test('WhatsApp: a refused token says so', async () => {
  const dir = vault();
  const { s } = setupWith(dir, [{ match: () => true, reply: () => ({ __status: 401 }) }]);
  await s.saveKey({ card: 'whatsapp', values: { UNIPILE_DSN: DSN, UNIPILE_API_KEY: UNIPILE_KEY } });
  const r = await s.test({ card: 'whatsapp' });
  assert.equal(r.state, 'failed');
  assert.match(r.detail, /Unipile doesn't accept that access token/);
});

test('finish real saves the answers to the config and marks setup done', async () => {
  const dir = vault();
  const renamed = [];
  const { s } = setupWith(dir, [], { rename: (n) => (renamed.push(n), { ok: true }) });
  await assert.rejects(s.finish({ mode: 'real', answers: { timezone: 'Mars/Olympus' } }), /isn't a time zone name/);
  await assert.rejects(s.finish({ mode: 'real', answers: { familyCallEveryDays: '0' } }), /from 1 to 90/);
  await assert.rejects(s.finish({ mode: 'later' }), /Choose the demo or your own setup/);
  const out = await s.finish({ mode: 'real', answers: { assistantName: 'Jarvis', timezone: 'Europe/Lisbon', familyCallEveryDays: '21' } });
  assert.deepEqual(out, { after: '/' });
  const config = JSON.parse(fs.readFileSync(path.join(dir, '06_Metadata', 'config.json'), 'utf8'));
  assert.equal(config.timezone, 'Europe/Lisbon');
  assert.equal(config.familyCallEveryDays, 21);
  assert.equal(config.productName, 'Jarvis', 'the other settings are kept');
  assert.deepEqual(renamed, [], 'the same name renames nothing');
  await s.finish({ mode: 'real', answers: { assistantName: 'Friday', timezone: '', familyCallEveryDays: '14' } });
  assert.deepEqual(renamed, ['Friday']);
  const st = await s.status();
  assert.equal(st.done, true);
  assert.equal(st.mode, 'real');
});

test('finish demo builds a demo vault next door, and reuses it the second time', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-parent-'));
  const dir = path.join(parent, 'jarvis');
  fs.cpSync(vault(), dir, { recursive: true });
  const { s } = setupWith(dir, []);
  assert.deepEqual(await s.finish({ mode: 'demo', answers: {} }), { after: '/' });
  const demo = path.join(parent, 'jarvis-demo');
  assert.ok(fs.existsSync(path.join(demo, 'CLAUDE.md')));
  assert.match(fs.readFileSync(path.join(demo, 'CLAUDE.md'), 'utf8'), /Leonor Vaz/);
  assert.equal(s.record().demoPath, demo);
  assert.equal(demoFolder(dir), demo, 'the same demo folder is used again');
  assert.deepEqual(await s.finish({ mode: 'demo', answers: {} }), { after: '/' }, 'choosing the demo again reuses it');

  // A folder called jarvis-demo that holds something else is left alone.
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-parent-'));
  fs.mkdirSync(path.join(other, 'jarvis-demo'));
  fs.writeFileSync(path.join(other, 'jarvis-demo', 'mine.txt'), 'x');
  assert.equal(demoFolder(path.join(other, 'jarvis')), path.join(other, 'jarvis-demo-2'));
});

test('the doctor and the Ready checklist give the same lines', async () => {
  const dir = vault();
  const { s } = setupWith(dir, []);
  const st = await s.status();
  assert.deepEqual(st.doctor, doctorLines(dir, { p: probeResult, env: {} }));
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'doctor.mjs'), dir], { encoding: 'utf8' });
  for (const l of st.doctor.filter((x) => !/Node\.js|git|Claude Code|bash/.test(x.text))) {
    assert.ok(r.stdout.includes(l.text), `the doctor prints: ${l.text}`);
  }
});

// ---- the server itself ---------------------------------------------------------------------------

function request(port, { method = 'GET', pathname = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

test('the server listens on 127.0.0.1, serves the page, and refuses what is not from this computer', async () => {
  const dir = vault();
  const s = await startSetupServer({ vault: dir, port: 0, log: () => {}, fetch: fakeFetch([]), processEnv: {}, probeResult, stopAfterDone: false });
  try {
    const port = s.server.address().port;
    assert.equal(s.server.address().address, '127.0.0.1');
    assert.equal((await request(port)).headers.location, '/setup/', '/ goes to /setup until setup is done');
    const page = await request(port, { pathname: '/setup/' });
    assert.equal(page.status, 200);
    assert.match(page.headers['content-security-policy'], /default-src 'none'/);
    assert.equal(page.text, fs.readFileSync(path.join(root, 'setup', 'index.html'), 'utf8'));

    const status = JSON.parse((await request(port, { pathname: '/api/setup/status' })).text);
    assert.equal(status.manifest.name, 'Jarvis');

    for (const headers of [{ host: 'evil.example' }, { 'x-real-ip': '203.0.113.9' }, { 'cf-connecting-ip': '203.0.113.9' }, { 'sec-fetch-site': 'cross-site' }, { origin: 'https://evil.example' }]) {
      const r = await request(port, { pathname: '/api/setup/status', headers });
      assert.equal(r.status, 403, JSON.stringify(headers));
      assert.match(JSON.parse(r.text).error, /\.$/);
    }
    const bad = await request(port, { method: 'POST', pathname: '/api/setup/key', headers: { 'content-type': 'application/json' }, body: { card: 'telegram', values: { TELEGRAM_BOT_TOKEN: 'nope' } } });
    assert.equal(bad.status, 400);
    assert.match(JSON.parse(bad.text).error, /bot token/);

    // Remove, through the endpoint, as the page's Remove button sends it.
    await request(port, { method: 'POST', pathname: '/api/setup/key', body: { card: 'telegram', values: { TELEGRAM_BOT_TOKEN: TOKEN } } });
    assert.match(fs.readFileSync(path.join(dir, '.env.local'), 'utf8'), /TELEGRAM_BOT_TOKEN=/);
    const gone = JSON.parse((await request(port, { method: 'POST', pathname: '/api/setup/key', body: { card: 'telegram', values: { TELEGRAM_BOT_TOKEN: '' } } })).text);
    assert.equal(gone.state, 'missing');
    assert.doesNotMatch(fs.readFileSync(path.join(dir, '.env.local'), 'utf8'), /TELEGRAM_BOT_TOKEN/);

    const done = await request(port, { method: 'POST', pathname: '/api/setup/finish', body: { mode: 'real', answers: { assistantName: 'Jarvis', timezone: 'UTC', familyCallEveryDays: '14' } } });
    assert.equal(done.status, 200);
    const home = await request(port);
    assert.equal(home.status, 200);
    assert.match(home.text, /Your vault is set up/);
    assert.match(home.text, /\/onboard/);
    assert.match(home.headers['content-security-policy'], /font-src 'self'/);

    // The done page's look: its stylesheets and fonts are served, nothing else from docs/look.
    for (const href of home.text.match(/href="\/look\/[^"]+"/g).map((h) => h.slice(6, -1))) {
      const r = await request(port, { pathname: href });
      assert.equal(r.status, 200, href);
    }
    const font = await request(port, { pathname: '/look/fonts/atkinson-hyperlegible-next-latin-wght-normal.woff2' });
    assert.equal(font.headers['content-type'], 'font/woff2');
    for (const pathname of ['/look/fonts/OFL-source-serif-4.txt', '/look/figure.css', '/look/../../package.json', '/look/fonts/..%2F..%2F..%2Fpackage.json', '/look/%2e%2e/package.json']) {
      assert.equal((await request(port, { pathname })).status, 404, pathname);
    }
  } finally {
    await s.stop('test');
  }
});
