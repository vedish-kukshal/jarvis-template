#!/usr/bin/env node
// relay: the decision relay between the assistant and the owner's phone.
// Node 20+, no dependencies.
//
//   node relay.mjs connect                       link the owner's chat
//   node relay.mjs ask "Question" "Q2 [Yes|No]"  send a numbered list of decisions
//   node relay.mjs ask --file questions.md       ...or take them from a markdown list
//   node relay.mjs collect [--wait 30]           write replies into the vault
//   node relay.mjs notify "One line"             send the owner one line
//   node relay.mjs status                        connected, as whom, through which backend
//   node relay.mjs serve [--port 8787]           WhatsApp only: receive Unipile webhooks on 127.0.0.1
//   node relay.mjs mock-reply "1 yes"            mock backend only: type a reply
//
// Options: --backend telegram|whatsapp|mock   --vault <dir>
// Settings: .env.local in the vault, written by the setup page (npm run setup): TELEGRAM_BOT_TOKEN,
// UNIPILE_DSN, UNIPILE_API_KEY. RELAY_BACKEND and RELAY_WEBHOOK_SECRET may go there too.
// and 06_Metadata/config.json (relay.backend, relay.maxSendsPerHour, timezone).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, loadConfig } from './src/env.mjs';
import { loadState, saveState } from './src/state.mjs';
import { createChannel, safe, ask, collect, notify } from './src/service.mjs';
import { questionsFromMarkdown, plural } from './src/relay-core.mjs';
import { createWebhookServer, listenLocal } from './src/webhook.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function usage() {
  const lines = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split(/\r?\n/).slice(1);
  const header = [];
  for (const l of lines) {
    if (!l.startsWith('//')) break;
    header.push(l.replace(/^\/\/ ?/, ''));
  }
  console.log(header.join('\n'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (!cmd || cmd === 'help' || args.help) { usage(); return; }

  const vault = path.resolve(args.vault || process.env.VAULT_DIR || path.join(here, '..', '..'));
  const env = loadEnv(vault);
  const config = loadConfig(vault);
  const backend = String(args.backend || env.RELAY_BACKEND || config.relay.backend || 'telegram');
  const state = loadState(vault);

  // Keys are pasted on the setup page, never typed here: it saves them to .env.local, which git ignores.
  if (cmd === 'connect' && backend === 'telegram' && !env.TELEGRAM_BOT_TOKEN) {
    throw new Error('No Telegram bot token yet. In Telegram, message @BotFather and send /newbot. Then run npm run setup, paste the token on the Telegram card and press Test: the page links your chat too.');
  }

  const channel = safe(createChannel({ backend, env, state, vault }), state, config);
  const persist = () => saveState(vault, state);

  try {
    switch (cmd) {
      case 'connect': {
        const r = await channel.connect({
          wait: Number(args.wait || 300),
          accountId: args['account-id'],
          chatId: args['chat-id'],
          notifyUrl: env.UNIPILE_NOTIFY_URL,
        });
        console.log(`Connected through ${backend} as ${r.as}.`);
        break;
      }
      case 'ask': {
        let questions = args._.slice(1);
        if (args.file) questions = questions.concat(questionsFromMarkdown(fs.readFileSync(path.resolve(String(args.file)), 'utf8')));
        const a = await ask({ channel, vault, state, config, questions });
        console.log(`Sent ${plural(a.items.length, 'question')} on ${backend}. Log: Decisions/Relay/${a.file}.md`);
        break;
      }
      case 'collect': {
        const r = await collect({ channel, vault, state, config, wait: Number(args.wait || 0) });
        for (const a of r.answers) console.log(`${a.time}  item ${a.n}: "${a.text}" (${a.kind})`);
        for (const u of r.unassigned) console.log(`${u.time}  unassigned (${u.reason}): "${u.text}"`);
        if (!r.answers.length && !r.unassigned.length) console.log('No new replies.');
        if (r.ignored) console.log(`Ignored ${plural(r.ignored, 'message')} not from the owner.`);
        if (state.active) console.log(r.open.length ? `Still open: item ${r.open.join(', ')}.` : 'Every item has an answer.');
        break;
      }
      case 'notify': {
        const line = await notify({ channel, vault, config, text: args._.slice(1).join(' ') });
        console.log(`Sent: ${line}`);
        break;
      }
      case 'status': {
        const s = await channel.status();
        const open = state.active ? state.active.items.filter((it) => it.answers.length === 0).length : 0;
        console.log(s.connected
          ? `Connected through ${s.backend} as ${s.as}, to the owner's chat.`
          : `Not connected through ${s.backend}${s.as ? ` (bot ${s.as} exists, no chat linked yet)` : ''}. Run: node modules/messaging/relay.mjs connect`);
        if (s.error) console.log(`Problem: ${s.error}`);
        console.log(state.active ? `Latest ask ${state.active.askId}: ${open} of ${plural(state.active.items.length, 'item')} still open.` : 'No questions sent yet.');
        break;
      }
      case 'mock-reply': {
        if (backend !== 'mock') throw new Error('mock-reply works only with --backend mock.');
        channel.inner.reply(args._.slice(1).join(' '));
        console.log('Reply queued. Run: node modules/messaging/relay.mjs collect --backend mock');
        break;
      }
      case 'serve': {
        if (backend !== 'whatsapp') throw new Error('serve is for WhatsApp webhooks. Telegram uses collect (long polling).');
        const secret = env.RELAY_WEBHOOK_SECRET;
        if (!secret) throw new Error('Set RELAY_WEBHOOK_SECRET in .env, and register the webhook URL with ?secret=<it>.');
        const port = Number(args.port || 8787);
        await serve({ port, secret, inner: channel.inner, vault, state, config, persist });
        return;
      }
      default:
        usage();
        process.exitCode = 1;
    }
  } finally {
    persist();
  }
}

async function serve({ port, secret, inner, vault, state, config, persist }) {
  const server = createWebhookServer({ secret, inner, vault, state, config, persist });
  const addr = await listenLocal(server, port);
  console.log(`Listening for Unipile webhooks on http://${addr.address}:${addr.port}/?secret=... (this computer only; point a tunnel such as cloudflared at it).`);
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
