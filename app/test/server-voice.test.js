// The phone side and the server side together, with a stand-in for the voice and for the sound card: order, captions, interrupting, and what the phone has to say itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Speaker } from '../../hub/src/voice/speaker.js';
import { pack } from '../../shared/adpcm.js';
import { SoundLine } from '../../shared/sound-line.js';
import { serverVoice } from '../src/server-voice.js';
import { card } from './sound-card.js';

const wait = (ms) => new Promise((done) => setTimeout(done, ms)), KEY = new Uint8Array(32).fill(7);
/** work: milliseconds for a piece. A letter sounds for so many milliseconds. line: kilobits in a second that the connection carries, one message after the other. */
function make({ work = 30, letter = 20, line = Infinity } = {}) {
  let busy = 0; const carry = (bytes, arrive) => { const now = performance.now(); if (line === Infinity) { arrive(); return 0; } busy = Math.max(busy, now) + bytes * 8 / line; setTimeout(arrive, busy - now); return (busy - now) * line / 8; };
  card(); const asked = [], seen = [], sounds = new SoundLine(KEY, 'hub'); let voice = null;
  const connection = { soundKey: KEY, onSound: null, bytes: 0, dead: false, send(message) { if (this.dead) return false; asked.push(message); setTimeout(() => ({ say: () => speaker.say('p', message), hush: () => speaker.hush('p'), wakeVoice: () => speaker.wake('p') })[message.type]?.()); return true; } };
  const mouth = { slow: false, short: false, broken: false, work, async wake() { return true; }, free: () => 4e9, stop() {}, say(piece) { setTimeout(() => (mouth.fails?.(piece) ? mouth.onfail([piece.id], 'ended') : mouth.hangs || mouth.onsound({ id: piece.id, rate: 44_100, pcm: new Int16Array(Math.round(22.05 * letter * piece.text.length) * 2).fill(500), took: mouth.work / 1000 })), mouth.work); } };
  const speaker = new Speaker({ store: { voice: () => ({ by: 'own', voice: 'beeko' }) }, clock: { now: Date.now }, send: (_, message) => carry(80, () => voice.hear(message)), sendSound(_, part) { const bytes = sounds.seal(part); connection.bytes += bytes.length; return carry(bytes.length, () => assert.notEqual(connection.onSound(bytes), false)); } }, mouth);
  voice = serverVoice({ connection: () => connection, on: { start: (key) => seen.push(['start', key]), piece: (key, piece) => seen.push(['piece', key, piece]), end: (key) => seen.push(['end', key]), fail: (at, why) => seen.push(['fail', at.key, Math.round(at.from * 100) / 100, why]) } });
  return { voice, mouth, asked, seen, connection, only: (...names) => seen.filter(([name]) => names.includes(name)), async until(test) { for (let i = 0; i < 800 && !test(); i++) await wait(10); assert.ok(test(), JSON.stringify(seen)); } };
}
const LONG = 'The largest folder is the Docker image store, which holds forty old images that no container uses any more.';

