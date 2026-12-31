// Who speaks, and what happens when the server cannot go on: with the real asking, playing and cutting, and stand-ins for the voice, the sound card and the phone.
import './still.js';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { Speaker } from '../../hub/src/voice/speaker.js';
import { LINES, SAMPLE } from '../../shared/lines.js';
import { forEar } from '../../shared/say.js';
import { SoundLine } from '../../shared/sound-line.js';
import { card } from './sound-card.js';

const { captions, createSpeaking, restOf, speakingOf, whoSpeaks } = await import('../src/speaking.js');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let before = performance.now(); const beat = setInterval(() => { const at = performance.now(); window.step(Math.min(100, at - before)); before = at; }, 8); after(() => clearInterval(beat)); // Here the clock of what moves is the real one.

const OWN = { by: 'own', voice: 'beeko', file: { state: 'ready', size: 1 }, service: null }, PAID = { by: 'service', voice: 'beeko', file: { state: 'none', size: 1 }, service: { id: 'cartesia', ready: true, voice: 'one' } };
const FAST = 10; // Milliseconds a character sounds, on both sides.

/** voice: the settings of the server. phone(text): 'ok', 'fails' or 'silent'. */
function make({ voice = OWN, phone = () => 'ok', work = 20, link = 'online', prefs = {}, sound } = {}) {
  card(sound); let busy = 0; const net = { line: Infinity }; // line: kilobits in a second that the connection carries.
  const log = [], asked = [], toasts = [], ears = [], watchers = []; let key = new Uint8Array(32).fill(7), line = new SoundLine(key, 'hub');
  const connection = { soundKey: key, onSound: null, send(message) {
    if (state.link !== 'online') return false;
    asked.push(message); setTimeout(() => ({ say: () => speaker.say('p', message), hush: () => speaker.hush('p'), wakeVoice: () => speaker.wake('p') })[message.type]?.()); return true;
  } };
  let state = { link, settings: { voice } };
  const hub = {
    get state() { return state; }, line: () => connection,
    hear(type, fn) { const one = { type, fn }; ears.push(one); return () => ears.splice(ears.indexOf(one), 1); },
    follow(pick, fn) { let last = pick(state); const one = () => { const next = pick(state), was = last; if (next !== was) { last = next; fn(next, was); } }; watchers.push(one); fn(last, undefined); return () => watchers.splice(watchers.indexOf(one), 1); },
    set(part) { state = { ...state, ...part }; for (const one of [...watchers]) one(); },
    tell(message) { for (const { type, fn } of [...ears]) if (type === message.type) fn(message); },
  };
  const mouth = { slow: false, short: false, broken: false, async wake() { return mouth.wakes ?? true; }, free: () => 4e9, stop() {}, say(piece) { setTimeout(() => {
    if (mouth.hangs) return; if (mouth.fails?.(piece)) return mouth.onfail([piece.id], mouth.fails(piece));
    mouth.onsound({ id: piece.id, rate: 44_100, pcm: new Int16Array(Math.round(44.1 * FAST * piece.text.length / 2) * 2).fill(500), took: work / 1000 });
  }, work); } };
  const speaker = new Speaker({ store: { voice: () => voice }, clock: { now: Date.now }, send: (_, message) => hub.tell(message), sendSound(_, part) { if (state.link !== 'online') return -1; const bytes = line.seal(part), of = key, arrive = () => { if (state.link === 'online' && of === key) assert.notEqual(connection.onSound(bytes), false, 'a part that does not fit ends the connection'); }; if (net.line === Infinity) { arrive(); return 0; } busy = Math.max(busy, performance.now()) + bytes.length * 8 / net.line; setTimeout(arrive, busy - performance.now()); return (busy - performance.now()) * net.line / 8; } }, mouth);
  const device = { warm() { log.push(['warm']); }, speak(text, on) {
    const how = phone(text, on); log.push(['spoke', text, on.lang]); let over = false; const end = (stopped) => { if (over) return; over = true; on.onend(stopped); };
    if (how === 'fails') setTimeout(() => end(true), 10); else { setTimeout(() => { if (!over) on.onstart?.(); }, 5); setTimeout(() => end(false), 10 + text.length * FAST / 4); }
    return () => { log.push(['cut']); end(true); };
  } };
  const app = { hub, device, toast: (text) => toasts.push(text), prefs: { get: (name) => ({ speed: 1, ...prefs })[name] } }, speaking = createSpeaking(app);
  const it = { app, hub, net, speaking, log, asked, toasts, mouth, connection, phoneSaid: () => log.filter(([who]) => who === 'spoke').map(([, text]) => text), said: () => asked.filter(({ type }) => type === 'say'),
    /** Says an answer the way a conversation does: one sentence after the other, with the next two in hand. */
    answer(texts, { fresh = true, hold } = {}) {
      if (fresh) speaking.answer(); const items = texts.map((text) => ({ key: `${text} ${Math.random()}`, text }));
      return new Promise((done) => { const next = (i) => { if (i === items.length) return done(log); let begun = false; speaking.speak(items[i], { onstart() { assert.equal(begun, false, 'it begins once'); begun = true; log.push([speaking.how, texts[i]]); hold?.(i); }, onend(stopped) { log.push(['end', texts[i], stopped]); if (stopped) done(log); else next(i + 1); }, onvoiceless: () => log.push(['voiceless']) }); speaking.prepare(items.slice(i + 1, i + 3)); }; next(0); });
    },
    async down() { hub.set({ link: 'offline' }); connection.soundKey = null; }, async up() { key = new Uint8Array(32).fill(9); line = new SoundLine(key, 'hub'); connection.soundKey = key; hub.set({ link: 'online' }); },
    async until(fn, most = 6000) { for (let i = 0; i < most / 10 && !fn(); i++) await wait(10); assert.ok(fn(), JSON.stringify(log)); }, close() { speaking.close(); } };
  return it;
}
const started = (log) => log.filter(([who]) => ['own', 'service', 'phone', 'silent'].includes(who)).map(([who, text]) => `${who}: ${text}`);
const ends = (log) => log.filter(([what]) => what === 'end').map(([, text, stopped]) => (stopped ? `${text} (stopped)` : text));
const LONG = 'The largest folder is the image store, which holds forty old images that no container uses any more, and the logs come second.';

