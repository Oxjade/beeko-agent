// Who may speak, in which order, what is said when it cannot be, and what an interruption leaves. The voice itself is a stand-in here.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { serviceOf, VOICES } from '../../shared/voices.js';
import { HOUR } from '../src/voice/speaker.js';
import { hears, phone, readyPhone, samples, startHub } from './helpers.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Speaks like mouth.js, a second of sound for each sentence, one after the other. */
class Stand {
  broken = false; slow = false; asked = []; stops = 0; #dropped = -1; hold = 0; woke = 0;
  short = false; free = () => 4e9; up = true; async wake() { this.woke++; return this.up; }
  say(sentence) { this.asked.push(sentence); setTimeout(() => { if (sentence.id > this.#dropped) this.onsound({ id: sentence.id, rate: 44_100, pcm: new Int16Array(44_100).fill(900), took: 0.4 }); }, this.hold); }
  stop() { this.stops++; this.#dropped = this.asked.at(-1)?.id ?? -1; }
}
async function world(setting = { by: 'own' }) {
  const hub = await startHub(), one = await readyPhone(hub), mouth = new Stand();
  hub.parts.voice.mouth = mouth; if (setting) { one.send({ type: 'setVoice', ...setting }); await one.until('settings'); }
  return { hub, one, mouth, heard: hears(one) };
}

test('sentences come whole and in order, in the chosen voice, the first one quicker', async () => {
  const { hub, one, mouth, heard } = await world({ by: 'own', voice: 'calm' }), calm = VOICES.find(({ id }) => id === 'calm');
  one.send({ type: 'wakeVoice' });
  one.send({ type: 'say', id: 1, text: 'The disk is fine.', lang: 'en-GB', first: true }); one.send({ type: 'say', id: 2, text: 'It has ninety gigabytes left.', lang: 'en-GB', speed: 1.3 });
  const [first, second] = [await heard.whole(1), await heard.whole(2)];
  assert.equal(mouth.woke, 1); assert.equal(samples(first), 44_100); assert.equal(first.length, 9); assert.deepEqual(first.map(({ from }) => from).slice(0, 3), [0, 5292, 10_584]);
  assert.ok(heard.parts.findIndex(({ id }) => id === 2) > heard.parts.findLastIndex(({ id }) => id === 1)); assert.equal(samples(second), 44_100);
  assert.deepEqual(mouth.asked.map(({ first, lang, place }) => [first, lang, place]), [[true, 'en', calm.place], [false, 'en', calm.place]]);
  assert.ok(Math.abs(mouth.asked[1].speed - calm.speed * 1.3) < 1e-9);
  one.close(); hub.close();
});

test('after an interruption nothing more comes, and the next answer does', async () => {
  const { hub, one, mouth, heard } = await world(); mouth.hold = 60;
  for (const id of [1, 2, 3]) one.send({ type: 'say', id, text: 'One more.' });
  one.send({ type: 'hush' }); one.send({ type: 'say', id: 4, text: 'Yes?' });
  await heard.whole(4); await pause(150);
  assert.deepEqual([...new Set(heard.parts.map(({ id }) => id))], [4]); assert.equal(mouth.stops, 1);
  one.close(); hub.close();
});

test('one phone at a time: the other one hears at once that it has to speak itself', async () => {
  const { hub, one, mouth, heard } = await world(), two = await readyPhone(hub, null, 'Two'); mouth.hold = 40;
  one.send({ type: 'say', id: 1, text: 'Mine.' }); await pause(20); two.send({ type: 'say', id: 9, text: 'And mine.' });
  assert.deepEqual(await two.until('unsaid'), { type: 'unsaid', ids: [9], why: 'busy' }); two.send({ type: 'hush' }); // Not its voice, so nothing happens.
  await heard.whole(1); one.send({ type: 'hush' }); await pause(20);
  const other = hears(two); two.send({ type: 'say', id: 10, text: 'Now mine.' }); await other.whole(10);
  two.close(); await pause(50); one.send({ type: 'say', id: 2, text: 'Mine again.' }); await heard.whole(2); // It went away, so the voice is free.
  one.close(); hub.close();
});

test('from Wi-Fi to mobile data: the same phone on a new connection has the voice at once, and the end of the old connection takes nothing from it', async () => {
  const { hub, one, mouth } = await world(); mouth.hold = 60; one.send({ type: 'say', id: 1, text: 'Before.' }); await pause(20);
  const again = phone(one.saved), heard = hears(again); await again.until('ready'); // The old connection is dead, but nobody knows that yet.
  again.send({ type: 'wakeVoice' }); assert.deepEqual(await again.until('awake'), { type: 'awake', ready: true }); again.send({ type: 'say', id: 2, text: 'After.' }); await pause(20); one.close();
  assert.equal(samples(await heard.whole(2)), 44_100); assert.equal(mouth.stops, 1, 'only what was left for the old connection');
  again.close(); hub.close();
});
test('the voice is removed while somebody waits for it: the phone is told, and nothing breaks', async () => {
  const { hub, one, mouth } = await world(); mouth.wake = async () => { await pause(40); hub.parts.voice.mouth = null; return true; };
  one.send({ type: 'wakeVoice' }); assert.deepEqual(await one.until('awake'), { type: 'awake', ready: false, why: 'failed' }); assert.deepEqual(one.seen.filter(({ type }) => type === 'error'), []);
  one.close(); hub.close();
});
test('what cannot be said goes back to the phone: no voice, too slow, broken, too much', async () => {
  const { hub, one, mouth } = await world(null), no = async (id, why) => { one.send({ type: 'say', id, text: 'Hello.' }); assert.deepEqual(await one.until('unsaid'), { type: 'unsaid', ids: [id], why }); };
  await no(1, 'failed');                                  // The person uses the voice of the phone.
  one.send({ type: 'setVoice', by: 'own' }); await one.until('settings');
  mouth.slow = true; await no(2, 'weak'); mouth.slow = false; mouth.broken = true; await no(3, 'failed'); mouth.broken = false;
  mouth.say = () => {}; for (let id = 10; id < 17; id++) one.send({ type: 'say', id, text: 'Hello.' });
  await no(17, 'busy');
  one.close(); hub.close();
});

test('a service that costs money: sound in parts, an error in words, and an end after so many characters', async (t) => {
  serviceOf('elevenlabs').tried = true; t.after(() => { serviceOf('elevenlabs').tried = false; }); // No real key was ever used. The service here is a stand-in.
  let status = 200, asked = 0;
  const service = createServer((request, answer) => { if (request.url.startsWith('/v2/voices')) return answer.end(JSON.stringify({ voices: [{ voice_id: 'a', name: 'First' }] })); asked++; answer.writeHead(status); answer.end(status === 200 ? Buffer.alloc(24_001 * 2, 1) : '{}'); }).listen(0, '127.0.0.1');
  await new Promise((done) => service.once('listening', done));
  const hub = await startHub(); hub.parts.voiceBase = `http://127.0.0.1:${service.address().port}`;
  const one = await readyPhone(hub), heard = hears(one);
  one.send({ type: 'setVoice', by: 'service', service: 'elevenlabs', key: 'k'.repeat(30) }); await one.until('settings');
  one.send({ type: 'say', id: 1, text: 'Hello there.' }); const parts = await heard.whole(1);
  assert.equal(samples(parts), 24_000); assert.ok(parts.every(({ kind }) => kind === 'service'));
  status = 402; one.send({ type: 'say', id: 2, text: 'Hello.' }); const no = await one.until('unsaid'); assert.equal(no.why, 'service'); assert.match(no.error, /ElevenLabs/);
  status = 200; const before = asked; let id = 3;
  for (let sum = 0; sum <= HOUR; sum += 600) { one.send({ type: 'say', id, text: 'a'.repeat(600) }); if (sum + 600 < HOUR - 600) await heard.whole(id); id++; }
  assert.match((await one.until('unsaid')).error, /spoke a lot/); assert.ok(asked - before <= HOUR / 600);
  one.close(); hub.close(); service.closeAllConnections(); service.close();
});

test('a server without an ear of its own says so, and never loads the wrong file', async () => {
  const hub = await startHub(), one = await readyPhone(hub); hub.parts.voiceFile = { do() { assert.fail('That is the other file.'); }, view: () => ({ state: 'none', size: 0 }) };
  one.send({ type: 'ear', do: 'open', id: 3 }); assert.deepEqual(await one.until('hears'), { type: 'hears', id: 3, is: 'busy' });
  for (const message of [{ type: 'setEar', by: 'own' }, { type: 'voiceFile', do: 'load', of: 'ear' }]) { one.send(message); assert.match((await one.until('settingsError')).error, /cannot listen by itself/); }
  one.close(); hub.close();
});

test('before anybody speaks the phone knows who will: ready, too weak, busy, no voice', async () => {
  const { hub, one, mouth } = await world(null), ask = async (from = one) => { from.send({ type: 'wakeVoice' }); const { ready, why } = await from.until('awake'); return ready ? 'ready' : why; };
  assert.equal(await ask(), 'failed'); one.send({ type: 'setVoice', by: 'own' }); await one.until('settings');
  assert.equal(await ask(), 'ready'); mouth.slow = true; assert.equal(await ask(), 'weak'); mouth.slow = false;
  let told; hub.parts.voiceFile = { room(mb) { told = mb; }, view: () => ({ state: 'ready', size: 1 }) }; mouth.up = false; mouth.short = true; mouth.free = () => 300 * 1024 ** 2; assert.equal(await ask(), 'weak'); assert.equal(told, 300);
  mouth.up = true; mouth.short = false; assert.equal(await ask(), 'ready'); assert.equal(told, null);
  const two = await readyPhone(hub, null, 'Two'); mouth.hold = 200; one.send({ type: 'say', id: 1, text: 'Mine.' }); await pause(30); assert.equal(await ask(two), 'busy'); two.close(); one.close(); hub.close();
});
test('the own voice is sent at most three seconds ahead, its length comes first, and an interruption leaves nothing on the way', async () => {
  const { hub, one, mouth, heard } = await world();
  mouth.say = (sentence) => { mouth.asked.push(sentence); setTimeout(() => mouth.onsound({ id: sentence.id, rate: 44_100, pcm: new Int16Array(44_100 * 6).fill(900), took: 0.4 }), 5); };
  one.send({ type: 'say', id: 1, text: 'Long.' }); one.send({ type: 'say', id: 2, text: 'Longer.' });
  assert.deepEqual(await one.until('saying'), { type: 'saying', id: 1, seconds: 6 }); await pause(700);
  const seconds = samples(heard.parts) / 44_100; assert.ok(seconds > 3 && seconds < 4.2, `${seconds.toFixed(1)} s were sent after 0.7 s`); assert.equal(mouth.asked.length, 2, 'the second one is made meanwhile');
  one.send({ type: 'hush' }); await pause(100); const before = heard.parts.length; await pause(400); assert.equal(heard.parts.length, before); one.close(); hub.close();
});
