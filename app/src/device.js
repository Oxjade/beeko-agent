// Everything that differs between a browser and the phone app. No other file asks where it runs.
//
// The phone app has one plugin of our own, called "Phone". Both sides follow these names and values exactly.
// Every method takes one object and gives a promise. A method that fails rejects with one of the codes below in `code`.
//
//   get({ key }) -> { value: string|null }        set({ key, value })        remove({ key })        Keychain or Keystore
//   canListen({ lang }) -> { ok, why?: 'none'|'denied'|'language', sends: 'google'|'apple'|'other'|null }   never asks for permission
//   listen({ lang })              asks for permission when needed, resolves when the microphone is open. One at a time
//     codes 'denied', 'none', 'language', 'busy', 'failed'
//     events 'heard' { text, final }      everything heard since listen(), each time it grows
//            'level' { value }            0 to 1, about 20 times a second
//            'listened' { text, why }     exactly once, after 'silence', 'stopped' or 'failed'
//   stopListening()               'listened' still comes, with why 'stopped'
//   speak({ id, text, lang, voice?, speed })      puts a sentence in the queue. speed 1 is normal, 0.5 to 2
//     events 'speaking' { id, value }     how loud, 0 to 1, about 20 times a second
//            'spoken' { id, stopped }     exactly once for every id, also when it was stopped or failed
//   stopSpeaking()                empties the queue
//   keepAwake({ on })             the screen does not go dark by itself while on is true. See awake.js
//   voices({ lang }) -> { voices: [{ id, name, lang }] }
//   canConfirm() -> { ok, by: 'finger'|'face'|'code'|null }
//   confirm({ reason }) -> { ok, why?: 'cancelled'|'none'|'failed' }      none: the phone has no lock at all
//   writeFile({ name, data, from }) -> { path }   data is base64. from 0 starts a new file in the app's own cache, else it is added
//   openFile({ path, type, name }) -> { ok }      ok is false when no app on the phone opens this kind
//   shareFile({ path, type, name }) -> { ok }
//   openSettings()                the page of this app in the phone's settings, for a permission that was refused
//   paste() -> { text }           only on Android
//
// lang is like 'en' or 'pt-BR'.
//
// Newer parts have a plugin of their own, and an app without it goes on as before: has('Keys') says whether it is there.
//   Keys   make({ challenge, reason }) -> { spki }     sign({ key, text, reason }) -> { sig }     remove()       the finger key, see Keys.java and sign.js
//   Push   rings when the app is closed         Lend   a place, a photo, a contact or days of the calendar, each only when asked
import { onMove } from '../../look/motion.js';

export const kind = globalThis.androidBridge ? 'android' : globalThis.webkit?.messageHandlers?.bridge ? 'ios' : 'web';
const web = kind === 'web';
const plugins = {};
let loading = null; // Kept, because a new import() waits for a free moment of the page, and "stop" has to reach the phone at once.
// In a wrapper, because a plugin answers to every name, also to "then".
const plugin = async (name) => { const { registerPlugin } = await (loading ??= import('@capacitor/core')); return { it: plugins[name] ??= registerPlugin(name) }; };
/** Asks a plugin of our own. data is one object, and so is the answer. */
export const native = async (name, method, data) => (await plugin(name)).it[method](data);
/** The shell writes this list before the page starts. Capacitor's own answer is always no until its code is loaded. */
export const has = (name) => !web && Boolean(globalThis.Capacitor?.PluginHeaders?.some((one) => one.name === name));
const call = (name, options) => native('Phone', name, options);
const lang = () => globalThis.navigator?.language || 'en';

export function phoneName() {
  if (kind === 'ios') return /iPad/.test(navigator.userAgent) ? 'iPad' : 'iPhone';
  if (kind === 'android') return 'Android phone';
  const who = navigator.userAgent, browser = /Edg/.test(who) ? 'Edge' : /Firefox|FxiOS/.test(who) ? 'Firefox' : /Chrome|CriOS/.test(who) ? 'Chrome' : /Safari/.test(who) ? 'Safari' : 'browser';
  const on = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Macintosh/, 'Mac'], [/Windows/, 'Windows'], [/Linux/, 'Linux']].find(([test]) => test.test(who))?.[1];
  return on ? `${on}, ${browser}` : 'Phone browser';
}

// ---- Small things to remember ----

