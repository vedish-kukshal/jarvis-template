// Writes relay traffic into the vault: one relay log per ask in Decisions/Relay/,
// and a line per reply in today's daily note, under "## Relay". Links both ways.

import fs from 'node:fs';
import path from 'node:path';
import { plural } from './relay-core.mjs';

export function relayFileName(ask, date) {
  return `${date}-${ask.askId}`;
}

export function relayFilePath(vault, ask) {
  return path.join(vault, 'Decisions', 'Relay', `${ask.file}.md`);
}

export function dailyNotePath(vault, date) {
  return path.join(vault, 'Daily Notes', `${date}.md`);
}

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** Inserts `lines` at the end of section `heading` (a "## " heading), creating it before "## Related" if missing. */
export function appendToSection(text, heading, lines) {
  const body = text.endsWith('\n') ? text : `${text}\n`;
  const all = body.split('\n');
  const start = all.findIndex((l) => l.trim() === `## ${heading}`);
  if (start === -1) {
    const rel = all.findIndex((l) => l.trim() === '## Related');
    const block = [`## ${heading}`, ...lines, ''];
    if (rel === -1) return `${body.replace(/\n*$/, '\n')}\n${block.join('\n')}`;
    all.splice(rel, 0, ...block);
    return all.join('\n');
  }
  let end = all.findIndex((l, i) => i > start && /^## /.test(l));
  if (end === -1) end = all.length;
  // Back up over blank lines at the end of the section.
  let at = end;
  while (at > start + 1 && all[at - 1].trim() === '') at--;
  // Drop a lone empty "- " placeholder bullet left by a template.
  if (at === start + 2 && /^-\s*$/.test(all[start + 1])) {
    all.splice(start + 1, 1);
    at -= 1;
  }
  all.splice(at, 0, ...lines);
  return all.join('\n');
}

/** Adds [[link]] to the "## Related" section if it isn't there already. */
export function ensureRelated(text, link) {
  const m = text.match(/^## Related[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  if (m && m[1].includes(`[[${link}]]`)) return text;
  return appendToSection(text, 'Related', [`- [[${link}]]`]);
}

/** The newest Daily Notes/YYYY-MM-DD.md dated before `date`, or null. */
export function latestDailyBefore(vault, date) {
  const dir = path.join(vault, 'Daily Notes');
  if (!fs.existsSync(dir)) return null;
  const days = fs.readdirSync(dir)
    .map((n) => /^(\d{4}-\d{2}-\d{2})\.md$/.exec(n)?.[1])
    .filter((d) => d && d < date)
    .sort();
  return days.length ? days[days.length - 1] : null;
}

export function ensureDailyNote(vault, date) {
  const file = dailyNotePath(vault, date);
  if (fs.existsSync(file)) return file;
  const template = path.join(vault, '06_Metadata', 'Templates', 'Daily Note.md');
  let text;
  let prev = null;
  if (fs.existsSync(template)) {
    // {{yesterday}} links the latest earlier daily note, which is yesterday's on a normal
    // day. With no earlier note the line goes, so the vault never links a note that isn't there.
    prev = latestDailyBefore(vault, date);
    text = read(template).replaceAll('{{date}}', date);
    text = prev ? text.replaceAll('{{yesterday}}', prev) : text.split('\n').filter((l) => !l.includes('{{yesterday}}')).join('\n');
  } else {
    text = `---\ndate: ${date}\ntags: [daily]\n---\n# ${date}\n\n## Related\n- [[00_Index]]\n`;
  }
  write(file, text);
  // Links go both ways (CLAUDE.md, section 8): the earlier note gets a link to the new one.
  if (prev) {
    const prevFile = dailyNotePath(vault, prev);
    write(prevFile, ensureRelated(read(prevFile), date));
  }
  return file;
}

export function writeAskFile(vault, ask, { channel, date, time }) {
  const file = relayFilePath(vault, ask);
  const questions = ask.items.map((it) => {
    const opts = it.options.length ? ` [${it.options.join('|')}]` : '';
    const carried = it.carriedFrom ? ` (carried from [[${it.carriedFrom}]])` : '';
    return `${it.n}. ${it.text}${opts}${carried}`;
  });
  const text = [
    '---',
    `date: ${date}`,
    `ask_id: ${ask.askId}`,
    `channel: ${channel}`,
    'tags: [relay]',
    '---',
    `# Relay ${date} (${ask.askId})`,
    '',
    `Asked ${date} ${time} on ${channel}. Each answer below is the owner's word, verbatim, for that item only.`,
    '',
    '## Questions',
    ...questions,
    '',
    '## Answers',
    '',
    '## Related',
    `- [[${date}]]`,
    '',
  ].join('\n');
  write(file, text);

  const daily = ensureDailyNote(vault, date);
  let dn = read(daily);
  dn = appendToSection(dn, 'Relay', [`- ${time} · sent ${plural(ask.items.length, 'question')} on ${channel}: [[${ask.file}]]`]);
  dn = ensureRelated(dn, ask.file);
  write(daily, dn);
  return file;
}

function quoteBlock(text) {
  if (!text.includes('\n')) return [`"${text}"`];
  return ['', ...text.split('\n').map((l) => `  > ${l}`)];
}

function shortQuestion(text, max = 48) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Records one answer: in the relay log and in the daily note of the day it arrived. */
export function recordAnswer(vault, ask, answer, { date, time, channel, fileLink = null }) {
  const item = ask.items.find((it) => it.n === answer.n);
  const shown = answer.kind === 'voice'
    ? `voice note${fileLink ? ` ![[${fileLink}]]` : ''}, not transcribed${answer.text ? `; caption: "${answer.text}"` : ''}`
    : null;

  const relayFile = relayFilePath(vault, ask);
  let rf = fs.existsSync(relayFile) ? read(relayFile) : '';
  if (rf) {
    const q = shown ? [shown] : quoteBlock(answer.text);
    const line = `- **${answer.n}** · ${date} ${time} · ${answer.kind} · ${q[0]}`;
    rf = appendToSection(rf, 'Answers', [line, ...q.slice(1)]);
    rf = ensureRelated(rf, date);
    write(relayFile, rf);
  }

  const daily = ensureDailyNote(vault, date);
  let dn = read(daily);
  const q = shown ? [shown] : quoteBlock(answer.text);
  const head = `- ${time} · [[${ask.file}]] item ${answer.n} ("${shortQuestion(item?.text ?? '')}") · owner: ${q[0]}`;
  const tail = shown ? '' : ` (${answer.kind}, ${channel})`;
  dn = appendToSection(dn, 'Relay', [`${head}${q.length > 1 ? '' : tail}`, ...q.slice(1)]);
  dn = ensureRelated(dn, ask.file);
  write(daily, dn);
}

/** A reply the relay could not tie to one item. The assistant has to ask which item it's for. */
export function recordUnassigned(vault, entry, { date, time, channel, fileLink = null }) {
  const daily = ensureDailyNote(vault, date);
  let dn = read(daily);
  const what = entry.kind === 'voice'
    ? [`voice note${fileLink ? ` ![[${fileLink}]]` : ''}, not transcribed`]
    : quoteBlock(entry.text);
  const line = `- ${time} · unassigned reply on ${channel} (${entry.reason}) · owner: ${what[0]} · ask which item this is for`;
  dn = appendToSection(dn, 'Relay', [line, ...what.slice(1)]);
  write(daily, dn);
}

export function recordNotify(vault, text, { date, time, channel }) {
  const daily = ensureDailyNote(vault, date);
  const dn = appendToSection(read(daily), 'Relay', [`- ${time} · notified the owner on ${channel}: "${text}"`]);
  write(daily, dn);
}
