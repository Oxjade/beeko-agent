// Ringing: why a phone cannot, what the rows on the page Connections say, and the way to HTTPS.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addressLine, ASKS, hurdle, SAYS, thing } from '../src/push.js';
import { linesOf } from '../src/pages/parts/ring.js';

test('why this phone cannot ring', () => {
  const chrome = { secure: true, push: true, permission: 'default' };
  assert.equal(hurdle(chrome), 'none');
  assert.equal(hurdle({ ...chrome, permission: 'denied' }), 'blocked');
  assert.equal(hurdle({ ...chrome, secure: false }), 'https');
  assert.equal(hurdle({ secure: true, apple: true, home: false, push: false }), 'home');
  assert.equal(hurdle({ secure: true, apple: true, home: true, push: true, permission: 'granted' }), 'none');
  assert.equal(hurdle({ secure: true, push: false }), 'old');
});

test('the rows on the page Connections', () => {
  const off = { why: 'none', on: false, words: false };
  assert.deepEqual(linesOf(off), [{ id: 'ring', text: 'Off', can: true, on: false }]);
  assert.deepEqual(linesOf({ ...off, asks: true }), [{ id: 'ring', text: ASKS.text, can: true, on: true }], 'while the browser asks, the row says so and the switch stays');
  assert.deepEqual(linesOf({ ...off, on: true, words: true }).map(({ id, on }) => [id, on]), [['ring', true], ['about', true], ['try', undefined]]);
  for (const why of Object.keys(SAYS)) assert.deepEqual(linesOf({ ...off, why, on: true }, true), [{ id: ['home', 'https', 'shut'].includes(why) ? 'way' : 'ring', text: SAYS[why], can: false, on: true }]);
});

test('on a computer it is the computer that rings', () => {
  const before = globalThis.matchMedia;
  try {
    for (const [fine, kind, name] of [[true, 'web', 'computer'], [false, 'web', 'phone'], [true, 'android', 'phone']]) { globalThis.matchMedia = () => ({ matches: fine }); assert.equal(thing({ kind }), name); }
  } finally { globalThis.matchMedia = before; }
});
test('the way to HTTPS has the line that fits how this server was installed', () => {
  assert.deepEqual([undefined, 'sudo beeko pair', 'docker compose exec beeko beeko pair', 'npm run pair'].map((said) => addressLine(said)),
    ['sudo sh server/install.sh --url https://beeko.example.com', 'sudo sh server/install.sh --url https://beeko.example.com', 'BEEKO_URL=https://beeko.example.com', 'BEEKO_URL=https://beeko.example.com npm start']);
});
