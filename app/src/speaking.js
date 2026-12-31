// The only way anything is said in the app: by the server in Beeko's own voice, by a paid service, or by the phone. Without a voice the words are only shown.
// One answer has one voice. When the server fails in the middle, the phone goes on at the right word and finishes the answer. The next answer tries the server again.
import { now, onMove } from '../../look/motion.js';
import { speech } from '../../look/voice.js';
import { clipOf, LINES, SAMPLE } from '../../shared/lines.js';
import { forEar, forScreen } from '../../shared/say.js';
import { langOf } from '../../shared/say-other.js';
import { KINDS } from '../../shared/sound-line.js';
import { LANGUAGES } from '../../shared/voices.js';
import { fit } from './aloud.js';
import * as device from './device.js';
import { serverVoice } from './server-voice.js';
import { chosen } from './who-speaks.js';

const LOADING = 8;    // Seconds the server may take to say whether it can speak. Until then we believe it can.
const QUICK = 0.25;   // A voice that is over this soon after it began never said anything.
const SILENT = 1;     // Some phones never say that a sentence began. After so many seconds it did.
const WEAK_LINE = 300; // Seconds a connection that was too slow for the sound of the server is not tried again. A new connection is another one, so it is tried at once.
const AIR = { before: 0.03, after: 0.06 }; // Seconds of silence the server leaves around each piece, see sound.js there.
const EARLY = 0.03; // Seconds. A word that lights a little before it is heard looks right, one that comes after it does not.
const FASTEST = 1.4, SLOWEST = 0.7; // What the server can do, see "say" in protocol.js.
const OWN_VOICE = 'My own voice is not available right now, so your phone speaks.', SLOW_LINE = 'Your connection is too slow for my own voice, so your phone speaks.';

/** What an iPhone needs to know about our sound. Not tried on any phone, so it stands here alone and can be taken out. @param {'playback'|'play-and-record'|'auto'} type */
export function session(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* Not every browser takes every kind. */ } }

/** A mouth without sound, for phones without a voice: it takes as long as saying the words would. Same shape as speak() in device.js. */
export function silentMouth(text, { onstart, onlevel, onend, speed = 1 } = {}) {
  const words = speech(text), start = now();
  let begun = false;
  const off = onMove((_, t) => { if (!begun) { begun = true; onstart?.(); } const at = (t - start) * speed; if (at > words.seconds + 0.15) end(false); else onlevel?.(words.loud(at)); });
  function end(stopped) { if (!off()) return; onlevel?.(0); onend?.(stopped); }
  return () => end(true);
}

/** Beeko's own voice is chosen, and its file is on its way to the server. It may be ready in the middle of a conversation. */
const coming = (voice) => voice?.by === 'own' && !voice.file?.weak && ['loading', 'checking', 'trying'].includes(voice.file?.state);

/** Who says an answer: 'own', 'service' or 'phone'. voice: the settings of the server. ready: what it answered last when somebody was about to listen, null before
 *  it answered. asked: seconds since it was asked. slow: the connection was too slow for its sound a moment ago. lang: the language of the answer */
export function whoSpeaks({ voice, online = true, ready = null, asked = Infinity, slow = false, lang = 'en' }) {
  const by = chosen(voice);
  return by && online && !slow && !(by === 'own' && voice.file.later) && LANGUAGES.includes(lang.slice(0, 2).toLowerCase()) && (ready ?? asked < LOADING) ? by : 'phone';
}

/** What is left to say from this part of a sentence on. Another voice that begins in the middle of a thought sounds broken, so it goes back to the last comma, to the place where the piece began that was
 *  heard only half, or to the start of the sentence. from, start: 0 to 1. @returns {{ text: string, from: number }} */
export function restOf(said, from, start = 0) {
  const at = from * said.length + 0.5; if (at > said.length) return { text: '', from: 1 };
  const places = [0, start * said.length, ...[...said.matchAll(/[,;:]\s+(?=\S)|[、，；：]|[.!?]\s+(?=\p{Lu})/gu)].map((found) => found.index + found[0].length)].filter((i) => i <= at), i = Math.round(Math.max(...places));
  return { text: said.slice(i).trimStart(), from: i / said.length };
}

