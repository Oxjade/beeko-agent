// The first minute of the voice: Beeko is heard, and one button brings that voice to the server. It is a step of the welcome, between connecting and
// choosing an AI, or for a phone that is connected already one sheet: after the first conversation, or when "Read answers aloud" is switched on for the
// first time. Never between a tap on the microphone and listening, and only once on each phone. Later it says that the voice is ready.
import { BEEKO, clipOf } from '../../shared/lines.js';
import { VOICES } from '../../shared/voices.js';
import { after } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { el } from './dom.js';
import { headline } from './headline.js';
import { button } from './parts.js';
import { lastFound, megabytes } from './pages/voice-words.js';
import { soundOf } from './sound.js';
import { listenButton, listener } from './voice-pick.js';

const TITLE = 'This is my voice.', HER = VOICES[0].id, AGAIN = 1500; // Milliseconds until it looks again whether this is a good moment.

/** Whether it is time to ask. Pure. */
export const isFirst = ({ met, voice, link }) => !met && link === 'online' && voice?.by === 'phone' && voice.file.state === 'none' && voice.file.size > 0 && !voice.file.weak; // Without a size this server cannot load a voice yet.

const whole = (words) => words.replaceAll(' ', '\u00A0'); // A small phone breaks the line between the two sentences and nowhere else.
/** What the step and the sheet have in common. done() is called once it is answered. */
function offer(app, done) {
  const { hub, prefs } = app, ears = listener(app), url = clipOf(BEEKO.hello, HER), { size } = hub.state.settings.voice.file;
  soundOf(app).bring(url); // Before the tap: a phone allows sound only in that moment.
  const hear = listenButton(ears, (on) => soundOf(app).clip(url, on));
  const use = button(`Use my voice. ${whole(`${megabytes(size)} for your server.`)}`, async () => {
    use.wait(loader('bee', { label: 'Asking your server', size: 44 }));
    const saved = await hub.setVoice({ by: 'own', voice: HER }), result = saved.ok ? await hub.voiceFile('load') : saved;
    use.wait(null);
    if (!result.ok) return app.toast(result.error, { bad: true });
    app.device.buzz('done'); waitForVoice(app); over(); done();
  });
  const over = () => { ears.stop(); prefs.set('met', true); };
  return { hear, use, over, told: el('p', {}, el('span', {}, `It will be made on ${app.called()}.`), ' ', el('span', {}, 'No voice service gets the text.')), not: button('Not now', () => { over(); done(); }, 'plain'), end() { ears.stop(); hear.remove(); } };
}

/** The step in the welcome. done() goes on to the next one. */
export function firstVoice(app, done) {
  const { hear, use, not, told, end } = offer(app, done), title = headline(TITLE, { delay: 200 });
  const later = (node, ms) => { node.classList.add('later'); node.style.animationDelay = `${ms}ms`; return node; };
  return {
    el: el('section.screen.first-voice', { 'aria-label': 'My voice' }, el('div.orb'), el('div.greet', {}, title, later(told, 420)), later(el('div.hear-row', {}, hear.el), 540), el('div.foot', {}, later(use, 660), later(not, 740))),
    focus: title, hide: end, remove: end,
  };
}

/** The same as a sheet. */
export function askVoice(app) {
  const { hear, use, not, told, over, end } = offer(app, () => sheet.close('answered'));
  told.className = 'soft';
  const sheet = app.sheet({ title: TITLE, kind: 'first-voice', onclose() { over(); end(); }, children: [told, hear.el, use, not] });
  return sheet;
}

/** Goes on to next(), and before that shows the step where it belongs. */
export function welcomeVoice(app, next) {
  const { settings, link } = app.hub.state;
  if (!isFirst({ met: app.prefs.get('met'), voice: settings?.voice, link })) return next();
  return app.open('first-voice', firstVoice(app, next), { under: 'all', kind: 'fade' });
}

// ---- When it is there ----

let waiting = null;
/** Says once that the voice is ready: when it is, the app is in front, nobody talks and no card is open. The phone remembers that it was promised, so main.js calls this at the start as well when prefs.get('awaited') is true.
 *  Not in the demo: its voice came with the app. */
export function waitForVoice(app) {
  const { hub, prefs } = app;
  if (app.demo) return null;
  prefs.set('awaited', true);
  if (waiting) return waiting;
  let soon = null, off = null;
  const mine = waiting = { end }, over = () => waiting !== mine;
  function end() { off?.(); soon?.(); document.removeEventListener('visibilitychange', look); if (!over()) waiting = null; }
  const tell = (...all) => { prefs.set('awaited', false); end(); app.toast(...all); };
  function look() {
    if (over()) return;
    soon?.(); soon = null;
    const { settings, link } = hub.state, voice = settings?.voice;
    if (link !== 'online' || !voice || app.demo) return; // It looks again when something arrives, also after a look at the demo.
    const { state, error, weak } = voice.file, there = state === 'ready';
    if (voice.by !== 'own') { prefs.set('awaited', false); return end(); } // Somebody chose another voice in the meantime.
    if (!there && !weak && !error) return;
    if (document.hidden || app.talk.active || app.root.classList.contains('typing') || ['sheet', 'call', 'handshake'].includes(app.places.top)) { soon = after(AGAIN, look); return; }
    const seen = app.places.top === 'voice'; // That page says in full why it did not work.
    if (weak || !there) return seen ? (prefs.set('awaited', false), end()) : tell(weak ? `My voice cannot be made on ${app.called()}.` : 'The download of my voice stopped.', { action: 'See why', onaction: () => app.go('voice') });
    app.orb.happy(); app.device.buzz('done');
    soundOf(app).bring(readyClip(voice.voice));
    tell('My voice is ready.', { action: 'Listen', seconds: 12, onaction: () => firstWords(app) });
  }
  document.addEventListener('visibilitychange', look);
  off = hub.watch(look); // It is called at once as well, and may be over by now.
  if (over()) end();
  return mine;
}
const readyClip = (id) => clipOf(BEEKO.ready, id) ?? `voices/${id}.mp3`;
/** The first thing the server says itself is something true about it. Without such a thing, or when the server cannot speak at this moment, it is the clip. */
export function firstWords(app) {
  const { state } = app.hub, { voice, file } = state.settings.voice, { speaking } = app, text = lastFound(state.jobs);
  listener(app).play({ at() {} }, (on) => {
    const clip = () => soundOf(app).clip(readyClip(voice), on); let stop = null;
    if (!text || !speaking || app.demo || file.later) return clip();
    soundOf(app).wake(); // The server may refuse a moment later, and a phone allows sound only in the tap.
    speaking.open(); speaking.answer(); if (!speaking.wake()) return clip();
    const own = speaking.speak({ key: 'first words', text, lang: 'en' }, { ...on, oninstead() { stop = clip(); } }); // The phone would say it. That is not the voice that was promised.
    stop ??= own;
    return () => stop();
  });
}
