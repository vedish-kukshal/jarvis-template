#!/usr/bin/env node
// doctor.mjs: checks that this vault is ready to use, and says how to fix what isn't.
//
//   node scripts/doctor.mjs [vault-dir]
//
// Your setup (Node.js, git, Claude Code, the shell the hooks run in, backups), whether
// CLAUDE.md knows who you are, the phone relay, and your notes (through scripts/check.mjs).
// Each line is one plain sentence: what's set up, what runs on the demo, and what to fix,
// with the fix. The setup page's Ready checklist shows the same lines (scripts/doctor-lines.mjs).
// It never prints a key. Exits 1 only when something must be fixed. No dependencies.

import path from 'node:path';
import { doctorLines } from './doctor-lines.mjs';

const vault = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || '.');
const lines = doctorLines(vault);

const mark = { ok: 'ok   ', demo: 'demo ', missing: 'fix  ' };
for (const state of ['ok', 'demo', 'missing']) {
  for (const l of lines.filter((x) => x.state === state)) console.log(`${mark[state]} ${l.text}`);
}
const fix = lines.filter((l) => l.state === 'missing').length;
const demo = lines.some((l) => l.state === 'demo');
console.log('');
if (fix) console.log(`${fix} thing${fix === 1 ? '' : 's'} to fix, each with its fix above.${demo ? ' Anything marked demo keeps running on made-up data until you set it up.' : ''}`);
else console.log(demo ? 'All set. Anything marked demo keeps running on made-up data until you set it up.' : 'All set.');
process.exitCode = fix ? 1 : 0;