test('who speaks: the server only when everything is there', () => {
  const now = { voice: OWN, ready: true, lang: 'en-US' };
  assert.equal(whoSpeaks(now), 'own');
  assert.equal(whoSpeaks({ ...now, voice: PAID }), 'service');
  assert.equal(whoSpeaks({ ...now, ready: null, asked: 3 }), 'own', 'it was asked a moment ago, so it is believed');
  for (const [name, change] of Object.entries({
    'an older server': { voice: undefined }, 'the phone was chosen': { voice: { ...OWN, by: 'phone' } }, 'the file is on its way': { voice: { ...OWN, file: { state: 'loading', size: 1, got: 0 } } },
    'too weak': { voice: { ...OWN, file: { ...OWN.file, weak: 'It is too slow.' } } }, 'not at this moment': { voice: { ...OWN, file: { ...OWN.file, later: 'No memory.' } } }, 'no key': { voice: { ...PAID, service: null } }, 'a key that does not work': { voice: { ...PAID, service: { ...PAID.service, ready: false } } },
    'it said no': { ready: false }, 'no answer for 8 seconds': { ready: null, asked: 9 }, 'never asked': { ready: null }, offline: { online: false }, Chinese: { lang: 'zh' }, Norwegian: { lang: 'nb-NO' },
  })) assert.equal(whoSpeaks({ ...now, ...change }), 'phone', name);
});

test('an answer is said by the server, and no sentence is asked for twice', async () => {
  const it = make(); it.speaking.open(); it.speaking.wake();
  const texts = ['The backup is done.', LONG, 'Nothing was lost.', 'Shall I repeat it every night?'], log = await it.answer(texts);
  assert.deepEqual(started(log), texts.map((text) => `own: ${text}`)); assert.deepEqual(ends(log), texts); assert.deepEqual(it.phoneSaid(), []); assert.deepEqual(it.toasts, []);
  assert.equal(it.said().map(({ text }) => text.replace(/,$/, '')).join(' ').replace(/,/g, ''), texts.map((text) => forEar(text).say).join(' ').replace(/,/g, ''), 'every word once');
  assert.ok(it.said().every(({ lang }) => lang.startsWith('en'))); it.close();
});