export const saved = web ? {
  async get(key) { try { return JSON.parse(localStorage.getItem(`beeko:${key}`) ?? 'null'); } catch { return null; } },
  async set(key, value) { try { localStorage.setItem(`beeko:${key}`, JSON.stringify(value)); } catch { /* A private window. It works until the tab is closed. */ } },
  async remove(key) { try { localStorage.removeItem(`beeko:${key}`); } catch { /* As above. */ } },
} : {
  async get(key) { try { return JSON.parse((await call('get', { key })).value ?? 'null'); } catch { return null; } },
  set: (key, value) => call('set', { key, value: JSON.stringify(value) }),
  remove: (key) => call('remove', { key }),
};

// ---- Listening ----

const Listener = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
const cannot = {
  none: 'This phone cannot turn speech into text.',
  browser: 'This browser cannot listen. Chrome and Safari can.',
  open: 'Browsers allow the microphone only over HTTPS, and this page has none. The guide shows two ways: your own domain, or Tailscale.',
  denied: `The microphone is switched off for this ${web ? 'page. Tap the sign next to the address at the top of your browser and allow it.' : 'app. Allow it in the settings of your phone.'}`,
  language: 'This phone cannot listen in your language yet.',
  busy: 'Something else is using the microphone.',
  failed: 'I could not hear that. Try again.',
};
const trouble = (why) => ({ why: cannot[why] ? why : 'failed', text: cannot[why] ?? cannot.failed });

/** @returns {Promise<{ ok: boolean, why?: string, text?: string, sends: 'google'|'apple'|'microsoft'|'other'|null }>} text says why not, for the person.
 *  sends: who gets the sound when it does not stay on the phone. */
export async function canListen() {
  if (!web) { try { const can = await call('canListen', { lang: lang() }); return { sends: null, ...can, ...(!can.ok && trouble(can.why ?? 'none')) }; } catch { return { ok: false, sends: null, ...trouble('none') }; } }
  if (!Listener) return { ok: false, sends: null, ...trouble('browser') };
  if (!globalThis.isSecureContext) return { ok: false, sends: null, ...trouble('open') };
  const who = navigator.userAgent;
  return { ok: true, sends: /Edg/.test(who) ? 'microsoft' : /Chrome|CriOS|Android/.test(who) ? 'google' : 'apple' };
}

/** Listens until the person is silent. Returns stop(). Exactly one of onend(text) and onerror({ why, text }) is called at the end.
 *  @param {{ onlevel?: (v: number) => void, onwords?: (text: string, final: boolean) => void, onend?: (text: string) => void, onerror?: (problem: { why: string, text: string }) => void, lang?: string }} on */
export function listen(on) {
  let over = false;
  const end = (kind_, value) => { if (over) return; over = true; stop(); on.onlevel?.(0); if (kind_ === 'end') on.onend?.(value); else on.onerror?.(trouble(value)); };
  let stop = () => {};
  if (web) listenInBrowser(on, end, (fn) => { stop = fn; }); else listenOnPhone(on, end, (fn) => { stop = fn; });
  return () => stop();
}
async function listenOnPhone(on, end, stops) {
  const offs = [];
  stops(() => { if (offs.length) call('stopListening').catch(() => {}); });
  const clear = () => offs.splice(0).forEach((off) => off.remove());
  try {
    const { it: Phone } = await plugin('Phone');
    offs.push(await Phone.addListener('heard', ({ text, final }) => on.onwords?.(text, final)), await Phone.addListener('level', ({ value }) => on.onlevel?.(value)),
      await Phone.addListener('listened', ({ text, why }) => { clear(); if (why === 'failed' && !text) end('error', 'failed'); else end('end', text); }));
    await Phone.listen({ lang: on.lang ?? lang() });
  } catch (error) { clear(); end('error', error?.code ?? 'failed'); }
}
function listenInBrowser(on, end, stops) {
  if (!Listener) return void end('error', 'browser');
  const ear = new Listener();
  let text = '', loud = 0, target = 0;
  Object.assign(ear, { lang: on.lang ?? lang(), interimResults: true, continuous: false });
  // Browsers do not say how loud it is, so the line follows the words as they come in.
  const off = onMove((dt, t) => { target *= 1 - 2.6 * dt; loud += (target * (0.6 + 0.4 * Math.sin(t * 13 + 2 * Math.sin(t * 3.7))) - loud) * Math.min(1, dt * 14); on.onlevel?.(loud); });
  ear.onspeechstart = () => { target = 0.7; };
  ear.onresult = ({ results }) => { text = [...results].map((result) => result[0].transcript).join(' ').replace(/\s+/g, ' ').trim(); target = 0.95; on.onwords?.(text, results[results.length - 1].isFinal); };
  ear.onerror = ({ error }) => { off(); if (error === 'no-speech' || error === 'aborted') end('end', text); else end('error', { 'not-allowed': 'denied', 'service-not-allowed': 'denied', 'audio-capture': 'none', 'language-not-supported': 'language' }[error] ?? 'failed'); };
  ear.onend = () => { off(); end('end', text); };
  stops(() => { try { ear.stop(); } catch { /* It never started. */ } });
  try { ear.start(); } catch { off(); end('error', 'busy'); }
}

