// What the app plays itself: the clips of the page "Voice", of the first minute and of the demo, and the small sounds. The voice that comes from the server is in player.js.
import { onMove } from '../../look/motion.js';

/** The one sound card of the app. It is made the first time somebody needs it. */
export const soundOf = (app) => (app.sound ??= createSound());

const REFUSED = 3000; // Milliseconds in which a clip has to begin to move. The browser of a phone may say that it plays, and nothing is heard.

/** A hundredth of a second of silence, as a file. */
function silence() {
  const n = 240, bytes = new DataView(new ArrayBuffer(44 + 2 * n)), word = (at, text) => [...text].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); bytes.setUint32(4, 36 + 2 * n, true); word(8, 'WAVEfmt '); [[16, 16], [24, 24000], [28, 48000], [40, 2 * n]].forEach(([at, v]) => bytes.setUint32(at, v, true)); [[20, 1], [22, 1], [32, 2], [34, 16]].forEach(([at, v]) => bytes.setUint16(at, v, true)); word(36, 'data');
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

export function createSound() {
  let context = null, eyes = null, box = null, player = null, now = null, free = false, empty = null; // free: the sound element was played in a tap.
  /** Has to be called in a tap the first time, or the browser keeps it quiet. */
  function open() {
    if (!context) { context = new AudioContext(); eyes = context.createAnalyser(); eyes.fftSize = 1024; box = new Float32Array(1024); eyes.connect(context.destination); }
    if (context.state !== 'running') context.resume().catch(() => {});
    return context;
  }
  /** An iPhone lets a sound element play outside a tap only when the same element was played in one before. So it plays a moment of silence in the tap, and everything that comes later is heard. */
  function bless() {
    open();
    if (!player) { player = new Audio(); context.createMediaElementSource(player).connect(eyes); }
    if (free) return;
    player.onended = player.onerror = null; player.src = empty ??= silence();
    player.play().then(() => { free = true; }, () => {});
  }
  const loud = () => { eyes.getFloatTimeDomainData(box); let sum = 0; for (const v of box) sum += v * v; return Math.min(1, Math.sqrt(sum / box.length) * 3.2); };
  function stop() { now?.end(true); }
  /** Ends what is playing and begins something new. at() says how far it is, from 0 to 1. */
  function begin({ onlevel, onat, onend }, { at, quiet }) {
    stop();
    const off = onMove(() => { onlevel?.(loud()); const v = at?.(); if (Number.isFinite(v)) onat?.(v); });
    const mine = now = { end(stopped, refused = false) { if (now !== mine) return; now = null; off(); quiet(); onlevel?.(0); onend?.(stopped, refused); } };
    return mine;
  }
  const files = new Map(), here = new Map(); // here: those that have arrived
  /** Loads a clip before it is needed. An iPhone plays nothing from a server that cannot send a file in parts, so it is played from memory. */
  function bring(url) {
    if (!files.has(url)) files.set(url, fetch(url).then(async (answer) => {
      if (!answer.ok) throw new Error(url);
      const from = URL.createObjectURL(await answer.blob());
      here.set(url, from);
      return from;
    }).catch(() => { files.delete(url); return null; }));
    return files.get(url);
  }
  return {
    context: open, stop, bring,
    /** Call it in the tap when the clips come later than the tap. */
    wake() { if (now) open(); else bless(); },
    /** Plays a file of the app. Slower or quicker without changing how high it sounds. onend(stopped, refused): refused when the file did not come, or the browser keeps it quiet. Returns stop(). */
    clip(url, { speed = 1, ...on } = {}) {
      let going = false;
      const ready = here.get(url), mine = begin(on, { at: () => (going ? player.currentTime / player.duration : NaN), quiet: () => player.pause() });
      if (!ready || !player) bless(); else open();
      const go = (from) => {
        if (now !== mine) return; if (!from) return mine.end(true, true);
        going = true; player.onended = () => mine.end(false); player.onerror = () => mine.end(true, true);
        player.src = from; player.preservesPitch = true; player.playbackRate = speed; player.play().catch((error) => mine.end(true, error?.name !== 'AbortError'));
        setTimeout(() => { if (now === mine && !player.currentTime) mine.end(true, true); }, REFUSED);
      };
      if (ready) go(ready); else bring(url).then(go); // At once when it is there, because a phone allows sound only in the moment of the tap.
      return () => mine.end(true);
    },
  };
}
