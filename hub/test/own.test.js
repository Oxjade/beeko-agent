// The voice of the server from the first use to its removal: file, process and speaker together. The process is a stand-in, the files are real.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pair } from '../../shared/connection.js';
import { startHub } from '../src/start.js';
import { Store } from '../src/store.js';
import { ownVoice } from '../src/voice/own.js';
import { bytesFor, VOICE } from '../src/voice/pack.js';
import { Speaker } from '../src/voice/speaker.js';
import { fakePlatform, hears, phone, samples, testNet } from './helpers.js';

const STAND = fileURLToPath(new URL('./mouth-child-stand.js', import.meta.url));
const until = async (check) => { for (let i = 0; i < 200; i++) { if (check()) return; await new Promise((done) => setTimeout(done, 25)); } throw new Error('It never happened.'); };
function world({ there = true, pace, took = [], pause = 30 } = {}) { // took: seconds of work for the first pieces, in place of what the process measured.
  const home = mkdtempSync(join(tmpdir(), 'beeko-own-')), folder = join(home, 'voice'), phone = { deviceId: 'a' }, other = { deviceId: 'b' }, sent = [], states = [], kids = [];
  if (there) { mkdirSync(folder); writeFileSync(join(folder, 'ready.json'), JSON.stringify({ voice: VOICE })); }
  const store = { voice: () => ({ by: 'own', voice: 'beeko', service: null }), voicePace: () => pace, keepVoicePace: (now) => { pace = now; } };
  const parts = { store, clock: { now: Date.now }, send: (to, message) => sent.push({ to: to.deviceId, ...message }), sendSound: (to, { id, last }) => { sent.push({ to: to.deviceId, type: 'sound', id, last }); return 0; }, sendAll: ({ voice }) => states.push(voice.file.state) };
  parts.voice = new Speaker(parts);
  const own = ownVoice(parts, folder, { pause, start: (file, args, options) => { const kid = fork(STAND, args, options), emit = kid.emit.bind(kid); kid.emit = (type, message, ...more) => emit(type, message?.is === 'sound' && took.length ? { ...message, took: took.shift() } : message, ...more); kids.push(kid); return kid; } });
  return { home, folder, phone, other, sent, states, kids, parts, own, pace: () => pace, async end() { await own.close(); rmSync(home, { recursive: true, force: true }); } };
}

test('nothing starts by itself; the first use tries the voice, then it speaks', async () => {
  const w = world(); assert.equal(w.kids.length, 0);
  w.own.file.wake(); await w.own.file.work;
  assert.ok(w.pace() > 0); assert.deepEqual(w.states, ['trying', 'ready']);
  w.parts.voice.say(w.phone, { id: 7, text: 'Nginx is running again.' }); await until(() => w.sent.some(({ id, last }) => id === 7 && last));
  await w.end();
});

test('a server that is only busy at the first try is measured again, one that is far too slow is not, and Beeko can end between two tries', async () => {
  const busy = world({ took: [3, 3, 3] }), slow = world({ took: Array(9).fill(3) }), far = world({ took: Array(9).fill(9) }), left = Array(9).fill(3), ends = world({ took: left, pause: 60_000 });
  for (const w of [busy, slow, far]) { w.own.file.do('check'); await w.own.file.work; }
  assert.ok(busy.pace() < 1, String(busy.pace())); assert.equal(busy.own.file.view().weak, undefined); assert.deepEqual(busy.states, ['trying', 'ready'], 'nobody sees the first result');
  assert.ok(slow.pace() > 1.4); assert.match(slow.own.file.view().weak, /leave gaps/); assert.equal(slow.kids.length, 1);
  assert.ok(far.pace() > 2.8); assert.match(far.own.file.view().weak, /leave gaps/);
  ends.own.file.do('check'); await until(() => left.length === 6); await new Promise((done) => setTimeout(done, 20)); const from = Date.now(); await ends.own.close(); assert.ok(Date.now() - from < 5000); assert.deepEqual([ends.kids.length, left.length], [1, 6], 'it does not start again'); assert.equal(ends.pace(), undefined, 'half a measurement is not kept');
  for (const w of [busy, slow, far, ends]) await w.end();
});

