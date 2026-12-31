// Choosing a voice by ear: a line with a big play button for the page "Voice", and the one large button of the first time.
import { SAMPLE } from '../../shared/lines.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { soundOf } from './sound.js';
import { now as time } from '../../look/motion.js';
import { speech, voiceLine as wave } from '../../look/voice.js';

let count = 0;
export const newGroup = () => `v${++count}`;

/**
 * One voice. The button on the left plays it, the rest of the line chooses it and plays it too.
 * group      the same name for all lines of which only one can be chosen
 * start(on)  begins to play and returns stop(). on has onlevel, onat and onend
 */
export function voiceLine(ears, { group, name, text, chosen = false, start, onpick }) {
  const play = el('button.listen', { type: 'button', onclick: () => (playing ? ears.stop() : ears.play(line, start)) }, icon('play', 24));
  const radio = el('input', { type: 'radio', name: group, checked: chosen, onchange: () => { onpick(); ears.play(line, start); } });
  const title = el('b', {}, name), small = el('small', {}, text);
  const whole = el('div.row-line.a-voice', {}, play, el('label.hit', {}, radio, el('span.words', {}, title, small)), el('i.tick', { 'aria-hidden': 'true' }, icon('check', 22)));
  let playing = false;
  const line = {
    el: whole,
    /** null when it is quiet, otherwise how far it is, from 0 to 1. */
    at(v) {
      play.style.setProperty('--at', (v ?? 0).toFixed(3));
      if (playing === (v !== null) && play.hasAttribute('aria-label')) return;
      playing = v !== null;
      whole.classList.toggle('sounds', playing);
      play.replaceChildren(icon(playing ? 'stop' : 'play', 24)); say();
    },
    choose(on) { radio.checked = on; },
    show(now, more) { title.textContent = name = now; small.textContent = more; say(); },
  };
  const say = () => play.setAttribute('aria-label', playing ? `Stop ${name}` : `Listen to ${name}`);
  line.at(null);
  return line;
}

/** The first time there is one voice and one button. The word on it gives way to the line of the voice. start(on) as above. */
export function listenButton(ears, start) {
  const sign = el('i.listen', {}, icon('play', 26)), said = el('span.hear-word', {}, 'Listen'), line = wave({ bars: 33 }).who('beeko');
  const whole = el('button.hear', { type: 'button', 'aria-label': 'Listen', onclick: () => (playing ? ears.stop() : ears.play(me, start)) }, sign, el('span.hear-room', {}, said, line.el));
  let playing = false;
  const me = {
    el: whole, level: (v) => line.level(v),
    at(v) {
      sign.style.setProperty('--at', (v ?? 0).toFixed(3));
      if (playing === (v !== null)) return;
      playing = v !== null;
      whole.classList.toggle('sounds', playing); whole.setAttribute('aria-label', playing ? 'Stop' : 'Listen');
      sign.replaceChildren(icon(playing ? 'stop' : 'play', 26));
      if (!playing) line.level(0);
    },
    remove: () => line.remove(),
  };
  return me;
}

/** Only one voice can be heard at a time, and Beeko speaks along. */
export function listener(app) {
  let now = null;
  const over = (mine) => { if (now !== mine) return; now = null; mine.line.at(null); app.orb.tell(); app.orb.level(0); };
  const stop = () => { const old = now; if (!old) return; over(old); old.stop?.(); };
  return {
    stop,
    play(line, start) {
      stop();
      const mine = now = { line };
      line.at(0); app.orb.tell('speaking');
      const end = start({ onlevel(v) { if (now === mine) { app.orb.level(v); line.level?.(v); } }, onat: (v) => now === mine && line.at(Math.min(1, v)), onend: () => over(mine) });
      if (now === mine) mine.stop = end; else end?.();
    },
  };
}

/** One of Beeko's own voices, as the short clip that comes with the app. It sounds before anything was downloaded. */
export function ownClip(app, id) {
  const url = `voices/${id}.mp3`;
  soundOf(app).bring(url);
  return (on) => soundOf(app).clip(url, { speed: app.prefs.get('speed'), ...on });
}

/** The voice of the phone says the same. How far it is it does not tell, so that is guessed from the words. */
export const phoneClip = (app) => ({ onat, onlevel, onend }) => {
  const speed = app.prefs.get('speed'), long = speech(SAMPLE).seconds / speed, began = time();
  return app.device.speak(SAMPLE, { voice: app.prefs.get('voice') || undefined, speed, onlevel: (v) => { onlevel(v); onat(Math.min(0.97, (time() - began) / long)); }, onend });
};
/** A voice of a service. The server says the sentence with the saved key and sends the sound here, see try() in speaking.js. */
export const serviceClip = (app, voice) => (on) => app.hub.trySay(voice(), { ...on, fail: (error) => app.toast(error, { bad: true }) });
