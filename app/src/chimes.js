// The four small sounds of a conversation, made by code. One function for the app and for the wav files, so both are the same sound.
// The notes are only C, D, E, G and A, which fit together in any order. They lie two octaves above the voices of Beeko (95 to 185 Hz, measured),
// so a sound and a voice never cover each other, and a phone's small speaker can play them.

const C5 = 523.25, D5 = 587.33, E5 = 659.26, G4 = 392, G5 = 783.99, A4 = 440, C6 = 1046.5;

/** Each: how loud (1 is the loudest note there is), how long in seconds, and its notes: [when, pitch, strength, how long it rings]. */
export const chimes = {
  listen: { loud: 0.72, long: 0.3, notes: [[0, G4, 0.8, 0.09], [0.085, C5, 1, 0.13]] },                               // It opens: a small step up.
  heard: { loud: 0.5, long: 0.2, notes: [[0, E5, 1, 0.075]] },                                                         // One soft tap. It may come often.
  done: { loud: 0.7, long: 0.62, notes: [[0, E5, 0.75, 0.12], [0.075, G5, 0.7, 0.14], [0.15, C6, 0.8, 0.24]] },         // It comes to rest.
  asks: { loud: 1, long: 0.72, notes: [[0, A4, 0.9, 0.11], [0.15, A4, 0.9, 0.11], [0.3, D5, 1, 0.27]] },                // It stays open, like the end of a question.
};
const PEAK = 0.2; // About 14 dB under the most a file can hold.
const PARTS = [[1, 1, 1], [1.003, 0.35, 0.9], [2, 0.16, 0.5], [3, 0.045, 0.3]]; // A soft mallet: [times the pitch, strength, how long it rings]

/** The sound as numbers between -1 and 1. It begins and ends at exactly 0. */
export function chime(name, rate = 48000) {
  const { long, notes, loud } = chimes[name], all = new Float32Array(Math.round(long * rate));
  for (const [at, pitch, strength, ring] of notes) {
    const start = Math.round(at * rate);
    for (let i = start; i < all.length; i++) {
      const t = (i - start) / rate, come = t < 0.009 ? 0.5 - 0.5 * Math.cos(Math.PI * t / 0.009) : 1;
      for (const [times, much, lasts] of PARTS) all[i] += strength * much * come * Math.exp(-t / (ring * lasts)) * Math.sin(2 * Math.PI * pitch * times * t);
    }
  }
  const last = Math.round(0.05 * rate);
  for (let i = 0; i < last; i++) all[all.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / last);
  const top = all.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  return all.map((v) => v / top * PEAK * loud);
}

/** Plays one in the app. sound: what createSound() in sound.js made. Returns when it is over, in seconds from now. */
export function ring(sound, name) {
  const context = sound.context(), samples = chime(name, context.sampleRate), buffer = context.createBuffer(1, samples.length, context.sampleRate), source = context.createBufferSource();
  buffer.copyToChannel(samples, 0);
  source.buffer = buffer; source.connect(context.destination); source.start();
  return chimes[name].long;
}
