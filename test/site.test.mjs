// The site builds into a folder that works on any address: every path is relative and
// every file it points at is there, nothing is fetched from another host, and the two
// ways in are the README's, word for word.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, fromReadme, renderCapture } from '../site/build.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

function built() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-site-'));
  build(dest);
  return dest;
}

test('the site builds with every placeholder filled and every local path there', () => {
  const dest = built();
  try {
    const html = fs.readFileSync(path.join(dest, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /%[A-Z]+%/);
    const refs = [...html.matchAll(/\b(?:src|href|poster)="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length > 10);
    for (const ref of refs) {
      if (/^(https:\/\/github\.com\/|data:|#|\.\/$)/.test(ref)) continue;
      assert.doesNotMatch(ref, /^(\/|[a-z]+:)/i, `${ref} must be a relative path`);
      assert.ok(fs.existsSync(path.join(dest, ref.split(/[?#]/)[0])), `${ref} is missing from the build`);
    }
    for (const css of ['look/look.css', 'look/figure.css', 'site.css']) {
      for (const [, url] of fs.readFileSync(path.join(dest, css), 'utf8').matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
        if (url.startsWith('data:')) continue;
        assert.ok(fs.existsSync(path.join(dest, path.dirname(css), url)), `${css} points at ${url}, which is missing`);
      }
    }
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

test('the site loads nothing from another host, and only GitHub is linked', () => {
  const dest = built();
  try {
    const html = fs.readFileSync(path.join(dest, 'index.html'), 'utf8');
    // An SVG's namespace (in the favicon's data: address) names a host but loads nothing.
    const hosts = new Set([...html.replace(/"data:[^"]*"/g, '""').matchAll(/https?:\/\/([^/"'\s)]+)/g)].map((m) => m[1]));
    assert.deepEqual([...hosts], ['github.com']);
    for (const [, src] of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) assert.doesNotMatch(src, /^[a-z]+:|^\/\//i);
    assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'self'/);
    for (const f of ['site.js', 'figure/figure-host.js']) assert.doesNotMatch(fs.readFileSync(path.join(dest, f), 'utf8'), /\bfetch\(|XMLHttpRequest|sendBeacon|https?:\/\//);
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

test('the two ways in are the README\'s, and the recorded run is all on the page', () => {
  const ways = fromReadme(readme);
  assert.match(ways.paste, /^Clone https:\/\/github\.com\/.+\.git into a folder called jarvis/);
  assert.match(ways.hand, /^git clone https:\/\/github\.com\/.+\.git jarvis\ncd jarvis\nnpm run setup$/);
  const capture = JSON.parse(fs.readFileSync(path.join(root, 'site', 'src', 'capture.json'), 'utf8'));
  const html = renderCapture(capture);
  assert.equal((html.match(/class="run__step /g) || []).length, capture.steps.length);
  for (const s of capture.steps) for (const line of s.lines) if (line) assert.ok(html.includes(line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')), line);
  assert.throws(() => fromReadme('no clone line here'), /git clone/);
});
