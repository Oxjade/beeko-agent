// What the page "Voice" is told while the voice is loaded, checked and tried. The loader and the mouth are stand-ins.
import assert from 'node:assert/strict';
import test from 'node:test';
import { panelOf } from '../../app/src/pages/voice-words.js';
import { VoiceFile } from '../src/voice-file.js';

function make({ why = null, no = null, took = 0.4, load, kept, keeps = false, there = false } = {}) {
  const it = { there, why, no, took, told: [], kept, time: 0, order: [], usable: null };
  const pack = { keeps, size: 100e6, there: () => it.there, whyNot: () => it.why, whyNotLoad: () => it.no, damaged: () => it.bad ?? [], async remove() { it.order.push('files'); if (it.held) throw Object.assign(new Error(it.held), { code: it.held }); it.there = false; it.bad = []; }, async load(onpart, signal) { if (load) return load(onpart, signal, it); for (let n = 1; n <= 10; n++) { it.time += 200; onpart(n * 10e6); } it.there = true; } };
  const file = new VoiceFile({ pack, speak: async () => (typeof it.took === 'number' ? { pace: it.took } : it.took), quit: async () => { it.order.push('process'); }, ready(yes) { it.usable = yes; }, took: kept, now: () => it.time, keep(value) { if (it.full) throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }); it.kept = value; }, tell() { it.told.push(file.view()); } });
  return Object.assign(it, { file, panel: () => panelOf({ by: 'own', voice: 'beeko', file: file.view() }) });
}
const fail = (kind) => (onpart) => { onpart(40e6); throw Object.assign(new Error(kind), { kind }); };
const quiet = async (work) => { const old = console.error, log = []; console.error = (...all) => log.push(all.map((one) => one.message ?? one).join(' ')); try { await work(log); } finally { console.error = old; } };

