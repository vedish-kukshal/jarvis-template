#!/usr/bin/env node
// walkthrough.mjs: records the site's walkthrough video, from a fresh clone.
//
//   PLAYWRIGHT_DIR=<folder with node_modules/playwright-core> node site/walkthrough.mjs
//
// A maintainer's tool, run once and its output committed: it needs playwright-core (with
// Chrome or Chromium) and ffmpeg, which the template itself never does. It clones this
// repository into a temp folder, starts the setup page there (npm run setup), and records
// a browser going through it: Get started, Try the demo, and the page that says what to
// type next. A small dot shows where the pointer is, and fades once the last page is up, so the
// poster (the last frame) is the page alone. Writes site/src/media/walkthrough.mp4
// and its poster, walkthrough.webp.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const media = path.join(root, 'site', 'src', 'media');
const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || root, 'package.json'));
const pw = require('playwright-core');
const PORT = 4393;
// Tall enough that the last page, which is also the poster, shows all three next steps.
const SIZE = { width: 1280, height: 960 };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-walkthrough-'));
const clone = path.join(tmp, 'jarvis');
let server;
try {
  const c = spawnSync('git', ['clone', '-q', root, clone], { encoding: 'utf8' });
  if (c.status !== 0) throw new Error(c.stderr);
  server = spawn(process.execPath, ['scripts/setup-server.mjs', '--no-open', '--port', String(PORT)], { cwd: clone, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    let out = '';
    const t = setTimeout(() => reject(new Error(`the setup server did not start: ${out}`)), 20000);
    const on = (d) => { out += d; if (out.includes('open at')) { clearTimeout(t); resolve(); } };
    server.stdout.on('data', on);
    server.stderr.on('data', on);
  });

  const browser = await pw.chromium.launch({ channel: 'chrome' }).catch(() => pw.chromium.launch());
  const ctx = await browser.newContext({ viewport: SIZE, recordVideo: { dir: tmp, size: SIZE } });
  // The pointer, drawn so the clicks can be seen. It follows the real mouse.
  await ctx.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.id = 'walkthrough-pointer';
      dot.style.cssText = 'position:fixed;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(42,33,27,.78);box-shadow:0 0 0 3px rgba(255,255,255,.9);pointer-events:none;z-index:2147483647;transform:translate(var(--x,-40px),var(--y,-40px))';
      document.documentElement.append(dot);
      const at = sessionStorage.getItem('walkthrough-pointer');
      if (at) { const [x, y] = at.split(','); dot.style.setProperty('--x', `${x}px`); dot.style.setProperty('--y', `${y}px`); }
      addEventListener('mousemove', (e) => {
        dot.style.setProperty('--x', `${e.clientX}px`);
        dot.style.setProperty('--y', `${e.clientY}px`);
        sessionStorage.setItem('walkthrough-pointer', `${e.clientX},${e.clientY}`);
      });
    });
  });
  const page = await ctx.newPage();
  const glide = async (locator) => {
    const b = await locator.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 28 });
    await page.waitForTimeout(350);
    await page.mouse.down();
    await page.waitForTimeout(90);
    await page.mouse.up();
  };

  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByRole('link', { name: 'Get started' }).waitFor();
  await page.mouse.move(980, 620);
  await page.waitForTimeout(1800);
  await glide(page.getByRole('link', { name: 'Get started' }));
  await page.getByRole('heading', { name: 'How do you want to start?' }).waitFor();
  await page.waitForTimeout(1800);
  await glide(page.getByRole('button', { name: 'Open the demo' }));
  await page.getByRole('heading', { name: 'The demo vault is ready' }).waitFor({ timeout: 60000 });
  await page.waitForTimeout(900);
  await page.evaluate(() => { const d = document.getElementById('walkthrough-pointer'); if (d) { d.style.transition = 'opacity 400ms'; d.style.opacity = '0'; } });
  await page.waitForTimeout(3000);
  const video = page.video();
  await ctx.close();
  const webm = await video.path();
  await browser.close();

  fs.mkdirSync(media, { recursive: true });
  const mp4 = path.join(media, 'walkthrough.mp4');
  const ff = (args) => {
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr}`);
  };
  ff(['-i', webm, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', mp4]);
  ff(['-sseof', '-1.5', '-i', mp4, '-frames:v', '1', '-vf', 'scale=1280:-2', '-c:v', 'libwebp', '-quality', '72', path.join(media, 'walkthrough.webp')]);
  for (const f of ['walkthrough.mp4', 'walkthrough.webp']) console.log(`${f}: ${Math.round(fs.statSync(path.join(media, f)).size / 1024)} KB`);
} finally {
  server?.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
