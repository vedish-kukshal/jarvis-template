#!/usr/bin/env node
// build.mjs: builds the site into site/dist, a static folder that works on any address.
//
//   node site/build.mjs [out-dir]        (or: npm run site)
//
// It takes the page from site/src, the look from docs/look (stylesheets and fonts), and
// the memory-loop figure from docs/figures (the Hairline kernel and the figure, as they
// are). The recorded run (site/src/capture.json, made by site/capture.mjs) is written
// into the page as plain HTML, so it reads without the script. The GitHub address and
// the two ways in are read from README.md, so they're written in one place only. Every
// path in the output is relative. No dependencies, no network, no secrets.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'site', 'src');
const out = path.resolve(process.argv[2] || path.join(root, 'site', 'dist'));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The README's clone address, and the code block under each of its two ways in. */
export function fromReadme(readme) {
  const clone = /git clone (https:\/\/github\.com\/[\w.-]+\/[\w.-]+?\.git) jarvis/.exec(readme);
  if (!clone) throw new Error('README.md has no "git clone https://github.com/<owner>/<repo>.git jarvis" line.');
  const block = (heading) => {
    const at = readme.indexOf(heading);
    if (at < 0) throw new Error(`README.md has no "${heading}" paragraph.`);
    const m = /```[^\n]*\n([\s\S]*?)\n```/.exec(readme.slice(at));
    if (!m) throw new Error(`README.md has no code block after "${heading}".`);
    return m[1].replace(/\r/g, '');
  };
  return {
    clone: clone[1],
    repo: clone[1].replace(/\.git$/, ''),
    paste: block('**Let Claude set it up.**'),
    hand: block('**Or by hand.**'),
  };
}

/** The recorded run as HTML, in four scenes the page steps through as it scrolls (site.js):
 *  the terminal sending, the phone (the message, then the replies), the terminal collecting, and
 *  today's note. Every line is the recording's own. The phone is drawn as Telegram shows the same
 *  message: the relay sends this text, with a button for each option (modules/messaging). Without
 *  the script, or with reduced motion, the four scenes simply stand one under the other. */
