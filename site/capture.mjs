#!/usr/bin/env node
// capture.mjs: records the run the site's first screen plays back.
//
//   node site/capture.mjs
//
// It builds a fresh demo vault in a temp folder and runs the real thing there: the
// session-start hook, then the phone relay on its practice backend (mock): two questions
// out, two replies in, collect, and the lines that land in today's note. Every line in
// site/src/capture.json is what those commands printed or wrote; nothing is typed by
// hand. The practice backend stands in for the phone, so no message leaves this computer.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findBash } from '../scripts/shell.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'site', 'src', 'capture.json');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-capture-'));
const vault = path.join(tmp, 'jarvis-demo');

function run(cmd, args, opts = {}) {
  const t = performance.now();
  const r = spawnSync(cmd, args, { cwd: vault, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: vault }, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return { text: r.stdout.trimEnd(), ms: Math.round(performance.now() - t) };
}
const lines = (text) => text.split(/\r?\n/);
const relay = (...a) => run(process.execPath, ['modules/messaging/relay.mjs', ...a, '--backend', 'mock']);
const shown = (...a) => ['node modules/messaging/relay.mjs', ...a.map((x) => (/\s|\?/.test(x) ? `"${x}"` : x)), '--backend mock'].join(' ');

try {
  const made = spawnSync(process.execPath, [path.join(root, 'scripts', 'make-demo.mjs'), vault, '--no-git'], { encoding: 'utf8' });
  if (made.status !== 0) throw new Error(made.stderr);

  const steps = [];
  const bash = findBash();
  if (!bash) throw new Error('bash is needed to run the session-start hook.');
  const start = run(bash, [path.join(vault, 'scripts', 'session-start.sh')], { input: '{}' });
  steps.push({ kind: 'session', label: 'A session starts', lines: [JSON.parse(start.text).systemMessage] });

  relay('connect');
  const questions = ['Send the change order for the extra labels? [Yes|No]', 'Book the print run for 2 Dec, or wait a week?'];
  const asked = relay('ask', ...questions);
  steps.push({ kind: 'command', cmd: shown('ask', ...questions), lines: lines(asked.text), ms: asked.ms });

  const outbox = fs.readFileSync(path.join(vault, '.private', 'mock', 'outbox.jsonl'), 'utf8').trim().split('\n');
  steps.push({ kind: 'phone', label: 'The message to your phone', lines: lines(JSON.parse(outbox.at(-1)).text) });

  const replies = ['1 yes', "2 wait, the paper sample isn't in"];
  for (const r of replies) relay('mock-reply', r);
  steps.push({ kind: 'reply', label: 'The replies', lines: replies });

  const collected = relay('collect');
  steps.push({ kind: 'command', cmd: shown('collect'), lines: lines(collected.text), ms: collected.ms });

  const notes = fs.readdirSync(path.join(vault, 'Daily Notes')).filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n)).sort();
  const today = notes.at(-1);
  const note = fs.readFileSync(path.join(vault, 'Daily Notes', today), 'utf8');
  const relaySection = note.slice(note.indexOf('## Relay')).split(/\n## /)[0].trimEnd();
  steps.push({ kind: 'note', label: `Daily Notes/${today}`, lines: lines(relaySection) });

  const capture = {
    about: 'Recorded by site/capture.mjs on a fresh demo vault: the session-start hook and the phone relay on its practice backend. Every line is what the commands printed or wrote.',
    recorded: new Date().toISOString().slice(0, 10),
    steps,
  };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(capture, null, 2) + '\n');
  console.log(`Recorded ${steps.length} steps into ${path.relative(root, out)}.`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