for (const why of ['weak', 'failed', 'busy']) test(`the server says "${why}" in the middle of an answer: the phone finishes it, each word once, and the next answer tries the server again`, async () => {
  const it = make(); it.speaking.open(); it.speaking.wake(); let n = 0;
  if (why === 'weak') it.mouth.fails = () => (++n > 2 ? 'slow' : false); else if (why === 'failed') it.mouth.fails = () => (++n > 2 ? 'ended' : false);
  else { const send = it.connection.send; it.connection.send = (message) => { if (message.type === 'say' && ++n > 2) { it.asked.push(message); setTimeout(() => it.hub.tell({ type: 'unsaid', ids: [message.id], why: 'busy' })); return true; } return send(message); }; }
  const texts = ['The backup is done.', LONG, 'Nothing was lost.'], log = await it.answer(texts), phone = it.phoneSaid(), whole = forEar(LONG).say;
  assert.equal(phone.length, 2, `${phone}`); assert.equal(phone[1], 'Nothing was lost.'); assert.ok(whole.endsWith(phone[0]) && phone[0].length < whole.length, phone[0]);
  const heard = it.said()[1].text; assert.equal(`${heard.replace(/,$/, '')} ${phone[0]}`.replace(/,/g, ''), whole.replace(/,/g, ''), 'exactly the rest');
  assert.deepEqual(ends(log), texts); assert.deepEqual(it.toasts, why === 'weak' ? ['My own voice is not available right now, so your phone speaks.'] : []);
  it.mouth.fails = null; n = -100; log.length = 0; if (why !== 'weak') { await it.answer(['And now?']); assert.deepEqual(started(log), ['own: And now?']); }
  it.close();
});

test('the first sentence never comes: after four seconds the phone says all of it', async () => {
  const it = make(); it.speaking.open(); it.speaking.wake(); await wait(50); it.mouth.hangs = true;
  const from = performance.now(), log = await it.answer(['All is well.', 'Bye.']); assert.deepEqual(started(log), ['phone: All is well.', 'phone: Bye.']); assert.ok(performance.now() - from < 6000);
  assert.deepEqual(it.toasts, [], 'late is not worth a word'); it.close();
});

test('every answer has a first sentence, not only the first answer: it is cut in the same way, and it may take almost four seconds', async () => {
  const it = make(), text = 'Nothing failed last night, the backup ended, and nothing else needs you today.', first = async () => { const n = it.said().length; it.speaking.wake(); await it.answer([text, 'Bye.']); return it.said()[n].text; }; it.speaking.open();
  assert.equal(await first(), 'Nothing failed last night, the backup ended,'); assert.equal(await first(), 'Nothing failed last night, the backup ended,');
  const { say } = it.mouth; it.mouth.say = (piece) => { setTimeout(() => say(piece), 3200); }; it.speaking.wake(); await it.answer(['All services are running.']); assert.deepEqual(it.phoneSaid(), []); it.close();
});

test('the connection breaks in the middle of a sentence: what is here is heard, the phone says the rest, and later the server speaks again with a new key', async () => {
  const it = make(); it.speaking.open(); it.speaking.begin();
  const texts = [`${`${LONG.slice(0, -1)}, `.repeat(3)}${LONG}`, 'Nothing was lost.'], log = await it.answer(texts, { hold: (i) => { if (!i) setTimeout(() => it.down(), 900); } }), [rest, next] = it.phoneSaid(), whole = forEar(texts[0]).say;
  assert.ok(whole.endsWith(rest), JSON.stringify([rest, whole, log])); assert.ok(rest.length > 40 && rest.length < whole.length * 0.95, `${rest.length} of ${whole.length}`); assert.equal(next, 'Nothing was lost.'); assert.deepEqual(ends(log), texts);
  await it.up(); log.length = 0; await wait(60); await it.answer(['I am back.']); assert.deepEqual(started(log), ['own: I am back.']); it.close();
});

