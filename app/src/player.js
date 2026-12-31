// Plays sentences that arrive in parts, without gaps. No AudioWorklet, no WebCodecs and no package: all three are missing on a page without HTTPS, this is not.
// Every part gets a fixed place on the clock of the sound card, so a busy page cannot tear it. The context runs at the rate of the sound:
// then parts join sample by sample. With another rate the browser would convert each part alone, and every seam would click a little.
const LEAD = 0.06, MOST = 0.5, STEP = 0.02, FADE = 0.012; // seconds: head start of a first part and the longest one on a bad line, one value of loudness, going quiet
const STILL = 300, HELP = 500, LATE = 0.4; // Milliseconds without movement before the sound card is woken, and before we give up. Seconds a sound may still be heard when the browser does not say how late it is.

/** on.over(id, stopped): the sentence was heard to its end, or was stopped. on.closed(): the sound card does not play, so somebody has to tap. An iPhone
 *  closes it for a phone call, for Siri, on the locked screen, and never opens it outside a tap. Without this an answer would pass in silence. */
export function player(rate = 24000, on = {}) {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const context = new Context({ sampleRate: rate, latencyHint: 'interactive' }), out = context.createGain(), playing = new Set(), told = new Map();
  out.connect(context.destination);
  let end = 0, waits = 0, lead = LEAD, loud = [], watch = null;   // loud: { when, id, db, at }
  const late = () => context.outputLatency || context.baseLatency || 0; // Bluetooth is heard later. Safari says how much since 18.4.
  const heard = () => ('outputLatency' in context ? late() : LATE);
  const over = (...what) => { const more = heard(); if (what[1] || !more) on.over?.(...what); else setTimeout(() => on.over?.(...what), more * 1000); }; // The browser is done before the ear is. The microphone opens after this.
  /** Looks whether the clock of the sound card moves while something should be heard. */
  function look() {
    if (watch || !playing.size) return;
    const from = context.currentTime, moves = () => context.state === 'running' && context.currentTime > from;
    const done = () => { clearTimeout(watch); watch = null; };
    watch = setTimeout(() => {
      if (!playing.size || moves()) return done();
      Promise.resolve(context.resume()).catch(() => {});
      watch = setTimeout(() => { const good = !playing.size || moves(); done(); if (!good) on.closed?.(); }, HELP);
    }, STILL);
  }
  context.addEventListener?.('statechange', () => { if (context.state !== 'running') look(); }); // 'interrupted' on an iPhone: a call has begun.

  return {
    context, out,
    /** Call this in the tap itself. */
    wake() { return context.state === 'running' ? undefined : context.resume(); },
    /** @param {string|number} id the sentence @param {Float32Array} sound @param {boolean} [last] nothing more of this sentence will come @param {number} [rest] seconds of silence after it @returns {number} when it is heard, in seconds of the context */
    add(id, sound, last = false, rest = 0) {
      if (!sound.length) { // The last part may be empty.
        const known = told.get(id); if (known) known.last = true; end += rest;
        if (known && ![...playing].some((item) => item.id === id)) { told.delete(id); over(id, false); }
        return end;
      }
      const now = context.currentTime, buffer = context.createBuffer(1, sound.length, rate), source = context.createBufferSource(), before = told.get(id)?.seconds ?? 0;
      if (end < now + 0.005) {
        if (before) { waits += 1; lead = Math.min(MOST, lead * 2); }   // It ran dry in the middle of a sentence. The next time it starts with more in hand.
        end = now + lead;
      }
      buffer.copyToChannel(sound, 0);
      Object.assign(source, { buffer }); source.connect(out);
      const item = { id, source, from: end, to: end + sound.length / rate };
      told.set(id, { seconds: before + sound.length / rate, last });
      source.onended = () => {
        playing.delete(item);
        if (item.stopped || (told.get(id)?.last && ![...playing].some((other) => other.id === id))) { if (told.delete(id)) over(id, item.stopped === true); if (!item.stopped) lead = Math.max(LEAD, lead * 0.8); }
      };
      source.start(item.from); playing.add(item); end = item.to + rest; look();
      const n = Math.round(rate * STEP);
      for (let i = 0; i < sound.length; i += n) { let sum = 0, k = 0; for (let j = i; j < Math.min(i + n, sound.length); j++, k++) sum += sound[j] ** 2; loud.push({ when: item.from + i / rate, id, at: before + i / rate, db: 10 * Math.log10(sum / k + 1e-10) }); }
      return item.from;
    },
    /** What is heard at this moment: { id, level, db, at }. level 0 to 1 for the orb, db for the gate of the ear, at: how far into the sentence, in seconds. */
    now() {
      const t = context.currentTime - late();
      while (loud.length > 1 && loud[1].when <= t) loud.shift();
      const [one] = loud; // Not asked of the parts that are playing: with Bluetooth a part has long ended for the browser when it is heard.
      return one && one.when <= t && t < one.when + STEP * 1.5 ? { id: one.id, level: Math.min(1, Math.max(0, (one.db + 50) / 38)), db: one.db, at: one.at + t - one.when } : { id: null, level: 0, db: -100, at: 0 };
    },
    /** Forgets a sentence that has not begun to sound, and everything after it has to be placed again. */
    drop(id) {
      const mine = [...playing].filter((item) => item.id === id); if (!mine.length) return;
      for (const item of mine) { playing.delete(item); item.source.onended = null; item.source.stop(); }
      told.delete(id); loud = loud.filter((one) => one.id !== id); end = Math.min(end, ...mine.map(({ from }) => from));
    },
    /** Quieter while somebody may be starting to speak, and back. */
    duck(yes) { const at = context.currentTime; out.gain.cancelScheduledValues(at); out.gain.setTargetAtTime(yes ? 0.15 : 1, at, yes ? 0.012 : 0.08); },
    /** Quiet within a hundredth of a second. Returns what was being heard, so that the hub knows how far the answer came. */
    stop() {
      clearTimeout(watch); watch = null;
      const was = this.now(), at = context.currentTime, { gain } = out;
      gain.cancelScheduledValues(at); gain.setValueAtTime(gain.value, at); gain.linearRampToValueAtTime(0, at + FADE);
      for (const item of playing) { item.stopped = true; item.source.stop(at + FADE); }
      gain.setValueAtTime(1, at + FADE + 0.02);
      end = 0; loud = [];
      return was;
    },
    /** The sound card rests until the next tap, so that music on the phone goes on. */
    rest() { if (context.state === 'running') Promise.resolve(context.suspend?.()).catch(() => {}); },
    /** Seconds until something that add() placed at this time is heard. */
    due: (at) => Math.max(0, at - context.currentTime) + heard(),
    /** So many seconds of silence are heard before what is given now, because nothing came in time. 0 while something sounds, and at the beginning. */
    get hole() { const at = context.currentTime; return end && end < at + 0.005 ? at - end + ([...told.values()].some(({ last }) => !last) ? Math.min(MOST, lead * 2) : lead) : 0; },
    get ahead() { return Math.max(0, end - context.currentTime); }, get waits() { return waits; },
    close: () => { clearTimeout(watch); return context.close(); },
  };
}
