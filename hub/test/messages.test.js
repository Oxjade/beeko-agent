// What a phone may send for the abilities: each message as the app sends it, and just past its limits.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { checkFromPhone, fromPhone } from '../../shared/from-phone.js';
import { MAX_BYTES, MAX_PHOTO, seal } from '../../shared/protocol.js';

const long = (n) => 'x'.repeat(n), proof = { key: long(43), sig: long(86) }, passkey = { ...proof, clientData: 'abc', authData: 'abc' };
const fits = (message) => assert.deepEqual(checkFromPhone(message)?.message, message, message.type);
const not = (message) => assert.ok(checkFromPhone(message)?.error, JSON.stringify(message).slice(0, 200));

test('two files never describe the same message', async () => {
  const at = new URL('../../shared/from-phone/', import.meta.url), taken = new Map();
  for (const file of readdirSync(at)) for (const name of Object.keys((await import(new URL(file, at))).messages)) { assert.equal(taken.get(name), undefined, `${name}: ${file} and ${taken.get(name)}`); taken.set(name, file); assert.ok(Object.hasOwn(fromPhone, name), `${file} is not in the list of from-phone.js`); }
  assert.deepEqual([...taken].filter(([, file]) => file === 'ring.js').map(([name]) => name), ['pushOn', 'pushOff', 'looking']);
});

test('the keys of a phone, a signed yes, and what became of a link', () => {
  for (const message of [
    { type: 'getChallenge' }, { type: 'phoneKey', by: 'tap', key: long(43) }, { type: 'phoneKey', by: 'finger', spki: long(120), proof }, { type: 'phoneKey', by: 'finger', clientData: 'abc', authData: 'abc' }, { type: 'opened', proof: passkey },
    { type: 'answer', id: 'k1', choice: 'once', proof }, { type: 'answer', id: 'k1', choice: 'once', did: 'opened' }, { type: 'phoneInfo', zone: 'UTC', app: 'web', version: 3, can: ['place', 'open'] },
  ]) fits(message);
  for (const message of [{ type: 'phoneKey' }, { type: 'phoneKey', by: 'hand' }, { type: 'phoneKey', by: 'tap', key: long(65) }, { type: 'phoneKey', by: 'finger', spki: long(4097) }, { type: 'opened' }, { type: 'opened', proof: { ...proof, more: 'x' } }, { type: 'opened', proof: { key: 'a b', sig: 'c' } }, { type: 'answer', id: 'k1', choice: 'sure' }, { type: 'answer', id: 'k1', choice: 'byhand' }, { type: 'answer', id: 'k1', did: 'paid' }]) not(message);
});

test('the messages of the abilities, with their limits', () => {
  for (const message of [
    { type: 'getBrowser' }, { type: 'setBrowser', install: true }, { type: 'setBrowser', signOut: '*' }, { type: 'setSearch', use: 'searxng', address: 'https://search.example' }, { type: 'browserTake', width: 390, height: 700 }, { type: 'browserDo', do: 'tap', x: 1.5, y: 2 }, { type: 'browserDo', do: 'reload' }, { type: 'browserSeen', n: 1 }, { type: 'browserBack' },
    { type: 'getConnections' }, { type: 'setConnection', kind: 'mail', address: 'ada@example.org', password: 'x', may: 'draft' }, { type: 'getItself' }, { type: 'setItself', every: 2, brief: null }, { type: 'briefNow' }, { type: 'mute', id: 'disk-root', off: true },
    { type: 'getMachines' }, { type: 'addMachine' }, { type: 'setMachine', id: 'm1', speed: false }, { type: 'screenStop' }, { type: 'pushOn', endpoint: 'https://push.example/x', p256dh: 'abc', auth: 'abc' }, { type: 'pushOn', endpoint: 'https://push.example/x', p256dh: 'abc', auth: 'abc', words: true, app: true, try: true }, { type: 'pushOff' }, { type: 'looking', on: true },
    { type: 'lent', id: 'l1', ok: true, lat: 52.5, lon: 13.4, near: 100 }, { type: 'lent', id: 'l1', ok: false, why: 'Not now' }, { type: 'lent', id: 'l1', ok: true, contact: { name: 'Mia', numbers: ['+491712345678'] } }, { type: 'lent', id: 'l1', ok: true, contact: { name: 'Mia', mails: ['mia@example.org'], notes: 'Plays chess' } }, { type: 'lent', id: 'l1', ok: true, events: [{ title: 'Holiday', start: '2026-12-24', end: '2026-12-26', whole: true }] }, { type: 'lent', id: 'l1', ok: true, events: [{ title: 'Dinner', start: '2026-12-24T18:00:00+01:00', end: '2026-12-24T20:00:00+01:00', where: 'Home' }] },
    { type: 'getLine' }, { type: 'callVoice', do: 'load' }, { type: 'callDo', id: 'k1', do: 'tell', text: 'Ask for a table outside.' }, { type: 'removeNever', number: '+12125550143' }, { type: 'addNever', number: '(212) 555-0143' }, { type: 'setLine', service: 'twilio', owner: 'Alex Moreno', incoming: 'message', sender: 'own', detect: false, cost: 0.5, replace: true },
  ]) fits(message);
  for (const message of [
    { type: 'browserDo', do: 'shout' }, { type: 'setSearch' }, { type: 'setSearch', use: 'other' }, { type: 'setConnection', may: 'all' }, { type: 'setItself', every: 3 }, { type: 'pushOn', endpoint: long(1001), p256dh: 'abc', auth: 'abc' }, { type: 'pushOn', endpoint: 'https://push.example/x', p256dh: 'abc', auth: 'abc', words: 'yes' }, { type: 'looking' }, { type: 'addMachine', ssh: long(301) },
    { type: 'lent', id: 'l1', ok: true, photo: long(MAX_PHOTO + 1) }, { type: 'lent', id: 'l1', ok: true, contact: { name: 'Mia', toString: 'x' } }, { type: 'lent', id: 'l1', ok: true, contact: { numbers: [] } }, { type: 'lent', id: 'l1', ok: true, events: [{ title: 'Dinner' }] }, { type: 'setLine', owner: 'Alex\nMoreno' }, { type: 'setLine', cost: 51 }, { type: 'callVoice', do: 'check' }, { type: 'callVoice' }, { type: 'setLine', incoming: 'yes' },
  ]) not(message);
});

test('the largest photo still fits through the line', () => {
  const size = (data) => JSON.stringify({ t: 'box', box: seal(new Uint8Array(32), { from: 'phone', n: 1, m: data }) }).length;
  assert.ok(size({ type: 'lent', id: long(64), ok: true, photo: long(MAX_PHOTO) }) < MAX_BYTES);
});
