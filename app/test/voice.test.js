// The first minute of the voice and the page "Voice" without a browser: what is shown when, every sentence that can be read or heard, the clips, the pretend download and the small sounds.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { pass } from './still.js';
import { checkToPhone } from './shapes.js';
import { checkFromPhone } from '../../shared/from-phone.js';
import { fitsPhone } from '../../shared/from-hub.js';
import { BEEKO, clipOf, clips, LINES, SAMPLE, spoken } from '../../shared/lines.js';
import { problemsOf } from '../../hub/src/health.js';
import { forEar } from '../../shared/say.js';
import { lost, offered, SERVICES, VOICES, whyNot } from '../../shared/voices.js';

const { Pretend } = await import('../src/demo.js');
const { createHub } = await import('../src/hub.js');
const { chime, chimes } = await import('../src/chimes.js');
const words = await import('../src/pages/voice-words.js');
const { canRead, chosen } = await import('../src/who-speaks.js');
const SIZE = 140_747_272;
const file = (more) => ({ by: 'own', voice: 'calm', service: null, file: { state: 'none', size: SIZE, ...more } });
const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the panel says one thing for every state, and nothing when all is well', () => {
  const all = { none: file(), half: file({ got: 57e6 }), loading: file({ state: 'loading', got: 57e6 }), stopped: file({ got: 57e6, error: lost.away() }), wrong: file({ error: lost.wrong() }), checking: file({ state: 'checking' }), trying: file({ state: 'trying' }), weak: file({ weak: whyNot.cores() }), later: file({ state: 'ready', later: whyNot.memory({ mb: 210 }) }), held: file({ state: 'ready', error: lost.held() }) };
  const told = Object.fromEntries(Object.entries(all).map(([name, voice]) => [name, words.panelOf(voice)]));
  assert.equal(told.none.title, 'Calm needs one download');
  assert.deepEqual([told.none, told.half, told.loading, told.stopped, told.wrong, told.checking, told.trying, told.weak, told.later, told.held].map(({ act }) => act ?? null), [['Download 141 MB', 'load'], ['Go on', 'load'], ['Stop', 'stop'], ['Go on', 'load'], ['Try again', 'load'], null, null, ['Measure again', 'check'], null, ['Try again', 'remove']]);
  assert.equal(told.stopped.text, 'Your server could not reach GitHub or npm. 57 of 141 MB are already there.');
  for (const { title, text } of Object.values(told)) { assert.ok(!/computer|[—·→…]|undefined|NaN/.test(title + text), text); assert.match(text, /[.]$/); }
  assert.equal(told.weak.text, 'It has one processor core. The voice needs two, so that everything else on it stays quick. So your phone speaks.');
  assert.equal(told.none.text, '141 MB for your server, from GitHub and npm. All voices are in it. Until it is there, your phone speaks.');
  assert.equal(words.panelOf(file({ state: 'ready' })), null);
  assert.equal(words.panelOf({ ...file(), by: 'phone' }), null);
  assert.match(words.panelOf(file(), { has: false }).text, /the answers come in writing\.$/);
});

test('the phone speaks whenever the server cannot', () => {
  const service = { id: 'elevenlabs', ready: true, voice: 'x', name: 'One' };
  assert.deepEqual([file(), file({ state: 'loading' }), file({ state: 'ready' }), file({ state: 'ready', weak: 'Too slow.' }), { ...file(), by: 'service', service }, { ...file(), by: 'service', service: { ...service, error: 'Not enough credit.' } }, undefined].map(chosen), [null, null, 'own', null, 'service', 'service', null]);
  const reads = (canSpeak, voice) => canRead({ device: { canSpeak }, hub: { state: { settings: voice && { voice } } } });
  assert.deepEqual([reads(true), reads(false), reads(false, file()), reads(false, file({ state: 'ready' })), reads(false, file({ state: 'ready', weak: 'Too slow.' }))], [true, false, false, true, false], 'a phone without a voice reads answers aloud when the server speaks');
  assert.equal(words.voiceLine(file({ state: 'ready' }), 1), 'Calm, normal speed');
  assert.equal(words.voiceLine(undefined, 1.2), 'The voice of your phone, quick speed');
  assert.equal(words.voiceLine({ ...file(), by: 'service', service }, 1), 'The voice of your phone, normal speed', 'a service nobody has tried is not named');
});

