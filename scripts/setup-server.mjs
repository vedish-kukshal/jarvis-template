#!/usr/bin/env node
// setup-server.mjs: the setup page, on this computer only, for as long as setup takes.
//
//   npm run setup                         (or: node scripts/setup-server.mjs)
//   node scripts/setup-server.mjs --port 4301 --no-open
//
// It serves the shared setup page at http://127.0.0.1:4301/setup/ and its four endpoints.
// There you try the demo, or paste the phone relay's keys (Telegram, or WhatsApp through
// Unipile), test them and answer three questions. Keys go into .env.local, which git ignores.
//
// It listens on 127.0.0.1 only and refuses any request that isn't from this computer
// (the kit's localRequestProblem). It stops by itself once you finish, after 30 idle
// minutes, or with Ctrl+C. No dependencies.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { localRequestProblem, readJsonBody, sendJson, serveSetupPage } from '../setup/node/setup-kit.mjs';
import { createSetup, SetupError } from './setup-api.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const HOST = '127.0.0.1';
export const DEFAULT_PORT = 4301;
const IDLE_MINUTES = 30;

/** Starts the server. Resolves with { server, url, stop, finished } once it is listening. */
export async function startSetupServer({
  vault = path.join(here, '..'),
  root = path.join(here, '..'),
  port = DEFAULT_PORT,
  tries = 10,
  log = console.log,
  idleMinutes = IDLE_MINUTES,
  stopAfterDone = true,
  ...deps
} = {}) {
  const pageDir = path.join(root, 'setup');
  if (!fs.existsSync(path.join(pageDir, 'index.html'))) {
    throw new Error(`The setup page isn't in this folder (${pageDir} is missing). Run npm run setup in the template folder instead.`);
  }
  let base = null;
  const setup = createSetup({ vault, root, returnTo: () => (base ? `${base}/setup/#keys` : null), ...deps });

  let idle;
  let stopping = null;
  let resolveFinished;
  const finished = new Promise((r) => { resolveFinished = r; });
  const stop = (why) => {
    if (stopping) return stopping;
    clearTimeout(idle);
    stopping = new Promise((r) => server.close(() => r()));
    server.closeAllConnections?.();
    resolveFinished(why);
    return stopping;
  };
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => stop('idle'), idleMinutes * 60_000);
    idle.unref?.();
  };

  const server = http.createServer(async (req, res) => {
    touch();
    const problem = localRequestProblem(req);
    if (problem) {
      sendJson(res, 403, { error: problem });
      return;
    }
    const url = new URL(req.url || '/', `http://${HOST}`);
    try {
      if (url.pathname.startsWith('/api/setup/')) {
        const route = `${req.method} ${url.pathname.slice('/api/setup/'.length)}`;
        if (route === 'GET status') return sendJson(res, 200, await setup.status());
        if (req.method !== 'POST') throw new SetupError('Not found.', 404);
        const body = await readJsonBody(req).catch((e) => { throw new SetupError(e.message); });
        if (route === 'POST key') return sendJson(res, 200, await setup.saveKey(body));
        if (route === 'POST test') return sendJson(res, 200, await setup.test(body));
        if (route === 'POST finish') return sendJson(res, 200, await setup.finish(body));
        throw new SetupError('Not found.', 404);
      }
      if (serveSetupPage(req, res, pageDir)) return;
      if (serveLook(req, res, url.pathname)) return;
      if (url.pathname === '/' && (req.method === 'GET' || req.method === 'HEAD')) {
        const r = setup.record();
        if (!r.done) {
          res.writeHead(302, { location: '/setup/' }).end();
          return;
        }
        sendHtml(res, donePage(r, vault, setup.manifest));
        if (stopAfterDone) setTimeout(() => stop('done'), 1500).unref?.();
        return;
      }
      throw new SetupError('Not found.', 404);
    } catch (err) {
      const status = err instanceof SetupError ? err.status : 500;
      if (status === 500 && !(err instanceof SetupError)) log(`Setup error: ${err.message}`);
      sendJson(res, status, { error: err instanceof SetupError ? err.message : 'Something went wrong in the setup server. The terminal running it has the details.' });
    }
  });

  let bound = null;
  for (let p = port, i = 0; i < Math.max(1, tries); i++, p++) {
    try {
      bound = await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(p, HOST, () => { server.off('error', reject); resolve(server.address()); });
      });
      break;
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || port === 0) throw err;
    }
  }
  if (!bound) throw new Error(`Ports ${port} to ${port + tries - 1} are all busy. Pick another: npm run setup -- --port 4400`);
  base = `http://${HOST}:${bound.port}`;
  touch();
  return { server, url: `${base}/setup/`, base, stop, finished, setup };
}