test('sentences come in order and cut into pieces, and the pieces add up to the whole sentence', async () => {
  const it = make(); it.voice.add({ key: 'a', text: 'Almost full.' }); it.voice.add({ key: 'b', text: LONG }); await it.until(() => it.only('end').length === 2);
  assert.deepEqual(it.only('start', 'end'), [['start', 'a'], ['end', 'a'], ['start', 'b'], ['end', 'b']]);
  const said = it.asked.filter(({ type }) => type === 'say'); assert.equal(said[0].first, true); assert.ok(said.length >= 3); assert.ok(said.every(({ text }) => text.length <= 121));
  const parts = it.only('piece').filter(([, key]) => key === 'b').map(([, , piece]) => piece); assert.equal(parts[0].from, 0); assert.equal(parts.at(-1).to, 1); for (let i = 1; i < parts.length; i++) assert.equal(parts[i].from, parts[i - 1].to);
  assert.equal(it.voice.out.waits, 0); it.voice.close();
});
test('an interruption says how far it came, and the next answer is heard', async () => {
  const it = make(); it.voice.add({ key: 'a', text: LONG }); await it.until(() => it.seen.length > 1); await wait(700);
  const { key, part } = it.voice.stop(); assert.equal(key, 'a'); assert.ok(part > 0.15 && part < 0.6, `${part}`); assert.equal(it.asked.at(-1).type, 'hush'); assert.equal(it.voice.stop(), null);
  it.voice.add({ key: 'b', text: 'All right.' }); await it.until(() => it.only('end').length === 1); assert.deepEqual(it.only('end'), [['end', 'b']]); it.voice.close();
});
test('a piece that fails is asked for once more, and only then the phone goes on, at the right place and after what is still sounding', async () => {
  const once = make(); let failed = 0; once.mouth.fails = () => failed++ === 1; once.voice.add({ key: 'a', text: LONG }); await once.until(() => once.only('end').length === 1); assert.deepEqual(once.only('fail'), []); once.voice.close();
  const it = make(); let n = 0; it.mouth.fails = () => ++n > 1; it.voice.add({ key: 'a', text: 'Almost full.' }); it.voice.add({ key: 'b', text: LONG }); await it.until(() => it.only('fail').length === 1);
  assert.deepEqual(it.only('start', 'end', 'fail'), [['start', 'a'], ['end', 'a'], ['fail', 'b', 0, 'failed']]); it.voice.close();
});
test('a server that is too weak is not asked twice, a dead line neither', async () => {
  const it = make(); it.mouth.slow = true; it.voice.add({ key: 'a', text: LONG }); await it.until(() => it.seen.length); assert.deepEqual(it.seen, [['fail', 'a', 0, 'weak']]); assert.equal(it.asked.filter(({ type }) => type === 'say').length, 1); it.voice.close();
  const dead = make(); dead.connection.dead = true; dead.voice.add({ key: 'a', text: LONG }); assert.deepEqual(dead.seen, [['fail', 'a', 0, 'lost']]); dead.voice.close();
});
test('a sound that does not come: after four seconds the phone speaks, and nothing old comes later', async () => {
  const it = make(); it.mouth.hangs = true; it.voice.hear({ type: 'awake', ready: true }); const from = performance.now(); it.voice.add({ key: 'a', text: LONG }); await it.until(() => it.seen.length); const took = performance.now() - from;
  assert.deepEqual(it.seen, [['fail', 'a', 0, 'late']]); assert.ok(took > 3900 && took < 5000, `${took}`); assert.equal(it.asked.at(-1).type, 'hush'); it.voice.close();
});
// The sound needs 176 kilobits in a second.
for (const line of [60, 120]) test(`a line of ${line} kbit/s: after a few seconds the phone goes on, not after minutes of broken words`, async () => {
  const it = make({ line, letter: 55, work: 300 }); it.voice.wake(); for (const key of ['a', 'b', 'c']) it.voice.add({ key, text: LONG }); const from = performance.now(); await it.until(() => it.only('fail', 'end').length);
  const [[what, key, part, why]] = it.only('fail', 'end'); assert.deepEqual([what, key, why], ['fail', 'a', 'line']); assert.ok(part < 0.6, `${part}`); assert.ok(performance.now() - from < 7000); assert.ok(it.voice.out.waits < 5); assert.equal(it.asked.at(-1).type, 'hush'); it.voice.close();
});
test('a line of 250 kbit/s is quick enough, and one silence of a second is no reason to change the voice', async () => {
  const it = make({ line: 250, letter: 55, work: 300 }); it.voice.add({ key: 'a', text: LONG }); await it.until(() => it.only('fail', 'end').length); assert.deepEqual(it.only('fail', 'end'), [['end', 'a']]); assert.equal(it.voice.out.waits, 0); it.voice.close();
  const once = make(), { say } = once.mouth; let n = 0; once.mouth.say = (piece) => { setTimeout(() => say(piece), ++n === 2 ? 1600 : 0); }; for (const key of ['a', 'b', 'c']) once.voice.add({ key, text: 'The backup ended without an error.' }); await once.until(() => once.only('fail').length || once.only('end').length === 3); assert.deepEqual(once.only('fail'), []); once.voice.close();
});
test('an answer that is still being written: the time between two sentences is no silence of the voice', async () => {
  const it = make(); for (const key of ['a', 'b', 'c', 'd', 'e']) { it.voice.add({ key, text: 'The backup ended well.' }); await it.until(() => it.only('fail', 'end').some(([, one]) => one === key)); await wait(900); }
  assert.deepEqual(it.only('fail'), []); it.voice.close();
});
test('a server that falls behind again and again: the phone goes on, from the beginning of the piece, and nobody calls the connection slow', async () => {
  const it = make({ work: 2000 }); for (const key of ['a', 'b', 'c', 'd']) it.voice.add({ key, text: 'The backup ended without an error.' }); await it.until(() => it.only('fail').length || it.only('end').length === 4);
  const [[, key, part, why]] = it.only('fail'); assert.deepEqual([part, why], [0, 'late']); assert.ok(['c', 'd'].includes(key), key); it.voice.close();
});
test('a voice that has to be loaded for five seconds first, as from a cold disk: it is waited for, and it is not given up in the moment it is ready', async () => {
  const it = make(), { say } = it.mouth, loaded = new Promise((done) => { it.mouth.wake = async () => { await wait(5000); done(); return true; }; }); it.mouth.say = (piece) => { loaded.then(() => setTimeout(() => say(piece), 900)); };
  it.voice.wake(); it.voice.add({ key: 'a', text: 'All services are running.' }); await it.until(() => it.only('end', 'fail').length); assert.deepEqual(it.only('start', 'end', 'fail'), [['start', 'a'], ['end', 'a']]); it.voice.close();
});
test('never more than about eight seconds are asked for ahead', async () => {
  const it = make({ work: 5 }); for (let i = 0; i < 12; i++) it.voice.add({ key: i, text: LONG }); await wait(900); const said = it.only('piece').reduce((sum, [, , { seconds }]) => sum + seconds, 0); assert.ok(said > 7 && said < 11.5, `${said}`); it.voice.stop(); it.voice.close();
});
test('two voices on one connection share one count of the parts, and each hears only its own', async () => {
  card(); const link = { soundKey: KEY, onSound: null, send: () => true }, sounds = new SoundLine(KEY, 'hub'), seen = [];
  const make = (kind) => serverVoice({ kind, connection: () => link, on: { start: (key) => seen.push([kind, 'start', key]), end: (key) => seen.push([kind, 'end', key]) } }), own = make('own'), paid = make('service');
  const asked = []; link.send = (message) => { asked.push(message); return true; }; own.add({ key: 'a', text: 'Almost full.' }); paid.add({ key: 'b', text: 'Hello.' });
  const [a, b] = asked.filter(({ type }) => type === 'say').map(({ id }) => id), send = (part) => assert.notEqual(link.onSound(sounds.seal(part)), false, 'each part is opened in its turn');
  own.hear({ type: 'saying', id: a, seconds: 0.2 }); send({ id: a, last: false, kind: 'own', data: pack(new Int16Array(4410).fill(500)) }); send({ id: b, last: true, kind: 'service', data: pack(new Int16Array(4800).fill(500)) }); send({ id: 77, last: true, kind: 'own', data: pack(new Int16Array(4410).fill(500)) }); send({ id: a, last: true, kind: 'own', data: pack(new Int16Array(4410).fill(500)) });
  for (let i = 0; i < 300 && seen.length < 4; i++) await wait(10);
  assert.deepEqual(seen.filter(([kind]) => kind === 'own'), [['own', 'start', 'a'], ['own', 'end', 'a']]); assert.deepEqual(seen.filter(([kind]) => kind === 'service'), [['service', 'start', 'b'], ['service', 'end', 'b']]);
  link.soundKey = new Uint8Array(32).fill(9); assert.equal(link.onSound(sounds.seal({ id: 78, last: true, kind: 'own', data: new Uint8Array(0) })), false, 'the old key opens nothing after a reconnect'); own.close(); paid.close();
});
test('the connection breaks while a piece is only half here: what came is heard, and the phone goes on from there', async () => {
  card(); const link = { soundKey: KEY, onSound: null, send(message) { asked.push(message); return true; } }, asked = [], sounds = new SoundLine(KEY, 'hub'), seen = [];
  const it = serverVoice({ connection: () => link, on: { start: (key) => seen.push(['start', key]), end: (key) => seen.push(['end', key]), fail: (at, why) => seen.push(['fail', at.key, at.from, why, performance.now(), at.start]) } });
  it.add({ key: 'a', text: 'Two services failed last night.' }); it.add({ key: 'b', text: 'Nothing else.' }); const [{ id }] = asked, from = performance.now();
  it.hear({ type: 'saying', id, seconds: 2 }); for (let i = 0; i < 10; i++) link.onSound(sounds.seal({ id, last: false, kind: 'own', data: pack(new Int16Array(4410).fill(500)) })); it.lost();
  for (let i = 0; i < 300 && !seen.some(([what]) => what === 'fail'); i++) await wait(10);
  const [, key, part, why, at, start] = seen.find(([what]) => what === 'fail'); assert.deepEqual([key, start], ['a', 0], 'and where this piece began'); assert.ok(Math.abs(part - 0.5) < 0.02, `${part}`); assert.equal(why, 'lost'); assert.ok(at - from > 950, 'not before the sound that is here has been heard'); assert.ok(!seen.some(([what]) => what === 'end')); it.close();
});
test('a sound that came with the app keeps its place among the others', async () => {
  const it = make(), clip = new Float32Array(8820).fill(0.1); it.voice.add({ key: 'a', text: 'Almost full.' }); it.voice.add({ key: 'gone', text: 'All right.', sound: clip }); it.voice.add({ key: 'b', text: 'Nothing else.' });
  await it.until(() => it.only('end').length === 3); assert.deepEqual(it.only('start', 'end').map(([what, key]) => `${what} ${key}`), ['start a', 'end a', 'start gone', 'end gone', 'start b', 'end b']);
  assert.deepEqual(it.asked.filter(({ type }) => type === 'say').map(({ text }) => text), ['Almost full.', 'Nothing else.']); it.voice.close();
});
test('a sentence that was made ahead and is not wanted any more is never heard', async () => {
  const it = make({ work: 5 }); for (const key of ['a', 'b', 'c']) it.voice.add({ key, text: `This is the sentence with the letter ${key}.` }); await it.until(() => it.only('piece').length === 3);
  it.voice.keep(['a', 'c']); await it.until(() => it.only('end').length === 2); await wait(300); assert.deepEqual(it.only('start', 'end').map(([what, key]) => `${what} ${key}`), ['start a', 'end a', 'start c', 'end c']); it.voice.close();
});
