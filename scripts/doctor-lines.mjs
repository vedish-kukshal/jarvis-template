// doctor-lines.mjs: the doctor's findings, one plain sentence each, as { state, text }.
// `node scripts/doctor.mjs` prints them, and the setup page's Ready checklist shows the
// same lines, so the terminal and the page always say the same thing.
//
//   ok       set up and working, or nothing for you to do
//   missing  something to fix; the sentence says how
//   demo     not set up, so that part runs on made-up data
//
// It never shows a key: for keys it only asks whether each one is set.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkVault } from './check.mjs';
import { findBash } from './shell.mjs';
import { loadEnv, loadConfig } from '../modules/messaging/src/env.mjs';
import { loadState, fingerprint } from '../modules/messaging/src/state.mjs';

/** Where the setup page keeps its own record: done, the mode, and each card's last test. Git ignores it. */
export function setupRecordPath(vault) {
  return path.join(vault, '.private', 'setup.json');
}

export function readSetupRecord(vault) {
  try {
    const r = JSON.parse(fs.readFileSync(setupRecordPath(vault), 'utf8'));
    return r && typeof r === 'object' && !Array.isArray(r) ? { ...r, cards: r.cards || {} } : { cards: {} };
  } catch {
    return { cards: {} };
  }
}

/**
 * What the doctor learns by running programs: Node, git, Claude Code, bash. It takes a few
 * seconds, so the setup server works it out once and reuses it.
 */
export function probe(vault) {
  const run = (cmd, args, opts = {}) => {
    const r = spawnSync(cmd, args, { cwd: vault, encoding: 'utf8', timeout: 15000, windowsHide: true, ...opts });
    return r.status === 0 ? (r.stdout || '').trim() : null;
  };
  const p = { node: process.versions.node, platform: process.platform };
  p.git = run('git', ['--version']);
  if (p.git) {
    p.top = run('git', ['rev-parse', '--show-toplevel']);
    if (p.top && path.resolve(p.top) === path.resolve(vault)) {
      p.email = run('git', ['config', 'user.email']);
      p.remotes = (run('git', ['remote']) || '').split('\n').filter(Boolean)
        .map((name) => ({ name, url: run('git', ['remote', 'get-url', name]) || '' }));
    }
  }
  p.claude = run(process.platform === 'win32' ? 'claude.cmd' : 'claude', ['--version'], { shell: process.platform === 'win32' })
    || run('claude', ['--version']);
  p.bash = Boolean(findBash());
  return p;
}

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
};

/**
 * The doctor's lines for the vault in `vault`. `p` is what probe() found; `env` holds the
 * settings from .env.local, .env and the environment (only whether each key is set is used).
 */
export function doctorLines(vault, { p = probe(vault), env = loadEnv(vault) } = {}) {
  const lines = [];
  const ok = (text) => lines.push({ state: 'ok', text });
  const missing = (text) => lines.push({ state: 'missing', text });

  // Node.js
  const major = Number(String(p.node).split('.')[0]);
  if (major >= 20) ok(`Node.js ${p.node} is installed.`);
  else missing(`Node.js ${p.node} is too old for the scripts here. Install version 20 or later from https://nodejs.org.`);

  // git: each session's notes are saved as a version.
  if (!p.git) {
    missing('git is not installed, so your notes are never saved as versions. Install it from https://git-scm.com, then run this again.');
  } else if (!p.top) {
    missing('This folder is not a git repository yet, so the end-of-session save has nothing to save into. Run "git init" here.');
  } else if (path.resolve(p.top) !== path.resolve(vault)) {
    missing(`This folder sits inside another git repository (${p.top}), so the end-of-session save skips it. Run "git init" in this folder to give the vault its own history.`);
  } else {
    if (!p.email) missing('git does not know your name and email, so it cannot save a version. Run git config --global user.name "Your Name" and git config --global user.email "you@example.com".');
    else ok('Each session ends with your notes saved as a version in git.');
    const remotes = p.remotes || [];
    const config = readJson(path.join(vault, '06_Metadata', 'config.json')) || {};
    const template = remotes.find((r) => /[/\\:]jarvis-template(\.git)?\/?$/i.test(r.url));
    if (template) {
      missing(`This folder still has the template's git history, and its remote "${template.name}" is the template. Before your own notes go here, give it a history of its own: on a Mac, rm -rf .git && git init; on Windows, Remove-Item -Recurse -Force .git; git init.`);
    } else if (!remotes.length) {
      ok('Notes are versioned on this computer only. To back them up too, make a private repository and run git remote add origin <its address>.');
    } else if (config.autoSync?.remoteConfirmedPrivate !== true) {
      ok(`Notes are versioned on this computer and never pushed, because the remote "${remotes[0].name}" isn't marked private. If it is private, set "remoteConfirmedPrivate": true in 06_Metadata/config.json.`);
    } else {
      ok(`Backups go to the remote "${remotes[0].name}", which you marked private.`);
    }
  }

  // Claude Code and the shell the hooks run in.
  if (p.claude) ok(`Claude Code ${p.claude.split(/\s/)[0]} is installed.`);
  else ok("The claude command isn't on this computer. That's fine in the Claude desktop app; otherwise install Claude Code from https://code.claude.com/docs.");
  const settings = readJson(path.join(vault, '.claude', 'settings.json'));
  if (JSON.stringify(settings?.hooks || {}).includes('bash ')) {
    if (p.bash) ok('The session hooks can run: bash is available.');
    else if (p.platform === 'win32') missing('Git Bash was not found, and the session hooks run in bash. Install Git for Windows, or switch the hooks to PowerShell: copy the hooks block from scripts/hooks.powershell.json into .claude/settings.json.');
    else missing('bash was not found, and the session hooks run in bash. Install bash, then run this again.');
  }

  // Who the owner is.
  const brain = path.join(vault, 'CLAUDE.md');
  if (!fs.existsSync(brain)) missing('CLAUDE.md is missing, so Claude starts every session knowing nothing. Copy it again from the template.');
  else if (!/\{\{\w+\}\}/.test(fs.readFileSync(brain, 'utf8'))) ok('CLAUDE.md knows who you are.');
  // With {{placeholders}} left, scripts/check.mjs says so below, with the fix: /onboard.

  // The phone relay.
  lines.push(relayLine(vault, env));

  // The notes.
  const notes = checkVault(vault);
  for (const r of notes.remarks) (/^CLAUDE\.md still has \{\{placeholders\}\}/.test(r) ? missing : ok)(r);
  for (const problem of notes.problems) missing(problem);
  if (!notes.problems.length) ok(`All ${notes.count} notes are in order.`);
  return lines;
}