test('a connection that is too slow for the sound: the phone finishes the answer and says the next ones too, it is told once, and another connection is tried at once', async () => {
  const it = make(); it.speaking.open(); it.speaking.begin(); await wait(50); it.net.line = 60; const first = ['The first of these sentences is quite a bit longer than the others, and it goes on, and on, and on, until nobody listens.', 'Nothing was lost.'], log = await it.answer(first);
  assert.deepEqual(started(log).at(-1), 'phone: Nothing was lost.'); assert.ok(forEar(first[0]).say.endsWith(it.phoneSaid()[0])); assert.match(it.phoneSaid()[0], /^(The first|and |until )/); assert.deepEqual(it.toasts, ['Your connection is too slow for my own voice, so your phone speaks.']);
  it.net.line = Infinity; log.length = 0; const asked = it.said().length; await it.answer(['And now?']); assert.deepEqual(started(log), ['phone: And now?'], 'it is not tried again with each answer'); assert.equal(it.said().length, asked); assert.equal(it.toasts.length, 1);
  await it.down(); await it.up(); await wait(60); log.length = 0; await it.answer(['I am back.']); assert.deepEqual(started(log), ['own: I am back.'], 'this may be another network'); it.close();
});
test('never from the middle of a thought: from the comma before, from where the piece began, or from the start of the sentence', () => {
  const said = 'The backup is done, and nothing was lost.';
  assert.deepEqual(restOf(said, 0), { text: said, from: 0 });
  assert.deepEqual(restOf(said, 17 / said.length), { text: said, from: 0 });
  assert.deepEqual(restOf(said, 20 / said.length), { text: 'and nothing was lost.', from: 20 / said.length }, 'exactly at the comma nothing is said again');
  for (const at of [24, 26, 37]) assert.equal(restOf(said, at / said.length).text, 'and nothing was lost.');
  const long = 'The website was down because the database had to restart.', start = long.indexOf('because') / long.length; assert.equal(restOf(long, 0.8).text, long); assert.equal(restOf(long, 0.8, start).text, 'because the database had to restart.'); assert.equal(restOf(long, start, start).text, 'because the database had to restart.');
  assert.equal(restOf('Yes. The mail server is running again.', 0.6).text, 'The mail server is running again.', 'two sentences in one');
  assert.equal(restOf(said, 1).text, '');
});

test('another language: the phone speaks, with that language, and never two voices in one answer', async () => {
  const it = make({ prefs: { voice: 'mine' } }); it.speaking.open(); it.speaking.wake(); await wait(50);
  await it.answer(['今天天气很好。', '服务器运行正常。']); assert.deepEqual(it.log.filter(([who]) => who === 'spoke').map(([, , lang]) => lang), ['zh', 'zh']); assert.equal(it.said().length, 0);
  it.log.length = 0; await it.answer(['Der Server läuft und die Festplatte ist nicht voll.']); assert.equal(it.said().at(-1).lang, 'de', 'German is in the file');
  it.log.length = 0; const log = await it.answer(['The name of the file is this.', '今天天气很好。', 'That is all of it.']);
  assert.deepEqual(started(log), ['own: The name of the file is this.', 'phone: 今天天气很好。', 'phone: That is all of it.'], 'the server cannot say the second one, so the phone keeps the rest'); it.close();
});

test('a phone without a voice shows the words and says so once, a phone without this language uses its usual voice', async () => {
  const it = make({ voice: null, phone: () => 'fails' }); const log = await it.answer(['All is well.', 'Bye.']);
  assert.equal(log.filter(([what]) => what === 'voiceless').length, 1); assert.deepEqual(ends(log), ['All is well.', 'Bye.']); assert.equal(it.speaking.how, 'silent'); assert.deepEqual(it.phoneSaid(), ['All is well.'], 'and it is not asked again'); it.close();
  const other = make({ voice: null, phone: (_, { lang }) => (lang === 'zh' ? 'fails' : 'ok') }); await other.answer(['今天天气很好。']); assert.deepEqual(other.log.filter(([who]) => who === 'spoke').map(([, , lang]) => lang.slice(0, 2)), ['zh', 'en']); assert.ok(!other.log.some(([what]) => what === 'voiceless')); other.close();
});

