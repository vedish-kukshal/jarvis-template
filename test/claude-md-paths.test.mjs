// Every folder, file and command that CLAUDE.md names must exist where it is read:
// in the template itself, and in a demo built by make-demo. The 9 Dec stress test
// found the demo's CLAUDE.md naming docs/ and examples/, which a demo doesn't have.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Made the first time they are used, so a fresh copy doesn't have them yet.
const madeOnUse = new Set(['.private/sealed.md', '05_Attachments/relay/']);
// Named in the folder table next to their parent folder.
const relativeTo = { 'Templates/': '06_Metadata/Templates/', 'schema.md': '06_Metadata/schema.md', 'config.json': '06_Metadata/config.json' };

/** The paths and commands CLAUDE.md names in backticks. */
export function namedPaths(text) {
  const found = new Set();
  for (const [, token] of text.matchAll(/`([^`\s]+)`/g)) {
    if (/YYYY|\{\{|<|\.\.\./.test(token)) continue;
    if (/^\/[a-z-]+$/.test(token)) { found.add(token); continue; }
    if (relativeTo[token]) { found.add(relativeTo[token]); continue; }
    if (token.includes('/') || /^[\w.-]+\.(md|json|mjs)$/.test(token)) found.add(token);
  }
  return [...found].sort();
}

function missingIn(dir) {
  const text = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  const missing = [];
  for (const p of namedPaths(text)) {
    if (madeOnUse.has(p)) continue;
    const onDisk = p.startsWith('/') ? path.join('.claude', 'commands', `${p.slice(1)}.md`) : p;
    if (!fs.existsSync(path.join(dir, onDisk))) missing.push(p);
  }
  return missing;
}

test('the paths are found the way CLAUDE.md writes them', () => {
  const sample = 'Read `00_Index.md` and `06_Metadata/schema.md`. Run `/onboard`. Files: `Daily Notes/YYYY-MM-DD.md`, `scripts/` and `{{x}}`. `Templates/` too.';
  assert.deepEqual(namedPaths(sample), ['/onboard', '00_Index.md', '06_Metadata/Templates/', '06_Metadata/schema.md', 'scripts/']);
});

test("every path the template's CLAUDE.md names exists in the template", () => {
  assert.deepEqual(missingIn(root), []);
});

test("every path the demo's CLAUDE.md names exists in a demo built by make-demo", () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-demo-')), 'demo');
  try {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'make-demo.mjs'), out, '--no-git'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(missingIn(out), []);
  } finally {
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});