test('from nothing to speaking, and not told too often', async () => {
  const it = make(); assert.match(it.panel().title, /needs one download/);
  it.file.do('load'); await it.file.work;
  assert.deepEqual([...new Set(it.told.map((one) => one.state))], ['loading', 'checking', 'trying', 'ready']);
  assert.ok(it.told.filter((one) => one.state === 'loading').length <= 5); assert.equal(it.kept, 0.4); assert.equal(it.file.ready, true); assert.equal(it.panel(), null);
  it.file.do('remove'); assert.deepEqual([it.file.view().state, it.usable], ['none', false], 'nobody asks for it from here on'); await it.file.work; assert.deepEqual([it.there, it.order], [false, ['process', 'files']], 'the process is gone before its files are');
});
test('a server that is too slow keeps the phone speaking, also after a new start', async () => {
  const it = make({ took: 1.6 }); it.file.do('load'); await it.file.work;
  assert.equal(it.file.ready, false); assert.match(it.panel().text, /^It needs 1\.6 seconds for every second of speech/);
  const later = make({ kept: 1.6 }); later.there = true; assert.match(later.file.view().weak, /1\.6 seconds/);
});
test('a server that is too small loads nothing, and can be asked again', async () => {
  const it = make({ why: { why: 'cores' } });
  assert.match(it.panel().text, /one processor core/); it.file.do('load'); await it.file.work; assert.equal(it.there, false);
  const full = make({ no: { why: 'disk', mb: 210 } }); full.file.do('load'); await full.file.work; assert.match(full.panel().text, /your server has 210 MB/); assert.equal(full.there, false);
  full.no = null; full.file.do('load'); await full.file.work; assert.equal(full.file.ready, true);
});
// The four cases of the attack on the plan: the voice itself takes up to 416 MB of memory and 174 MB on the disk, and that must not count against it.
test('with 1000 MB free it loads, passes and stays ready, although less than 700 MB is free while it runs', async () => {
  const it = make(); it.file.do('load'); await it.file.work; it.no = { why: 'memory', mb: 584 }; assert.equal(it.file.ready, true); assert.equal(it.file.view().weak, undefined);
  it.file.do('check'); await it.file.work; assert.equal(it.file.ready, true, 'and measuring again does not ask for what is only needed before loading');
});
test('with 600 MB of free disk it loads, and afterwards 426 MB are enough', async () => { const it = make(); it.file.do('load'); await it.file.work; it.no = { why: 'disk', mb: 426 }; it.file.do('check'); await it.file.work; assert.equal(it.file.ready, true); });
test('started while something else used the memory: it is only not now', async () => {
  const it = make({ there: true, kept: 0.4 }); assert.equal(it.file.ready, true); it.file.room(650); assert.match(it.file.view().later, /your server has 650 MB now/); assert.match(it.panel().title, /memory/i); assert.equal(it.file.ready, true); it.file.room(null); assert.equal(it.file.view().later, undefined);
});
test('no room to try it right after loading: it is tried when somebody wants to listen', async () => {
  const it = make({ took: { why: 'memory', mb: 300 } }); it.file.do('load'); await it.file.work; assert.equal(it.kept, undefined); assert.match(it.file.view().later, /300 MB now/);
  it.took = 0.5; it.file.wake(); await it.file.work; assert.equal(it.kept, 0.5); assert.equal(it.file.view().later, undefined); assert.equal(it.file.ready, true);
});
test('too slow is measured again an hour later, not more often', async () => {
  const it = make({ there: true, kept: 1.6 }); assert.equal(it.file.ready, false); it.file.wake(); assert.equal(it.file.work, undefined); it.time += 3_700_000; it.took = 0.5; it.file.wake(); await it.file.work; assert.equal(it.file.ready, true);
});
test('files that another program holds: it says so, and the voice stays', () => quiet(async () => { const it = make({ there: true, kept: 0.4 }); it.held = 'EBUSY'; it.file.do('remove'); await it.file.work; assert.equal(it.file.view().state, 'ready'); assert.match(it.file.view().error, /Another program holds/); }));
test('files that cannot be deleted for another reason: nobody is told of a program that holds them', () => quiet(async (log) => { const it = make({ there: true, kept: 0.4 }); it.held = 'EROFS'; it.file.do('remove'); await it.file.work; assert.equal(it.file.view().error, 'Your server could not delete the file. Its log says why.'); assert.match(log.join(), /EROFS/); }));
test('a full disk: how quick it is cannot be written down, and the voice speaks all the same', () => quiet(async (log) => {
  const it = make({ there: true }); it.full = true; it.file.wake(); await it.file.work;
  assert.deepEqual([it.file.ready, it.file.view().weak, it.panel()], [true, undefined, null]); assert.match(log.join(), /could not be written down.*no space left/);
  it.file.wake(); assert.equal(it.told.at(-1).state, 'ready', 'and it is not measured again before each conversation');
}));
test('the speaking program keeps stopping: the page and the log say so, and after ten minutes it is tried again', () => quiet(async (log) => {
  const it = make({ there: true, kept: 0.4 }); it.file.stopped('signal SIGSEGV', false); assert.equal(it.file.ready, true, 'once can happen'); assert.equal(it.told.length, 0);
  it.file.stopped('signal SIGSEGV', true); assert.deepEqual([it.file.ready, it.usable, it.told.length], [false, false, 1]); assert.equal(it.panel().title, 'This server cannot make the voice'); assert.match(it.panel().text, /stopped several times/); assert.deepEqual(it.panel().act, ['Measure again', 'check']); assert.match(log.join(), /SIGSEGV/);
  it.time += 60_000; it.file.wake(); assert.equal(it.file.ready, false); assert.equal(it.told.length, 1, 'not at once'); it.time += 600_000; it.file.wake(); await it.file.work; assert.deepEqual([it.file.ready, it.usable, it.panel()], [true, true, null]);
}));
test('a damaged file: it is named in the log, and one tap removes it and loads it again', () => quiet(async (log) => {
  const it = make({ there: true, kept: 0.4 }); it.bad = ['pack/vocoder.int8.onnx']; it.file.stopped('exit 1', false);
  assert.equal(it.file.ready, false); assert.match(log.join(), /pack\/vocoder\.int8\.onnx/); assert.deepEqual(it.panel(), { tone: 'bad', title: 'The voice needs a new download', text: 'A file of the voice is missing or damaged on your server. Until it is there again, your phone speaks.', act: ['Download again', 'again'] });
  it.time += 3_700_000; it.file.wake(); assert.equal(it.told.length, 1, 'trying does not help');
  it.file.do('check'); await it.file.work; assert.equal(it.panel().act[1], 'again', 'and measuring does not either');
  it.told = []; it.file.do('again'); await it.file.work; assert.deepEqual([...new Set(it.told.map(({ state }) => state))], ['none', 'loading', 'checking', 'trying', 'ready']); assert.deepEqual(it.order, ['process', 'files']); assert.deepEqual([it.file.ready, it.panel()], [true, null]);
  const next = new VoiceFile({ pack: { keeps: false, size: 1, there: () => true, whyNot: () => null, damaged: () => ['pack/tts.json'] } }); assert.equal(next.view().again, true, 'it is seen at the start as well');
  const held = make({ there: true, kept: 0.4 }); held.bad = ['pack/tts.json']; held.held = 'EBUSY'; held.file.do('again'); await held.file.work; assert.match(held.file.view().error, /Another program holds/); assert.equal(held.file.view().state, 'ready', 'nothing is loaded over files that are still in use');
}));
test('a download that breaks, a wrong file, and a stop', () => quiet(async () => {
  const away = make({ load: fail('away'), keeps: true }); away.file.do('load'); await away.file.work;
  assert.equal(away.panel().title, 'The download stopped'); assert.match(away.panel().text, /could not reach GitHub or npm\. 40 of 100 MB/);
  const again = make({ load: fail('away') }); again.file.do('load'); await again.file.work; assert.deepEqual([again.panel().text, again.panel().act[0]], ['Your server could not reach GitHub or npm.', 'Try again'], 'no promise to go on when it begins again');
  const wrong = make({ load: fail('wrong') }); wrong.file.do('load'); await wrong.file.work;
  assert.match(wrong.panel().text, /not exactly the right file/); assert.equal(wrong.panel().act[0], 'Try again');
  const stopped = make({ load: (onpart, signal) => new Promise((done, not) => { onpart(30e6); signal.addEventListener('abort', () => not(new Error('stopped'))); }) });
  stopped.file.do('load'); stopped.file.do('load'); stopped.file.do('stop'); await stopped.file.work;
  assert.deepEqual(stopped.file.view(), { state: 'none', size: 100e6 }); assert.match(stopped.panel().title, /needs one download/);
}));
