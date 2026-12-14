#!/usr/bin/env node
// rename.mjs: changes the product name or the assistant's name in one go.
//
//   node scripts/rename.mjs --product NewName     README, docs, LICENSE, package files
//   node scripts/rename.mjs --assistant NewName   CLAUDE.md, commands, scripts, relay messages
//
// The current names live in one place, 06_Metadata/config.json ("productName"
// and "assistantName"). This script replaces the old name with the new one in
// the files where that name means the product (or the assistant), then updates
// the config. Notes in the vault are left alone.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const configFile = path.join(root, '06_Metadata', 'config.json');
const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));

const args = process.argv.slice(2);
const which = args.includes('--product') ? 'product' : args.includes('--assistant') ? 'assistant' : null;
const next = which && args[args.indexOf(`--${which}`) + 1];
if (!which || !next || next.startsWith('--')) {
  console.error('Usage: node scripts/rename.mjs --product NewName | --assistant NewName');
  process.exit(1);
}

const key = which === 'product' ? 'productName' : 'assistantName';
const old = config[key];
if (old === next) {
  console.log(`Already called ${next}.`);
  process.exit(0);
}

const PRODUCT_FILES = ['README.md', 'LICENSE', 'package.json', 'docs', 'modules/messaging/README.md', 'modules/messaging/package.json'];
const ASSISTANT_FILES = ['CLAUDE.md', '00_Index.md', 'TODO.md', '.claude/commands', 'scripts/session-start.sh', 'scripts/session-start.ps1', 'modules/messaging/src', 'examples/demo-vault/CLAUDE.md'];
const targets = which === 'product' ? PRODUCT_FILES : ASSISTANT_FILES;

function files(p) {
  const full = path.join(root, p);
  if (!fs.existsSync(full)) return [];
  if (fs.statSync(full).isFile()) return [full];
  return fs.readdirSync(full, { recursive: true })
    .map((f) => path.join(full, f))
    .filter((f) => fs.statSync(f).isFile() && /\.(md|mjs|json|sh|ps1|html|txt)$|LICENSE$/.test(f));
}

const word = new RegExp(`\\b${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
const lower = new RegExp(`\\b${old.toLowerCase()}\\b`, 'g');
let changed = 0;
for (const f of targets.flatMap(files)) {
  const before = fs.readFileSync(f, 'utf8');
  let after = before.replace(word, next);
  if (which === 'product') after = after.replace(lower, next.toLowerCase().replace(/\s+/g, '-'));
  if (after !== before) {
    fs.writeFileSync(f, after);
    changed++;
    console.log(`updated ${path.relative(root, f)}`);
  }
}
config[key] = next;
fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');
console.log(`${which} name: ${old} -> ${next} (${changed} file(s), plus 06_Metadata/config.json)`);
