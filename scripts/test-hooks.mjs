#!/usr/bin/env node
// test-hooks.mjs: runs both hooks against a scratch copy of the demo vault.
//
//   node scripts/test-hooks.mjs
//
// Builds the demo vault in a temp folder, feeds each hook the JSON Claude Code
// sends, and checks what happened: the session-start summary, a local commit
// with no remote, gitignored files kept out, the secret guard, no push to an
// unconfirmed remote, a push once confirmed. Runs the bash scripts, and the
// PowerShell ones too when PowerShell is installed. Deletes the temp folder after.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findBash } from './shell.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-hooks-'));
const identity = {
  GIT_AUTHOR_NAME: 'Hook Test', GIT_AUTHOR_EMAIL: 'hook-test@example.invalid',
  GIT_COMMITTER_NAME: 'Hook Test', GIT_COMMITTER_EMAIL: 'hook-test@example.invalid',
};

function sh(cmd, args, { cwd, input = '', env = {} } = {}) {
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', env: { ...process.env, ...identity, ...env } });
  if (r.error) throw r.error;
  return r;
}
const git = (vault, ...a) => sh('git', a, { cwd: vault }).stdout.trim();
const commits = (vault) => Number(git(vault, 'rev-list', '--count', 'HEAD'));

function have(cmd, args) {
  try { return sh(cmd, args).status === 0; } catch { return false; }
}

const runners = [];
const bash = findBash();
if (bash) {
  runners.push({
    name: 'bash',
    start: (vault, input) => sh(bash, [path.join(vault, 'scripts', 'session-start.sh')], { cwd: vault, input, env: { CLAUDE_PROJECT_DIR: vault } }),
    stop: (vault, input, project = vault) => sh(bash, [path.join(vault, 'scripts', 'auto-sync.sh')], { cwd: project, input, env: { CLAUDE_PROJECT_DIR: project } }),
  });
} else {
  console.log('Skipped: bash was not found, so the bash hook scripts were not tested. On Windows, install Git for Windows, which includes Git Bash.');
}
const pwsh = ['pwsh', 'powershell'].find((p) => have(p, ['-NoProfile', '-Command', 'exit 0']));
if (pwsh) {
  const ps = (script) => (vault, input, project = vault) => sh(pwsh, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(vault, 'scripts', script)], { cwd: project, input, env: { CLAUDE_PROJECT_DIR: project } });
  runners.push({ name: pwsh, start: ps('session-start.ps1'), stop: ps('auto-sync.ps1') });
} else {
  console.log('Skipped: PowerShell was not found, so the PowerShell hook scripts were not tested. That is fine on a Mac or Linux unless you plan to use them.');
}
if (!runners.length) {
  console.error('Neither bash nor PowerShell is available; cannot test the hooks.');
  process.exit(1);
}

const startInput = JSON.stringify({ session_id: 'test', transcript_path: '/dev/null', cwd: '.', hook_event_name: 'SessionStart', source: 'startup' });
const stopInput = JSON.stringify({ session_id: 'test', transcript_path: '/dev/null', cwd: '.', hook_event_name: 'Stop', stop_hook_active: false });

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log(`  ok  ${label}`);
}