test('the server says that it is too weak before the answer: the phone speaks, and a word about it comes once in a conversation', async () => {
  const it = make(); it.mouth.slow = true; it.speaking.open(); it.speaking.begin(); await wait(60);
  const log = await it.answer(['One.', 'Two.']); await it.answer(['Three.']); it.speaking.wake(); await wait(40);
  assert.deepEqual(started(log), ['phone: One.', 'phone: Two.', 'phone: Three.']); assert.equal(it.said().length, 0); assert.equal(it.toasts.length, 1);
  it.speaking.end(); it.speaking.begin(); await wait(60); assert.equal(it.toasts.length, 2, 'the next conversation says it again'); it.close();
  const old = make({ voice: null }); old.speaking.open(); old.speaking.begin(); await old.answer(['One.']); assert.equal(old.asked.length, 0, 'an older server gets none of these messages'); old.close();
});

test('the tap on Listen, and the server refuses only then: the clip is heard, never the phone, and nothing is said about the voice', async () => {
  const { firstWords } = await import('../src/voice-first.js'), jobs = [{ id: 'a', target: 'server', last: { at: 1, outcome: 'nothing_new', message: '' } }];
  const tap = (change) => {
    const it = make(), clips = []; let blessed = 0; it.hub.set({ jobs }); change(it.mouth);
    Object.assign(it.app, { speaking: it.speaking, orb: { tell() {}, level() {} }, sound: { wake() { blessed += 1; }, clip(url, on) { clips.push(url); setTimeout(() => on.onend(false), 20); return () => on.onend(true); } } });
    firstWords(it.app); assert.equal(blessed, 1, 'a clip that comes later needs the tap as well'); return { it, clips };
  };
  for (const change of [(mouth) => { mouth.slow = true; }, (mouth) => { mouth.fails = () => 'slow'; }, (mouth) => { mouth.wakes = false; mouth.fails = () => 'failed'; }]) {
    const { it, clips } = tap(change); await it.until(() => clips.length); await wait(80);
    assert.deepEqual([clips, it.phoneSaid(), it.toasts], [['voices/beeko-ready.mp3'], [], []]); it.close();
  }
  const { it, clips } = tap(() => {}); await it.until(() => it.said().length); await wait(900); assert.deepEqual([clips, it.phoneSaid()], [[], []]); it.close();
});

test('the sentences that came with the app: heard at once, not asked for, and "gone" also without a connection', async () => {
  const files = []; globalThis.fetch = async (url) => { files.push(url); return { ok: true, arrayBuffer: async () => url }; };
  globalThis.OfflineAudioContext = class { async decodeAudioData() { return { getChannelData: () => new Float32Array(8820).fill(0.1) }; } };
  try {
    const it = make(); it.speaking.open(); assert.equal(files.length, 0, 'not before the conversation'); it.speaking.begin(); await wait(60); assert.equal(files.length, 18); assert.ok(files.every((url) => url.startsWith('voices/beeko-')));
    const log = await it.answer([LINES.thinking, 'The disk is almost full.', LINES.rest]); assert.deepEqual(started(log), [`own: ${LINES.thinking}`, 'own: The disk is almost full.', `own: ${LINES.rest}`]);
    assert.deepEqual(it.said().map(({ text }) => text), ['The disk is almost full.']);
    await it.down(); log.length = 0; await it.answer([LINES.gone]); assert.deepEqual(started(log), [`own: ${LINES.gone}`]); await it.answer(['Two.']); assert.deepEqual(it.phoneSaid(), ['Two.']); it.close();
    const quick = make({ prefs: { speed: 1.2 } }); quick.speaking.open(); quick.speaking.begin(); await wait(60); await quick.answer([LINES.done]); assert.deepEqual(quick.said().map(({ speed }) => speed), [1.2], 'at another speed the server says it'); quick.close();
    const phone = make({ voice: { ...OWN, by: 'phone' } }); phone.speaking.begin(); await wait(20); await phone.answer([LINES.gone]); assert.deepEqual(phone.phoneSaid(), [LINES.gone], 'never a voice that was not chosen'); phone.close();
  } finally { delete globalThis.fetch; delete globalThis.OfflineAudioContext; }
});

