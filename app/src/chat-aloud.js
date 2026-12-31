// Reads replies aloud: one that was asked for, or every new one while that is switched on. It keeps quiet during a spoken conversation.
// Who speaks is decided in speaking.js, by the same rules as in a conversation: one voice for each answer.
import { canRead } from './who-speaks.js';

let toSpeech = null, heard = null, goTogether = null, speakingOf = null, stayAwake = null; // They come right after the start and not with it, so that the start of the app stays light.
/** Loads how things are said. Before the first tap on "Read aloud", because a phone allows speech only in the moment of a tap. */
export const ear = () => Promise.all([import('./aloud.js'), import('./speaking.js'), import('./awake.js')]).then(([aloud, speaking, awake]) => { toSpeech = aloud.toSpeech; heard = aloud.heard; goTogether = aloud.goTogether; speakingOf = speaking.speakingOf; stayAwake = awake.stayAwake; });

let count = 0;
export function reader(app, { onread = () => {} } = {}) {
  const { device, prefs } = app;
  if (!toSpeech) ear().catch(() => {}); // hear() and toggle() try again when it is needed.
  let id = null, read = 0, silent = null, queue = [], now = null, stop = null, whole = false, so = {}; // now: the sentence that is being said, always the first of queue.
  let last = null, words = '', said = []; // The reply that was read last, its words, and the sentences. A better answer may still come, and only what is new in it is read.

  function next() {
    if (!id) return;
    if (!now) {
      if (!queue.length) { if (whole) end(); return; }
      const one = now = queue[0];
      const quiet = speakingOf(app).speak(one, { onend(stopped) { if (now !== one) return; now = stop = null; queue.shift(); if (stopped) end(); else next(); } });
      if (now !== one) return; // It was over at once, and the next one is being said already.
      stop = quiet;
    }
    speakingOf(app).prepare(queue.slice(1, 3));
  }
  function end() {
    const old = id, quiet = stop;
    id = now = stop = null; queue = []; read = 0; so = {}; whole = false;
    quiet?.();
    if (!old) return;
    stayAwake(false, 'read'); onread(old, false);
  }
  function begin(message) { end(); if (last !== message.id) { last = message.id; said = []; } id = message.id; stayAwake(true, 'read'); speakingOf(app).answer(); speakingOf(app).wake(); onread(id, true); }
  function feed(message, all, better) {
    const { sentences, rest, so: more } = toSpeech(heard(message).slice(read), all, so), fresh = better ? sentences.filter((one) => !said.includes(one)) : sentences;
    so = more; read = heard(message).length - rest.length; words = heard(message);
    whole ||= all;
    const items = !said.length && goTogether(fresh[0] ?? '', fresh[1]) ? [`${fresh[0]} ${fresh[1]}`, ...fresh.slice(2)] : fresh;
    said.push(...fresh); queue.push(...items.map((text) => ({ key: `read ${++count}`, text })));
    next();
  }
  device.onsleep?.(() => { if (device.kind !== 'web') end(); }); // The phone stops its own voice when the app leaves the screen. The voice of the server stops with it.
  return {
    /** Call it in the tap itself: this is where the sound is opened. */
    toggle(message) { if (!toSpeech) return void ear().then(() => this.toggle(message), () => {}); app.talk.stop(); if (id === message.id) { silent = id; end(); } else { last = null; speakingOf(app).open(); begin(message); feed(message, true); } },
    /** A reply that is being written or was just finished. all: nothing more will come, unless a check changes it. */
    hear(message, all) {
      if (!toSpeech) return void ear().then(() => this.hear(message, all), () => {});
      if (!canRead(app) || !prefs.get('aloud') || app.talk.active || app.closed || silent === message.id || document.hidden) { if (app.talk.active && id) end(); return; }
      const again = last === message.id && id !== message.id;
      if ((again || (id === message.id && whole)) && heard(message) === words) return;
      if (id !== message.id) begin(message);
      const better = again || whole;
      if (better || heard(message).length < read) { read = 0; so = {}; } // The words before a step were taken away.
      feed(message, all, better);
    },
    /** Quiet. The chat also calls it when the person sends something: that is a tap, so the sound is opened for the answer that comes, and the server gets ready to read it. */
    end() { end(); if (speakingOf && prefs.get('aloud') && !app.talk.active) { speakingOf(app).open(); speakingOf(app).wake(); } },
  };
}
