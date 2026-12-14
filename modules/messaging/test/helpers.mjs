import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const fixturesDir = path.join(here, '..', 'fixtures');
const repoRoot = path.join(here, '..', '..', '..');

export function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(fixturesDir, name), 'utf8'));
}

/**
 * A fetch that answers from fixtures. `routes` is a list of
 * { match: (url, init) => boolean, reply: (url, init, call) => body | Response-like }.
 * Every call is recorded. An unmatched call fails the test: no live network, ever.
 */
export function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const u = String(url);
    const call = { url: u, method: init.method || 'GET', body: init.body, headers: init.headers || {} };
    calls.push(call);
    const route = routes.find((r) => r.match(u, init, call));
    if (!route) throw new Error(`Unexpected request in test: ${call.method} ${u}`);
    const out = await route.reply(u, init, call);
    if (out && out.__raw) {
      return { ok: true, status: 200, json: async () => { throw new Error('not json'); }, arrayBuffer: async () => out.bytes };
    }
    const status = out?.__status || 200;
    return { ok: status < 400, status, json: async () => out, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  fn.calls = calls;
  return fn;
}

export function raw(bytes) {
  return { __raw: true, bytes };
}

/** A throwaway vault with the real Daily Note template and a config. */
export function tmpVault({ timezone = 'UTC' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-test-'));
  fs.mkdirSync(path.join(dir, '06_Metadata', 'Templates'), { recursive: true });
  fs.copyFileSync(
    path.join(repoRoot, '06_Metadata', 'Templates', 'Daily Note.md'),
    path.join(dir, '06_Metadata', 'Templates', 'Daily Note.md'),
  );
  fs.writeFileSync(
    path.join(dir, '06_Metadata', 'config.json'),
    JSON.stringify({ assistantName: 'Jarvis', timezone, relay: { backend: 'mock', maxSendsPerHour: 30, minSecondsBetweenSends: 0 } }),
  );
  return dir;
}

export function read(file) {
  return fs.readFileSync(file, 'utf8');
}

/** A fixed clock that moves only when told to. */
export function clock(iso) {
  let t = Date.parse(iso);
  const now = () => new Date(t);
  now.advance = (ms) => { t += ms; };
  return now;
}
