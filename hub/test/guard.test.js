// The door: who waits without signing in, and who guesses codes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guard } from '../src/guard.js';

test('the oldest of whoever holds the most places makes room', () => {
  const guard = new Guard(() => 0);
  for (let i = 0; i < 8; i++) assert.equal(guard.enter(`a${i}`, 'a'), null);
  assert.equal(guard.enter('a8', 'a'), 'a0');
  assert.equal(guard.enter('b', 'b'), null);
  for (let i = 0; i < 41; i++) assert.equal(guard.enter(`s${i}`, `s${i}`), null);
  assert.equal(guard.enter('new', 'new'), 'a1'); // All 50 places are taken.
  guard.leave('a2');
  assert.equal(guard.enter('late', 'late'), null);
});

test('ten wrong codes from one address: a pause of ten minutes for that address, and one word about it', () => {
  let now = 0;
  const said = [], guard = new Guard(() => now, (who) => said.push(who));
  for (let i = 0; i < 9; i++) guard.wrong('a');
  assert.equal(guard.tired('a'), false);
  for (let i = 0; i < 5; i++) guard.wrong('a');
  assert.deepEqual([guard.tired('a'), guard.tired('b'), said], [true, false, ['a']]);
  now = 10 * 60_000;
  assert.equal(guard.tired('a'), false);
  now = -5; // The clock was set back.
  assert.equal(guard.tired('a'), false);
});

test('many addresses do not fill the memory, and those who come without one are never kept out together', () => {
  const guard = new Guard(() => 0);
  for (let i = 0; i < 10; i++) guard.wrong('a');
  for (let i = 0; i < 5000; i++) guard.wrong(`x${i}`);
  assert.equal(guard.tired('a'), false); // Forgotten, to make room.
  for (const nobody of ['proxy', 'here']) { for (let i = 0; i < 50; i++) guard.wrong(nobody); assert.equal(guard.tired(nobody), false); }
});