// ---- the page after setup ----------------------------------------------------------------------

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** What to do next, as plain lines: the same words go to the terminal and to the page. */
export function nextSteps(r, vault) {
  if (r.mode === 'demo') {
    const rel = path.relative(process.cwd(), r.demoPath) || r.demoPath;
    return {
      title: 'The demo vault is ready',
      lead: `It's in the ${path.basename(r.demoPath)} folder, next to this one: two weeks of notes from Leonor, a made-up designer who runs a small studio in Lisbon. Open it in Claude Code and ask it something.`,
      steps: [
        { text: 'Go to the demo folder:', code: `cd ${rel.includes(' ') ? `"${rel}"` : rel}` },
        { text: 'Start Claude Code there:', code: 'claude' },
        { text: 'Ask it:', code: "What's open, and what did I promise this week?" },
      ],
      after: 'To set up your own vault later, run npm run setup here again and choose Set it up for real.',
    };
  }
  return {
    title: 'Your vault is set up',
    lead: `Your answers are in 06_Metadata/config.json and your keys in .env.local, which git never saves. Next, Claude interviews you so it knows who it works for.`,
    steps: [
      { text: 'In this folder, start Claude Code:', code: 'claude' },
      { text: 'Type:', code: '/onboard' },
      { text: 'Any time, check the setup:', code: 'node scripts/doctor.mjs' },
    ],
    after: 'To change a key later, run npm run setup again.',
  };
}

export function donePage(r, vault, manifest) {
  const n = nextSteps(r, vault);
  const steps = n.steps.map((s) => `<li class="done__step"><div><p>${esc(s.text.replace(/:$/, ''))}</p><pre><code>${esc(s.code)}</code></pre></div></li>`).join('\n        ');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <link rel="icon" href="data:,">
  <title>${esc(n.title)} · ${esc(manifest.name)}</title>
  <link rel="preload" href="/look/fonts/source-serif-4-display-400-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/look/look.css">
  <link rel="stylesheet" href="/look/done.css">
</head>
<body>
  <header class="top"><span class="wordmark">${esc(manifest.name)}</span></header>
  <main class="done">
    <div class="done__head">
      <h1 class="display">${esc(n.title)}</h1>
      <p class="lead">${esc(n.lead)}</p>
    </div>
    <div class="halo rise">
      <ol class="sheet done__steps arrive">
        ${steps}
      </ol>
    </div>
    <p class="quiet">${esc(n.after)} This setup page has now stopped, so you can close the tab.</p>
  </main>
</body>
</html>
`;
}

// Jarvis's own look (docs/look): its two stylesheets and its fonts, and nothing else from that folder.
const lookDir = path.join(here, '..', 'docs', 'look');
const LOOK = { 'look.css': 'text/css; charset=utf-8', 'done.css': 'text/css; charset=utf-8' };
function serveLook(req, res, pathname) {
  const m = /^\/look\/(look\.css|done\.css|fonts\/[\w.-]+\.woff2)$/.exec(pathname);
  if (!m || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  const file = path.join(lookDir, m[1]);
  if (!fs.existsSync(file)) return false;
  res.writeHead(200, {
    'content-type': LOOK[m[1]] || 'font/woff2',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(file));
  return true;
}

function sendHtml(res, html) {
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer',
  });
  res.end(html);
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch { /* the link is printed anyway */ }
}

// ---- command line --------------------------------------------------------------------------------

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(`--${name}`);
  const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
  const port = value('port') ? Number(value('port')) : DEFAULT_PORT;
  try {
    const s = await startSetupServer({ port, vault: value('vault') ? path.resolve(value('vault')) : undefined });
    console.log(`The setup page is open at ${s.url}`);
    console.log('It answers this computer only. It stops once you finish, after 30 idle minutes, or with Ctrl+C.');
    if (!flag('no-open')) openBrowser(s.url);
    process.on('SIGINT', () => s.stop('stopped'));
    const why = await s.finished;
    if (why === 'done') {
      const n = nextSteps(s.setup.record(), process.cwd());
      console.log(`\n${n.title}. ${n.lead}`);
      for (const step of n.steps) console.log(`  ${step.text} ${step.code}`);
      console.log(n.after);
    } else if (why === 'idle') {
      console.log(`Stopped after ${IDLE_MINUTES} idle minutes. Run npm run setup to open it again.`);
    } else {
      console.log('Stopped. Run npm run setup to open it again.');
    }
    process.exit(0);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
