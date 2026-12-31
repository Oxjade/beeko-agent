// Sound over the encrypted connection: both ways, changed, repeated, too much of it, and phones and servers that know nothing of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import nacl from 'tweetnacl';
import { pack, unpack } from '../../shared/adpcm.js';
import { checkFromPhone } from '../../shared/from-phone.js';
import { freshKey, sharedKey, randomId, soundKey } from '../../shared/protocol.js';
import { Flow, KINDS, MAX_PART, SoundLine } from '../../shared/sound-line.js';
import { fakeAI, readyPhone, startHub } from './helpers.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pair = () => { const key = soundKey(nacl.randomBytes(32)); return [new SoundLine(key, 'hub'), new SoundLine(key, 'phone')]; };
const wave = (seconds, rate, high = 220) => Int16Array.from({ length: Math.round(seconds * rate) }, (_, i) => 9000 * Math.sin(2 * Math.PI * high * i / rate));

test('a part arrives as it was sent, with its place and the mark of the last one', () => {
  const [hub, mobile] = pair(), data = pack(wave(0.12, 44_100));
  assert.deepEqual(mobile.open(hub.seal({ kind: 'own', id: 0xffffffff, from: 5292, data })), { kind: 'own', id: 0xffffffff, from: 5292, last: false, data });
  assert.equal(mobile.open(hub.seal({ kind: 'service', id: 2, from: 0, data: new Uint8Array(0), last: true })).last, true);
  assert.equal(hub.open(mobile.seal({ kind: 'ear', id: 1, from: 0, data: pack(wave(0.04, 16_000)) })).kind, 'ear');
});

test('changed, repeated, left out, reflected, too large and foreign parts are not taken', () => {
  const [hub, mobile] = pair(), data = pack(wave(0.12, 44_100)), one = hub.seal({ kind: 'own', id: 1, from: 0, data }), two = hub.seal({ kind: 'own', id: 1, from: 5292, data });
  const bent = Uint8Array.from(one); bent[60] ^= 1;
  assert.equal(mobile.open(bent), null);
  assert.equal(mobile.open(two), null); // The first one is missing.
  assert.ok(mobile.open(one)); assert.equal(mobile.open(one), null); assert.ok(mobile.open(two));
  assert.equal(hub.open(hub.seal({ kind: 'own', id: 1, from: 0, data })), null);
  assert.throws(() => mobile.seal({ kind: 'own', id: 1, from: 0, data })); assert.throws(() => hub.seal({ kind: 'own', id: 1, from: 0, data: new Uint8Array(MAX_PART + 1) }));
  for (const size of [0, 1, 53, 54 + MAX_PART + 1, 200_000]) assert.equal(mobile.open(nacl.randomBytes(size)), null);
});

test('the key for sound is another one than the key for messages, and both sides find the same', () => {
  const secret = randomId(32), [a, b] = [freshKey(), freshKey()], hub = sharedKey(secret, a, b.half, 'hub'), mobile = sharedKey(secret, b, a.half, 'phone');
  assert.deepEqual(soundKey(hub), soundKey(mobile)); assert.notDeepEqual(soundKey(hub), hub); assert.equal(soundKey(hub).length, 32);
});

test('sound in a quarter of its size stays close to what it was', () => {
  const sound = wave(0.5, 44_100), back = unpack(pack(sound)); let voice = 0, noise = 0;
  for (let i = 0; i < back.length; i++) { voice += sound[i] ** 2; noise += (sound[i] - back[i]) ** 2; }
  assert.ok(10 * Math.log10(voice / noise) > 30);
});

test('a phone may send what waited on a bad line, but not without end', () => {
  let at = 0; const flow = new Flow(() => at);
  for (let i = 0; i < 6 * 25; i++) assert.equal(flow.take(0.04), true);      // Six seconds at once.
  for (let i = 0; i < 500; i++) { at += 40; assert.equal(flow.take(0.04), true); }
  let taken = 0; for (let i = 0; i < 25 * 60; i++) taken += flow.take(0.04); // A minute in no time.
  assert.ok(taken * 0.04 < 9);
});

