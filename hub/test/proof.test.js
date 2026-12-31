// The text of a yes, and whether a phone really signed it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needsFinger } from '../../shared/finger.js';
import { MAX_TITLE, readYes, writeYes } from '../../shared/yes.js';
import { checkProof, checkTap, passkeyFrom, phoneKeyFrom, tapKeyFrom } from '../src/proof.js';
import { passkey, phoneKey, quietKey } from './keys.js';

const YES = { id: 'k1', hub: '8Ev4VNVGYRD9', machine: 'pi', tool: 'run_command', nonce: 'aZ-_09', until: Date.UTC(2026, 11, 24, 16, 30), title: 'Run a command on pi?', exact: 'systemctl restart nginx\n\ntitle: another\n' };
const TEXT = writeYes(YES), ORIGIN = 'https://beeko.example.com';

test('a yes is a text that anybody can read, and it can be written in one way only', () => {
  assert.equal(TEXT, 'beeko-yes-1\nid: k1\nhub: 8Ev4VNVGYRD9\nmachine: pi\ntool: run_command\nnonce: aZ-_09\nuntil: 2026-12-24T16:30:00.000Z\ntitle: Run a command on pi?\n\nsystemctl restart nginx\n\ntitle: another\n');
  assert.deepEqual(readYes(TEXT), YES);
  for (const exact of ['', '\n', 'a', '\na', 'Ünï 日本\t"x" 😀']) assert.deepEqual(readYes(writeYes({ ...YES, exact })), { ...YES, exact }, JSON.stringify(exact));
  for (const wrong of [
    TEXT.replace('yes-1', 'yes-2'), `\n${TEXT}`, TEXT.replace('id: k1\n', ''), TEXT.replace('id: k1', 'id:k1'), TEXT.replace('id: k1', 'Id: k1'), TEXT.replace('id: k1', 'id: '), TEXT.replace('id: k1\nhub', 'hub'), TEXT.replace('machine: pi\ntool: run_command', 'tool: run_command\nmachine: pi'),
    TEXT.replace('machine: pi', 'machine: pi\nmachine: atlas'), TEXT.replace('machine: pi', 'machine: pi\r'), TEXT.replaceAll('\n', '\r\n'), TEXT.replace('machine: pi', 'machine: pi\u2028x'), TEXT.replace('.000Z', 'Z'), TEXT.replace('2026-12-24T', '2026-13-24T'), TEXT.replace('2026-12-24T16:30:00.000Z', '1766593800000'),
    TEXT.split('\n').slice(0, 8).join('\n'), TEXT.slice(0, TEXT.indexOf('\n\n') + 1), '', null, undefined, 7, {}, [TEXT],
  ]) assert.equal(readYes(wrong), null, String(wrong));
  assert.equal(readYes(writeYes({ ...YES, title: 'x'.repeat(MAX_TITLE) })).title.length, 200);
  // The mark of a text for another machine is a line of its own, and there is one way to write that too.
  const far = writeYes({ ...YES, far: true });
  assert.equal(far, TEXT.replace('on pi?\n', 'on pi?\nfor: another machine\n')); assert.deepEqual(readYes(far), { ...YES, far: true }); assert.equal('far' in readYes(writeYes({ ...YES, exact: 'for: another machine\n\nx' })), false);
  for (const wrong of [far.replace('for: another machine', 'for: this machine'), far.replace('for: another machine\n', 'for: another machine\nfor: another machine\n'), far.replace('another machine\n\n', 'another machine\n'), TEXT.replace('tool: ', 'for: another machine\ntool: ')]) assert.equal(readYes(wrong), null, wrong);
  for (const [name, value] of [['title', 'x'.repeat(201)], ['title', ''], ['title', 'a\nb'], ['machine', 'pi\nexact: x'], ['nonce', undefined], ['until', NaN], ['until', undefined], ['exact', undefined], ['id', 7]]) assert.throws(() => writeYes({ ...YES, [name]: value }), new RegExp(name));
  assert.equal(readYes(TEXT.replace('Run a command on pi?', 'x'.repeat(201))), null);
});

test('the quiet key: one letter changed, another phone, another card, or something that is no signature', () => {
  const mine = quietKey(), proof = mine.sign(TEXT);
  assert.deepEqual(checkTap(TEXT, mine.key, proof.sig), { ok: true });
  const why = (text, key = mine.key, sig = proof.sig) => checkTap(text, key, sig).why;
  assert.match(why(TEXT.replace('nginx', 'nginy')), /changed/);
  assert.match(why(writeYes({ ...YES, id: 'k2' })), /changed/);
  assert.match(why(writeYes({ ...YES, nonce: 'other' })), /changed/);
  assert.match(why(TEXT, quietKey().key), /changed/);
  assert.match(why(TEXT, mine.key, quietKey().sign(TEXT).sig), /changed/);
  assert.match(why(TEXT, mine.key, proof.sig.slice(1)), /changed/);
  for (const [key, sig] of [[mine.key, ''], [mine.key, null], [mine.key, '***'], ['', proof.sig], [undefined, proof.sig], [mine.key.slice(1), proof.sig], [`${mine.key}a`, proof.sig]]) assert.equal(checkTap(TEXT, key, sig).ok, false, `${key} ${sig}`);
  assert.equal(tapKeyFrom(mine.key), mine.key);
  for (const key of ['abc', 'A'.repeat(43), `${mine.key.slice(0, 42)}!`, null, 7]) assert.throws(() => tapKeyFrom(key), String(key));
});