/** When each word on the screen is said. words: seconds in speech(said). time(part): the same seconds for a part of the sentence that was heard, 0 to 1.
 *  pieces: { from, to, seconds } as the sound of the server came. Inside a piece the words keep their weight, and every piece begins exactly where it is heard. */
export function captions(text, { said, parts }) {
  const { words, seconds } = speech(said || ' '), marks = [];
  let at = 0; for (const { text: word, at: t, end } of words) { const i = Math.max(at, said.indexOf(word, at)); marks.push([i, t, end]); at = i + word.length; }
  marks.push([said.length, seconds, seconds]);
  /** Seconds at this character of the spoken sentence. */
  const time = (i) => { const k = marks.findIndex(([to]) => to >= i); if (k < 1) return 0; const [a, s] = marks[k - 1], [b, t] = marks[k]; return s + (t - s) * (i - a) / (b - a || 1); };
  const starts = []; let from = 0;
  for (const { show, say } of parts) {
    const n = forScreen(show).split(/\s+/).filter(Boolean).length;
    for (let k = 0; k < n; k++) starts.push(time(Math.min(said.length, from + say.length * k / n)));
    from += say.length;
  }
  const shown = forScreen(text).split(/\s+/).filter(Boolean).length;
  return { seconds, words: starts.length === shown ? starts : Array.from({ length: shown }, (_, i) => time(said.length * i / shown)),
    time(part, pieces) { const piece = pieces?.findLast((one) => one.from < part || !one.from) ?? { from: 0, to: 1 }, a = time(piece.from * said.length), b = marks.findLast(([i]) => i < piece.to * said.length - 0.5)?.[2] ?? seconds;
      const { before, after } = piece.seconds > 0.3 ? AIR : { before: 0, after: 0 }, long = piece.seconds || 1, x = (part - piece.from) / (piece.to - piece.from || 1) * long, now = a + (b - a) * Math.min(1, Math.max(0, x - before) / (long - before - after));
      return piece.to < 1 ? Math.min(now, time(piece.to * said.length) - 2 * EARLY) : now; } }; // The first word of the next piece waits for that piece.
}

/** The one of the app. It is made when the talk button or the chat appears, not in the tap, and again when the demo begins or ends. */
export function speakingOf(app) { if (app.speaking?.demo !== Boolean(app.demo)) { app.speaking?.close(); app.speaking = createSpeaking(app); } return app.speaking; }

