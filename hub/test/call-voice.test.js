// The voice and the ear for calls on this server: loading, trying, memory, speed, removing. The programs are pretend, the files and the folders are real.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Keeper } from '../src/browser/ability.js';
import { CallVoice, NEED, QUICK } from '../src/people/call-voice.js';
import { EAR, EAR_BYTES, isThere, load } from '../src/people/ear-pack.js';
import { Ear, Voice } from '../src/people/talker.js';
import { hiss } from './people-world.js';

const MB = 1024 * 1024, homes = [];
after(() => { for (const home of homes) rmSync(home, { recursive: true, force: true }); });
const home = () => { const one = mkdtempSync(join(tmpdir(), 'beeko-call-voice-')); homes.push(one); return one; };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** A program that runs only here. on(message, tell) is what it does. */
function kid(on, { dies = false } = {}) {
  const child = Object.assign(new EventEmitter(), { connected: true, pid: 1, stderr: new EventEmitter() }), tell = (message) => child.connected && child.emit('message', message);
  child.kill = () => { if (!child.connected) return; child.connected = false; setImmediate(() => child.emit('exit', 0)); };
  child.send = (message, done) => { setImmediate(() => on(message, tell)); done?.(); };
  setTimeout(() => (dies ? (child.stderr.emit('data', 'Error: Illegal instruction\n'), child.kill()) : tell({ is: 'ready' })), 5);
  return child;
}
/** most: so many sentences, then it says nothing more. */
const mouth = ({ takes = 5, mute = false, most = Infinity } = {}) => (message, tell) => { if (message.do === 'say' && most-- > 0) setTimeout(() => tell({ is: 'sound', id: message.id, pcm: mute ? new Int16Array(0) : hiss(message.text), took: takes, long: 1 }), takes); };
function hears(text) { let loud = 0, quiet = 0; return ({ do: what, id, pcm }, tell) => { if (what === 'open') { loud = quiet = 0; } if (what !== 'sound') return; if (pcm.some((v) => Math.abs(v) > 300)) { loud++; quiet = 0; } else quiet++; if (loud > 5 && quiet === 30) tell(text ? { is: 'heard', id, text, waited: 0.6 } : { is: 'nothing', id }); }; }
const GOOD = 'The table is for four people on Friday evening.';

function world({ voice = 'ready', there = false, free = 4000, left = false, says = {}, heard = GOOD, dies = {}, loads, cores = 2, owner } = {}) {
  const place = home(), ear = join(place, 'call-ear'), told = [], kids = [], state = {};
  const put = () => { mkdirSync(ear, { recursive: true }); writeFileSync(join(ear, 'tokens.txt'), 'x'); writeFileSync(join(ear, 'ready.json'), JSON.stringify({ ear: EAR, files: { 'tokens.txt': 1 } })); };
  if (there) put(); if (left) mkdirSync(`${ear}.new-1`);
  const file = { state: voice, size: 140_000_000, ...(voice === 'weak' && { state: 'none', weak: 'Your server is too slow for my voice.' }) };
  const voiceFile = { asked: [], work: Promise.resolve(), get ready() { return file.state === 'ready'; }, view: () => ({ ...file }), onready() {}, tell() {}, do(what) {
    this.asked.push(what); if (what === 'stop') { this.stop?.(); return; }
    file.state = 'loading'; this.work = new Promise((done) => { this.stop = () => { file.state = 'none'; done(); }; setTimeout(() => { file.got = 70_000_000; this.tell(); }, 5); if (voice !== 'stuck') setTimeout(() => { if (file.state !== 'loading') return; if (voice === 'weak') { file.state = 'none'; } else { file.state = 'ready'; delete file.got; this.onready(true); } done(); }, 30); });
  } };
  const parts = { voiceFile, voice: { mouth: null }, log: { state: (name, other) => state[name] ?? other, setState: (name, value) => { state[name] = value; } }, people: { call: null, line: () => (owner ? { owner } : null), sendView() { told.push(parts.people.callVoice.view()); } } };
  const w = { place, ear, told, kids, state, file, voiceFile, parts, people: parts.people, put, free, signals: [] };
  w.it = new CallVoice(parts, { voice: join(place, 'voice'), ear, sentences: join(place, 'call-sentences') }, {
    free: () => w.free * MB, cores,
    load: loads ?? (async (folder, onpart, signal) => { w.signals.push(signal); onpart(EAR_BYTES / 2); await wait(20); if (signal.aborted) throw new Error('Stopped.'); assert.equal(folder, ear); put(); }),
    start(program, [options]) { const which = /ear-child/.test(program) ? 'ear' : 'mouth', child = kid(which === 'ear' ? hears(heard) : mouth(typeof says === 'function' ? says(JSON.parse(options)) : says), { dies: dies[which] }); kids.push({ which, child, options: JSON.parse(options) }); return child; },
  });
  return w;
}
const states = (w) => w.told.map(({ state }) => state).filter((state, i, all) => state !== all[i - 1]);
const quiet = async (run) => { const { error } = console, lines = []; console.error = (...words) => lines.push(words.join(' ')); try { await run(); } finally { console.error = error; } return lines.join('\n'); };