// ---- Speaking ----

/** Can this phone speak at all? */
export const canSpeak = !web || Boolean(globalThis.speechSynthesis);
let count = 0, quiet = 0; // quiet: how often it was stopped.
/** A browser on a phone speaks only when it was asked to in a tap. So this is called in the tap, and the sentence may come later. */
export function warm() { const mouth = web && globalThis.speechSynthesis; if (mouth && !mouth.speaking) mouth.speak(new SpeechSynthesisUtterance('')); }
/** Keeps the screen of a phone from going dark by itself. In a browser there is another way, see awake.js. */
export const keepAwake = web ? null : (on) => call('keepAwake', { on }).catch(() => {});
/** Speaks one sentence after those that are still waiting. Returns stop(), which also empties the queue. onstart() when it begins to sound, as far as the phone says so. onend(stopped) is called exactly once.
 *  @param {string} text @param {{ onstart?: () => void, onlevel?: (v: number) => void, onend?: (stopped: boolean) => void, voice?: string, speed?: number, lang?: string }} [on] */
export function speak(text, { onstart, onlevel, onend, voice, speed = 1, lang: tongue = lang() } = {}) {
  let over = false, off = () => {}, start = () => { start = () => {}; onstart?.(); };
  const turn = quiet, id = `s${++count}`, end = (stopped) => { if (over) return; over = true; off(); onlevel?.(0); onend?.(stopped); };
  if (!web) {
    const offs = [];
    off = () => offs.splice(0).forEach((item) => item.remove());
    (async () => {
      const { it: Phone } = await plugin('Phone');
      offs.push(await Phone.addListener('speaking', (event) => { if (event.id === id) { start(); onlevel?.(event.value); } }), await Phone.addListener('spoken', (event) => event.id === id && end(event.stopped)));
      if (turn !== quiet) end(true); // It was still on its way when somebody stopped it, so it was not in the queue of the phone yet.
      if (over) return off();
      await Phone.speak({ id, text, lang: tongue, speed, ...(voice && { voice }) });
    })().catch(() => end(true));
    return () => { quiet += 1; call('stopSpeaking').catch(() => {}); end(true); };
  }
  const mouth = globalThis.speechSynthesis;
  if (!mouth) { queueMicrotask(() => end(true)); return () => {}; }
  const words = new SpeechSynthesisUtterance(text);
  Object.assign(words, { rate: speed, lang: tongue });
  const chosen = voice && mouth.getVoices().find((item) => item.voiceURI === voice);
  if (chosen) words.voice = chosen;
  let push = 0, loud = 0;
  words.onstart = () => { start(); push = 0.8; off = onMove((dt, t) => { push = Math.max(0.45, push - 1.6 * dt); loud += (push * (0.55 + 0.45 * Math.sin(t * 15 + 2.2 * Math.sin(t * 4.1))) - loud) * Math.min(1, dt * 16); onlevel?.(loud); }); };
  words.onboundary = () => { push = 1; };
  words.onend = () => end(false);
  words.onerror = () => end(true);
  mouth.speak(words);
  return () => { mouth.cancel(); end(true); };
}
/** @returns {Promise<{ id: string, name: string, lang: string }[]>} voices for this language, best first */
export async function voices(tongue = lang()) {
  const short = tongue.slice(0, 2).toLowerCase();
  if (!web) return (await call('voices', { lang: tongue }).catch(() => ({ voices: [] }))).voices;
  const mouth = globalThis.speechSynthesis;
  if (!mouth) return [];
  if (!mouth.getVoices().length) await new Promise((done) => { mouth.addEventListener('voiceschanged', done, { once: true }); setTimeout(done, 800); });
  return mouth.getVoices().filter((item) => item.lang.toLowerCase().startsWith(short)).sort((a, b) => b.localService - a.localService).map((item) => ({ id: item.voiceURI, name: item.name.replace(/\s*\(.*\)$/, ''), lang: item.lang }));
}

