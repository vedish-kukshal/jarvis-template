// setup-api.mjs: the setup page's four endpoints for this vault, as plain functions.
// scripts/setup-server.mjs serves them; the tests call them with a fake fetch.
//
//   status()             the manifest, each card's state, the answers, the doctor's lines
//   saveKey({card, values})  writes .env.local (an empty value removes the name)
//   test({card})         one free call: Telegram's getMe, Unipile's account list
//   finish({mode, answers})  demo: builds a demo vault next door; real: saves the answers
//
// Keys go only into .env.local, which git ignores. Nothing here returns a key: status shows a
// secret only as its last 4 characters, and the test results name the account, never the key.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeEnvLocal, readEnvFile, publicValues, applyEnv } from '../setup/node/setup-kit.mjs';
import { loadEnv } from '../modules/messaging/src/env.mjs';
import { loadState, saveState, fingerprint } from '../modules/messaging/src/state.mjs';
import { TelegramChannel } from '../modules/messaging/src/telegram.mjs';
import { UnipileChannel } from '../modules/messaging/src/unipile.mjs';
import { doctorLines, probe, readSetupRecord, setupRecordPath } from './doctor-lines.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const templateRoot = path.join(here, '..');

export class SetupError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function readManifest(root = templateRoot) {
  return JSON.parse(fs.readFileSync(path.join(root, 'setup.manifest.json'), 'utf8'));
}

const SAVED = 'Saved, not tested yet.';
const unreachable = (service) => ({ state: 'failed', detail: `Couldn't reach ${service} just now. Check the internet connection, then press Test again.` });
const refused = (service, what) => ({ state: 'failed', detail: `${service} doesn't accept that ${what}. Copy it again, paste the whole thing, and press Test.` });

// What each value must look like before it's saved.
const SHAPES = {
  TELEGRAM_BOT_TOKEN: {
    test: (v) => /^\d{5,}:[\w-]{30,}$/.test(v),
    problem: "That doesn't look like a bot token. BotFather sends a number, a colon, then a long code: copy all of it.",
  },
  UNIPILE_DSN: {
    clean: (v) => v.replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
    test: (v) => /^[\w.-]+\.[a-z]{2,}(:\d{2,5})?$/i.test(v),
    problem: "That doesn't look like a Unipile DSN. Copy the address at the top of your Unipile dashboard, such as apiXXX.unipile.com:XXX.",
  },
  UNIPILE_API_KEY: {
    test: (v) => /^[\w.=+/-]{16,}$/.test(v),
    problem: "That doesn't look like a Unipile access token. Create one in the dashboard and copy all of it.",
  },
};

