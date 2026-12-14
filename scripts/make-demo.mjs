#!/usr/bin/env node
// make-demo.mjs: builds a working copy of the demo vault you can open in Claude Code.
//
//   node scripts/make-demo.mjs <empty-folder> [--no-git]
//
// Copies examples/demo-vault, then adds the template's machinery around it
// (.claude/, scripts/, modules/messaging/, the schema and the note templates,
// .gitignore and .env.example), and runs `git init`. The demo's own notes and
// config are never overwritten.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dest = args.find((a) => !a.startsWith('--'));
if (!dest) {
  console.error('Usage: node scripts/make-demo.mjs <empty-folder> [--no-git]');
  process.exit(1);
}
const out = path.resolve(dest);
if (fs.existsSync(out) && fs.readdirSync(out).length) {
  console.error(`${out} is not empty. Pick an empty or new folder.`);
  process.exit(1);
}

const skip = (src) => /[\\/](node_modules|\.private)([\\/]|$)/.test(src)
  // The setup page and its server stay in the template: a demo needs no keys.
  || /[\\/]\.claude[\\/]commands[\\/]setup\.md$/.test(src)
  || /[\\/]scripts[\\/]setup-[\w.-]+$/.test(src);
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'examples', 'demo-vault'), out, { recursive: true, filter: (s) => !skip(s) });

const machinery = [
  '.claude',
  'scripts',
  path.join('modules', 'messaging'),
  path.join('06_Metadata', 'schema.md'),
  path.join('06_Metadata', 'Templates'),
  '.gitignore',
  '.env.example',
];
for (const m of machinery) {
  const from = path.join(root, m);
  const to = path.join(out, m);
  fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false, filter: (s) => !skip(s) });
}
for (const dir of ['00_Inbox', '02_Areas', '03_Resources', '04_Archive', '05_Attachments', 'Learning']) {
  const d = path.join(out, dir);
  if (!fs.existsSync(d)) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, '.gitkeep'), '');
  }
}

if (!args.includes('--no-git')) {
  const git = (...a) => spawnSync('git', a, { cwd: out, encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  const c = git('commit', '-q', '-m', 'demo vault');
  if (c.status !== 0) console.log('git init done; the first commit needs git user.name and user.email set.');
}

console.log(`Demo vault ready in ${out}\nNext: cd there, run "node scripts/doctor.mjs", then open Claude Code (run: claude) and ask "What's open, and what did I promise this week?"`);