test('a voice that was tried before can speak at once after a new start, and without its files nobody asks for it', async () => {
  const known = world({ pace: 0.6 }), none = world({ there: false });
  known.parts.voice.say(known.phone, { id: 1, text: 'Yes.' }); await until(() => known.sent.some(({ last }) => last)); assert.deepEqual(known.states, []);
  none.parts.voice.say(none.phone, { id: 1, text: 'Yes.' }); assert.deepEqual(none.sent, [{ to: 'a', type: 'unsaid', ids: [1], why: 'failed' }]); assert.equal(none.kids.length, 0);
  await known.end(); await none.end();
});

test('removed in the middle of a sentence: the phone is told at once, the process ends, the files go, and nobody finds it busy', async () => {
  const w = world({ pace: 0.6 });
  w.parts.voice.say(w.phone, { id: 1, text: 'work 5000 sound 2' }); w.parts.voice.say(w.phone, { id: 2, text: 'This one waits.' }); await until(() => w.kids[0]?.connected);
  w.own.file.do('remove');
  assert.deepEqual(w.sent, [{ to: 'a', type: 'unsaid', ids: [1, 2], why: 'failed' }]);
  await w.own.file.work;
  assert.equal(w.kids[0].killed, true); assert.equal(existsSync(w.folder), false); assert.deepEqual(readdirSync(w.home), []); assert.equal(w.pace(), undefined);
  await new Promise((done) => setTimeout(done, 20)); w.sent.length = 0; w.parts.voice.say(w.phone, { id: 3, text: 'And now?' });
  assert.deepEqual(w.sent, [{ to: 'a', type: 'unsaid', ids: [3], why: 'failed' }]);
  await w.end();
});

test('a file that is damaged later: after the first failure the page says so, the phone is not kept waiting, and the voice is not started again and again', async () => {
  const w = world({ pace: 0.6 }), log = console.error; console.error = () => {}; writeFileSync(join(w.folder, 'ready.json'), JSON.stringify({ voice: VOICE, files: { 'pack/voice.bin': 9 } }));
  w.parts.voice.say(w.phone, { id: 1, text: 'die' }); await until(() => w.states.length); console.error = log;
  assert.deepEqual(w.sent, [{ to: 'a', type: 'unsaid', ids: [1], why: w.sent[0].why }]); assert.equal(w.own.file.view().again, true); assert.equal(w.own.file.ready, false);
  w.parts.voice.say(w.phone, { id: 2, text: 'And now?' }); assert.equal(w.sent.at(-1).why, 'failed'); assert.equal(w.kids.length, 1);
  await w.end();
});

/** Stands in for the process that loads: everything arrives at once. */
function loader(folder) {
  const kid = Object.assign(new EventEmitter(), { kill() {} });
  setTimeout(() => {
    for (const share of [0.4, 1]) kid.emit('message', { is: 'part', bytes: Math.round(bytesFor() * share) });
    mkdirSync(folder); writeFileSync(join(folder, 'ready.json'), JSON.stringify({ voice: VOICE })); kid.emit('message', { is: 'ready' }); kid.emit('exit');
  }, 20);
  return kid;
}
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };

test('through a running Beeko and a phone: loaded, tried, spoken, there after a new start, and removed', async () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-own-')), store = new Store(join(home, '.beeko')), folder = store.path('voice'), pace = store.path('voice-pace.json'), kids = [];
  const begin = () => startHub({ port: 0, address: '127.0.0.1', store, home, name: 'atlas', net: testNet, platform: fakePlatform(), voiceStart(file, args, options) { const kid = file.endsWith('pack.js') ? loader(...args) : fork(STAND, args, options); if (kid.pid) kids.push(kid.pid); return kid; } });
  let beeko = await begin(), one = phone(await pair(beeko.newCode().link, 'Phone')); const { saved } = one, states = (from) => one.seen.filter(({ type }) => type === 'voice').slice(from).map(({ voice }) => voice.file.state);
  assert.deepEqual((await one.until('ready')).settings.voice, { by: 'phone', voice: 'beeko', file: { state: 'none', size: bytesFor() }, service: null });
  one.send({ type: 'setVoice', by: 'own', voice: 'beeko' }); await one.until('settings'); one.send({ type: 'wakeVoice' }); assert.deepEqual(await one.until('awake'), { type: 'awake', ready: false, why: 'failed' });
  one.send({ type: 'say', id: 1, text: 'Not yet.' }); assert.equal((await one.until('unsaid')).why, 'failed'); assert.deepEqual([existsSync(folder), kids], [false, []], 'nothing was loaded or started so far');

  one.send({ type: 'voiceFile', do: 'load' }); const { voice } = await one.until('voice', ({ voice: { file } }) => file.state === 'ready');
  assert.deepEqual(voice, { by: 'own', voice: 'beeko', file: { state: 'ready', size: bytesFor() }, service: null }); assert.deepEqual([...new Set(states(0))], ['loading', 'checking', 'trying', 'ready']);
  one.send({ type: 'wakeVoice' }); assert.deepEqual(await one.until('awake'), { type: 'awake', ready: true });
  let ear = hears(one); one.send({ type: 'say', id: 2, text: 'work 20 sound 2' }); assert.equal(samples(await ear.whole(2)), 2000); assert.equal((await one.until('saying')).id, 2);
  assert.ok(store.voicePace() > 0); assert.equal(kids.length, 1);

  one.send({ type: 'say', id: 3, text: 'work 60000 sound 1' }); await new Promise((done) => setTimeout(done, 100)); // Beeko stops in the middle of a sentence.
  const from = performance.now(); one.close(); await beeko.stop(); assert.ok(performance.now() - from < 2000); assert.equal(gone(kids[0]), true);

  beeko = await begin(); one = phone({ ...saved, origin: `http://127.0.0.1:${beeko.port}` }); assert.equal((await one.until('ready')).settings.voice.file.state, 'ready'); assert.equal(kids.length, 1, 'it is there, and waits until somebody asks');
  ear = hears(one); one.send({ type: 'wakeVoice' }); assert.equal((await one.until('awake')).ready, true); one.send({ type: 'say', id: 4, text: 'Here again.' }); await ear.whole(4); assert.equal(kids.length, 2);
  one.send({ type: 'say', id: 5, text: 'work 60000 sound 1' }); one.send({ type: 'voiceFile', do: 'remove' }); assert.deepEqual((await one.until('unsaid')).ids, [5]);
  await until(() => ![folder, `${folder}.old`, pace].some(existsSync)); assert.equal(gone(kids[1]), true); assert.equal(states(0).at(-1), 'none');
  one.send({ type: 'wakeVoice' }); assert.equal((await one.until('awake')).ready, false); assert.equal(kids.length, 2);
  one.close(); await beeko.stop(); rmSync(home, { recursive: true, force: true });
});
test('Beeko stopped while the voice was on its way: the next start says so, and nothing half done stays', async () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-own-')), store = new Store(join(home, '.beeko')); mkdirSync(store.path('voice.new'));
  const beeko = await startHub({ port: 0, address: '127.0.0.1', store, home, name: 'atlas', net: testNet, platform: fakePlatform() });
  assert.deepEqual(beeko.hub.settings().voice.file, { state: 'none', size: bytesFor(), error: 'Your server was restarted while the file was on its way.' }); assert.equal(existsSync(store.path('voice.new')), false);
  await beeko.stop(); rmSync(home, { recursive: true, force: true });
});