// ---- The phone's own lock ----

/** What the phone can ask for: 'finger', 'face', 'code' or null. A browser can ask for nothing. */
export const lock = async () => (web ? null : (await call('canConfirm').catch(() => ({ by: null }))).by);
/** Asks for the fingerprint, face or code. True in a browser and on a phone without any lock, because there is nothing to ask for. */
export async function confirm(reason) {
  if (web) return true;
  try { const { ok, why } = await call('confirm', { reason }); return ok || why === 'none'; } catch { return false; }
}
/** Chrome on Android shows the contacts of the phone to a secure page, and the page gets only the one that was chosen. */
export const canPick = web && Boolean(globalThis.isSecureContext && globalThis.navigator?.contacts?.select);
/** A page may see the place and the camera only over HTTPS. A phone can open its own camera for any page. */
const lends = web ? [globalThis.isSecureContext && globalThis.navigator?.geolocation && 'place', (globalThis.navigator?.mediaDevices?.getUserMedia || /Android|iPhone|iPad/.test(globalThis.navigator?.userAgent)) && 'photo'] : [];
/** What this phone can do for Beeko, for "phoneInfo". Whoever adds a way adds its word here. */
export const can = () => [
  'sign', // It has a key of its own, see sign.js.
  (!web || /Android|iPhone|iPad/.test(navigator.userAgent)) && 'open', // Another app of the phone, with a link like sms: or tel:.
  canPick && 'contact', ...(has('Lend') ? ['contact', 'place', 'photo', 'calendar'] : web ? lends : []), has('Push') && 'push',
].filter(Boolean);
export const openSettings = web ? null : () => call('openSettings').catch(() => {});

// ---- Reminders that ring without the computer ----

const number = (id, at) => { let n = 7; for (const c of `${id}${at}`) n = (Math.imul(n, 31) + c.charCodeAt(0)) | 0; return Math.abs(n) || 1; };
export const notify = {
  /** Sets the phone's own notifications to these reminders and no others. Returns those that rang since the last time, for hub.shown().
   *  @param {{ id: string, at: number, text: string }[]} upcoming @returns {Promise<{ id: string, at: number }[]>} */
  async sync(upcoming, name = 'Beeko') {
    if (web) return [];
    const { LocalNotifications: notes } = await import('@capacitor/local-notifications');
    const before = (await saved.get('rings')) ?? [], time = Date.now(), coming = upcoming.filter((item) => item.at > time + 2000).slice(0, 40);
    if (coming.length && (await notes.checkPermissions()).display !== 'granted' && (await notes.requestPermissions()).display !== 'granted') return [];
    const wanted = new Set(coming.map((item) => number(item.id, item.at)));
    const gone = before.filter((item) => item.at > time && !wanted.has(number(item.id, item.at)));
    if (gone.length) await notes.cancel({ notifications: gone.map((item) => ({ id: number(item.id, item.at) })) });
    // Android only rings on the minute when the person allows it. Asking for that here would open the settings at every change, so it rings a little late instead.
    const isExactNotification = kind !== 'android' || (await notes.checkExactNotificationSetting()).exact_alarm === 'granted';
    if (coming.length) await notes.schedule({ notifications: coming.map((item) => ({ id: number(item.id, item.at), title: name, body: item.text, isExactNotification, schedule: { at: new Date(item.at), allowWhileIdle: true } })) });
    await saved.set('rings', coming.map(({ id, at }) => ({ id, at })));
    return before.filter((item) => item.at <= time);
  },
};