/** app: { hub, prefs, toast? }. speak: another way to say a sentence, with the shape of that in device.js, and then no server is asked, as in the demo. Its on.onat(part) may say how far it is. */
export function createSpeaking(app, { speak = null } = {}) {
  const { hub, prefs } = app, demo = Boolean(app.demo), alone = demo || Boolean(speak), voices = {}, clips = new Map(), mouth = speak ?? ((...all) => (app.device ?? device).speak(...all));
  const weak = {}; // Until when the connection counts as too slow, for each voice of the server.
  let who = null, ready = null, asked = -Infinity, last = null, own = false, told = false, voiceless = false; // who: speaks this answer, null before it is decided. last: the language of the last sentence. own: the own voice was heard in this conversation.
  let cur = null, off = null; const known = new Map(); // cur: the sentence that is being said. known: by its key, what was handed to the server, also ahead.
  const settings = () => hub.state.settings?.voice, online = () => hub.state.link === 'online';
  const pace = () => prefs.get('speed') || 1, home = () => globalThis.navigator?.language || 'en', speaks = ({ lang }) => LANGUAGES.includes(lang.slice(0, 2).toLowerCase());

  // ---- The server ----
  function voiceOf(kind) {
    return voices[kind] ??= serverVoice({ connection: () => hub.line?.() ?? null, kind, on: {
      start(key) { const one = known.get(key); if (one) { one.begun = true; if (cur === one) one.on.onstart?.(); } if (kind === 'own') own = true; },
      piece(key, piece) { const one = known.get(key); if (!one) return; one.pieces = [...one.pieces.filter(({ from }) => from !== piece.from), piece]; one.on.onpiece?.(piece); },
      end(key) { const one = known.get(key); known.delete(key); if (one && one === cur) finish(false); },
      fail(at, why, error) { failed(at, why, error); },
      closed: () => clear(),
    } });
  }
  /** The server cannot go on. Everything before this place was heard. */
  function failed({ key, from, start }, why, error) {
    const one = known.get(key); known.clear();
    if (one?.trial) { one.on.fail?.(error || 'That did not work. Try again.'); if (cur === one) finish(true); return; }
    if (why === 'line' && who) weak[who] = now() + WEAK_LINE;
    who = 'phone'; if (cur?.on.oninstead && !cur.begun) return instead();
    trouble(why);
    if (cur) byPhone(cur, cur.key === key ? from : 0, cur.key === key ? start : 0);
  }
  /** The phone would have to say this one, and that is not wanted. */
  function instead() { const { on } = cur; quiet(); on.oninstead(); }
  function trouble(why) { if (told || cur?.on.oninstead || !['weak', 'service', 'line'].includes(why)) return; told = true; app.toast?.(why === 'line' ? SLOW_LINE : OWN_VOICE); }
  const offs = alone ? [] : [
    hub.hear('awake', (message) => { ready = message.ready; for (const voice of Object.values(voices)) voice.hear(message); if (!ready) trouble(message.why); }),
    ...['saying', 'unsaid'].map((type) => hub.hear(type, (message) => { for (const voice of Object.values(voices)) voice.hear(message); })),
    hub.follow((state) => state.link, (link, before) => {
      if (before === undefined) return;
      if (before === 'online') { own ||= awaited && ready && chosen(settings()) === 'own'; ready = null; asked = -Infinity; for (const kind in weak) delete weak[kind]; for (const voice of Object.values(voices)) voice.lost(); } else if (link === 'online' && (cur || off || awaited)) me.wake();
    }),
    hub.follow((state) => chosen(state.settings?.voice), (by, before) => { if (before !== undefined && by && awaited) me.wake(); }), // The voice arrived in the middle of a conversation, so the next answer has it.
  ];

  // ---- The clips that came with the app ----
  /** The sound of a fixed sentence, when it is here already. */
  const clip = ({ text, lang }) => (lang.startsWith('en') && clips.get(clipOf(text, settings()?.voice || 'beeko'))) || undefined;
  /** About 190 kB for one voice. They are made ready before they are needed, at the rate of the own voice, so that they go through the same sound card. */
  function bring() {
    const voice = settings()?.voice || 'beeko', { rate } = KINDS.own; if (chosen(settings()) !== 'own' || !globalThis.OfflineAudioContext) return;
    for (const url of new Set(Object.values(LINES).map((text) => clipOf(text, voice)))) if (url && !clips.has(url)) {
      clips.set(url, null);
      fetch(url).then(async (answer) => { if (!answer.ok) throw new Error(url); return new OfflineAudioContext(1, 1, rate).decodeAudioData(await answer.arrayBuffer()); }).then((sound) => clips.set(url, sound.getChannelData(0)), () => clips.delete(url));
    }
  }

  // ---- One sentence ----
  function make({ key, text, lang, pause, exact }) {
    const found = lang ?? (clipOf(text, 'beeko') ? 'en' : langOf(text, last ?? home())), tongue = home().startsWith(found) ? home() : found, { say, parts } = forEar(text, { lang: tongue, ...(exact && { exact }) }), said = fit(say);
    last = found;
    return { key, text, lang: tongue, said, pause, model: captions(text, { said, parts }), pieces: [], begun: false, on: {} };
  }
  /** Hands a sentence to the server, once. */
  function give(one, kind) {
    if (known.has(one.key)) return;
    known.set(one.key, one); const speed = Math.min(FASTEST, Math.max(SLOWEST, pace())), sound = kind === 'own' && (speed === 1 || one.gone) ? clip(one) : undefined;
    voiceOf(kind).add({ key: one.key, text: one.said, lang: one.lang.slice(0, 40), ...(speed !== 1 && { speed }), ...(one.pause && { pause: one.pause }), ...(sound && { sound }) });
  }
  function byServer(one, kind) {
    const [first] = known.keys(), had = known.has(one.key);
    if (first !== undefined && first !== one.key) { known.clear(); if (had) known.set(one.key, one); voiceOf(kind).keep(had ? [one.key] : []); } // Something else was to come first, and is not wanted any more.
    one.by = kind; run(one); give(one, kind);
  }
  function byPhone(one, part = 0, start = 0) {
    const { text, from } = restOf(one.said, part, start), mine = {}, speed = pace(), long = speech(text || ' ').seconds / speed;
    one.by = voiceless ? 'silent' : 'phone'; one.mine = mine; one.from = from; one.at = null; one.pieces = [{ from, to: 1, seconds: long }];
    run(one);
    if (!text) return void finish(false);
    one.since = now(); one.late = one.since + long * 2.4 + 6; one.long = long; one.began = null; one.on.onpiece?.(one.pieces[0]);
    const still = (fn) => (...all) => { if (cur === one && one.mine === mine) fn(...all); }, lang = one.plain ? home() : one.lang, own = lang === home();
    const stop = (voiceless ? silentMouth : mouth)(text, { speed, lang, voice: (own && prefs.get('voice')) || undefined, // It was chosen among the voices for the language of this phone.
      onstart: still(() => begun(one)), onat: still((v) => { begun(one); one.at = v; }), onlevel: still((v) => one.on.onlevel?.(v)),
      onend: still((stopped) => {
        if (!stopped || voiceless || now() - one.since >= QUICK || document.hidden) return finish(stopped);
        if (!own) { one.plain = true; return byPhone(one, part, start); } // It has no voice for this language. Its usual one is better than none.
        if (!one.on.onvoiceless) return finish(true);
        voiceless = true; one.on.onvoiceless(); if (cur === one) byPhone(one, part, start); // This phone says that it can speak, and cannot.
      }) });
    if (cur === one && one.mine === mine) one.stop = stop ?? (() => {});
  }
  function begun(one, at = now()) { one.began ??= at; if (one.begun) return; one.begun = true; one.on.onstart?.(); }
  function run(one) {
    cur = one; off ??= onMove((_, t) => {
      if (!cur) return;
      if (cur.by === 'own' || cur.by === 'service') return void cur.on.onlevel?.(voices[cur.by].level);
      if (cur.began === null && t - cur.since > SILENT) begun(cur, cur.since);
      if (cur && t > cur.late) { cur.mine = null; cur.stop?.(); finish(false); } // Some browsers forget to say that they are done.
    });
  }
  function over() { cur = null; off?.(); off = null; }
  function finish(stopped) { const one = cur; if (!one) return; over(); one.on.onlevel?.(0); one.on.onend?.(stopped); if (!cur && known.size) { known.clear(); for (const kind in voices) voices[kind].keep([]); } }
  function quiet() { const one = cur; over(); known.clear(); for (const kind in voices) voices[kind].stop(); if (one) { one.mine = null; one.stop?.(); one.on.onlevel?.(0); } }

  /** Somebody else wants to speak. Whoever was speaking hears that it was stopped. */
  function clear() { const one = cur; quiet(); one?.on.onend?.(true); }

  let awaited = false; // A conversation is open, so the server should be ready.
  const me = {
    demo,
    /** A conversation begins, or an answer is read. All that needs a tap is opened here, in the tap itself: the sound card, and the voice of the phone. */
    open() {
      session('playback');
      const kind = !alone && (chosen(settings()) ?? (coming(settings()) && 'own')); if (kind) Promise.resolve(voiceOf(kind).open()).catch(() => {});
      if (!alone) (app.device ?? device).warm?.();
    },
    /** A conversation begins: the clips are brought, and what was said about the voice of the server may be said again. */
    begin() { clear(); awaited = true; told = own = false; last = who = null; if (!alone) { bring(); me.wake(); } },
    end() { awaited = false; quiet(); for (const kind in voices) voices[kind].rest(); session('auto'); },
    /** Somebody is about to listen. The server loads the voice, which takes about a second. */
    wake() { const kind = !alone && chosen(settings()); if (!kind || !online()) return false; asked = now(); if (awaited) bring(); return voiceOf(kind).wake(); },
    /** A new answer begins: who speaks is decided again, with its first sentence. */
    answer() { who = null; for (const kind in voices) voices[kind].answer(); },
    /** Says one sentence of this answer. text as it is written, forEar() happens here. lang: when it is known. pause: seconds of silence after it. exact: a warning or a
     *  question, nothing in it is rounded. onend(stopped) comes once, but not after hush() or stop(). onvoiceless(): this phone has no voice after all, and the words are
     *  only shown from now on. Without it such a sentence ends as stopped. oninstead(): the server cannot say it, and nothing was heard yet. With it the phone never begins. @returns {() => void} stop */
    speak(item, on = {}) {
      if (cur) clear();
      const one = known.get(item.key) ?? make(item), gone = one.text === LINES.gone;
      one.on = on; if (one.begun) queueMicrotask(() => { if (cur === one) on.onstart?.(); });
      if (gone && !alone && clip({ ...one, gone }) && (own || (ready && chosen(settings()) === 'own'))) { one.gone = true; byServer(one, 'own'); } // The server cannot say this one. So it is always the clip in a conversation with this voice.
      else {
        who ??= alone ? 'phone' : whoSpeaks({ voice: settings(), online: online(), ready, asked: now() - asked, slow: weak[chosen(settings())] > now(), lang: one.lang });
        if (who !== 'phone' && !speaks(one)) { who = 'phone'; known.clear(); for (const kind in voices) voices[kind].keep([]); }
        if (who !== 'phone') byServer(one, who); else if (on.oninstead) { cur = one; instead(); } else byPhone(one);
      }
      return () => { if (cur === one) quiet(); };
    },
    /** What comes next in this answer, so that there is no silence between two sentences. At most two are asked for. What was asked for and is not in the list any more is not said. */
    prepare(items) {
      if (!cur || cur.by !== who || cur.gone || who === 'phone') return;
      const next = []; for (const item of items.slice(0, 2)) { const one = known.get(item.key) ?? make(item); if (!speaks(one)) break; next.push(one); }
      const keys = [cur.key, ...next.map(({ key }) => key)]; for (const key of [...known.keys()]) if (!keys.includes(key)) known.delete(key);
      voices[who].keep(keys); for (const one of next) give(one, who);
    },
    /** Quiet now. Returns { key, part }: the sentence that was being said, and how far it was heard, from 0 to 1. */
    hush() { const at = me.at(); quiet(); return at; },
    at() {
      if (!cur) return null;
      if (cur.by === 'own' || cur.by === 'service') { const at = voices[cur.by].at(); if (at?.key === cur.key) cur.part = at.part; return { key: cur.key, part: cur.part ?? 0 }; }
      return { key: cur.key, part: cur.at ?? (cur.began === null ? cur.from : cur.from + (1 - cur.from) * Math.min(1, (now() - cur.began) / cur.long)) };
    },
    /** How many words of the sentence on the screen have been said by now. */
    get lit() {
      if (!cur?.begun) return 0;
      const t = cur.model.time(me.at().part, cur.pieces) + EARLY, i = cur.model.words.findIndex((at) => at > t); return i < 0 ? cur.model.words.length : i;
    },
    duck(yes) { for (const kind in voices) voices[kind].duck(yes); },
    get how() { const by = cur?.by ?? who ?? 'phone'; return by === 'phone' && voiceless ? 'silent' : by; },
    /** Lets a voice of the service say one sentence, before it is chosen. on: { onlevel, onat, onend(stopped), fail(error) }. Returns stop(). Call it in the tap. */
    try(voice, on = {}) {
      clear();
      const one = { key: `try ${now()} ${Math.random()}`, trial: true, by: 'service', pieces: [], begun: false, model: { words: [], time: () => 0 }, on: { ...on, onlevel: (v) => { on.onlevel?.(v); const { part } = me.at() ?? {}; if (part) on.onat?.(part); }, onend(stopped) { if (!stopped) on.done?.(); on.onend?.(stopped); } } };
      const talker = voiceOf('service'); session('playback'); Promise.resolve(talker.open()).catch(() => {}); known.set(one.key, one); run(one); talker.add({ key: one.key, text: SAMPLE, voice });
      return () => { if (cur === one) quiet(); };
    },
    close() { offs.forEach((fn) => fn()); quiet(); for (const kind in voices) voices[kind].close(); },
  };
  if (!alone) hub.trySay = me.try;
  return me;
}
