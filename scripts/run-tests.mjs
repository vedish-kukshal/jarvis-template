#!/usr/bin/env node
// run-tests.mjs: runs every *.test.mjs file in the folders given, with Node's own test runner.
//
//   node scripts/run-tests.mjs <folder> [<folder> ...]
//
// It names the files itself because `node --test "test/*.test.mjs"` needs Node 21 or later
// to expand the pattern, and this template supports Node 20.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const dirs = process.argv.slice(2);
if (!dirs.length) {
  console.error('Usage: node scripts/run-tests.mjs <folder> [<folder> ...]');
  process.exit(1);
}

const files = [];
for (const dir of dirs) {
  if (!fs.existsSync(dir)) {
    console.error(`No folder named ${dir}.`);
    process.exit(1);
  }
  for (const name of fs.readdirSync(dir).sort()) {
    if (name.endsWith('.test.mjs')) files.push(path.join(dir, name));
  }
}
if (!files.length) {
  console.error(`No *.test.mjs files in ${dirs.join(', ')}.`);
  process.exit(1);
}

const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(r.status ?? 1);