export function renderCapture(capture) {
  const kinds = (k) => capture.steps.filter((s) => s.kind === k);
  const [session] = kinds('session');
  const [ask, collect] = kinds('command');
  const [phone] = kinds('phone');
  const [reply] = kinds('reply');
  const [note] = kinds('note');
  if (!session || !ask || !collect || !phone || !reply || !note) throw new Error('capture.json needs a session, two commands, a phone message, the replies and a note.');
  const time = (lines) => (/\b(\d{2}:\d{2})\b/.exec(lines.join('\n')) || [])[1] || '';
  const sentAt = time(note.lines);
  const repliedAt = time(collect.lines) || sentAt;
  // the relay's buttons: "1. Question? [Yes / No]" gets "1: Yes" and "1: No" (relay-core buttonsFor)
  const keys = phone.lines.flatMap((l) => {
    const m = /^(\d+)\. .*\[(.+)\]$/.exec(l);
    return m ? m[2].split(' / ').map((o) => `${m[1]}: ${o}`) : [];
  });
  const term = (blocks, title) => `<div class="term"><p class="term__title" aria-hidden="true">${esc(title)}</p><pre class="term__screen">${blocks}</pre></div>`;
  const command = (s, cls = 'run__step run__step--command') => `<span class="${cls}"><span class="term__prompt" aria-hidden="true">$ </span><kbd>${esc(s.cmd)}</kbd>\n<samp class="term__out">${esc(s.lines.join('\n'))}</samp></span>`;
  const sessionLine = `<samp class="run__step run__step--session term__session">${esc(session.lines.join('\n'))}</samp>\n`;
  const cue = (text, at, until) => `<p class="scene__cue"${at ? ` data-at="${at}"` : ''}${until ? ` data-until="${until}"` : ''}>${esc(text)}</p>`;
  // a scene's second cue replaces its first as the step moves on
  const check = '<svg class="tg__ticks" viewBox="0 0 18 10" aria-hidden="true"><path d="M1 5.5l3 3L10.5 1.5M7 8.5l7-7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const scenes = [
    `<li class="scene scene--term" data-from="1" data-to="1">
            <div class="scene__cues">${cue('The session starts, and Jarvis sends two questions from the terminal.')}</div>
            ${term(sessionLine + command(ask), 'jarvis-demo')}
          </li>`,
    `<li class="scene scene--phone" data-from="2" data-to="3">
            <div class="scene__cues">${cue('They arrive on the phone as one message.', 2, 2)}${cue('The answers go back from the phone.', 3)}</div>
            <div class="phone"><div class="phone__screen">
              <div class="phone__status" aria-hidden="true"><span>${esc(sentAt)}</span><svg viewBox="0 0 44 12"><path d="M1 11h2V8H1zm4 0h2V6H5zm4 0h2V4H9zm4 0h2V1h-2z" fill="currentColor"/><rect x="22" y="1.5" width="18" height="9" rx="2.5" fill="none" stroke="currentColor"/><rect x="24" y="3.5" width="12" height="5" rx="1" fill="currentColor"/><path d="M41.5 4.5v3" stroke="currentColor"/></svg></div>
              <div class="tg__head"><p class="tg__back" aria-hidden="true"><svg viewBox="0 0 12 20"><path d="M10 2L2 10l8 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Chats</p><p class="tg__who"><b>Jarvis</b><span>bot</span></p><span class="tg__avatar" aria-hidden="true">J</span></div>
              <div class="tg__chat">
                <p class="tg__day">Today</p>
                <div class="run__step run__step--phone tg__in"><span class="tg__text">${esc(phone.lines.join('\n'))}</span><span class="tg__time">${esc(sentAt)}</span></div>
                ${keys.length ? `<p class="tg__keys">${keys.map((k) => `<span>${esc(k)}</span>`).join('')}</p>` : ''}
                <div class="run__step run__step--reply tg__replies" data-at="3">${reply.lines.map((l) => `<p class="tg__out"><span class="tg__text">${esc(l)}</span><span class="tg__time">${esc(repliedAt)}${check}</span></p>`).join('')}</div>
              </div>
              <div class="tg__input" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M16.5 7.5l-7.6 7.6a1.9 1.9 0 0 0 2.7 2.7l7.9-7.9a3.8 3.8 0 0 0-5.4-5.4L6 12.6a5.6 5.6 0 0 0 8 8l6.4-6.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><span>Message</span><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></div>
            </div></div>
          </li>`,
    `<li class="scene scene--term" data-from="4" data-to="4">
            <div class="scene__cues">${cue('Jarvis collects the answers, word for word.')}</div>
            ${term(`<samp class="term__history" aria-hidden="true">${esc(session.lines.join('\n'))}\n<span class="term__prompt">$ </span>${esc(ask.cmd)}\n${esc(ask.lines.join('\n'))}\n</samp>` + command(collect), 'jarvis-demo')}
          </li>`,
    `<li class="scene scene--note" data-from="5" data-to="5">
            <div class="scene__cues">${cue('Then it writes them into today’s note.')}</div>
            <div class="run__step run__step--note sheet note"><p class="note__file">${esc(note.label)}</p><pre class="note__text">${esc(note.lines.join('\n'))}</pre></div>
          </li>`,
  ];
  return `    <div class="run" id="capture">\n        <ol class="run__stage">\n          ${scenes.join('\n          ')}\n        </ol>\n      </div>`;
}

export function build(dest = out) {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const ways = fromReadme(readme);
  const capture = JSON.parse(fs.readFileSync(path.join(src, 'capture.json'), 'utf8'));

  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const copy = (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  };

  let html = fs.readFileSync(path.join(src, 'index.html'), 'utf8');
  const fill = { '%CAPTURE%': renderCapture(capture), '%PASTE%': esc(ways.paste), '%HAND%': esc(ways.hand), '%REPO%': esc(ways.repo) };
  for (const [k, v] of Object.entries(fill)) html = html.split(k).join(v);
  if (/%[A-Z]+%/.test(html)) throw new Error(`site/src/index.html has an unfilled ${/%[A-Z]+%/.exec(html)[0]}.`);
  fs.writeFileSync(path.join(dest, 'index.html'), html);

  for (const f of ['site.css', 'site.js', 'robots.txt']) copy(path.join(src, f), path.join(dest, f));
  // GSAP, under its own "no charge" licence with its header intact (docs/credits.md)
  for (const f of ['gsap.min.js', 'ScrollTrigger.min.js']) copy(path.join(src, '..', 'vendor', f), path.join(dest, 'vendor', f));
  for (const f of fs.readdirSync(path.join(src, 'media'))) copy(path.join(src, 'media', f), path.join(dest, 'media', f));
  const look = path.join(root, 'docs', 'look');
  for (const f of ['look.css', 'figure.css']) copy(path.join(look, f), path.join(dest, 'look', f));
  for (const f of fs.readdirSync(path.join(look, 'fonts'))) copy(path.join(look, 'fonts', f), path.join(dest, 'look', 'fonts', f));
  for (const f of ['hairline-kernel.js', 'figure-host.js', 'memory-loop.js']) copy(path.join(root, 'docs', 'figures', f), path.join(dest, 'figure', f));
  return dest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dest = build();
  const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
  console.log(`Built the site into ${path.relative(root, dest) || dest} (${Math.round(size(dest) / 1024)} KB). Open index.html, or serve the folder.`);
}
