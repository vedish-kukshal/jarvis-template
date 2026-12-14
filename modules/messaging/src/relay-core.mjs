// The decision relay's logic, free of any network or file access:
// turning questions into a numbered list, and replies into answers.
//
// Reply rules (kept strict on purpose: a reply is the owner's word for one item only):
//   - A line that starts with a number is for that item: "2 wait a week", "2. wait", "2) wait", "2: wait".
//   - Several answers in one message go on separate lines, or are separated by semicolons.
//   - A reply with no number goes to the open item only when exactly one item is open.
//     Otherwise it is recorded as unassigned, and the assistant has to ask.
//   - A button press carries its item, so it is never ambiguous.
//   - Numbers refer to the latest ask.

import crypto from 'node:crypto';

const OPTIONS_RE = /\s*\[([^\]]+\|[^\]]+)\]\s*$/;

export function newAskId(random = crypto.randomBytes) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(random(4), (b) => alphabet[b % alphabet.length]).join('');
}

/** "Question? [Yes|No]" -> { text: 'Question?', options: ['Yes', 'No'] } */
export function parseQuestion(raw) {
  const m = raw.match(OPTIONS_RE);
  if (!m) return { text: raw.trim(), options: [] };
  return {
    text: raw.slice(0, m.index).trim(),
    options: m[1].split('|').map((s) => s.trim()).filter(Boolean),
  };
}

/** Questions from a markdown file: lines starting with "-", "*" or "1." */
export function questionsFromMarkdown(md) {
  return md
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*(?:[-*]|\d{1,2}[.)])\s+(.+)$/))
    .filter(Boolean)
    .map((m) => m[1].trim());
}

export function makeAsk(questions, { askId, askedAt, carried = [] }) {
  if (!questions.length && !carried.length) throw new Error('Nothing to ask.');
  const items = [];
  for (const c of carried) items.push({ ...c, n: items.length + 1, answers: [] });
  for (const q of questions) {
    const { text, options } = parseQuestion(q);
    if (!text) continue;
    items.push({ n: items.length + 1, text, options, answers: [] });
  }
  if (items.length > 9) throw new Error('Ask at most nine questions at a time. Short lists get answered.');
  return { askId, askedAt: askedAt.toISOString(), items };
}

export function formatAsk(ask, { assistantName = 'Jarvis' } = {}) {
  const n = ask.items.length;
  const head = n === 1
    ? `${assistantName} needs one decision.`
    : `${assistantName} needs ${n} decisions.`;
  const lines = ask.items.map((it) => {
    const opts = it.options.length ? ` [${it.options.join(' / ')}]` : '';
    return `${it.n}. ${it.text}${opts}`;
  });
  const how = n === 1
    ? 'Reply with your answer.'
    : 'Reply with the number first, one answer per line. Example: "1 yes"';
  return `${head}\n\n${lines.join('\n')}\n\n${how}`;
}

/** Inline buttons for items that have options. callback data stays under 64 bytes. */
export function buttonsFor(ask) {
  return ask.items
    .filter((it) => it.options.length)
    .map((it) => it.options.map((opt, i) => ({ label: `${it.n}: ${opt}`, data: `r:${ask.askId}:${it.n}:${i}` })));
}

export function parseButtonData(data) {
  const m = /^r:([a-z0-9]{4}):(\d{1,2}):(\d{1,2})$/.exec(data || '');
  if (!m) return null;
  return { askId: m[1], n: Number(m[2]), option: Number(m[3]) };
}

const LEADING_NUMBER = /^\s*#?(\d{1,2})(?:\s*[.):\-]\s*|\s+)(\S[\s\S]*)$/;

/** Splits a reply into segments. Each segment keeps its exact text. */
export function splitReply(text) {
  const raw = (text || '').trim();
  if (!raw) return [];
  // Split on new lines, and on a semicolon only when a numbered answer follows it,
  // so "2 wait a week; I want the proofs first" stays one answer, word for word.
  const parts = raw
    .split(/\r?\n|;(?=\s*#?\d{1,2}(?:\s*[.):\-]\s*|\s+)\S)/)
    .map((s) => s.trim())
    .filter(Boolean);
  const numbered = parts.filter((p) => LEADING_NUMBER.test(p));
  if (numbered.length === 0) return [{ n: null, text: raw }];
  // Lines that don't start with a number belong to the numbered line above them.
  const segments = [];
  for (const p of parts) {
    const m = p.match(LEADING_NUMBER);
    if (m) segments.push({ n: Number(m[1]), text: p });
    else if (segments.length) segments[segments.length - 1].text += `\n${p}`;
    else segments.push({ n: null, text: p });
  }
  return segments;
}

/**
 * Works out which item(s) an inbound message answers.
 * Returns { answers: [{ askId, n, text, kind }], unassigned: [{ text, kind, reason }] }.
 * `asks` is every ask the relay knows, latest last.
 */
/** The longest reply kept word for word. Telegram's own limit is 4,096 characters, so a normal reply is never cut. */
/** "1 question", "2 questions": a count with its noun. */
export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export const MAX_REPLY_CHARS = 4000;

/** Cuts a reply longer than MAX_REPLY_CHARS and says how much was left out. */
export function capReply(text) {
  if (typeof text !== 'string' || text.length <= MAX_REPLY_CHARS) return text;
  const cut = text.length - MAX_REPLY_CHARS;
  return `${text.slice(0, MAX_REPLY_CHARS)} [cut: ${cut.toLocaleString('en-US')} more characters not kept]`;
}

export function assign(msg, asks) {
  const answers = [];
  const unassigned = [];
  const latest = asks.length ? asks[asks.length - 1] : null;
  const openItems = latest ? latest.items.filter((it) => it.answers.length === 0) : [];

  if (msg.kind === 'button') {
    const b = parseButtonData(msg.button?.data);
    const ask = b && asks.find((a) => a.askId === b.askId);
    const item = ask && ask.items.find((it) => it.n === b.n);
    if (item) {
      const label = item.options[b.option] ?? msg.button?.label ?? msg.button?.data;
      answers.push({ askId: ask.askId, n: item.n, text: label, kind: 'button' });
    } else {
      unassigned.push({ text: msg.button?.label || msg.button?.data || '', kind: 'button', reason: 'button for an unknown question' });
    }
    return { answers, unassigned };
  }

  if (!latest) {
    unassigned.push({ text: msg.text ?? '', kind: msg.kind, reason: 'no question is open' });
    return { answers, unassigned };
  }

  const segments = msg.kind === 'voice' ? splitReply(msg.text || '') : splitReply(msg.text);
  if (msg.kind === 'voice' && segments.length === 0) segments.push({ n: null, text: '' });

  for (const seg of segments) {
    if (seg.n !== null) {
      const item = latest.items.find((it) => it.n === seg.n);
      if (item) answers.push({ askId: latest.askId, n: item.n, text: seg.text, kind: msg.kind });
      else unassigned.push({ text: seg.text, kind: msg.kind, reason: `there is no item ${seg.n}` });
    } else if (openItems.length === 1) {
      answers.push({ askId: latest.askId, n: openItems[0].n, text: seg.text, kind: msg.kind });
    } else {
      const reason = openItems.length === 0
        ? 'no number, and every item already has an answer'
        : `no number, and ${openItems.length} items are open`;
      unassigned.push({ text: seg.text, kind: msg.kind, reason });
    }
  }
  return { answers, unassigned };
}
