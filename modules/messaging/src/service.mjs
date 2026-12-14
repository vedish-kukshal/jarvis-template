// What the relay commands do, independent of the command line: ask, collect, notify.
// Everything here takes its channel, vault, state and clock as arguments, so the
// tests can run it end to end against fixtures.

import path from 'node:path';
import { makeAsk, formatAsk, buttonsFor, assign, newAskId, parseQuestion, capReply } from './relay-core.mjs';
import { writeAskFile, recordAnswer, recordUnassigned, recordNotify, relayFileName } from './vault.mjs';
import { localParts } from './time.mjs';
import { SafeChannel } from './channel.mjs';
import { TelegramChannel } from './telegram.mjs';
import { UnipileChannel } from './unipile.mjs';
import { MockChannel } from './mock.mjs';

export function createChannel({ backend, env, state, vault, fetch, now, wait }) {
  const attachmentsDir = path.join(vault, '05_Attachments', 'relay');
  if (backend === 'telegram') {
    return new TelegramChannel({ token: env.TELEGRAM_BOT_TOKEN, state, attachmentsDir, fetch, now });
  }
  if (backend === 'whatsapp') {
    return new UnipileChannel({ dsn: env.UNIPILE_DSN, apiKey: env.UNIPILE_API_KEY, state, attachmentsDir, fetch, now, wait });
  }
  if (backend === 'mock') {
    return new MockChannel({ state, dir: path.join(vault, '.private', 'mock'), now });
  }
  throw new Error(`Unknown backend "${backend}". Use telegram, whatsapp or mock.`);
}

export function safe(channel, state, config, opts) {
  return new SafeChannel(channel, state, config.relay, opts);
}

function vaultLink(vault, file) {
  return path.relative(vault, file).split(path.sep).join('/');
}

/** Sends the owner a numbered list. Unanswered items from the last ask are carried over. */
export async function ask({ channel, vault, state, config, questions, now = () => new Date(), random }) {
  if (!(questions || []).some((q) => parseQuestion(q).text)) {
    throw new Error('No question to send. Put each question in quotes, for example: node modules/messaging/relay.mjs ask "Send the proposal today? [Yes|No]"');
  }
  const askedAt = now();
  const prev = state.active;
  const carried = prev
    ? prev.items.filter((it) => it.answers.length === 0).map((it) => ({ text: it.text, options: it.options, carriedFrom: prev.file }))
    : [];
  const a = makeAsk(questions, { askId: newAskId(random), askedAt, carried });
  const { date, time } = localParts(askedAt, config.timezone);
  a.file = relayFileName(a, date);
  a.channel = channel.backend;

  const sent = await channel.send(null, formatAsk(a, { assistantName: config.assistantName }), { buttons: buttonsFor(a) });
  a.messageId = sent.id;
  writeAskFile(vault, a, { channel: channel.backend, date, time });

  if (prev) {
    state.history = [...(state.history || []), prev].slice(-20);
  }
  state.active = a;
  return a;
}

/** Reads new replies and writes each one into the vault. */
export async function collect({ channel, vault, state, config, wait = 0 }) {
  const asks = [...(state.history || []), ...(state.active ? [state.active] : [])];
  const report = { answers: [], unassigned: [], received: 0, ignored: 0 };

  const handler = async (raw) => {
    const msg = { ...raw, text: capReply(raw.text) };
    const { date, time } = localParts(msg.at, config.timezone);
    const where = { date, time, channel: channel.backend, fileLink: msg.file ? vaultLink(vault, msg.file.path) : null };
    const result = assign(msg, asks);
    for (const ans of result.answers) {
      const a = asks.find((x) => x.askId === ans.askId);
      const item = a.items.find((it) => it.n === ans.n);
      item.answers.push({ text: ans.text, kind: ans.kind, at: msg.at.toISOString(), id: msg.id });
      recordAnswer(vault, a, ans, where);
      report.answers.push({ ...ans, time, date });
    }
    for (const u of result.unassigned) {
      recordUnassigned(vault, u, where);
      report.unassigned.push({ ...u, time, date });
    }
  };

  // The handler lives only for this poll, so collecting twice never records a reply twice.
  channel.onMessage(handler);
  let r;
  try {
    r = await channel.poll({ wait });
  } finally {
    channel.offMessage(handler);
  }
  report.received = r.received;
  report.ignored = r.ignored;
  report.open = state.active ? state.active.items.filter((it) => it.answers.length === 0).map((it) => it.n) : [];
  return report;
}

/** One line to the owner. */
export async function notify({ channel, vault, config, text, now = () => new Date() }) {
  const line = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!line) throw new Error('Nothing to send.');
  await channel.send(null, line);
  const { date, time } = localParts(now(), config.timezone);
  recordNotify(vault, line, { date, time, channel: channel.backend });
  return line;
}