test('nothing is loaded or started by itself, and without it nobody can be called', () => {
  const w = world(); assert.equal(w.people.talker, null); assert.equal(w.kids.length, 0); assert.deepEqual(w.it.view(), { state: 'none', size: EAR_BYTES });
  assert.equal(world({ voice: 'none' }).it.view().size, EAR_BYTES + 140_000_000, 'the voice counts when it is missing');
  assert.equal(typeof world({ there: true }).people.talker, 'function'); assert.deepEqual(world({ there: true }).it.view(), { state: 'ready', size: 0 });
  assert.equal(world({ there: true, voice: 'none' }).people.talker, null, 'an ear alone does not speak');
});
test('it loads, says a sentence to itself, and then calls are possible', async () => {
  const w = world(); w.it.do('load'); w.it.do('load'); await w.it.work;
  assert.deepEqual(states(w), ['loading', 'trying', 'ready']); assert.equal(typeof w.people.talker, 'function'); assert.equal(w.people.quick, true); assert.ok(w.state['call-voice'].first >= 5);
  assert.deepEqual(w.kids.map(({ which }) => which), ['ear', 'mouth']); assert.ok(w.kids.every(({ child }) => !child.connected), 'both are gone after it');
  const [ear, voice] = w.kids.map(({ options }) => options); assert.equal(ear.folder, w.ear); assert.equal(voice.voice, 'voice.bin'); assert.ok(voice.speed > 0.5 && voice.gain > 1 && voice.speaker >= 0, 'the same voice as in the app');
});
test('with two cores the voice is used only where that was tried and was quicker', async () => {
  for (const [name, one, two, threads] of [['quicker', 200, 60, 2], ['slower', 60, 200, 1], ['hardly quicker', 100, 95, 1]]) {
    const w = world({ cores: 4, says: (options) => ({ takes: options.threads === 2 ? two : one }) }); w.it.do('load'); await w.it.work;
    assert.equal(w.state['call-voice'].threads, threads, name); const hands = w.people.talker({}); assert.equal(w.kids.at(-1).options.threads, threads, name); hands.end(); assert.ok(w.kids.every(({ child }) => !child.connected), name);
  }
});
test('what is said in every call is made before the first one, and a voice that is slow with it is no reason to delete anything', async () => {
  const w = world({ owner: 'Alex Moreno' }), folder = join(w.place, 'call-sentences'); w.it.do('load'); await w.it.work; assert.ok(readdirSync(folder).length >= 10);
  const hands = w.people.talker({}), before = hands.voice.times.length; await hands.voice.ready; const pcm = await hands.voice.say('One moment, please.', { keep: true }); assert.ok(pcm.length > 0); assert.equal(hands.voice.times.length, before, 'nothing was made again'); hands.end();
  const dying = world({ owner: 'Alex Moreno', says: { takes: 1, most: 4 } }); dying.it.do('load'); await wait(400); for (const { child } of dying.kids) child.kill(); await quiet(() => dying.it.work); assert.equal(dying.it.view().state, 'ready'); assert.equal(dying.it.view().error, undefined);
});
test('without the voice of the app that one is loaded first, and both count as one download', async () => {
  const w = world({ voice: 'none' }), whole = EAR_BYTES + 140_000_000; w.it.do('load'); await w.it.work;
  assert.deepEqual(w.voiceFile.asked, ['load']); assert.deepEqual(states(w), ['loading', 'trying', 'ready']);
  const seen = w.told.filter(({ state }) => state === 'loading'); assert.ok(seen.every(({ size }) => size === whole)); assert.ok(seen.some(({ got }) => got === 70_000_000)); assert.ok(seen.every(({ got }, i) => !i || got >= seen[i - 1].got), 'it never goes back');
});
test('stopping stops both, and says nothing bad afterwards', async () => {
  for (const voice of ['ready', 'stuck']) {
    const w = world({ voice, loads: (folder, onpart, signal) => new Promise((done, failed) => { signal.addEventListener('abort', () => failed(new Error('Stopped.'))); }) });
    w.it.do('load'); await wait(15); w.it.do('stop'); await w.it.work;
    const view = w.it.view(); assert.equal(view.state, 'none'); assert.equal(view.error, undefined); assert.equal(w.people.talker, null); if (voice === 'stuck') assert.deepEqual(w.voiceFile.asked, ['load', 'stop']);
  }
});
test('what goes wrong is said in words that help', async () => {
  const away = world({ loads: async () => { throw Object.assign(new Error('getaddrinfo'), { kind: 'away' }); } }); await quiet(async () => { away.it.do('load'); await away.it.work; }); assert.match(away.it.view().error, /could not reach GitHub/);
  const weak = world({ voice: 'weak' }); weak.it.do('load'); await weak.it.work; assert.match(weak.it.view().weak, /too slow/); assert.equal(weak.people.talker, null);
  assert.match(world({ left: true }).it.view().error, /restarted/); const cut = world({ left: true }); assert.deepEqual(readdirSync(cut.place), [], 'and half of a file is not kept');
});
test('a server on which it does not work does not call anybody, and its log says why', async () => {
  for (const [why, how] of [['deaf', { heard: 'Hello.' }], ['nothing', { heard: '' }], ['mute', { says: { mute: true } }], ['ends', { dies: { ear: true } }]]) {
    const w = world(how), log = await quiet(async () => { w.it.do('load'); await w.it.work; await wait(5); });
    assert.match(w.it.view().error, /does not work on your server/, why); assert.equal(w.people.talker, null); assert.equal(existsSync(w.ear), false); assert.match(log, /did not work/); assert.ok(w.kids.every(({ child }) => !child.connected), why);
  }
});
test('the memory is asked before the card, what nobody uses gives it back, and it is asked again before it rings', async () => {
  const w = world({ there: true, free: 5000 }); assert.equal(await w.it.noRoom(), null);
  w.free = 300; assert.equal(await w.it.noRoom(), `A call needs ${NEED} MB of free memory on your server, and it has 300 MB now.`);
  let closed = 0; w.parts.voice.mouth = { pid: 5, busy: false, async close() { closed++; w.free += 500; } }; assert.equal(await w.it.noRoom(), null); assert.equal(closed, 1);
  w.free = 300; w.parts.voice.mouth.busy = true; assert.match(await w.it.noRoom(), /300 MB now/); assert.equal(closed, 1, 'it does not stop in the middle of a word');
  let ended = 0, mine = {}; w.parts.browser = { hands: {}, busyFor: (run) => (run === mine ? null : 'Another job is using the browser right now.'), async stop() { ended++; this.hands = null; w.free += 600; } };
  assert.match(await w.it.noRoom({}), /^The browser is at work, and a call beside it needs 1 GB/); w.free = 900; assert.match(await w.it.noRoom({}), /It has 900 MB now/); assert.equal(ended, 0); w.free = 300; assert.equal(await w.it.noRoom(mine), null); assert.equal(ended, 1);
  w.free = 100; assert.throws(() => w.people.talker({}), /has 100 MB now\. Nobody was called\./); assert.equal(w.kids.length, 0);
});
test('a server without the room now is told the truth later, not refused the file', async () => {
  const w = world({ free: 300 }); w.it.do('load'); await w.it.work; assert.equal(w.it.view().state, 'ready'); assert.equal(w.kids.length, 0); assert.equal(w.it.usual, undefined);
});
test('it says that it answers slowly when it does, from what the calls have shown', async () => {
  const w = world({ there: true }); w.it.measured([]); assert.equal(w.people.quick, true);
  w.it.measured([{ wait: 600, sound: 2000 }, { wait: 600, sound: 1800 }]); assert.equal(w.people.quick, false); assert.ok(w.told.length, 'the page hears of it');
  w.it.measured(Array.from({ length: 5 }, () => ({ wait: 600, sound: 300 }))); assert.equal(w.people.quick, true); assert.equal(w.it.usual, 900);
  w.it.measured(Array.from({ length: 30 }, () => ({ wait: 600, sound: QUICK }))); assert.equal(w.people.quick, false); assert.equal(w.state['call-voice'].took.length, 20, 'only the last ones count');
  const slow = world({ says: { takes: 900 } }); slow.it.do('load'); await slow.it.work; assert.equal(slow.people.quick, false, 'the trial has shown it');
});
test('removing: not during a call, and then nothing of it is left', async () => {
  const w = world({ there: true }), hands = w.people.talker({}); await hands.voice.ready; await hands.voice.say('Hello. I am a computer program.', { keep: true }); assert.equal(readdirSync(join(w.place, 'call-sentences')).length, 1); hands.end();
  w.people.call = {}; assert.match(w.it.do('remove'), /I am on the phone/); assert.equal(w.it.view().state, 'ready');
  w.people.call = null; assert.equal(w.it.do('remove'), undefined); await w.it.work; assert.deepEqual(readdirSync(w.place), []); assert.equal(w.people.talker, null); assert.deepEqual(w.it.view(), { state: 'none', size: EAR_BYTES }); assert.deepEqual(w.voiceFile.asked, [], 'the voice of the app stays');
});
test('when Beeko ends, both programs of a call end', async () => { const w = world({ there: true }); w.people.talker({}); assert.equal(w.kids.length, 2); w.it.close(); assert.ok(w.kids.every(({ child }) => !child.connected)); });

