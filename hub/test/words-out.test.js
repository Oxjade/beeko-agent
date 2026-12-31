// Words that leave the server and have to read the same everywhere: dates and what did not work. And the ring in the picture of a window.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateWords } from '../../shared/dates.js';
import { failedSays } from '../src/calls.js';
import { ringIn } from '../src/screen/view.js';

test('a date has one form in the brief, the calendar, an order and the demo', () => {
  const at = Date.UTC(2026, 11, 31, 23, 30);
  assert.equal(dateWords(at, { zone: 'UTC' }), 'Thursday, 31 December');
  assert.equal(dateWords(at, { zone: 'Europe/Berlin', year: true }), 'Friday, 1 January 2027');
  assert.equal(dateWords(at, { zone: 'UTC', weekday: false }), '31 December');
});

test('a call that failed says so in one sentence, and everything else as before', () => {
  assert.deepEqual(['Calling Dan', 'Calling somebody', 'Calling Somebody', 'Reading the page'].map(failedSays), ['The call to Dan did not work', 'The call did not work', 'The call did not work', 'Did not work: Reading the page']);
});

test('the ring around a button that is as wide as the window has all four sides', () => {
  assert.deepEqual(ringIn({ x: 0, y: 100, width: 420, height: 40 }, 420, 740), [0, 93, 420, 147]);
  assert.deepEqual(ringIn({ x: 50, y: 100, width: 60, height: 40 }, 420, 740), [43, 93, 117, 147]);
});