test('the finger key: exactly one text, one key, one page, and only with the person there', () => {
  const pass = passkey(ORIGIN), key = passkeyFrom(pass.made('Y2hhbGxlbmdl'), { challenge: 'Y2hhbGxlbmdl', origin: ORIGIN });
  assert.equal(key.id, pass.key);
  assert.deepEqual(checkProof(TEXT, key, pass.sign(TEXT)), { ok: true, count: 2 });
  const why = (proof, other = TEXT, at = key) => checkProof(other, at, proof).why;
  assert.match(why(pass.sign(TEXT), TEXT.replace('nginx', 'nginy')), /another text/);
  assert.match(why(pass.sign(TEXT), writeYes({ ...YES, id: 'k2' })), /another text/);
  assert.match(why(pass.sign(TEXT, { flags: 1 })), /without fingerprint/);
  assert.match(why(pass.sign(TEXT, { origin: 'https://evil.example' })), /another page/);
  assert.match(why(pass.sign(TEXT, { crossOrigin: true })), /another page/);
  assert.match(why(pass.sign(TEXT, { host: 'evil.example' })), /another address/);
  assert.match(why(pass.sign(TEXT, { type: 'webauthn.create' })), /something else/);
  assert.match(why(pass.sign(TEXT, { number: 3 }), TEXT, { ...key, count: 9 }), /old copy/);
  const used = pass.sign(TEXT), { count } = checkProof(TEXT, key, used);
  assert.match(why(used, TEXT, { ...key, count }), /old copy/, 'the same answer a second time');
  assert.match(why({ ...pass.sign(TEXT), sig: pass.sign(TEXT).sig }), /changed/);
  assert.match(why(passkey(ORIGIN).sign(TEXT)), /another key/);
  assert.match(why({ key: key.id, sig: '***' }), /base64url|JSON|string/);
  assert.match(why(quietKey().sign(TEXT)), /another key/, 'the quiet key is no finger');
  const mine = phoneKey(), open = phoneKeyFrom(mine.made().spki);
  assert.equal(checkProof(TEXT, open, mine.sign(TEXT)).ok, true);
  assert.match(checkProof(TEXT.replace('pi', 'atlas'), open, mine.sign(TEXT)).why, /changed/);
  assert.throws(() => passkeyFrom(passkey('http://192.168.1.5').made('YQ'), { challenge: 'YQ', origin: 'http://192.168.1.5' }), /secure page/);
  assert.throws(() => passkeyFrom(pass.made('YQ'), { challenge: 'Yg', origin: ORIGIN }), /another text/);
  assert.throws(() => passkeyFrom(pass.made('YQ', { flags: 0x41 }), { challenge: 'YQ', origin: ORIGIN }), /without fingerprint/);
});

test('what gives Beeko more, or shuts another phone out, needs the finger again. What takes something away does not', () => {
  const order = { order: { when: 'When nginx.service fails' }, on: false };
  for (const [message, job] of [
    [{ type: 'setConnection', kind: 'mail', address: 'ada@example.org', password: 'x' }], [{ type: 'setConnection', id: 'c1', may: 'send' }], [{ type: 'setConnection', id: 'c1', may: 'draft' }], [{ type: 'setConnection', id: 'c1', accept: true }], [{ type: 'setConnection', id: 'c1', tool: 't', on: true }],
    [{ type: 'setConnection', id: 'c1', password: 'x' }], [{ type: 'setConnection', id: 'c1', smtp: 'evil.example' }], [{ type: 'setConnection', id: 'c1', back: 'http://localhost:4747/connected?state=a' }], [{ type: 'setLine', service: 'twilio' }], [{ type: 'setBrowser', install: true }], [{ type: 'addMachine' }], [{ type: 'setMachine', id: 'm1', use: true }],
    [{ type: 'setJob', id: 'o1', on: true }, order], [{ type: 'setOrders', on: true, ids: ['o1'] }], [{ type: 'setJob', id: 'o1', runNow: true }, order], [{ type: 'setItself', every: 2 }], [{ type: 'setItself', brief: '07:30' }], [{ type: 'setItself', sources: ['mail'] }],
    [{ type: 'setModel', baseUrl: 'https://ai.example', model: 'm' }], [{ type: 'setHome', url: 'http://home.local', token: 'x' }], [{ type: 'removePhone', id: 'd2' }], [{ type: 'setSearch', use: 'searxng', address: 'https://search.example' }], [{ type: 'setVoice', by: 'service', service: 'elevenlabs', key: 'x' }],
  ]) assert.equal(needsFinger(message, job), true, JSON.stringify(message));
  for (const [message, job] of [
    [{ type: 'setConnection', id: 'c1', remove: true }], [{ type: 'setConnection', id: 'c1', may: 'read' }], [{ type: 'setConnection', id: 'c1', tool: 't', on: false }], [{ type: 'setConnection', id: 'c1', look: true }], [{ type: 'getConnections' }], [{ type: 'setBrowser', stop: true }], [{ type: 'setBrowser', signOut: '*' }],
    [{ type: 'setJob', id: 'o1', on: false }, order], [{ type: 'setOrders', on: false }], [{ type: 'setJob', id: 'o1', remove: true }, order], [{ type: 'setJob', id: 'j1', on: true }, { on: false }], [{ type: 'setJob', id: 'j1', on: true }], [{ type: 'setJob', id: 'o1', runNow: true }, { ...order, on: true }],
    [{ type: 'setItself', every: 0 }], [{ type: 'setItself', brief: null }], [{ type: 'setItself', sources: [] }], [{ type: 'setHome', url: '', remove: true }], [{ type: 'setSearch', use: '' }], [{ type: 'setVoice', by: 'own', voice: 'beeko' }], [{ type: 'setVoice', by: 'service', service: 'elevenlabs', remove: true }], [{ type: 'send', id: 's1', text: 'Hi' }], [{ type: 'unpair' }], [undefined],
  ]) assert.equal(needsFinger(message, job), false, JSON.stringify(message));
});