test('a browser is not opened beside a call when less than 1 GB is free', () => {
  const make = (free, more = {}) => Object.assign(new Keeper({ people: { call: {} }, ...more }, { memory: () => free }), {});
  assert.match(make(900 * MB).busyFor({}), /^I am on the phone\. I go on with the browser after that,/); assert.equal(make(1100 * MB).busyFor({}), null); assert.equal(make(900 * MB, { people: { call: null } }).busyFor({}), null);
});

// ---- The programs of a call ----
test('the ear: each turn has its number, and what comes late from the one before counts for nothing', async () => {
  let tell; const got = [], ear = new Ear({ file: 'ear', options: {}, start: () => kid((message, say) => { tell = say; }) }); await ear.ready;
  const line = ear.listen({ began: () => got.push('began'), words: (text, still) => got.push([text, still]), heard: (text) => got.push(text), nothing: () => got.push('nothing') }); await wait(5);
  tell({ is: 'began', id: 1 }); tell({ is: 'words', id: 1, text: 'Good', still: false }); tell({ is: 'heard', id: 1, text: 'Good evening.' }); tell({ is: 'words', id: 1, text: 'late', still: true }); tell({ is: 'nothing', id: 2 });
  assert.deepEqual(got, ['began', ['Good', false], 'Good evening.', 'nothing']); line.close(); tell({ is: 'heard', id: 3, text: 'after the end' }); assert.equal(got.length, 4); ear.end();
});
test('the ear and the voice stop: whoever waits hears of it at once', async () => {
  let broken = 0; const log = await quiet(async () => {
    const child = kid(() => {}), ear = new Ear({ file: 'ear', options: {}, start: () => child }); await ear.ready; ear.listen({ broken: () => broken++ }); child.stderr.emit('data', 'RangeError: out of memory\n'); child.kill(); await wait(5);
    const other = kid(() => {}), voice = new Voice({ file: 'mouth', options: {}, start: () => other }); await voice.ready; const said = voice.say('Hello.'); other.kill(); assert.equal((await said).length, 0); assert.equal(voice.dead, true); assert.equal((await voice.say('Again.')).length, 0);
  }); assert.equal(broken, 1); assert.match(log, /The ear of a call stopped: RangeError: out of memory/);
});
test('the voice: made once, kept only where it is meant to stay, and what is not wanted any more is dropped', async () => {
  const sent = [], folder = join(home(), 'kept'), make = () => new Voice({ file: 'mouth', folder, options: { voice: 1 }, start: () => kid((message, tell) => { sent.push(message); if (message.do === 'say' && !/never/.test(message.text)) tell({ is: 'sound', id: message.id, pcm: Int16Array.of(1000, -1000, 5) }); }) });
  const voice = make(); await voice.ready; await voice.say('One moment, please.', { keep: true }); await voice.say('One moment, please.', { keep: true }); await voice.say('The name is Moreno.');
  assert.equal(sent.filter(({ do: what }) => what === 'say').length, 2); assert.equal(readdirSync(folder).length, 1, 'what belongs to one call is not kept');
  const half = voice.say('This is never made.'); voice.forget('This is never made.'); assert.equal((await half).length, 0); await wait(5); assert.equal(sent.at(-1).do, 'drop'); voice.end();
  const next = make(); await next.ready; assert.equal((await next.say('One moment, please.', { keep: true })).length, 3); assert.equal(sent.at(-1).do, 'drop', 'it was there from the last call'); next.end();
});