/** A small tap under the finger. */
export async function buzz(how = 'light') {
  if (web) { try { navigator.vibrate?.({ light: 8, medium: 18, done: [10, 60, 16] }[how]); } catch { /* Not every browser. */ } return; }
  const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
  if (how === 'done') await Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  else await Haptics.impact({ style: how === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
}

// ---- The camera ----

/** Shows the camera in a video element and looks for a QR code, see camera.js. Returns { stop }, or throws { why: 'denied'|'none'|'open', text }. */
export const scan = async (video, onfound) => (await import('./camera.js')).scan(video, onfound);

// ---- Files ----

const SHOWS = /^(image\/(png|jpeg|gif|webp|avif|bmp)|application\/pdf|text\/plain|audio\/|video\/)/;
const PART = 384 * 1024;
async function put(name, bytes) {
  let path = '';
  for (let from = 0; from === 0 || from < bytes.length; from += PART) {
    let text = '';
    const part = bytes.subarray(from, from + PART);
    for (let i = 0; i < part.length; i += 8192) text += String.fromCharCode(...part.subarray(i, i + 8192));
    ({ path } = await call('writeFile', { name, data: btoa(text), from }));
  }
  return path;
}
function download(name, url) {
  const link = Object.assign(document.createElement('a'), { href: url, download: name, rel: 'noopener' });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** Opens a file. In a browser only kinds that cannot run anything are shown, all others are saved. @returns {Promise<'opened'|'saved'|false>} */
export async function openFile(name, type, bytes) {
  if (!web) { const path = await put(name, bytes); return (await call('openFile', { path, type, name })).ok && 'opened'; }
  const shows = SHOWS.test(type), url = URL.createObjectURL(new Blob([bytes], { type: shows ? type : 'application/octet-stream' }));
  if (shows && globalThis.open(url, '_blank')) { setTimeout(() => URL.revokeObjectURL(url), 60_000); return 'opened'; }
  download(name, url);
  return 'saved';
}
/** @returns {Promise<'shared'|'saved'|false>} false when the person changed their mind */
export async function shareFile(name, type, bytes) {
  if (!web) { const path = await put(name, bytes); return (await call('shareFile', { path, type, name })).ok && 'shared'; }
  const file = new File([bytes], name, { type });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return 'shared'; } catch (error) { if (error?.name === 'AbortError') return false; } }
  download(name, URL.createObjectURL(file));
  return 'saved';
}
/** Browsers keep the clipboard for secure pages, and most of our pages come straight from the computer. There the old way does it. */
export async function copy(text) {
  const { clipboard } = navigator;
  if (clipboard?.writeText) try { await clipboard.writeText(text); return true; } catch { /* It may be refused. */ }
  return copyOld(text);
}
/** Selects the text in a field nobody sees and copies that. It only works right after a tap, so nothing may be awaited before it. */
function copyOld(text) {
  const field = document.createElement('textarea'), before = document.activeElement;
  field.value = text; field.readOnly = true;
  field.style.cssText = 'position: fixed; top: 0; left: 0; opacity: 0; font-size: 16px;';
  field.setAttribute('aria-hidden', 'true');
  document.body.append(field);
  let done = false;
  try { field.focus({ preventScroll: true }); field.setSelectionRange(0, text.length); done = document.execCommand('copy'); } catch { /* No way left. */ }
  field.remove();
  before?.focus?.({ preventScroll: true });
  return done;
}
// The web view of Android never lets a page read what was copied, so there the phone does it.
export const canPaste = kind === 'android' || Boolean(globalThis.navigator?.clipboard?.readText);
export async function paste() { try { return kind === 'android' ? (await call('paste')).text : await navigator.clipboard.readText(); } catch { return null; } }

// ---- The app itself ----

/** The phone opened the app with a link of its own kind, beeko://pair/#<the whole pairing link, encoded>. fn gets the pairing link. Any app
 *  or web page can open such a link, so ask the person before using it. */
export async function onlink(fn) {
  if (web) return;
  const { App } = await import('@capacitor/app');
  App.addListener('appUrlOpen', ({ url }) => {
    const inside = /^beeko:\/\/pair\/?#(.+)$/.exec(url)?.[1];
    if (inside) try { fn(decodeURIComponent(inside)); } catch { /* Not encoded as it should be. */ }
  });
}
const seen = (hidden, fn) => { const change = () => { if (document.hidden === hidden) fn(); }; document.addEventListener('visibilitychange', change); return () => document.removeEventListener('visibilitychange', change); };
/** The app comes back to the front, or leaves it. Both return a function that ends it. */
export const onwake = (fn) => seen(false, fn);
export const onsleep = (fn) => seen(true, fn);
/** Android's back button. fn returns false when there is nothing to go back to, and the app then steps aside. In a browser places.js follows the history. */
export async function onback(fn) {
  if (kind !== 'android') return;
  const { App } = await import('@capacitor/app');
  App.addListener('backButton', () => { if (fn() === false) App.minimizeApp(); });
}
