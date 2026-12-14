// `npm test` must work on Node 20, the oldest Node the template supports.
// Node 20 can't expand a pattern such as "test/*.test.mjs" given to `node --test`,
// so the scripts name each file through scripts/run-tests.mjs instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const runner = path.join(root, 'scripts', 'run-tests.mjs');
// Run as a person would: outside this test run, so the inner run prints its own report.
const env = { ...process.env };
delete env.NODE_TEST_CONTEXT;

test('no npm script gives node --test a pattern to expand', () => {
  for (const file of ['package.json', path.join('modules', 'messaging', 'package.json')]) {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    for (const [name, cmd] of Object.entries(scripts)) {
      assert.doesNotMatch(cmd, /node --test[^&|]*\*/, `${file} "${name}" needs Node 21 or later: ${cmd}`);
    }
  }
});

test('run-tests runs every *.test.mjs in a folder, and only those', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-tests-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.test.mjs'), "import test from 'node:test'; test('a', () => {});\n");
    fs.writeFileSync(path.join(dir, 'helpers.mjs'), "throw new Error('a helper is not a test');\n");
    let r = spawnSync(process.execPath, [runner, dir], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /# pass 1/);

    fs.writeFileSync(path.join(dir, 'b.test.mjs'), "import test from 'node:test'; test('b', () => { throw new Error('no'); });\n");
    r = spawnSync(process.execPath, [runner, dir], { encoding: 'utf8', env });
    assert.equal(r.status, 1, 'a failing test fails the run');
    assert.match(r.stdout, /# pass 1[\s\S]*# fail 1|# fail 1[\s\S]*# pass 1/);

    r = spawnSync(process.execPath, [runner, path.join(dir, 'nowhere')], { encoding: 'utf8', env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /No folder named/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