test('the voice arrives in the middle of a conversation: the sound card was opened in the tap, the clips are brought, and the next answer has it', async () => {
  const files = []; globalThis.fetch = async (url) => { files.push(url); return { ok: true, arrayBuffer: async () => url }; };
  globalThis.OfflineAudioContext = class { async decodeAudioData() { return { getChannelData: () => new Float32Array(8820).fill(0.1) }; } };
  try {
    const it = make({ voice: { ...OWN, file: { state: 'loading', size: 1, got: 0 } } }), Real = globalThis.AudioContext; let cards = 0; globalThis.AudioContext = class extends Real { constructor(how) { super(how); cards += 1; } };
    it.speaking.open(); it.speaking.begin(); assert.equal(cards, 1, 'an iPhone opens it only in a tap'); assert.deepEqual(started(await it.answer(['One.'])), ['phone: One.']); assert.deepEqual([files.length, it.asked.length], [0, 0]);
    it.hub.set({ settings: { voice: OWN } }); it.log.length = 0; await wait(60); assert.deepEqual([files.length, it.asked.map(({ type }) => type)], [18, ['wakeVoice']], 'the server is asked at once');
    assert.deepEqual(started(await it.answer(['Two.', LINES.rest])), ['own: Two.', `own: ${LINES.rest}`]); assert.deepEqual(it.said().map(({ text }) => text), ['Two.']); assert.equal(cards, 1); it.close();
    const phone = make({ voice: { ...OWN, by: 'phone' } }), Other = globalThis.AudioContext; globalThis.AudioContext = class extends Other { constructor(how) { super(how); assert.fail('no sound card for a voice that is not wanted'); } }; phone.speaking.open(); phone.speaking.begin(); phone.close();
  } finally { delete globalThis.fetch; delete globalThis.OfflineAudioContext; }
});

test('an interruption says how far it came, the voice is quiet, and nothing of the old answer comes later', async () => {
  const it = make(); it.speaking.open(); it.speaking.wake(); const items = [{ key: 1, text: LONG }, { key: 2, text: 'Nothing was lost.' }]; let over = 0;
  it.speaking.speak(items[0], { onend: () => { over++; } }); it.speaking.prepare([items[1]]); await it.until(() => it.speaking.lit > 6);
  const { key, part } = it.speaking.hush(); assert.equal(key, 1); assert.ok(part > 0.1 && part < 0.6, `${part}`); assert.equal(it.speaking.hush(), null); await wait(400); assert.equal(over, 0, 'whoever says hush knows it'); assert.equal(it.asked.at(-1).type, 'hush');
  await it.answer(['All right.']); assert.deepEqual(started(it.log), ['own: All right.']); it.close();
});

test('what was asked for ahead and is not wanted any more is never heard', async () => {
  const it = make(); it.speaking.open(); it.speaking.wake(); const said = []; const on = (name) => ({ onstart: () => said.push(name), onend: () => said.push(`${name} ends`) });
  it.speaking.speak({ key: 1, text: 'The first sentence is here.' }, { ...on('one'), onend() { said.push('one ends'); it.speaking.speak({ key: 3, text: 'Please look at this instead.' }, on('three')); } }); it.speaking.prepare([{ key: 2, text: 'This one is not wanted any more.' }]); await wait(150);
  it.speaking.prepare([]); await it.until(() => said.includes('three ends')); assert.deepEqual(said, ['one', 'one ends', 'three', 'three ends']); assert.ok(it.said().some(({ text }) => text.startsWith('This one'))); it.close();
});

test('the sound card is closed: the sentence ends as stopped, and after a tap it is said again', async () => {
  let context; const other = make(); globalThis.AudioContext = class extends globalThis.AudioContext { constructor(...all) { super(...all); context = this; } resume() { return this.locked ? Promise.reject(new Error('no tap')) : super.resume(); } };
  other.speaking.open(); other.speaking.wake(); const first = other.answer([LONG], { hold() { setTimeout(() => { context.locked = true; context.to('interrupted'); }, 300); } }); const log = await first; assert.deepEqual(ends(log), [`${LONG} (stopped)`]); assert.deepEqual(other.phoneSaid(), []);
  context.locked = false; other.speaking.open(); log.length = 0; await other.answer([LONG], { fresh: false }); assert.deepEqual([started(log), ends(log)], [[`own: ${LONG}`], [LONG]]); other.close();
});