try {
  for (const run of runners) {
    console.log(`\n${run.name}`);
    const vault = path.join(tmp, `vault-${run.name}`);
    const made = sh(process.execPath, [path.join(root, 'scripts', 'make-demo.mjs'), vault]);
    assert.equal(made.status, 0, made.stderr);
    const base = commits(vault);

    check('SessionStart prints today\'s note state and the open-loop count', () => {
      const r = run.start(vault, startInput);
      assert.equal(r.status, 0, r.stderr);
      const out = JSON.parse(r.stdout.trim());
      const todo = fs.readFileSync(path.join(vault, 'TODO.md'), 'utf8');
      const open = (todo.match(/^\s*- \[ \]/gm) || []).length;
      assert.match(out.systemMessage, new RegExp(`open loops: ${open}$`));
      assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
      const ctx = out.hookSpecificOutput.additionalContext;
      const notes = fs.readdirSync(path.join(vault, 'Daily Notes')).filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n)).sort();
      const today = new Date().toISOString().slice(0, 10);
      if (!notes.includes(`${today}.md`)) assert.ok(ctx.includes(`The latest is Daily Notes/${notes.at(-1)}`), ctx);
      assert.ok(ctx.includes(`${open} open loop`), ctx);
      assert.ok(/Family call due/.test(ctx), `expected a family-call nudge: ${ctx}`);
      assert.ok(!/placeholders/.test(ctx), 'the demo vault is onboarded');
    });

    check('SessionStart dates today in the vault\'s time zone, not this computer\'s', () => {
      // Two zones 26 hours apart: at any moment at least one of them is on another date than here.
      const cfgFile = path.join(vault, '06_Metadata', 'config.json');
      const saved = fs.readFileSync(cfgFile, 'utf8');
      try {
        for (const zone of ['Pacific/Kiritimati', 'Etc/GMT+12']) {
          fs.writeFileSync(cfgFile, JSON.stringify({ ...JSON.parse(saved), timezone: zone }, null, 2));
          const r = run.start(vault, startInput);
          assert.equal(r.status, 0, r.stderr);
          const said = JSON.parse(r.stdout.trim()).systemMessage.match(/\d{4}-\d{2}-\d{2}/)[0];
          const there = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
          assert.equal(said, there, `${zone}: the hook said ${said}, the date there is ${there}`);
        }
      } finally {
        fs.writeFileSync(cfgFile, saved);
      }
    });

    check('Stop with no remote: commits locally, quietly', () => {
      fs.writeFileSync(path.join(vault, 'Daily Notes', '2026-11-27.md'), '---\ndate: 2026-11-27\ntags: [daily]\n---\n# 2026-11-27\n\n## Related\n- [[00_Index]]\n');
      fs.writeFileSync(path.join(vault, '.env'), 'TELEGRAM_BOT_TOKEN=not-a-real-token\n');
      fs.mkdirSync(path.join(vault, '.private'), { recursive: true });
      fs.writeFileSync(path.join(vault, '.private', 'sealed.md'), '# Sealed\n- never in git\n');
      const r = run.stop(vault, stopInput);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim(), '');
      assert.equal(commits(vault), base + 1);
      const tracked = git(vault, 'ls-files');
      assert.ok(tracked.includes('Daily Notes/2026-11-27.md'));
      assert.ok(!tracked.includes('.env\n') && !tracked.endsWith('.env'), '.env must not be committed');
      assert.ok(!tracked.includes('.private/'), '.private/ must not be committed');
    });

    check('Stop with nothing changed: no empty commit', () => {
      const r = run.stop(vault, stopInput);
      assert.equal(r.status, 0);
      assert.equal(commits(vault), base + 1);
    });

    check('Stop never commits a file .gitignore excludes, even one tracked before', () => {
      const media = path.join(vault, '05_Attachments', 'relay', 'old.ogg');
      fs.mkdirSync(path.dirname(media), { recursive: true });
      fs.writeFileSync(media, 'v1');
      git(vault, 'add', '-f', media);
      git(vault, 'commit', '-q', '-m', 'tracked by mistake');
      fs.writeFileSync(media, 'v2');
      fs.appendFileSync(path.join(vault, 'Daily Notes', '2026-11-27.md'), '\nA line.\n');
      const before = commits(vault);
      const r = run.stop(vault, stopInput);
      assert.equal(r.status, 0);
      assert.equal(commits(vault), before + 1);
      assert.equal(git(vault, 'show', 'HEAD:05_Attachments/relay/old.ogg'), 'v1');
      assert.match(git(vault, 'status', '--porcelain'), /old\.ogg/);
      git(vault, 'rm', '-q', '--cached', media);
      git(vault, 'commit', '-q', '-m', 'untrack media');
    });

    check('Stop refuses to commit something that looks like a secret', () => {
      const fake = ['sk', 'live', 'x'.repeat(28)].join('-');
      const note = path.join(vault, '00_Inbox', 'pasted.md');
      fs.writeFileSync(note, `key: ${fake}\n`);
      const before = commits(vault);
      const r = run.stop(vault, stopInput);
      assert.equal(r.status, 0);
      assert.equal(commits(vault), before);
      assert.match(r.stdout, /looks like a secret/);
      fs.rmSync(note);
    });

    check('Stop with a remote not confirmed private: commits, does not push', () => {
      const bare = path.join(tmp, `remote-${run.name}.git`);
      sh('git', ['init', '-q', '--bare', bare]);
      git(vault, 'remote', 'add', 'origin', bare);
      fs.appendFileSync(path.join(vault, 'Daily Notes', '2026-11-27.md'), '\nAnother line.\n');
      const before = commits(vault);
      const r = run.stop(vault, stopInput);
      assert.equal(r.status, 0);
      assert.equal(commits(vault), before + 1);
      assert.equal(sh('git', ['--git-dir', bare, 'rev-list', '--all', '--count']).stdout.trim(), '0');
    });

    check('Stop with the remote confirmed private: pushes', () => {
      const bare = path.join(tmp, `remote-${run.name}.git`);
      const cfgFile = path.join(vault, '06_Metadata', 'config.json');
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
      cfg.autoSync.remoteConfirmedPrivate = true;
      fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n');
      const r = run.stop(vault, stopInput);
      assert.equal(r.status, 0, r.stderr);
      const branch = git(vault, 'symbolic-ref', '--short', 'HEAD');
      assert.equal(sh('git', ['--git-dir', bare, 'rev-parse', branch]).stdout.trim(), git(vault, 'rev-parse', 'HEAD'));
    });

    check('Stop outside a git repository: exits 0 and does nothing', () => {
      const plain = path.join(tmp, `plain-${run.name}`);
      fs.mkdirSync(plain);
      const r = run.stop(vault, stopInput, plain);
      assert.equal(r.status, 0);
      assert.equal(r.stdout.trim(), '');
    });
  }
  console.log(`\nhooks: ${passed} checks passed across ${runners.map((r) => r.name).join(' and ')}.`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