/** The phone relay: from the config, which keys are set, the relay's link and the setup page's last test. */
export function relayLine(vault, env) {
  let config;
  try { config = loadConfig(vault); } catch { config = { relay: { backend: 'telegram' } }; }
  const backend = String(env.RELAY_BACKEND || config.relay.backend || 'telegram');
  let state;
  try {
    state = loadState(vault);
  } catch (e) {
    return { state: 'missing', text: `Phone relay: ${e.message}` };
  }
  const tested = readSetupRecord(vault).cards;
  const page = fs.existsSync(path.join(vault, 'setup', 'index.html'))
    ? 'the setup page (npm run setup)'
    : 'the setup page (npm run setup, in the template folder)';

  if (backend === 'mock') {
    return { state: 'demo', text: `Phone relay: questions go to a pretend chat in .private/mock. To get them on your phone, connect Telegram on ${page}.` };
  }
  if (backend === 'whatsapp') {
    if (!env.UNIPILE_DSN || !env.UNIPILE_API_KEY) return { state: 'missing', text: `Phone relay: it's set to WhatsApp, but the Unipile DSN or access token is missing. Add both on ${page}.` };
    const fp = fingerprint([env.UNIPILE_DSN, env.UNIPILE_API_KEY]);
    if (tested.whatsapp?.fp === fp && tested.whatsapp.state === 'failed') return { state: 'missing', text: `Phone relay: the last WhatsApp test failed. ${tested.whatsapp.detail}` };
    if (state.whatsapp?.accountId && state.whatsapp?.chatId) return { state: 'ok', text: 'Phone relay: WhatsApp, through Unipile, to the chat with yourself.' };
    return { state: 'missing', text: `Phone relay: Unipile is saved, but WhatsApp isn't linked to the chat with yourself yet. Press Test on the WhatsApp card on ${page}.` };
  }
  if (backend !== 'telegram') {
    return { state: 'missing', text: `Phone relay: "${backend}" isn't a relay backend. Set relay.backend in 06_Metadata/config.json to telegram, whatsapp or mock.` };
  }
  if (!env.TELEGRAM_BOT_TOKEN) {
    return { state: 'demo', text: `Phone relay: not connected, so Claude asks its questions at the laptop. To get them on your phone, add a Telegram bot on ${page}. It's free.` };
  }
  const fp = fingerprint([env.TELEGRAM_BOT_TOKEN]);
  if (tested.telegram?.fp === fp && tested.telegram.state === 'failed') return { state: 'missing', text: `Phone relay: the last Telegram test failed. ${tested.telegram.detail}` };
  const t = state.telegram || {};
  if (t.chatId && (!t.tokenFp || t.tokenFp === fp)) return { state: 'ok', text: `Phone relay: Telegram${t.botUsername ? `, through @${t.botUsername}` : ''}, linked to your chat.` };
  return { state: 'missing', text: `Phone relay: the Telegram bot is saved, but your chat isn't linked yet. Press Test on the Telegram card on ${page}, then tap Start in Telegram.` };
}
