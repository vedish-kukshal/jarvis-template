import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseQuestion, questionsFromMarkdown, makeAsk, formatAsk, buttonsFor,
  parseButtonData, splitReply, assign, newAskId,
} from '../src/relay-core.mjs';

const at = new Date('2026-11-23T08:52:00Z');

test('parseQuestion reads options in square brackets', () => {
  assert.deepEqual(parseQuestion('Send the change order? [Yes|No]'), { text: 'Send the change order?', options: ['Yes', 'No'] });
  assert.deepEqual(parseQuestion('Which printer?'), { text: 'Which printer?', options: [] });
  assert.deepEqual(parseQuestion('Keep [draft] wording'), { text: 'Keep [draft] wording', options: [] });
});

test('questionsFromMarkdown takes list lines only', () => {
  const md = '# Decisions\n\n- First one\n* Second one\n1. Third one\nnot a question\n';
  assert.deepEqual(questionsFromMarkdown(md), ['First one', 'Second one', 'Third one']);
});

test('makeAsk numbers items, carries old ones first, and caps at nine', () => {
  const a = makeAsk(['New one [A|B]'], { askId: 'abcd', askedAt: at, carried: [{ text: 'Old one', options: [], carriedFrom: '2026-11-20-wxyz' }] });
  assert.equal(a.items.length, 2);
  assert.equal(a.items[0].text, 'Old one');
  assert.equal(a.items[0].carriedFrom, '2026-11-20-wxyz');
  assert.deepEqual(a.items[1].options, ['A', 'B']);
  assert.throws(() => makeAsk([], { askId: 'abcd', askedAt: at }), /Nothing to ask/);
  assert.throws(() => makeAsk(Array.from({ length: 10 }, (_, i) => `Q${i}`), { askId: 'abcd', askedAt: at }), /at most nine/);
});

test('formatAsk is a short numbered list with instructions', () => {
  const a = makeAsk(['Send it? [Yes|No]', 'Which week?'], { askId: 'abcd', askedAt: at });
  const text = formatAsk(a, { assistantName: 'Jarvis' });
  assert.match(text, /^Jarvis needs 2 decisions\./);
  assert.match(text, /\n1\. Send it\? \[Yes \/ No\]\n2\. Which week\?\n/);
  assert.match(text, /Reply with the number first/);
});

test('buttonsFor makes one row per item with options, data under 64 bytes', () => {
  const a = makeAsk(['Send it? [Yes|No]', 'Which week?'], { askId: 'abcd', askedAt: at });
  const rows = buttonsFor(a);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].map((b) => b.data), ['r:abcd:1:0', 'r:abcd:1:1']);
  for (const b of rows[0]) assert.ok(Buffer.byteLength(b.data) <= 64);
  assert.deepEqual(parseButtonData('r:abcd:1:1'), { askId: 'abcd', n: 1, option: 1 });
  assert.equal(parseButtonData('something else'), null);
});

test('newAskId is four safe characters', () => {
  assert.match(newAskId(), /^[a-z0-9]{4}$/);
});

test('splitReply: numbers at the start of a line, semicolons only before a number', () => {
  assert.deepEqual(splitReply('1 yes'), [{ n: 1, text: '1 yes' }]);
  assert.deepEqual(splitReply('2. wait'), [{ n: 2, text: '2. wait' }]);
  assert.deepEqual(splitReply('2) wait'), [{ n: 2, text: '2) wait' }]);
  assert.deepEqual(splitReply('3: maybe'), [{ n: 3, text: '3: maybe' }]);
  assert.deepEqual(splitReply('1 yes\n2 no'), [{ n: 1, text: '1 yes' }, { n: 2, text: '2 no' }]);
  assert.deepEqual(splitReply('1 yes; 2 no'), [{ n: 1, text: '1 yes' }, { n: 2, text: '2 no' }]);
  // A semicolon inside one answer keeps the answer whole, word for word.
  assert.deepEqual(splitReply('2 wait a week; I want the proofs first'), [{ n: 2, text: '2 wait a week; I want the proofs first' }]);
  // Inline numbers are never split: "book 2 rooms" stays in answer 1.
  assert.deepEqual(splitReply('1 yes, book 2 rooms'), [{ n: 1, text: '1 yes, book 2 rooms' }]);
  // Continuation lines stay with the numbered line above.
  assert.deepEqual(splitReply('1 yes\nbut only this week'), [{ n: 1, text: '1 yes\nbut only this week' }]);
  assert.deepEqual(splitReply('sounds good'), [{ n: null, text: 'sounds good' }]);
  assert.deepEqual(splitReply('   '), []);
});

function askWith(n, id = 'abcd') {
  return makeAsk(Array.from({ length: n }, (_, i) => `Question ${i + 1} [Yes|No]`), { askId: id, askedAt: at });
}

test('assign: numbered replies go to their item only', () => {
  const a = askWith(2);
  const r = assign({ kind: 'text', text: '1 yes\n2 no, not yet' }, [a]);
  assert.deepEqual(r.answers.map((x) => [x.n, x.text]), [[1, '1 yes'], [2, '2 no, not yet']]);
  assert.equal(r.unassigned.length, 0);
});

test('assign: no number and one open item goes to that item', () => {
  const a = askWith(2);
  a.items[0].answers.push({ text: '1 yes' });
  const r = assign({ kind: 'text', text: 'no, wait' }, [a]);
  assert.deepEqual(r.answers.map((x) => [x.n, x.text]), [[2, 'no, wait']]);
});

test('assign: no number and several open items is unassigned, never guessed', () => {
  const a = askWith(3);
  const r = assign({ kind: 'text', text: 'yes' }, [a]);
  assert.equal(r.answers.length, 0);
  assert.equal(r.unassigned[0].reason, 'no number, and 3 items are open');
});

test('assign: a number with no such item is unassigned', () => {
  const a = askWith(2);
  const r = assign({ kind: 'text', text: '5 yes' }, [a]);
  assert.equal(r.unassigned[0].reason, 'there is no item 5');
});

test('assign: buttons name their ask and item, even an older ask', () => {
  const old = askWith(2, 'wxyz');
  const latest = askWith(1, 'abcd');
  const r = assign({ kind: 'button', button: { data: 'r:wxyz:2:1', label: '2: No' } }, [old, latest]);
  assert.deepEqual(r.answers, [{ askId: 'wxyz', n: 2, text: 'No', kind: 'button' }]);
});

test('assign: voice note with a numbered caption goes to that item', () => {
  const a = askWith(3);
  const r = assign({ kind: 'voice', text: '3 listen to this', file: { path: 'x.oga' } }, [a]);
  assert.deepEqual(r.answers.map((x) => [x.n, x.kind]), [[3, 'voice']]);
});

test('assign: voice note without caption and several open items is unassigned', () => {
  const a = askWith(2);
  const r = assign({ kind: 'voice', text: '', file: { path: 'x.oga' } }, [a]);
  assert.equal(r.unassigned.length, 1);
  assert.equal(r.unassigned[0].kind, 'voice');
});

test('assign: nothing asked yet means unassigned', () => {
  const r = assign({ kind: 'text', text: 'remind me to call the printer' }, []);
  assert.equal(r.unassigned[0].reason, 'no question is open');
});