test('the new messages hold what they must, and nothing larger', () => {
  const good = [{ type: 'wakeVoice' }, { type: 'say', id: 7, text: 'Hello.', lang: 'en', first: true, speed: 1.3 }, { type: 'hush' }, { type: 'ear', do: 'open', id: 1, lang: 'en-GB' }, { type: 'setEar', by: 'own' }, { type: 'voiceFile', do: 'load', of: 'ear' }, { type: 'send', id: 'a', text: 'Stop that.', voice: true, heard: { id: 'm1', upTo: 40 } }];
  for (const message of good) assert.deepEqual(checkFromPhone(message), { message });
  const bad = [{ type: 'say', id: -1, text: 'a' }, { type: 'say', id: 2 ** 32, text: 'a' }, { type: 'say', id: 1, text: 'a'.repeat(601) }, { type: 'say', id: 1, text: ' ' }, { type: 'say', id: 1, text: 'a', speed: 9 }, { type: 'say', id: 1, text: 'a', speed: '1' }, { type: 'ear', do: 'look', id: 1 }, { type: 'ear', do: 'open' }, { type: 'setEar', by: 'service' }];
  for (const message of bad) assert.ok(checkFromPhone(message).error, JSON.stringify(message));
});

/** Speaks a tone, repeats what it hears. */
const parrot = (hub, heard) => ({ left() { heard.push('left'); }, sound(phone, part) { heard.push(part); hub.sendSound(phone, { kind: 'own', id: part.id, from: 0, data: pack(wave(0.12, 44_100)), last: true }); } });

test('sound goes through a real connection both ways, between messages, and with a new key after a break', async () => {
  const ai = await fakeAI(), hub = await startHub({ ai }), heard = [], got = [];
  const one = await readyPhone(hub);
  hub.hub.parts.ear = parrot(hub.hub, heard);
  const { connection } = one, line = new SoundLine(connection.soundKey, 'phone');
  connection.onSound = (bytes) => { const part = line.open(bytes); if (!part) return false; got.push(part); };
  assert.ok(connection.sendSound(line.seal({ kind: 'ear', id: 5, from: 0, data: pack(wave(0.04, 16_000)) })) >= 0);
  connection.send({ type: 'getMemory' });
  await one.until('memory');
  for (let i = 0; i < 50 && !got.length; i++) await pause(10);
  assert.equal(heard[0].kind, 'ear'); assert.equal(got[0].id, 5); assert.equal(got[0].last, true); assert.equal(KINDS[got[0].kind].rate, 44_100);
  const old = connection.soundKey;
  connection.sendSound(nacl.randomBytes(300)); // Not genuine: the server cuts the line, and the phone comes back.
  for (let i = 0; i < 400 && !(connection.soundKey && connection.soundKey !== old); i++) await pause(10);
  assert.notDeepEqual(connection.soundKey, old); assert.ok(heard.includes('left'));
  hub.close?.(); ai.close();
});

test('a server without an ear cuts a phone that sends sound, and an app without one passes over it', async () => {
  const ai = await fakeAI(), hub = await startHub({ ai }), one = await readyPhone(hub), { connection } = one;
  hub.hub.sendSound(hub.hub.parts.connected()[0], { kind: 'own', id: 1, from: 0, data: pack(wave(0.12, 44_100)) });
  connection.send({ type: 'getMemory' }); await one.until('memory');
  assert.ok(connection.soundKey);
  const old = connection.soundKey;
  connection.sendSound(new SoundLine(old, 'phone').seal({ kind: 'ear', id: 1, from: 0, data: new Uint8Array(4) }));
  for (let i = 0; i < 400 && connection.soundKey === old; i++) await pause(10);
  assert.notEqual(connection.soundKey, old);
  hub.close?.(); ai.close();
});