// ---- The file with the ear ----
test('the ear is loaded whole or not at all', async (t) => {
  const files = new Map(), server = createServer((request, answer) => { const file = files.get(request.url); if (!file) return void answer.writeHead(404).end(); answer.writeHead(200, { 'content-length': file.length + (file.short ?? 0) }); answer.write(file); if (file.short) setTimeout(() => answer.destroy(), 10); else answer.end(); }).listen(0, '127.0.0.1'); await new Promise((done) => server.once('listening', done));
  t.after(() => { server.closeAllConnections(); server.close(); }); const base = `http://127.0.0.1:${server.address().port}`, sum = (data) => createHash('sha256').update(data).digest('hex');
  // Two tars with bzip2, made once: tokens.txt, LICENSE, a sound for tests and a file of another folder. And one with a file that wants to lie two folders higher.
  const tar = Buffer.from('QlpoOTFBWSZTWRjK56AAAMz/gMmAAgBAAf+ACiceAPpJn8AIGDAAubYagjRkAAAAA00DVM1PUABoAAAAAqilPRGDRqbICME9Q2pp6YX91mcUx1+KBHhPtEIhXXsnuWlQtpmazQZBlkgoCYX3XZvSY2GMRjJEO3OetIADyADSi26sEsS4IEoAwFzkM2QFFhnjlDk17enRJhmUBCDgckYGrbvhwtaQxRn0kByhnh/gOxuQRKL4YGVRhYqVEHkXckU4UJAYyueg', 'base64'), high = Buffer.from('QlpoOTFBWSZTWcdoIoMAAI//gMmAAAJAAe8AAACQAHoJnkAIGCAAchKkANAAHlNPKBVFNTTRo9R6hkDIP2jEuZyD5fEQhVos3lLcWLBCEiYssrrwonowIwSQyzoMpVXX9pTZmpsnahshRFdZNXZ1aDOSJkKkHI5xNCEA/F3JFOFCQx2gigw=', 'base64'), pauses = Buffer.from('pauses');
  const list = (pack) => [{ url: `${base}/ear.tar.bz2`, bytes: pack.length, sum: sum(pack), cut: 'ear/' }, { url: `${base}/pauses.onnx`, bytes: pauses.length, sum: sum(pauses), name: 'silero_vad.onnx' }];
  const run = async (set, pack = tar) => { const place = home(), folder = join(place, 'call-ear'), seen = []; files.clear(); set?.(); const error = await load(folder, (bytes) => seen.push(bytes), list(pack)).then(() => null, (problem) => problem); return { place, folder, error, seen }; }, all = () => { files.set('/ear.tar.bz2', tar); files.set('/pauses.onnx', pauses); };
  const good = await run(all);
  assert.equal(good.error, null); assert.deepEqual(readdirSync(good.place), ['call-ear']); assert.deepEqual(readdirSync(good.folder).sort(), ['LICENSE', 'LICENSE-SILERO.txt', 'ready.json', 'silero_vad.onnx', 'tokens.txt']); assert.equal(isThere(good.folder), true);
  assert.equal(good.seen.at(-1), tar.length + pauses.length); assert.match(readFileSync(join(good.folder, 'LICENSE-SILERO.txt'), 'utf8'), /MIT/); writeFileSync(join(good.folder, 'tokens.txt'), 'ab'); assert.equal(isThere(good.folder), false, 'a file that is shorter now');
  const out = await run(() => { all(); files.set('/ear.tar.bz2', high); }, high); assert.equal(out.error?.kind, 'wrong'); assert.equal(existsSync(join(out.place, 'out.txt')), false); assert.equal(existsSync(join(out.place, '..', 'out.txt')), false); assert.equal(existsSync(out.folder), false);
  for (const [name, set, kind] of [['changed on the way', () => { all(); files.set('/pauses.onnx', Buffer.from('Pauses')); }, 'wrong'], ['longer', () => { all(); files.set('/pauses.onnx', Buffer.from('pauses!')); }, 'wrong'], ['not there', () => { files.set('/ear.tar.bz2', tar); }, 'away'], ['broken off', () => { all(); files.set('/ear.tar.bz2', Object.assign(Buffer.from(tar.subarray(0, 100)), { short: 50 })); }, undefined]]) {
    const { folder, error } = await run(set); assert.ok(error, name); assert.equal(error.kind, kind, name); assert.equal(isThere(folder), false, name); assert.equal(existsSync(folder), false, name);
  }
});