test('a paid voice: one sentence at a time, and one word when the service does not answer', async () => {
  const it = make({ voice: PAID }); it.hub.tell({ type: 'awake', ready: true }); it.speaking.open(); it.speaking.wake();
  it.connection.send = (message) => { if (message.type !== 'say') return true; it.asked.push(message); setTimeout(() => it.hub.tell({ type: 'unsaid', ids: [message.id], why: 'service', error: 'The key was refused.' })); return true; };
  const log = await it.answer([LONG, 'Bye.']); assert.equal(it.said().length, 1); assert.equal(it.said()[0].text, forEar(LONG).say, 'a sentence is never cut for it'); assert.deepEqual(it.phoneSaid(), [forEar(LONG).say, 'Bye.']); assert.equal(it.toasts.length, 1); assert.deepEqual(ends(log), [LONG, 'Bye.']); it.close();
});

test('trying a voice of the service: its sound comes as parts, and the server knows the words', async () => {
  const it = make({ voice: PAID }), line = new SoundLine(it.connection.soundKey, 'hub'), seen = []; let error = '';
  it.connection.send = (message) => { it.asked.push(message); if (message.type === 'trySay') setTimeout(() => { if (message.voice === 'bad') return it.hub.tell({ type: 'unsaid', ids: [message.id], why: 'service', error: 'There is no key for a voice service.' }); for (let i = 0; i < 4; i++) assert.notEqual(it.connection.onSound(line.seal({ kind: 'service', id: message.id, from: i * 1200, data: new Uint8Array(604).fill(1), last: i === 3 })), false); }); return true; };
  await new Promise((done) => { it.app.hub.trySay('one', { onlevel: () => {}, onat: (v) => seen.push(v), onend: done, fail: assert.fail }); }); assert.ok(seen.length > 3 && seen.every((v, i) => v >= 0 && v <= 1 && (!i || v >= seen[i - 1])), `${seen}`);
  const { type, id, voice } = it.asked.find((message) => message.type === 'trySay'); assert.deepEqual([type, Number.isInteger(id), voice], ['trySay', true, 'one']); assert.ok(SAMPLE);
  await new Promise((done) => { it.app.hub.trySay('bad', { fail: (text) => { error = text; }, onend: done }); }); assert.equal(error, 'There is no key for a voice service.'); assert.deepEqual(it.phoneSaid(), [], 'the phone never speaks for it'); it.close();
});

test('the words on the screen: each one has its place in the sound, also when one of them is said as three', () => {
  for (const text of ['Memory is at 3.1 of 8 GB on `web-01`, see https://example.org/a/b.', 'All good.', 'Der Server läuft.', '今天天气很好。', 'It is 09:30, and the job `nightly backup` runs.']) {
    const { say, parts } = forEar(text), it = captions(text, { said: say, parts }), shown = text.replace(/`/g, '').split(/\s+/).length;
    assert.equal(it.words.length, shown, text); assert.equal(it.words[0], 0); assert.deepEqual(it.words, [...it.words].sort((a, b) => a - b)); assert.ok(it.words.at(-1) < it.seconds);
  }
  const { say, parts } = forEar(LONG), it = captions(LONG, { said: say, parts }), at = (word) => it.words[LONG.split(' ').indexOf(word)], cut = say.indexOf('which') / say.length;
  const pieces = [{ from: 0, to: cut, seconds: 9 }, { from: cut, to: 1, seconds: 2 }]; // The first part was said very slowly.
  assert.ok(Math.abs(it.time(cut + 0.0001, pieces) - at('which')) < 0.05, 'a piece begins exactly at its first word'); assert.ok(it.time(cut, pieces) < at('which') - 0.03, 'and that word waits for its piece, also in the silence before it'); assert.ok(it.time(cut / 2, pieces) < at('which')); assert.equal(it.time(1, pieces), it.seconds);
});

test('in the demo nothing is asked of a server, whatever its settings say, and leaving the demo needs no new start', async () => {
  const it = make({ ready: true }), said = it.asked.length; it.app.demo = true; const demo = speakingOf(it.app); assert.equal(speakingOf(it.app), demo); demo.begin(); demo.answer(); let how = null;
  await new Promise((done) => { demo.speak({ key: 'a', text: 'Atlas is running well.' }, { onstart: () => { how = demo.how; }, onend: done }); }); assert.equal(how, 'phone'); assert.equal(it.asked.length, said);
  it.app.demo = false; const real = speakingOf(it.app); assert.notEqual(real, demo); real.begin(); assert.equal(it.asked.at(-1).type, 'wakeVoice'); real.close(); it.close();
});
