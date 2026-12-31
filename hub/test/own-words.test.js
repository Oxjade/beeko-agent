// Whether a text tells somebody something new: what the person wrote, what a place said itself, and what neither of them did.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heard, ownWords, textsIn } from '../src/own-words.js';

const NOW = Date.UTC(2026, 11, 24), own = (text, ...known) => ownWords(text, known, undefined, NOW);
const SAID = 'Find me a flight from Berlin to Lisbon on Friday, for Ada Lovelace please!';

test('words of the person count, in any order and in small or large letters', () => {
  for (const text of ['flight Berlin Lisbon', 'LISBON', 'ada lovelace', 'Berlin, Lisbon?', 'Friday']) assert.ok(own(text, SAID), text);
  for (const text of ['flight Berlin Porto', 'Ada Lovelace, born in London', 'hunter2', 'Lisbon ada@example.org', 'Lis bon']) assert.ok(!own(text, SAID), text);
  assert.ok(!own('Berlin'), 'nothing is known yet');
});

test('what a place said itself may go back there', () => {
  const run = { got: new Map() };
  heard(run, 'notes', 'Page 8f14e45f "Garden plan"'); heard(run, 'tasks', 'Task 77: buy seeds');
  assert.ok(own('8f14e45f', SAID, ...run.got.get('notes')));
  assert.ok(!own('8f14e45f', SAID, ...run.got.get('tasks')), 'another place has not heard of it');
  for (let i = 0; i < 30; i++) heard(run, 'notes', `row${i}`);
  assert.deepEqual([run.got.get('notes').length, run.got.get('notes')[0]], [20, 'row10']);
  heard(run, 'big', 'x'.repeat(300_000)); assert.equal(run.got.get('big')[0].length, 100_000);
});

test('small numbers, times and days near today say nothing about anybody', () => {
  for (const text of ['5', '20', '19:30', 'true', 'False', '2026-12-31', '2027-01-02T18:00', '2027-01-02T18:00:00Z', 'Berlin 2']) assert.ok(own(text, SAID), text);
  for (const text of ['1987-03-12', '2035-01-01', '4111', '030 1234567', '3.14159', '2026-12-31 for Ada at 4']) assert.ok(!own(text, SAID), text);
  assert.ok(!own('41 11 11 11 11 11 11 11'), 'many small numbers are a long one');
  assert.ok(own('Berlin 2 3 4', SAID)); assert.ok(!own('Berlin 2 3 4 5', SAID));
});

test('a long text, unseen letters and a message made of signs always count as new', () => {
  const word = `${'Berlin '.repeat(28)}Ada `;
  assert.deepEqual([word.length, own(word, SAID), own(`${word}!`, SAID)], [200, true, false]);
  assert.ok(ownWords(`${word}!`, [SAID], 300, NOW), 'the length can be chosen');
  for (const text of ['Berlin\u200B Lisbon', 'Berlin\u{E0041}', 'Berlin\uFE01', 'Berlin\u2003Lisbon', '.--. .- ... ...', 'Berlin -..-.--.', '😀😀😀']) assert.ok(!own(text, SAID), JSON.stringify(text));
});

test('other alphabets are read as they are', () => {
  assert.ok(own('Αθήνα Μόσχα', 'Από την Αθήνα στη Μόσχα')); assert.ok(own('москва', 'Билет в Москва')); assert.ok(own('दिल्ली', 'दिल्ली से मुंबई')); assert.ok(!own('दिल', 'दिल्ली से मुंबई'));
  assert.ok(own('cafe\u0301', 'Meet me at the café')); assert.ok(own('CAFÉ', 'Meet me at the café')); assert.ok(!own('cafe', 'Meet me at the café'));
  assert.ok(!own('Веrlin', SAID), 'a letter that only looks the same is another word');
  assert.ok(own('東京 大阪', '東京 大阪 行き')); assert.ok(!own('東京', '東京から大阪まで'), 'without spaces nobody can tell, so it asks');
});

test('every text of an input is found, however deep', () => {
  assert.deepEqual(textsIn({ q: 'a', more: [{ n: 5, on: false }, null, ['b']], none: undefined }), ['a', '5', 'false', 'b']);
  assert.deepEqual([textsIn('x'), textsIn(null), textsIn(0)], [['x'], [], ['0']]);
});