test('before a key is saved it is said who gets the text and what it costs', () => {
  for (const service of SERVICES) { assert.ok(words.toldOf(service).includes(service.host)); assert.match(words.costOf(service), /about \d(\.\d\d)? US dollars/); assert.match(service.keys, /^https:\/\//); }
  assert.equal(words.gapIn('  '), 'Paste your key here.'); assert.ok(words.gapIn('two words')); assert.equal(words.gapIn(' sk_abcdef '), '');
});

test('the hub takes these messages and no others', () => {
  const good = [{ type: 'setVoice', by: 'own', voice: 'beeko' }, { type: 'setVoice', by: 'service', service: 'elevenlabs', key: 'x'.repeat(40) }, { type: 'voiceFile', do: 'load' }, { type: 'voiceFile', do: 'again' }, { type: 'getVoices' }, { type: 'trySay', id: 7, voice: 'one' }];
  for (const message of good) assert.ok(checkFromPhone(message).message, JSON.stringify(checkFromPhone(message)));
  for (const message of [{ type: 'setVoice', by: 'me' }, { type: 'setVoice', by: 'service', service: 'other' }, { type: 'voiceFile', do: 'rm' }, { type: 'setVoice', by: 'service', service: 'cartesia', key: 'x'.repeat(2001) }]) assert.ok(checkFromPhone(message).error);
  assert.ok(fitsPhone({ type: 'voice', voice: file() })); assert.ok(!fitsPhone({ type: 'voice', voice: { by: 'own' } }));
});

test('the pretend server loads, stops, goes on, and is ready', async () => {
  const hub = createHub({ lang: 'en' }), seen = [];
  hub.connect((onLink, onMessage) => new Pretend({ scene: 'voiceFirst' }, onLink, (message) => { checkToPhone(message); if (message.type === 'voice') seen.push(message.voice.file.state); onMessage(message); }));
  await pass(50);
  const now = () => hub.state.settings.voice, wait = async (promise) => { let result; promise.then((value) => { result = value; }); for (let i = 0; i < 40 && !result; i++) await pass(100); return result; };
  assert.equal((await wait(hub.setVoice({ by: 'own', voice: 'deep' }))).ok, true);
  assert.deepEqual([now().by, now().voice, chosen(now())], ['own', 'deep', null]);
  await wait(hub.voiceFile('load')); await pass(1000); await wait(hub.voiceFile('stop'));
  const got = now().file.got; assert.ok(got > 0 && got < now().file.size);
  await pass(1000); assert.equal(now().file.got, got, 'it really stopped');
  await wait(hub.voiceFile('load')); await pass(16_000);
  assert.equal(chosen(now()), 'own'); assert.deepEqual([...new Set(seen)], ['loading', 'none', 'checking', 'trying', 'ready']);
  assert.deepEqual(await wait(hub.setVoice({ by: 'service', service: 'elevenlabs', key: 'long-enough-key' })), { ok: false, error: 'Not available yet.' });
  assert.equal(JSON.stringify(hub.state).includes('long-enough-key'), false, 'the key never comes back'); assert.equal(now().by, 'own');
});

test('the small sounds are short, soft, and begin and end in silence', () => {
  assert.deepEqual(Object.keys(chimes), ['listen', 'heard', 'done', 'asks']);
  for (const name of Object.keys(chimes)) { const all = chime(name, 24000), top = Math.max(...all.map(Math.abs)); assert.equal(all[0], 0); assert.ok(Math.abs(all.at(-1)) < 1e-6); assert.ok(top <= 0.201 && top > 0.09, `${name} ${top}`); assert.ok(all.length / 24000 < 0.75); assert.ok(all.every(Number.isFinite)); }
});

test('every reason is a whole sentence', () => { for (const say of [...Object.values(whyNot), ...Object.values(lost)]) assert.match(say({ mb: 210, took: 1.6 }), /^[A-Z][^—…·]+\.$/); });

test('the names of the voices are different and short', () => { assert.equal(new Set(VOICES.map(({ name }) => name[0])).size, 3); assert.equal(new Set(VOICES.map(({ place }) => place)).size, 3); });

test('the voice is offered once, and only by a server that can load it', async () => {
  const { isFirst } = await import('../src/voice-first.js'), can = { met: false, link: 'online', voice: { by: 'phone', file: { state: 'none', size: 140_747_272 } } };
  assert.equal(isFirst(can), true); assert.equal(isFirst({ ...can, met: true }), false);
  assert.equal(isFirst({ ...can, voice: { by: 'phone', file: { state: 'none', size: 0 } } }), false, 'no download of 0 MB');
  assert.equal(isFirst({ ...can, voice: { by: 'phone', file: { ...can.voice.file, weak: 'One core.' } } }), false); assert.equal(isFirst({ ...can, voice: undefined }), false);
});

// ---- The first minute ----

test('Settings and a conversation say how far the voice is', () => {
  const half = file({ state: 'loading', got: 61e6 });
  assert.deepEqual([half, file({ state: 'loading' }), file({ state: 'checking', got: SIZE }), file({ state: 'trying' }), file(), file({ got: 61e6 }), file({ got: 61e6, error: lost.away() }), file({ weak: whyNot.cores() }), file({ state: 'ready' })].map((voice) => words.voiceLine(voice, 1)),
    ['The voice is on its way, 61 of 141 MB', 'The voice is on its way', 'The voice is almost ready', 'The voice is almost ready', 'Calm, needs one download', 'The download stopped at 61 of 141 MB', 'The download stopped', 'Your server cannot make this voice', 'Calm, normal speed']);
  assert.equal(words.untilReady(half), 'My voice is on its way, 61 of 141 MB. Until then your phone speaks.');
  assert.equal(words.untilReady(half, { has: false }), 'My voice is on its way, 61 of 141 MB. Until then I answer in writing.');
  assert.equal(words.untilReady(file({ state: 'trying' })), 'My voice is almost ready. Until then your phone speaks.');
  for (const voice of [file(), file({ state: 'ready' }), file({ weak: 'No.' }), { ...half, by: 'phone' }, undefined]) assert.equal(words.untilReady(voice), '');
});

test('the first thing the voice says is something the server found, and nothing that nobody looked at', () => {
  const job = (more, target = 'server') => ({ id: 'a', target, last: { at: 1, message: '', ...more } });
  assert.equal(words.lastFound([job({ outcome: 'nothing_new' })]), 'The last time I looked, nothing was wrong on your server.');
  assert.equal(words.lastFound([job({ outcome: 'done', message: 'nginx has failed since 02:10. It ended with an error.\nThe disk / has 3 GB free (4 percent).' })]), 'The last time I looked at your server, two things needed you. One service had failed and one disk was almost full.');
  // The lines as the server writes them.
  const at = Date.UTC(2026, 11, 24), health = (more) => ({ services: { failed: [] }, containers: null, disks: [], certificates: [], memory: null, load: null, updates: null, ...more }), GB = 1024 ** 3;
  const found = (more, how = {}) => words.lastFound([job({ outcome: 'done', at, message: problemsOf(health(more), at, how).map(({ text }) => text).join('\n').slice(0, 600) })], at + (how.later ?? 0)), failed = (unit) => ({ unit, since: at - 3e6, why: 'ended with an error' }), cert = (days) => ({ name: 'a.example.org', ends: at + days * 864e5, life: 90 * 864e5 });
  const night = { services: { failed: [failed('backup.service')] }, containers: { list: [{ name: 'immich-ml', state: 'restarting', healthy: null, restarts: 14 }] }, certificates: [cert(9)] };
  assert.equal(found(night), 'The last time I looked at your server, three things needed you. One service had failed, one container kept restarting, and one certificate expires in 9 days.');
  assert.match(found(night, { later: 3 * 864e5 }), /and one certificate was about to expire\.$/, 'days that were counted long ago are not said');
  assert.equal(found({ services: { failed: [failed('nginx.service')] } }), 'The last time I looked at your server, one service had failed.');
  assert.equal(found({ services: { failed: [failed('a.service'), { ...failed('b.service'), again: 5 }] }, certificates: [cert(-2)] }), 'The last time I looked at your server, three things needed you. Two services had failed and one certificate had expired.');
  assert.equal(found({ disks: [{ place: '/', free: 0.5 * GB, size: 100 * GB, files: 2 }], containers: { list: [{ name: 'db', state: 'dead' }, { name: 'web', state: 'running', healthy: false }] } }), 'The last time I looked at your server, four things needed you. Two containers were not well, one disk was almost full, and one disk had almost no room for new files.');
  assert.equal(found({ memory: { free: 1, size: 100, killed: 3 }, load: 400 }, { killed: 1 }), 'The last time I looked at your server, three things needed you. Memory was almost full, a program was ended because memory ran out, and the processors could not keep up.');
  assert.match(found({ services: { failed: Array.from({ length: 30 }, (_, i) => failed(`service-${i}.service`)) } }), / several things needed you\. The details are in the chat\.$/, 'the list was cut, so nobody counts it');
  assert.equal(found({ services: { failed: Array.from({ length: 7 }, (_, i) => failed(`s${i}.service`)) } }), 'The last time I looked at your server, seven services had failed.', 'one kind is said once');
  assert.equal(words.lastFound([job({ outcome: 'done', message: 'nginx.service has failed. It ended with an error.\nSomething new is odd.' })]), 'The last time I looked at your server, two things needed you. One service had failed and there was something else.');
  assert.equal(words.lastFound([job({ outcome: 'done', message: 'Old words.' })]), 'The last time I looked at your server, something needed you. The details are in the chat.');
  assert.match(words.lastFound([job({ outcome: 'done', message: 'Old.', at: 1 }), job({ outcome: 'nothing_new', at: 2 })]), /nothing was wrong/, 'the newest look counts');
  for (const jobs of [undefined, [], [{ id: 'a', target: 'server' }], [job({ outcome: 'failed', message: 'Something went wrong on atlas.' })], [job({ outcome: 'nothing_new' }, 'https://example.org')], [job({ outcome: 'done' })]]) assert.equal(words.lastFound(jobs), '');
});

/** The parts of the app that voice-first.js touches, written down as they are used. */
function pretendApp(voice, { met = false, jobs = [] } = {}) {
  const ears = new Set(), notes = [], prefs = { met, awaited: false }, sent = [], state = { link: 'online', jobs, settings: { voice } };
  const app = {
    notes, sent, demo: false, talk: { active: false }, places: { top: 'home' }, root: { classList: { contains: () => false } }, called: () => 'atlas',
    orb: { happy() {}, tell() {}, level() {} }, device: { buzz() {} }, prefs: { get: (name) => prefs[name], set: (name, value) => { prefs[name] = value; } },
    sound: { played: [], bring() {}, wake() {}, clip(url, on) { this.played.push(url); return () => on.onend?.(true); } },
    toast: (words_, how = {}) => notes.push([words_, how]), go: (place) => sent.push(place),
    hub: { state, watch(fn) { ears.add(fn); fn(state, state); return () => ears.delete(fn); }, change(more) { state.settings = { voice: { ...state.settings.voice, ...more } }; for (const fn of [...ears]) fn(state, state); }, get ears() { return ears.size; } },
  };
  return app;
}
const own = (state, more) => ({ by: 'own', voice: 'beeko', file: { state, size: SIZE, ...more } });

test('ready is said once: when the voice is there, nobody talks and the app is seen', async () => {
  Object.assign(document, { hidden: false, removeEventListener() {} });
  const { waitForVoice } = await import('../src/voice-first.js'), app = pretendApp(own('loading', { got: 1e6 }));
  waitForVoice(app); waitForVoice(app);
  assert.equal(app.prefs.get('awaited'), true); assert.equal(app.hub.ears, 1, 'one watch, however often it is asked for');
  app.hub.change(own('trying')); assert.deepEqual(app.notes, []);
  app.talk.active = true; app.hub.change(own('ready')); await pass(2000); assert.deepEqual(app.notes, [], 'not into a conversation');
  app.talk.active = false; app.places.top = 'sheet'; await pass(2000); assert.deepEqual(app.notes, [], 'not over a card');
  app.places.top = 'home'; document.hidden = true; await pass(2000); assert.deepEqual(app.notes, [], 'not when nobody sees it');
  document.hidden = false; await pass(2000);
  assert.deepEqual(app.notes.map(([said, { action }]) => [said, action]), [['My voice is ready.', 'Listen']]);
  assert.equal(app.prefs.get('awaited'), false); assert.equal(app.hub.ears, 0);
  app.hub.change(own('ready')); await pass(3000); assert.equal(app.notes.length, 1);
  app.notes[0][1].onaction(); assert.deepEqual(app.sound.played, ['voices/beeko-ready.mp3'], 'nobody has looked at the server yet, so it is the clip');
});

test('the demo has its voice already: nobody waits for it, and the real one is not called ready in the demo', async () => {
  Object.assign(document, { hidden: false, removeEventListener() {} });
  const { waitForVoice } = await import('../src/voice-first.js'), demo = pretendApp(own('loading')); demo.demo = true;
  assert.equal(waitForVoice(demo), null); demo.hub.change(own('ready')); assert.deepEqual([demo.notes, demo.prefs.get('awaited')], [[], false]);
  const app = pretendApp(own('loading')); waitForVoice(app); app.demo = true; app.hub.change(own('ready')); assert.deepEqual([app.notes, app.prefs.get('awaited')], [[], true]);
  app.demo = false; app.hub.change(own('ready')); assert.equal(app.notes[0][0], 'My voice is ready.');
});

test('the tap on Listen lets the server speak, and never the phone in its place', async () => {
  const { firstWords } = await import('../src/voice-first.js'), jobs = [{ id: 'a', target: 'server', last: { at: 1, outcome: 'nothing_new', message: '' } }];
  const mouth = (how, awake = true) => ({ how, said: [], stopped: 0, open() {}, answer() {}, wake: () => awake, speak({ text: words_ }, on) { this.said.push(words_); if (how === 'phone') on.oninstead(); return () => { this.stopped += 1; }; } });
  const by = (how, voice = own('ready'), awake) => { const app = pretendApp(voice, { jobs }); app.speaking = mouth(how, awake); firstWords(app); return app; };
  const good = by('own'); assert.deepEqual(good.speaking.said, ['The last time I looked, nothing was wrong on your server.']); assert.deepEqual([good.speaking.stopped, good.sound.played], [0, []]);
  const phone = by('phone'); assert.deepEqual(phone.sound.played, ['voices/beeko-ready.mp3']);
  assert.deepEqual(by('own', own('ready', { later: whyNot.memory({ mb: 90 }) })).sound.played, ['voices/beeko-ready.mp3']); assert.deepEqual(by('own', own('ready'), false).speaking.said, []);
  assert.deepEqual(by('phone', { ...own('ready'), voice: 'calm' }).sound.played, ['voices/calm.mp3'], 'the line "My voice is ready." is only in the voice of Beeko');
});

test('a voice that does not come is said as well, and another choice ends the waiting', async () => {
  const { waitForVoice } = await import('../src/voice-first.js');
  for (const [voice, said] of [[own('none', { got: 5e6, error: lost.away() }), 'The download of my voice stopped.'], [own('ready', { weak: whyNot.slow({ took: 1.6 }) }), 'My voice cannot be made on atlas.']]) {
    const app = pretendApp(own('loading')); waitForVoice(app); app.hub.change(voice);
    assert.deepEqual(app.notes.map(([told, { action }]) => [told, action]), [[said, 'See why']]); app.notes[0][1].onaction(); assert.deepEqual(app.sent, ['voice']); assert.equal(app.prefs.get('awaited'), false);
  }
  const app = pretendApp(own('loading')); waitForVoice(app); app.hub.change({ by: 'phone' }); assert.deepEqual([app.notes, app.prefs.get('awaited'), app.hub.ears], [[], false, 0]);
});

test('the step is shown between connecting and the AI, or not at all', async () => {
  const { welcomeVoice } = await import('../src/voice-first.js');
  for (const app of [pretendApp({ by: 'phone', file: { state: 'none', size: 0 } }), pretendApp(own('ready')), pretendApp({ by: 'phone', file: { state: 'none', size: SIZE } }, { met: true }), pretendApp({ by: 'phone', file: { state: 'none', size: SIZE, weak: whyNot.cores() } }), pretendApp(undefined)]) {
    let on = 0; welcomeVoice(app, () => { on += 1; }); assert.equal(on, 1);
  }
});

// ---- Everything that can be spoken, and everything that can be read about it ----

const SPOKEN = [...Object.values(LINES), ...Object.values(BEEKO), SAMPLE];
test('no spoken sentence has a word that does not belong here, and each is said as it is written', () => {
  for (const line of SPOKEN) {
    assert.doesNotMatch(line, /\b(computer|thumb|mum|mom|kitchen|dinner|grocer|laundry|school|kids|assistant|laptop|write to me)\b|[—·→…*_`#<>]/i, line);
    assert.match(line, /^[A-Z].*[.?]$/); assert.equal(forEar(line).say, line, 'a clip says these very words');
  }
  assert.equal(spoken('no'), 'All right. I left it as it was.');
});

test('each sentence has a clip in each voice that needs one, made from the sentence of today', () => {
  const made = JSON.parse(text('./clips.json')), wanted = clips(VOICES), folder = new URL('../src/voices/', import.meta.url);
  assert.deepEqual(Object.fromEntries(wanted.map(([, name, line]) => [name, line])), Object.fromEntries(Object.entries(made).map(([name, [line]]) => [name, line])), 'node scripts/voice-clips.mjs makes the clips of a sentence that was changed');
  for (const [, name] of wanted) assert.equal(createHash('sha256').update(readFileSync(new URL(`${name}.mp3`, folder))).digest('hex').slice(0, 16), made[name][1], `${name}.mp3 is not the one that was made for its sentence`);
  assert.deepEqual(readdirSync(folder).sort(), [...wanted.map(([, name]) => `${name}.mp3`), 'license.txt'].sort(), 'and no file that nobody plays');
  for (const { id } of VOICES) for (const line of Object.values(LINES)) assert.equal(clipOf(line, id) !== null, true);
  for (const line of Object.values(BEEKO)) assert.deepEqual([Boolean(clipOf(line, 'beeko')), clipOf(line, 'calm')], [true, null]);
});

test('no page says more than what is true today', () => {
  const pages = ['voice-first', 'voice-pick', 'pages/voice', 'pages/voice-words', 'pages/voice-key', 'pages/settings', 'talk-demo'].map((name) => text(`../src/${name}.js`)).join('\n');
  assert.doesNotMatch(pages, /no text leaves|leaves? (the|your) server|Cartesia|Deepgram|ElevenLabs|How should I sound|your computer|own key works/i);
  assert.match(pages, /This is my voice\./); assert.match(pages, /No voice service gets the text\./); assert.match(pages, /These voices are made by a program\./);
  assert.deepEqual(offered(), [], 'nobody has tried a service with a real key'); for (const { tried } of SERVICES) assert.equal(tried, false);
  assert.equal(text('../src/voices/license.txt'), text('../../hub/src/voice/voice-license.txt'), 'the licence the page shows is the one that lies beside the voice');
});
