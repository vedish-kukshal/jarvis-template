#!/usr/bin/env node
// check.mjs: checks a vault's notes against 06_Metadata/schema.md and the link rules.
// scripts/doctor.mjs runs it after checking your setup; that's the command to use.
//
//   node scripts/check.mjs [vault-dir] [--strict]
//
// Checks: every note's frontmatter parses and has its type's required fields;
// every note ends with ## Related; every [[wikilink]] resolves; links in
// ## Related go both ways (links to the hub notes are exempt); every command
// file in .claude/commands parses and has a description; settings.json and
// config.json parse. --strict also fails on {{placeholders}} (use it for a
// filled vault such as examples/demo-vault). Every finding is one plain
// sentence that says what is wrong and how to fix it. No dependencies.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MACHINERY = new Set(['.git', '.claude', '.private', '.obsidian', 'scripts', 'modules', 'setup', 'site', 'docs', 'examples', 'node_modules']);
const NOT_NOTES = new Set(['README.md', 'LICENSE', 'STATUS.md', 'CHANGELOG.md']);
const HUBS = new Set(['00_Index', 'CLAUDE', 'TODO', 'schema']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- a small YAML subset: flat "key: value" frontmatter ----------
export function parseFrontmatter(text) {
  const src = text.replace(/\r\n/g, '\n');
  if (!src.startsWith('---\n')) return { fm: null, body: src };
  const end = src.indexOf('\n---', 4);
  if (end === -1) throw new Error('frontmatter is not closed with ---');
  const block = src.slice(4, end);
  const body = src.slice(end + 4);
  const fm = {};
  for (const [i, line] of block.split('\n').entries()) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = line.match(/^([A-Za-z_][\w-]*):(?:\s+(.*))?$/);
    if (!m) throw new Error(`frontmatter line ${i + 1} does not parse: "${line}"`);
    fm[m[1]] = parseScalar((m[2] ?? '').replace(/\s+#.*$/, '').trim(), i + 1);
  }
  return { fm, body };
}

function parseScalar(v, lineNo) {
  if (v === '') return '';
  if (v.startsWith('"')) {
    if (!/^"(?:[^"\\]|\\.)*"$/.test(v)) throw new Error(`frontmatter line ${lineNo}: unclosed double quote`);
    return JSON.parse(v);
  }
  if (v.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(v)) throw new Error(`frontmatter line ${lineNo}: unclosed single quote`);
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (v.startsWith('[')) {
    if (!v.endsWith(']')) throw new Error(`frontmatter line ${lineNo}: unclosed [ list`);
    const inner = v.slice(1, -1).trim();
    return inner ? inner.split(',').map((s) => parseScalar(s.trim(), lineNo)) : [];
  }
  if (v === 'true' || v === 'false') return v === 'true';
  return v;
}

// ---------- the note types from schema.md ----------
const enumOf = (...xs) => (v) => xs.includes(v) || `must be one of ${xs.join(', ')}`;
const isDate = (v) => DATE.test(String(v)) || 'must be YYYY-MM-DD';
const isDateOrDash = (v) => v === '—' || DATE.test(String(v)) || 'must be YYYY-MM-DD or "—"';
const nonEmpty = (v) => (v !== '' && v !== undefined) || 'is empty';

const TYPES = [
  { test: (r) => /^People\//.test(r), tag: 'people', fields: { name: nonEmpty, role: nonEmpty, company: nonEmpty,
    relationship: enumOf('family', 'friend', 'partner', 'team', 'client', 'prospect', 'mentor', 'investor', 'supplier', 'other'),
    last_interaction: isDateOrDash, next_step: nonEmpty } },
  { test: (r) => /^01_Projects\//.test(r), tag: 'project', fields: { name: nonEmpty,
    status: enumOf('active', 'paused', 'done', 'archived'), priority: enumOf('high', 'medium', 'low'), started: isDate, owner: nonEmpty } },
  { test: (r) => /^02_Areas\//.test(r), tag: 'area', fields: { status: enumOf('on-track', 'needs-attention', 'neglected'), updated: isDate } },
  { test: (r) => /^Daily Notes\/\d{4}-\d{2}-\d{2}\.md$/.test(r), tag: 'daily', fields: { date: isDate },
    extra: (fm, r) => (fm.date === path.basename(r, '.md') ? true : 'the date field does not match the file name: make them the same') },
  { test: (r) => /^Daily Notes\/\d{4}-W\d{2}-weekly\.md$/.test(r), tag: 'weekly', fields: { week: (v) => /^\d{4}-W\d{2}$/.test(v) || 'must be YYYY-Www', start: isDate } },
  { test: (r) => /^Decisions\/Relay\//.test(r), tag: 'relay', fields: { date: isDate, ask_id: nonEmpty, channel: enumOf('telegram', 'whatsapp', 'mock') } },
  { test: (r) => /^Decisions\/[^/]+$/.test(r), tag: 'decision', fields: { date: isDate, topic: nonEmpty,
    status: enumOf('decided', 'revisiting', 'reversed'), decided_by: nonEmpty },
    extra: (fm, r) => (path.basename(r).startsWith(`${fm.date}-`) ? true : 'a decision file name must start with its date, as in 2026-01-14-topic.md: rename the file') },
  { test: (r) => /^Goals\//.test(r), tag: 'goals', fields: { period: nonEmpty, status: enumOf('active', 'done', 'abandoned') } },
  { test: (r) => /^03_Resources\//.test(r), tag: 'resource', fields: { purpose: nonEmpty, updated: isDate } },
  { test: (r) => /^Learning\//.test(r), tag: 'learning', fields: { purpose: nonEmpty, updated: isDate } },
  { test: (r) => r === '00_Index.md', tag: 'index', fields: { updated: isDate } },
  { test: (r) => r === 'TODO.md', tag: 'todo', fields: { updated: isDate } },
  { test: (r) => r === '06_Metadata/schema.md', tag: 'metadata', fields: { updated: isDate } },
];

// ---------- collect notes ----------
function walk(vault, rel, dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const r = rel(full);
    if (e.isDirectory()) {
      if (MACHINERY.has(e.name) && path.dirname(full) === vault) continue;
      if (r === '06_Metadata/Templates') continue;
      walk(vault, rel, full, out);
    } else if (e.name.endsWith('.md') && !(NOT_NOTES.has(e.name) && path.dirname(full) === vault)) {
      out.push(full);
    }
  }
  return out;
}

function wikilinks(text) {
  return [...text.matchAll(/(!?)\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)].map((m) => ({ embed: m[1] === '!', target: m[2].trim() }));
}

function relatedSection(body) {
  const m = body.match(/^## Related[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  return m ? m[1] : null;
}

function stripCode(text) {
  return text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '').replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * Checks the vault in `vaultDir`. Returns { notes, problems, notes } where problems
 * and remarks are plain sentences, each saying what is wrong and how to fix it.
 */
export function checkVault(vaultDir, { strict = false } = {}) {
const vault = path.resolve(vaultDir);
const errors = [];
const warnings = [];
const rel = (f) => path.relative(vault, f).split(path.sep).join('/');
const err = (_file, msg) => errors.push(msg);
const warn = (_file, msg) => warnings.push(msg);
let assistant = 'Jarvis';
try { assistant = JSON.parse(fs.readFileSync(path.join(vault, '06_Metadata', 'config.json'), 'utf8')).assistantName || assistant; } catch { /* the JSON check below reports it */ }

const notes = walk(vault, rel, vault);
const byName = new Map();
for (const f of notes) {
  const name = path.basename(f, '.md');
  if (byName.has(name)) err(f, `${rel(f)} has the same name as ${rel(byName.get(name))}, so a [[${name}]] link can't tell them apart: rename one of them.`);
  byName.set(name, f);
}


const related = new Map();
for (const f of notes) {
  const r = rel(f);
  const text = fs.readFileSync(f, 'utf8');
  let fm;
  let body;
  try {
    ({ fm, body } = parseFrontmatter(text));
  } catch (e) {
    err(f, `${rel(f)}: the frontmatter (the key: value block between the --- lines at the top) doesn't read (${e.message}): fix that line.`);
    continue;
  }

  const type = TYPES.find((t) => t.test(r));
  if (type) {
    if (!fm) err(f, `${rel(f)} has no frontmatter: copy the block between the --- lines from its template in 06_Metadata/Templates.`);
    else {
      if (!Array.isArray(fm.tags)) err(f, `${rel(f)}: tags must be a list: write it as tags: [${type.tag}].`);
      else if (!fm.tags.includes(type.tag)) err(f, `${rel(f)}: tags must include ${type.tag}: add it to the list.`);
      for (const [k, check] of Object.entries(type.fields)) {
        if (!(k in fm)) { err(f, `${rel(f)} has no "${k}" field: add it to the frontmatter (06_Metadata/schema.md says what goes there, and "—" means not known).`); continue; }
        const ok = check(fm[k]);
        if (ok !== true) err(f, `${rel(f)}: "${k}" ${ok}: fix the value in the frontmatter.`);
      }
      if (type.extra) {
        const ok = type.extra(fm, r);
        if (ok !== true) err(f, `${rel(f)}: ${ok}.`);
      }
    }
  }

  const rs = relatedSection(body);
  if (rs === null) err(f, `${rel(f)} doesn't end with a "## Related" section: add one with at least one [[link]], so the note isn't cut off from the rest.`);
  else related.set(path.basename(f, '.md'), new Set(wikilinks(rs).map((l) => l.target)));

  for (const l of wikilinks(stripCode(body))) {
    const target = l.target.replace(/\.md$/, '');
    if (l.embed && /\.(ogg|oga|opus|m4a|mp3|png|jpe?g|gif|pdf|webp)$/i.test(target)) {
      if (!fs.existsSync(path.join(vault, target))) warn(f, `${rel(f)} shows ${target}, which isn't in this folder. That's expected for relay voice notes, which git doesn't save.`);
      continue;
    }
    if (!byName.has(path.basename(target))) err(f, `${rel(f)} links to [[${l.target}]], but no note has that name: fix the spelling, or create the note.`);
  }

  if (path.basename(f) !== 'CLAUDE.md' && /\{\{[^}]*\}\}/.test(stripCode(text))) {
    (strict ? err : warn)(f, `${rel(f)} still has {{placeholders}}: replace each with a real value, or delete the line.`);
  }
}

// Two-way links in ## Related.
for (const [name, links] of related) {
  for (const target of links) {
    if (HUBS.has(target) || !related.has(target)) continue;
    if (!related.get(target).has(name)) err(byName.get(name), `${rel(byName.get(name))} lists [[${target}]] under Related, but ${target} doesn't link back: add [[${name}]] to the Related section of ${target}.`);
  }
}

// CLAUDE.md placeholders are expected before /onboard.
const brain = path.join(vault, 'CLAUDE.md');
if (fs.existsSync(brain) && /\{\{[^}]*\}\}/.test(fs.readFileSync(brain, 'utf8'))) {
  (strict ? err : warn)(brain, `CLAUDE.md still has {{placeholders}}, so ${assistant} doesn't know who you are yet: open Claude Code in this folder and type /onboard.`);
}

// Command files.
const cmdDir = path.join(vault, '.claude', 'commands');
if (fs.existsSync(cmdDir)) {
  for (const name of fs.readdirSync(cmdDir).filter((n) => n.endsWith('.md'))) {
    const f = path.join(cmdDir, name);
    try {
      const { fm, body } = parseFrontmatter(fs.readFileSync(f, 'utf8'));
      if (!fm) err(f, `${rel(f)} has no frontmatter: start it with a --- block holding a description: line.`);
      else if (!fm.description) err(f, `${rel(f)} has no description: add a description: line to its frontmatter, saying in one line what the command does.`);
      if (!/^# /m.test(body)) err(f, `${rel(f)} has no title: add a "# " heading under the frontmatter.`);
    } catch (e) {
      err(f, `${rel(f)}: the frontmatter doesn't read (${e.message}): fix that line.`);
    }
  }
}

// JSON files.
for (const j of ['.claude/settings.json', '06_Metadata/config.json']) {
  const f = path.join(vault, j);
  if (!fs.existsSync(f)) continue;
  try {
    const parsed = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (j === '.claude/settings.json') {
      for (const [event, groups] of Object.entries(parsed.hooks || {})) {
        for (const g of groups) for (const h of g.hooks || []) {
          const script = (h.command || '').match(/scripts\/[\w.-]+/);
          if (script && !fs.existsSync(path.join(vault, script[0]))) err(f, `.claude/settings.json runs ${script[0]} when a session ${event === 'Stop' ? 'turn ends' : 'starts'}, but that file is missing: copy scripts/ again from the template.`);
        }
      }
    }
  } catch (e) {
    err(f, `${j} isn't valid JSON (${e.message}): fix it, or copy it again from the template.`);
  }
}

return { count: notes.length, problems: errors, remarks: warnings };
}

// ---------- command line ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--')) || '.';
  const { count, problems, remarks } = checkVault(dir, { strict: args.includes('--strict') });
  const label = path.relative(process.cwd(), path.resolve(dir)).split(path.sep).join('/') || 'this folder';
  printFindings(label, count, problems, remarks);
  process.exitCode = problems.length ? 1 : 0;
}

export function printFindings(label, count, problems, remarks) {
  for (const r of remarks) console.log(`Note: ${r}`);
  for (const p of problems) console.log(`Fix:  ${p}`);
  if (!problems.length) console.log(`All ${count} notes in ${label} are in order.`);
  else console.log(`${count} notes checked in ${label}: ${problems.length} thing${problems.length === 1 ? '' : 's'} to fix, listed above.`);
}
