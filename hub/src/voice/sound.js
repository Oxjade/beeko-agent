// What happens to the samples between the voice and the phone. Plain JavaScript, no package.
import { writeFileSync } from 'node:fs';

/** Cuts silence at both ends, leaves a little air, and fades 5 ms so that nothing clicks. */
export function trim(x, rate, { floor = 0.004, head = 0.03, tail = 0.06 } = {}) {
  const step = Math.round(rate * 0.01), loud = (at) => { let sum = 0; for (let i = at; i < at + step && i < x.length; i++) sum += x[i] * x[i]; return Math.sqrt(sum / step) > floor; };
  let a = 0, b = x.length;
  while (a + step < b && !loud(a)) a += step;
  while (b - step > a && !loud(b - step)) b -= step;
  a = Math.max(0, a - Math.round(head * rate)); b = Math.min(x.length, b + Math.round(tail * rate));
  const y = x.slice(a, b), fade = Math.min(Math.round(rate * 0.005), y.length >> 1);
  for (let i = 0; i < fade; i++) { y[i] *= i / fade; y[y.length - 1 - i] *= i / fade; }
  return y;
}

/** The same gain for every sentence of a voice, and a limiter that looks 5 ms ahead, so that nothing goes above the ceiling. */
export function level(x, rate, gain, ceiling = 0.84) {
  const ahead = Math.round(rate * 0.005), y = new Float32Array(x.length), back = 1 - Math.exp(-1 / (rate * 0.08));
  const need = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i] * gain); need[i] = v > ceiling ? ceiling / v : 1; }
  // The smallest gain that is needed within the next 5 ms, kept in a queue.
  const queue = new Int32Array(x.length); let first = 0, last = 0, now = 1;
  for (let i = 0; i < ahead && i < x.length; i++) { while (last > first && need[queue[last - 1]] >= need[i]) last--; queue[last++] = i; }
  for (let i = 0; i < x.length; i++) {
    const j = i + ahead;
    if (j < x.length) { while (last > first && need[queue[last - 1]] >= need[j]) last--; queue[last++] = j; }
    while (last > first && queue[first] < i) first++;
    const want = last > first ? need[queue[first]] : 1;
    now = want < now ? Math.max(want, now + (want - now) * (4 / ahead)) : now + (want - now) * back;
    y[i] = Math.max(-ceiling, Math.min(ceiling, x[i] * gain * Math.min(now, 1)));
  }
  return y;
}

export const quiet = (seconds, rate) => new Float32Array(Math.round(seconds * rate));
export function join(parts) { const y = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { y.set(p, at); at += p.length; } return y; }
export function pcm16(x) { const y = new Int16Array(x.length); for (let i = 0; i < x.length; i++) y[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))); return y; }
export function wav(file, x, rate) {
  const data = Buffer.from(pcm16(x).buffer), head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([head, data]));
}
