// Sound as the telephone has it: 8,000 values a second, mu-law, one byte each. Plain JavaScript, no package.
export const PHONE = 8000, EAR = 16000;

// ---- mu-law (G.711) ----
const UP = new Int16Array(256);
for (let i = 0; i < 256; i++) { const v = ~i & 255, size = (((v & 15) << 3) + 132 << ((v >> 4) & 7)) - 132; UP[i] = v & 128 ? -size : size; }
export const fromLaw = (bytes) => Int16Array.from(bytes, (byte) => UP[byte]);
export function toLaw(pcm) {
  const out = Buffer.alloc(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const sign = pcm[i] < 0 ? 128 : 0, size = Math.min(32635, Math.abs(pcm[i])) + 132, part = 24 - Math.clz32(size); // 132 to 32767: part 0 to 7
    out[i] = ~(sign | (part << 4) | ((size >> (part + 3)) & 15));
  }
  return out;
}
export const SILENCE = 0xff;

// ---- From one rate to another ----
const sinc = (x) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
/** From any rate to 8,000. Everything above 3,500 is taken out first, otherwise it comes back as a lisp. x: Int16Array or Float32Array (-1 to 1). */
export function toPhone(x, rate, gain = 1) {
  const step = rate / PHONE, cut = 3500 * 2 / rate, side = Math.ceil(24 / cut), phases = 441, taps = 2 * side, scale = (x instanceof Float32Array ? 32767 : 1) * gain;
  const table = new Float32Array(phases * taps);
  for (let p = 0; p < phases; p++) {
    let sum = 0;
    for (let k = 0; k < taps; k++) { const t = k - side + 1 - p / phases, w = Math.abs(t) >= side ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * t / side) + 0.08 * Math.cos(2 * Math.PI * t / side); sum += table[p * taps + k] = cut * sinc(cut * t) * w; }
    for (let k = 0; k < taps; k++) table[p * taps + k] /= sum;
  }
  const out = new Int16Array(Math.floor(x.length / step));
  for (let i = 0; i < out.length; i++) {
    const at = i * step, whole = Math.floor(at), row = Math.floor((at - whole) * phases) * taps; let sum = 0;
    for (let k = 0; k < taps; k++) sum += (x[whole + k - side + 1] ?? 0) * table[row + k];
    out[i] = Math.max(-32768, Math.min(32767, Math.round(sum * scale)));
  }
  return out;
}
/** 8,000 to 16,000 for the ear, piece by piece. Every second value stays, the ones between come from their 16 neighbours. */
export function doubler() {
  const HALF = 8, side = Array.from({ length: 2 * HALF }, (_, k) => { const t = k - HALF + 0.5; return sinc(t) * (0.54 + 0.46 * Math.cos(Math.PI * t / HALF)); });
  const sum = side.reduce((a, b) => a + b); let past = new Int16Array(2 * HALF);
  return (pcm) => {
    const all = new Int16Array(past.length + pcm.length); all.set(past); all.set(pcm, past.length);
    const out = new Int16Array(pcm.length * 2);
    for (let i = 0; i < pcm.length; i++) {
      let v = 0; for (let k = 0; k < 2 * HALF; k++) v += all[i + k + 1] * side[k];
      out[2 * i] = all[i + HALF]; out[2 * i + 1] = Math.max(-32768, Math.min(32767, Math.round(v / sum)));
    }
    past = all.slice(pcm.length);
    return out;
  };
}

// ---- Number tones ----
const ROWS = [697, 770, 852, 941], COLUMNS = [1209, 1336, 1477, 1633], KEYS = ['123A', '456B', '789C', '*0#D'];
/** The tones of these keys, 100 ms each with 100 ms between. "w" is half a second of silence. */
export function tones(keys) {
  const parts = [];
  for (const key of keys) {
    if (key === 'w') { parts.push(new Int16Array(PHONE / 2)); continue; }
    const row = KEYS.findIndex((line) => line.includes(key)); if (row < 0) continue;
    const [low, high] = [ROWS[row], COLUMNS[KEYS[row].indexOf(key)]], sound = new Int16Array(1600);
    for (let i = 0; i < 800; i++) { const soft = Math.min(1, i / 40, (799 - i) / 40); sound[i] = soft * (7000 * Math.sin(2 * Math.PI * low * i / PHONE) + 8800 * Math.sin(2 * Math.PI * high * i / PHONE)); }
    parts.push(sound);
  }
  return joined(parts);
}
export function joined(parts) { const out = new Int16Array(parts.reduce((n, part) => n + part.length, 0)); let at = 0; for (const part of parts) { out.set(part, at); at += part.length; } return out; }

// ---- A single steady tone ----
/** Finds the beep of a voicemail and the whistle of a fax. A steady tone is the only sound in which two values foretell the next one: x[n] = a·x[n-1] - x[n-2]. Speech, music and ringing do not fit.
 *  Call it with 20 ms at a time. Gives { hertz, ms } when a tone has just ended, or runs for a second already. */
export function beeps({ least = 140, longest = 1000 } = {}) {
  let hertz = 0, ms = 0, said = false;
  return (pcm) => {
    let top = 0, bottom = 0, all = 0;
    for (let i = 2; i < pcm.length; i++) { top += pcm[i - 1] * (pcm[i] + pcm[i - 2]); bottom += pcm[i - 1] ** 2; all += pcm[i] ** 2; }
    const a = bottom ? top / bottom : 0; let rest = 0;
    for (let i = 2; i < pcm.length; i++) rest += (pcm[i] + pcm[i - 2] - a * pcm[i - 1]) ** 2;
    const now = Math.acos(Math.max(-1, Math.min(1, a / 2))) * PHONE / 2 / Math.PI, loud = Math.sqrt(all / pcm.length) > 250;
    const steady = loud && rest / all < 0.03 && now > 380 && now < 2400;
    if (steady && (!ms || Math.abs(now - hertz) < 25)) { hertz = ms ? hertz * 0.7 + now * 0.3 : now; ms += pcm.length / 8; if (ms >= longest && !said) { said = true; return { hertz: Math.round(hertz), ms }; } return null; }
    const found = ms >= least && !said ? { hertz: Math.round(hertz), ms } : null;
    hertz = now; ms = steady ? pcm.length / 8 : 0; said = false;
    return found;
  };
}
/** How loud, in decibels below full. */
export const level = (pcm) => { let sum = 0; for (const v of pcm) sum += v * v; return 10 * Math.log10(sum / Math.max(1, pcm.length) / 32768 ** 2 + 1e-10); };