export function createSetup({
  vault,
  root = templateRoot,
  fetch = globalThis.fetch,
  processEnv = process.env,
  now = () => new Date(),
  probeResult = null,
  returnTo = () => null,
  rename = (name) => runScript(root, 'rename.mjs', ['--assistant', name], vault),
  makeDemo = (dest) => runScript(root, 'make-demo.mjs', [dest], vault),
} = {}) {
  const manifest = readManifest(root);
  const envFile = path.join(vault, '.env.local');
  const configFile = path.join(vault, '06_Metadata', 'config.json');
  const attachmentsDir = path.join(vault, '05_Attachments', 'relay');
  let probed = probeResult;

  const env = () => loadEnv(vault, processEnv);
  const record = () => readSetupRecord(vault);
  const saveRecord = (r) => {
    fs.mkdirSync(path.dirname(setupRecordPath(vault)), { recursive: true });
    fs.writeFileSync(setupRecordPath(vault), JSON.stringify(r, null, 2) + '\n', { mode: 0o600 });
  };
  const cardOf = (id) => {
    const card = manifest.cards.find((c) => c.id === id);
    if (!card) throw new SetupError("There's no such card.", 404);
    return card;
  };
  const fpOf = (card, e) => fingerprint(card.env.map((n) => e[n]));
  const complete = (card, e) => card.env.every((n) => String(e[n] || '').trim());

  /** A card's state as the page shows it. Never a key: only its last 4 characters. */
  function shown(card, e, kept) {
    const masked = publicValues(card.env, e);
    if (!complete(card, e)) return { id: card.id, state: 'missing', detail: '', masked };
    if (kept && kept.fp === fpOf(card, e)) {
      return { id: card.id, state: kept.state, detail: kept.detail, masked, ...(kept.link ? { link: kept.link } : {}) };
    }
    return { id: card.id, state: 'saved', detail: SAVED, masked };
  }

  // ---- the free checks ------------------------------------------------------------------
  // Each returns { state, detail, link?, ...what to remember for next time }. `create` is true
  // for a press of Test, which may start a connect step; a status check only looks.

  async function checkTelegram(e, kept, create) {
    const state = loadState(vault);
    const ch = new TelegramChannel({ token: e.TELEGRAM_BOT_TOKEN, state, attachmentsDir, fetch, now });
    let me;
    try {
      me = await ch.api('getMe');
    } catch (err) {
      return /^Telegram getMe failed/.test(err.message) ? refused('Telegram', 'bot token') : unreachable('Telegram');
    }
    const t = state.telegram;
    const tokenFp = fingerprint([e.TELEGRAM_BOT_TOKEN]);
    const connected = { state: 'ok', detail: `Connected as @${me.username}, linked to your chat.` };
    if (t.chatId && t.botUsername === me.username) {
      t.tokenFp = tokenFp;
      saveState(vault, state);
      return connected;
    }
    t.botUsername = me.username;
    let code = kept?.bot === me.username ? kept.code : null;
    if (code) {
      let hit;
      try {
        hit = await ch.checkStart(code);
      } catch {
        saveState(vault, state);
        return unreachable('Telegram');
      }
      saveState(vault, state);
      if (hit) return connected;
    }
    if (!code && !create) return { state: 'saved', detail: SAVED };
    code ||= crypto.randomBytes(9).toString('base64url');
    saveState(vault, state);
    return {
      state: 'saved',
      detail: `The bot works (@${me.username}). Now link your chat: open the link, tap Start in Telegram, then come back here. The card turns green.`,
      link: { label: 'Link your Telegram chat', url: `https://t.me/${me.username}?start=${code}` },
      code,
      bot: me.username,
      waiting: true,
    };
  }

  async function checkWhatsApp(e, kept, create) {
    const state = loadState(vault);
    const ch = new UnipileChannel({ dsn: e.UNIPILE_DSN, apiKey: e.UNIPILE_API_KEY, state, attachmentsDir, fetch, now });
    const w = state.whatsapp;
    let items;
    try {
      items = ((await ch.req('GET', '/api/v1/accounts', { query: { limit: 100 } })).items || [])
        .filter((a) => String(a.type).toUpperCase() === 'WHATSAPP' && a.id);
    } catch (err) {
      const code = Number(/failed: (\d{3})/.exec(err.message)?.[1]);
      if (code === 401 || code === 403) return refused('Unipile', 'access token');
      if (code) return { state: 'failed', detail: `Unipile answered ${code}. Check the DSN, then press Test again.` };
      return unreachable('Unipile');
    }

    let account = items.find((a) => a.id === w.accountId);
    if (!account && kept?.before) account = items.find((a) => !kept.before.includes(a.id));
    if (!account && !kept?.before && items.length === 1) account = items[0];
    if (!account && items.length > 1 && !kept?.before) {
      return { state: 'saved', detail: `Your Unipile account has ${items.length} WhatsApp numbers linked, so the relay can't tell which one is yours. Pick it once: node modules/messaging/relay.mjs connect --backend whatsapp --account-id <its id from the dashboard>.` };
    }
    if (!account) {
      if (!create) return { ...kept, state: kept?.state || 'saved', detail: kept?.detail || SAVED };
      try {
        const back = returnTo();
        const body = { ...ch.hostedLinkBody({}), ...(back ? { success_redirect_url: back, failure_redirect_url: back } : {}) };
        const link = await ch.req('POST', '/api/v1/hosted/accounts/link', { json: body });
        if (!String(link.url || '').startsWith('https://')) throw new Error('no link');
        return {
          state: 'saved',
          detail: 'Unipile accepts the token. Now open the QR page and scan it with WhatsApp on your phone (Settings, then Linked devices). It brings you back here.',
          link: { label: 'Connect WhatsApp', url: link.url },
          before: items.map((a) => a.id),
          waiting: true,
        };
      } catch {
        return { state: 'saved', detail: 'Unipile accepts the token, but no WhatsApp is linked to it yet. Link one in the Unipile dashboard, then press Test again.' };
      }
    }

    const name = account.name || 'your WhatsApp';
    const connected = { state: 'ok', detail: `Connected as ${name}, to the chat with yourself.` };
    if (w.chatId && w.accountId === account.id) return connected;
    w.accountId = account.id;
    w.chatId = null;
    const code = kept?.code || `link-${crypto.randomBytes(3).toString('hex')}`;
    let chat = null;
    try {
      chat = await ch.findChatWithCode(code);
    } catch {
      saveState(vault, state);
      return unreachable('Unipile');
    }
    if (chat) {
      w.chatId = chat;
      w.linkedAt = now().toISOString();
      w.lastSeenAt = now().toISOString();
      saveState(vault, state);
      try {
        await ch.send(chat, 'Linked. Decisions will come here as a short numbered list. Reply with the number first.');
      } catch { /* linked either way */ }
      return connected;
    }
    saveState(vault, state);
    return {
      state: 'saved',
      detail: `WhatsApp is linked (${name}). Now, in WhatsApp, open the chat with yourself ("Message yourself") and send exactly ${code}. Then press Test.`,
      code,
      waiting: true,
    };
  }

  const CHECKS = { telegram: checkTelegram, whatsapp: checkWhatsApp };

  async function runCheck(card, e, r, create) {
    const kept = r.cards[card.id]?.fp === fpOf(card, e) ? r.cards[card.id] : null;
    const result = await CHECKS[card.test](e, kept, create);
    r.cards[card.id] = { ...result, fp: fpOf(card, e), at: now().toISOString() };
    if (!result.waiting) {
      delete r.cards[card.id].waiting;
      delete r.cards[card.id].code;
      delete r.cards[card.id].before;
    }
    saveRecord(r);
    return shown(card, e, r.cards[card.id]);
  }

  // ---- the four endpoints ---------------------------------------------------------------------

  async function status() {
    const e = env();
    const r = record();
    const cards = [];
    for (const card of manifest.cards) {
      const kept = r.cards[card.id];
      // A card waiting on its connect step (a Start in Telegram, a QR scan) is checked again.
      if (complete(card, e) && kept?.waiting && kept.fp === fpOf(card, e)) cards.push(await runCheck(card, e, r, false));
      else cards.push(shown(card, e, kept));
    }
    probed ||= probe(vault);
    const config = readConfig();
    const answers = {
      assistantName: String(config.assistantName || 'Jarvis'),
      timezone: String(config.timezone || systemTimezone()),
      familyCallEveryDays: String(config.familyCallEveryDays ?? 14),
    };
    return {
      manifest: withDefaults(manifest, answers),
      cards,
      answers,
      doctor: doctorLines(vault, { p: probed, env: e }).map(({ state, text }) => ({ state, text })),
      done: Boolean(r.done),
      mode: r.mode || null,
    };
  }

  async function saveKey(body) {
    const card = cardOf(body?.card);
    const values = body?.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new SetupError('Paste a value first.');
    const out = {};
    for (const [name, raw] of Object.entries(values)) {
      if (!card.env.includes(name)) throw new SetupError(`${name} isn't part of the ${card.name} card.`);
      if (typeof raw !== 'string') throw new SetupError('Paste the value as text.');
      const shape = SHAPES[name];
      const v = shape?.clean ? shape.clean(raw.trim()) : raw.trim();
      if (v && shape && !shape.test(v)) throw new SetupError(shape.problem);
      out[name] = v;
    }
    if (!Object.keys(out).length) throw new SetupError('Paste a value first.');
    const removing = Object.values(out).every((v) => v === '');
    if (removing) {
      // Remove: gone from .env.local, and from an older .env too, so the relay stops using it.
      writeEnvLocal(envFile, out);
      const older = path.join(vault, '.env');
      const inOlder = Object.keys(out).filter((n) => n in readEnvFile(older));
      if (inOlder.length) writeEnvLocal(older, Object.fromEntries(inOlder.map((n) => [n, ''])));
      applyEnv(out, processEnv);
      const r = record();
      delete r.cards[card.id];
      saveRecord(r);
    } else {
      const set = Object.fromEntries(Object.entries(out).filter(([, v]) => v !== ''));
      try {
        writeEnvLocal(envFile, set);
      } catch (err) {
        throw new SetupError(err.message);
      }
      applyEnv(set, processEnv);
    }
    return shown(card, env(), record().cards[card.id]);
  }

  async function test(body) {
    const card = cardOf(body?.card);
    const e = env();
    if (!complete(card, e)) {
      const names = card.env.filter((n) => !String(e[n] || '').trim());
      throw new SetupError(`Paste ${names.length > 1 ? 'both values' : 'the value'} and save before you test.`);
    }
    return runCheck(card, e, record(), true);
  }

  async function finish(body) {
    const mode = body?.mode;
    if (mode !== 'demo' && mode !== 'real') throw new SetupError('Choose the demo or your own setup.');
    const r = record();
    if (mode === 'demo') {
      const dest = demoFolder(vault);
      if (!fs.existsSync(path.join(dest, 'CLAUDE.md'))) {
        const out = makeDemo(dest);
        if (!out.ok) throw new SetupError(`The demo vault couldn't be made in ${dest}: ${out.message}`, 500);
      }
      Object.assign(r, { done: true, mode: 'demo', demoPath: dest, finishedAt: now().toISOString() });
      saveRecord(r);
      return { after: manifest.demo?.start || '/' };
    }

    const a = body?.answers && typeof body.answers === 'object' ? body.answers : {};
    const name = String(a.assistantName ?? '').trim() || 'Jarvis';
    if (!/^[\p{L}\p{N}][\p{L}\p{N} '-]{0,29}$/u.test(name)) throw new SetupError('Give the assistant a short name: letters and numbers, 30 at most.');
    const timezone = String(a.timezone ?? '').trim();
    if (timezone && !validTimezone(timezone)) throw new SetupError(`"${timezone}" isn't a time zone name. Write it like Europe/Lisbon or America/New_York.`);
    const days = Number(String(a.familyCallEveryDays ?? '').trim() || 14);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new SetupError('Give the family-call reminder as a whole number of days, from 1 to 90.');

    const config = readConfig();
    if (name !== (config.assistantName || 'Jarvis')) {
      const out = rename(name);
      if (!out.ok) throw new SetupError(`The assistant couldn't be renamed: ${out.message}`, 500);
    }
    const fresh = readConfig();
    fresh.timezone = timezone;
    fresh.familyCallEveryDays = days;
    fresh.relay = { ...(fresh.relay || {}) };
    if (r.cards.whatsapp?.state === 'ok') fresh.relay.backend = 'whatsapp';
    else if (r.cards.telegram?.state === 'ok') fresh.relay.backend = 'telegram';
    fs.writeFileSync(configFile, JSON.stringify(fresh, null, 2) + '\n');
    Object.assign(r, { done: true, mode: 'real', finishedAt: now().toISOString() });
    delete r.demoPath;
    saveRecord(r);
    return { after: manifest.after || '/' };
  }

  function readConfig() {
    try {
      return JSON.parse(fs.readFileSync(configFile, 'utf8'));
    } catch {
      throw new SetupError("06_Metadata/config.json isn't valid JSON. Fix it, or copy it again from the template, then reload this page.", 500);
    }
  }

  return { status, saveKey, test, finish, record, manifest };
}

/** The questions, with this vault's current values as their defaults. */
function withDefaults(manifest, answers) {
  return { ...manifest, questions: manifest.questions.map((q) => (q.id in answers ? { ...q, default: answers[q.id] } : q)) };
}

export function systemTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; }
}

function validTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Where the demo vault goes: jarvis-demo next to this folder, or the next free name. */
export function demoFolder(vault) {
  const parent = path.dirname(path.resolve(vault));
  for (let i = 1; i < 50; i++) {
    const dest = path.join(parent, i === 1 ? 'jarvis-demo' : `jarvis-demo-${i}`);
    if (!fs.existsSync(dest) || !fs.readdirSync(dest).length) return dest;
    if (isDemo(dest)) return dest;
  }
  throw new SetupError(`There's no free folder name for the demo next to ${vault}. Make room, then try again.`, 500);
}

function isDemo(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, '06_Metadata', 'config.json'), 'utf8')).ownerName === 'Leonor Vaz';
  } catch {
    return false;
  }
}

function runScript(root, script, args, cwd) {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true });
  return r.status === 0 ? { ok: true, message: r.stdout.trim() } : { ok: false, message: (r.stderr || r.stdout || 'it stopped').trim().split('\n').pop() };
}
