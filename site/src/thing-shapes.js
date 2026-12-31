// What the small things look like and what they do: a VPS, a home server, a PC, and the three that share your
// messages. One unit is one block. Everything stands on the floor at y 0.
import { clamp, dice, mix, smooth, span } from '../../look/motion.js';
import { blend, ember, light } from '../../look/shapes.js';

export const dim = (c, k) => c.map((v) => v * k), TAU = Math.PI * 2;
const beat = (t, from, to, soft = 0.2) => smooth(span(t, from, from + soft)) * (1 - smooth(span(t, to, to + soft)));
export const night = dim(light.indigo, 0.5);
const metal = blend(light.soft, light.indigo, 0.3), dark = blend(light.raised, light.indigo, 0.18), gold = blend(ember, light.apricot, 0.4);
export const vary = (rnd, c, a = 0.3) => dim(c, 1 - a / 2 + rnd() * a);
export const wink = (t, every, at = 0) => 1 - beat((t + at) % every, every - 0.3, every - 0.16, 0.08);
// Where the eyes look: a few places, each held for a while.
const looks = [[0, 0], [1, -0.4], [1, -0.4], [-1, 0], [0, 0.5], [0, 0.5], [0, 0]];
export function look(t, hold) {
  const n = Math.floor(t / hold), v = smooth(span((t % hold) / hold, 0, 0.16)), from = looks[n % looks.length], to = looks[(n + 1) % looks.length];
  return [mix(from[0], to[0], v), mix(from[1], to[1], v)];
}
// Places spread evenly over a ball.
const ball = (n) => Array.from({ length: n }, (_, i) => { const y = 1 - (2 * i + 1) / n, a = i * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; });
export function eyes(put, x, y, z, size, open, colour = light.text) {
  for (const side of [-1, 1]) {
    // Two pills in one make a round end out of few corners.
    const w = size * mix(0.32, 0.25, open), h = size * Math.max(0.09, 0.52 * open), r = Math.min(w, h), at = x + side * size * 0.6;
    put(at, y, z, w, h - r * 0.09, r, colour, 0.9, 0.8); put(at, y, z, w - r * 0.09, h, r * 1.02, colour, 0.9, 1);
  }
}

// ---------- your own PC, with Beeko at home in it ----------
const LID = { y: 1.1, z: -7.4, lean: -0.24, w: 23, h: 15.4, cols: 20, rows: 13 };
const lid = (tools) => tools.frame([0, LID.y, LID.z], LID.lean);
// Three lines of work: their row, where they begin, how long they are, and when the next one is written.
const LINES = [{ row: 5, long: 14, at: 0.6 }, { row: 3, long: 9, at: 2.0 }, { row: 1, long: 12, at: 3.1 }], ROUND = 7.5;
export const laptop = {
  wide: 27, high: 19, turn: [0.34, 0.5], count: 1000,
  air: [[[0, 9, -8], 21, light.indigo, 0.55], [[2, 0.02, 5], -20, light.violet, 0.34], [[0, 0.02, 0], -11, light.indigo, 0.5]],
  build({ put, frame }) {
    const rnd = dice(21), glow = (z) => 0.03 + 0.16 * span(z, 3, -7) ** 2;
    // The deck: a rim of blocks around the keys, and one smooth plate to rest a finger on.
    for (let x = -11; x <= 11; x++) for (let z = -7; z <= 7; z++) {
      if ((Math.abs(x) < 10 && z > -7 && z < 1) || (Math.abs(x) < 4 && z > 1 && z < 7)) continue;
      put(x, 0.6, z, 0.47, 0.5, 0.47, vary(rnd, blend(metal, light.violet, 0.3 * span(z, 3, -7))), glow(z), 0.35);
    }
    put(0, 0.35, -3, 9.6, 0.2, 3.6, light.violet, 0.28, 0.2);
    put(0, 0.58, 4, 3.42, 0.4, 2.42, dim(metal, 0.8), 0.02, 0.6);
    const rows = [[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.6], [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.1], [1.9, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.8], [1, 1, 1.2, 5.6, 1.2, 1, 1.4]];
    rows.forEach((row, r) => {
      const unit = 19 / row.reduce((a, b) => a + b);
      let x = -9.5;
      for (const w of row) { const one = rnd(); put(x + (w * unit) / 2, 0.74, -5.6 + r * 1.76, (w * unit) / 2 - 0.11, 0.42, 0.76, one < 0.12 ? light.violet : one < 0.24 ? dim(metal, 0.7) : vary(rnd, dark, 0.5), one < 0.12 ? 0.45 : 0.03, 0.55); x += w * unit; }
    });
    lid({ frame });
    put(0, LID.h / 2, -0.62, LID.w / 2 - 0.1, LID.h / 2 - 0.1, 0.32, dim(metal, 0.6), 0, 0.8);
    for (let x = -11; x <= 11; x++) for (const y of [0.5, LID.h - 0.5]) put(x, y, 0, 0.47, 0.47, 0.5, vary(rnd, metal, 0.22), 0.02, 0.4);
    for (let y = 1; y < 14; y++) for (const x of [-11, 11]) put(x, y + 0.7, 0, 0.47, 0.47, 0.5, vary(rnd, metal, 0.22), 0.02, 0.4);
  },
  play(tools, t) {
    lid(tools);
    const { put } = tools, n = Math.floor(t / ROUND), f = t % ROUND, [lx, ly] = look(t, 1.7), dx = 21 / LID.cols, dy = 13.2 / LID.rows;
    for (let j = 0; j < LID.rows; j++) for (let i = 0; i < LID.cols; i++) {
      const line = LINES.find(({ row }) => row === j), on = line && i > 1 && i < 2 + line.long;
      // The lines stand there finished. Now and then they are wiped and written again.
      const work = on ? (n ? Math.max(smooth(span(f, line.at + i * 0.06, line.at + 0.22 + i * 0.06)), 1 - smooth(span(f, 0, 0.35))) : 1) : 0;
      const wave = 0.5 + 0.5 * Math.sin(i * 0.36 + j * 0.42 - t * 0.9 + Math.sin(j * 0.7) * 0.8);
      put((i - (LID.cols - 1) / 2) * dx, 1.1 + (j + 0.5) * dy, 0.05 + work * 0.16, dx * 0.45, dy * mix(0.45, 0.34, work), 0.2 + work * 0.14, blend(blend(night, light.violet, smooth(wave) * 0.42), light.text, work * 0.85), mix(0.34 + 0.1 * wave, 0.6, work), 0.5);
    }
    eyes(put, lx * 2.4, 10.9 + ly * 0.5, 0.75, 3.1, wink(t, 3.7, n));
  },
};

// ---------- a small server for the shelf at home and a Raspberry Pi, by day and by night ----------
const DAY = 11, BALL = ball(72);
const box = { w: 6, d: 5, h: 12 }, bays = [0, 1, 2, 3].map((i) => (i - 1.5) * 2.74 - 1.5);
export const server = {
  wide: 21, high: 23, turn: [0.3, -0.5], count: 1000,
  air: [[[0, 8, -9], 19, light.violet, 0.34], [[1, 0.02, 4], -17, light.violet, 0.32], [[-1, 0.02, 2], -9, light.rose, 0.22]],
  build({ put, frame }) {
    const rnd = dice(5), shell = blend(blend(light.violet, light.soft, 0.42), light.indigo, 0.25), tall = box.h, mid = (tall + 2) / 2;
    put(-1.5, tall / 2, -1, box.w - 0.7, tall / 2 - 0.5, box.d - 0.7, dim(light.indigo, 0.12), 0, 0.2);
    // Four drives stand side by side, over a narrow strip with lamps. The side and the top are plain blocks.
    for (let y = 0; y < tall; y++) for (let x = -box.w; x <= box.w; x++) {
      const bar = y === 0 || y === 2 || y === tall - 1, side = Math.abs(x) === box.w;
      if (bar || side) put(x - 1.5, y + 0.5, box.d - 1, 0.47, 0.47, 0.5, vary(rnd, blend(shell, light.rose, 0.35 * span(x - y, -14, 8))), 0.05, 0.4);
    }
    bays.forEach((x, i) => {
      put(x, mid, box.d - 1.2, 1.22, tall / 2 - 2.1, 0.42, vary(rnd, blend(light.indigo, light.violet, 0.3 + 0.16 * i), 0.2), 0.1, 0.3);
      for (let k = 0; k < 4; k++) put(x, 5.1 + k * 0.85, box.d - 0.72, 0.78, 0.17, 0.1, dim(light.indigo, 0.12), 0, 0.6);
      put(x, tall - 2.6, box.d - 0.7, 0.78, 0.52, 0.22, blend(shell, light.text, 0.55), 0.05, 0.6);
    });
    frame([-1.5 + box.w + 0.02, 0, -1], 0, Math.PI / 2);
    for (let y = 0; y < tall; y++) for (let x = -box.d; x <= box.d; x++) put(x, y + 0.5, 0, 0.47, 0.47, 0.42, vary(rnd, blend(shell, light.rose, 0.25 * span(x, -5, 5))), 0.03, 0.4);
    frame([-1.5, tall, -1], -Math.PI / 2);
    for (let z = -box.d; z <= box.d; z++) for (let x = -box.w; x <= box.w; x++) if (Math.abs(x) < box.w || Math.abs(z) < box.d) put(x, z, 0, 0.47, 0.47, 0.42, vary(rnd, blend(shell, light.text, 0.12)), 0.02, 0.4);
    // The small board in front of it.
    frame([8.4, 0.5, 6.4], 0, 0.2);
    put(0, 0, 0, 4.2, 0.22, 2.9, blend(light.indigo, light.violet, 0.35), 0.16, 0.5);
    put(-0.9, 0.55, 0.2, 1.05, 0.36, 1.05, blend(light.soft, light.text, 0.5), 0.03, 0.4); put(1.3, 0.45, 0.3, 0.6, 0.24, 0.8, dark, 0.02, 0.4); put(-3, 0.4, 0.5, 0.5, 0.2, 0.6, dark, 0.02, 0.4);
    for (let i = 0; i < 11; i++) for (const z of [-2.5, -2]) put(-3.4 + i * 0.52, 0.5, z, 0.17, 0.34, 0.17, gold, 0.16, 0.6);
    for (const z of [-1.7, 0.15, 1.95]) put(3.6, 0.85, z, 1, 0.66, 0.76, blend(metal, light.text, 0.35), 0.03, 0.35);
  },
  play({ put, frame, uniforms }, t) {
    const shift = t + 1.9, f = (shift / DAY) % 1, dark1 = Math.floor(shift / DAY) % 2, turn = Math.min(smooth(span(f, 0, 0.12)), 1 - smooth(span(f, 0.88, 1))), sun = dark1 ? 0 : turn, moon = dark1 ? turn : 0;
    for (let x = -box.w + 1; x < box.w; x++) {
      const v = x > -2 ? Math.max(0, Math.sin(t * 2.3 - x * 0.8)) : -1, lamp = x === -4;
      put(x - 1.5, 1.5, box.d - 1.35 + (lamp || v >= 0 ? 0.2 : 0), 0.44, 0.44, 0.3, lamp ? light.ok : v >= 0 ? blend(light.violet, light.text, v * 0.7) : night, lamp ? 1.1 : v >= 0 ? 0.12 + 0.75 * v : 0.22, lamp ? 1 : 0.45);
    }
    // Every drive has a lamp of its own, that flickers while it works.
    bays.forEach((x, i) => { const on = Math.sin(t * (4.1 + i) + i * 2.6 + Math.sin(t * 1.9 + i)) > -0.2 ? 1.1 : 0.12; put(x, 3.95, box.d - 0.72, 0.26, 0.26, 0.2, i % 2 ? ember : blend(light.violet, light.text, 0.5), on, 1); });
    const blink = Math.sin(t * 5.1) > 0.1 ? 1.2 : 0.15;
    frame([8.4, 0.5, 6.4], 0, 0.2);
    put(-3.6, 0.42, 2.3, 0.24, 0.2, 0.24, light.ok, blink, 1);
    // The sun goes over it, and then the moon, low enough for the small border on a phone. The light on the case follows them.
    const a = Math.PI * (1.02 - f * 1.04), at = [Math.cos(a) * 8.2 - 1.5, 8.2 + Math.sin(a) * 5.6, -8.5];
    frame(at, 0, t * 0.35, 0.3);
    const k = dark1 ? moon : sun;
    put(0, 0, 0, 1.75 * k, 1.75 * k, 1.75 * k, dark1 ? blend(light.soft, light.violet, 0.3) : light.apricot, dark1 ? 0.5 : 0.9, 1);
    BALL.forEach(([x, y, z], i) => { const s = (0.3 + 0.06 * Math.sin(t * 1.6 + i)) * k; put(x * 2 * k, y * 2 * k, z * 2 * k, s, s, s, dark1 ? light.text : blend(light.rose, light.apricot, span(y, -1, 0.3)), dark1 ? 0.3 : 0.5, 1); });
    const day = 0.5 + 0.5 * sun, cool = 0.35 * moon;
    uniforms.uKey.value.set(mix(0.2, 0.95, day) + cool * 0.2, mix(0.18, 0.78, day) + cool * 0.25, mix(0.45, 0.66, day) + cool * 0.5);
  },
};

// ---------- a VPS: a server of your own in a cloud, with Beeko at home in it ----------
const puffs = [[-7.6, 5.2, 0.2, 4.7], [-3.2, 8.4, -1.2, 4.8], [2.8, 9.6, -1.2, 5.5], [8.2, 5.6, 0, 4.8], [0, 4, -2, 6], [-9.6, 2.8, 4.2, 3], [9.8, 2.9, 4, 3.1], [-6.4, 1.2, 8.2, 2.1], [6.9, 1.1, 8, 2]];
const RENT = { w: 6, d: 3.6, z: 4.4, unit: 3, units: 2 }, RENT_HIGH = RENT.unit * RENT.units + 1;
const inCloud = (x, y, z) => y > 0 && puffs.some(([a, b, c, r]) => Math.hypot(x - a, (y - b) * 1.04, z - c) < r), inRent = (x, y, z) => Math.abs(x) < RENT.w + 1 && y < RENT_HIGH + 0.4 && Math.abs(z - RENT.z) < RENT.d + 1;
const SKIN = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = 0; c <= 1; c++) if (a || b || c) SKIN.push([a, b, c]);
export const cloud = {
  wide: 26, high: 18.4, turn: [0.2, 0.36], count: 1500,
  air: [[[0, 8, -8], 21, light.violet, 0.34], [[0, 0.02, 4], -19, light.indigo, 0.5], [[0, 0.02, 7], -9, light.violet, 0.3]],
  build({ put, frame }) {
    const rnd = dice(12), pale = blend(blend(light.soft, light.violet, 0.34), light.text, 0.12), shell = blend(blend(light.violet, light.soft, 0.42), light.indigo, 0.25);
    for (let x = -14; x <= 14; x++) for (let y = 0; y <= 17; y++) for (let z = -7; z <= 10; z++) {
      const p = [x, y + 0.5, z];
      if (!inCloud(...p) || inRent(...p) || SKIN.every(([a, b, c]) => inCloud(p[0] + a, p[1] + b, p[2] + c) && !inRent(p[0] + a, p[1] + b, p[2] + c))) continue;
      const k = 0.58 + 0.3 * rnd() ** 2, off = () => (rnd() - 0.5) * 0.6;
      put(x + off(), y + 1.4 + off(), z + off(), k, k, k, vary(rnd, dim(blend(pale, light.indigo, 0.7 * span(y, 9, 0)), mix(0.5, 0.95, span(y, 2, 13))), 0.26), 0.012, 0.95);
    }
    // The server: two flat drawers in a case. The side and the top are plain blocks.
    const front = RENT.z + RENT.d, edge = (x, y) => vary(rnd, blend(shell, light.rose, 0.35 * span(x - y, -12, 8)));
    put(0, RENT_HIGH / 2 + 1, RENT.z, RENT.w - 0.7, RENT_HIGH / 2 - 0.5, RENT.d - 0.7, dim(light.indigo, 0.12), 0, 0.2);
    for (let y = 0; y < RENT_HIGH; y++) for (let x = -RENT.w; x <= RENT.w; x++) if (y % RENT.unit === 0 || Math.abs(x) === RENT.w) put(x, y + 1.5, front, 0.47, 0.47, 0.5, edge(x, y), 0.05, 0.4);
    frame([-RENT.w - 0.02, 1, RENT.z], 0, -Math.PI / 2);
    for (let y = 0; y < RENT_HIGH; y++) for (let x = -3; x <= 3; x++) put(x, y + 0.5, 0, 0.47, 0.47, 0.42, vary(rnd, blend(shell, light.rose, 0.25 * span(x, -4, 4))), 0.03, 0.4);
    frame([0, RENT_HIGH + 1, RENT.z], -Math.PI / 2);
    for (let z = -3; z <= 3; z++) for (let x = -RENT.w; x <= RENT.w; x++) put(x, z, 0, 0.47, 0.47, 0.42, vary(rnd, blend(shell, light.text, 0.12), 0.24), 0.05, 0.4);
  },
  play({ put, uniforms }, t) {
    uniforms.uLift.value = 0.3 * Math.sin(t * 1.3);
    const front = RENT.z + RENT.d, [lx, ly] = look(t + 3, 1.9);
    // Work runs through the drawers, and each has two lamps.
    for (let unit = 0; unit < RENT.units; unit++) for (let y = 1; y < RENT.unit; y++) for (let x = -RENT.w + 1; x < RENT.w; x++) {
      const lamp = y === 1 && (x === 2 || x === 4), v = x < 1 && y === 1 ? Math.max(0, Math.sin(t * 2.3 - x * 0.7 + unit * 2.1)) : -1;
      const on = lamp ? (Math.sin(t * (x === 2 ? 7.3 : 4.1) + unit * 2.6 + Math.sin(t * 1.9 + unit)) > -0.2 ? 1 : 0.12) : 0;
      put(x, unit * RENT.unit + y + 1.5, front - 0.35 + (lamp || v >= 0 ? 0.2 : 0), 0.44, 0.44, 0.3, lamp ? (x === 2 ? light.ok : ember) : v >= 0 ? blend(light.violet, light.text, v * 0.7) : night, lamp ? 0.1 + 1.1 * on : v >= 0 ? 0.12 + 0.75 * v : 0.22, lamp ? 1 : 0.45);
    }
    eyes(put, 1.4 + lx * 1.1, 11.4 + ly * 0.4, 5, 3.3, wink(t, 4.3));
  },
};

// ---------- phone, server and AI, and what passes between them ----------
const PHONE = { at: [-20, 0, 2.5], lean: -0.1, yaw: 0.3, cols: 7, rows: 13 }, RACK = { at: [0, 3.6, -1.5], yaw: 0.16, cols: 19, rows: 11, deep: 7 }, MIND = [19.6, 8.2, 1.5];
const onPhone = (tools) => tools.frame(PHONE.at, PHONE.lean, PHONE.yaw), onRack = (tools) => tools.frame(RACK.at, 0, RACK.yaw);
// What is kept on the server: lines of different lengths, from both sides, like a chat. And a lock.
const OWN = [{ row: 9, from: 1, long: 8, at: 0.2 }, { row: 7, from: 5, long: 6, at: 0.9 }, { row: 5, from: 1, long: 9, at: 1.5 }, { row: 3, from: 1, long: 6, at: 2 }, { row: 1, from: 6, long: 5, at: 2.5 }];
const LOCK = ['  ooo  ', ' o   o ', ' o   o ', 'ooooooo', 'ooooooo', 'ooo ooo', 'ooo ooo', 'ooooooo'];
const CHAT = [{ row: 10, from: 1, long: 4 }, { row: 8, from: 2, long: 4 }, { row: 6, from: 1, long: 5 }];
const TICK = [[1, 6], [2, 5], [3, 6], [4, 7], [5, 8]];
const SHELL = ball(150);
const noise = dice(9), rough = Array.from({ length: 997 }, noise), scramble = (x, y, n) => rough[(x * 31 + y * 197 + n * 53) % 997];
// A way through the air between two things, a little bowed towards us.
const along = (a, b, v, bow) => [mix(a[0], b[0], v), mix(a[1], b[1], v) + Math.sin(v * Math.PI) * bow, mix(a[2], b[2], v) + Math.sin(v * Math.PI) * 2];
const HAND = [-16.4, 8.4, 2.4], DOOR = [-10.2, 9.2, -0.6], BACK = [10.4, 8.8, 0], NEAR = [15.8, 8.2, 1.6];
export const safe = {
  wide: 48, high: 19, turn: [0.2, 0.16], room: 100, count: 1500,
  air: [[[0, 9, -8], 22, light.indigo, 0.5], [[0, 0.02, 4], -24, light.violet, 0.3], [[-20, 0.02, 5], -10, light.indigo, 0.45], [[19.6, 8, -5], 10, light.rose, 0.26], [[19.6, 0.02, 3], -9, light.rose, 0.26]],
  build(tools) {
    const { put, frame } = tools, rnd = dice(33);
    onPhone(tools);
    for (let x = -4; x <= 4; x++) for (const y of [0.5, 15.5]) if (Math.abs(x) < 4) put(x, y, 0, 0.47, 0.47, 0.6, vary(rnd, blend(metal, light.violet, 0.25), 0.22), 0.03, 0.45);
    for (let y = 1; y < 15; y++) for (const x of [-4, 4]) put(x, y + 0.5, 0, 0.47, 0.47, 0.6, vary(rnd, blend(metal, light.violet, 0.25), 0.22), 0.03, 0.45);
    for (const x of [-3.86, 3.86]) for (const y of [0.64, 15.36]) put(x, y, 0, 0.36, 0.36, 0.5, blend(metal, light.violet, 0.25), 0.03, 0.8);
    put(0, 8, -0.4, 3.9, 7.4, 0.3, dim(metal, 0.4), 0, 0.6);
    frame();
    // The server stands on the floor: a case with what is yours on its front, and one drawer with lamps below that.
    onRack(tools);
    for (let x = -10; x <= 10; x++) for (const y of [-3.1, 0.5, 13.1]) put(x, y, 0, 0.47, 0.47, 0.6, vary(rnd, metal, 0.22), 0.03, 0.4);
    for (let y = -2; y < 13; y++) for (const x of [-10, 10]) put(x, y * 0.97 + (y < 1 ? 0.1 : 0.5), 0, 0.47, 0.46, 0.6, vary(rnd, metal, 0.22), 0.03, 0.4);
    for (let z = 1; z <= RACK.deep; z++) { for (let x = -10; x <= 10; x++) put(x, 13.1, -z, 0.47, 0.42, 0.47, vary(rnd, blend(metal, light.violet, 0.2), 0.22), 0.03, 0.4); for (let y = 0; y < 17; y++) put(-10, y - 3.1, -z, 0.42, 0.47, 0.47, vary(rnd, blend(metal, light.violet, 0.2), 0.22), 0.03, 0.4); }
    put(0, 5, -3.9, 9.6, 8, 3.4, dim(metal, 0.3), 0, 0.2);
    frame(MIND);
    put(4.4, 0, 0, 0.01, 0.01, 0.01, light.rose, 0, 1); // The AI breathes, so its widest place is marked here.
  },
  play(tools, t, [kept, coded, asked, yes]) {
    const { put, frame } = tools;
    // A question goes to the phone, waits there for a yes, and the answer comes back.
    const f = t % 5, there = span(f, 0.3, 1.2), card = smooth(span(f, 1.15, 1.5)) * (1 - smooth(span(f, 4.5, 4.8))), said = smooth(span(f, 2.6, 2.8)) * (1 - smooth(span(f, 4.5, 4.8))), back = span(f, 3, 3.8);
    onPhone(tools);
    for (let j = 0; j < PHONE.rows; j++) for (let i = 0; i < PHONE.cols; i++) {
      const line = CHAT.some((l) => l.row === j && i >= l.from && i < l.from + l.long) ? coded : 0, ask = j > 2 && j < 11 ? card * yes : 0, tick = ask && TICK.some(([a, b]) => a === i && b === j) ? said : 0;
      const lit = Math.max(line, ask * 0.75, tick), colour = blend(blend(blend(night, light.violet, 0.2 * coded), light.text, line * 0.9), blend(ember, light.ok, said), Math.max(ask, 0));
      put(i - 3, j * 1.06 + 1.62, 0.1 + 0.35 * lit, 0.44, 0.46, 0.22, tick > 0.02 ? blend(colour, light.text, tick) : dim(colour, 1 - 0.55 * said * ask), mix(0.2, 0.62, lit) * mix(0.75, 1, Math.max(coded, yes)), 0.45);
    }
    // The server fills up with what is yours and keeps it under a lock.
    onRack(tools);
    const cycle = t % 7;
    for (let j = 0; j < RACK.rows; j++) for (let i = 0; i < RACK.cols; i++) {
      const line = OWN.find((l) => l.row === j && i >= l.from && i < l.from + l.long), put1 = line ? (t < 7 ? 1 : Math.max(smooth(span(cycle, line.at + 0.4 + i * 0.05, line.at + 0.65 + i * 0.05)), 1 - smooth(span(cycle, 0, 0.35)))) : 0;
      const lock = LOCK[9 - j]?.[i - 11] === 'o' ? 1 : 0, wave = 0.5 + 0.5 * Math.sin(i * 0.4 + j * 0.5 - t * 0.8);
      const lit = Math.max(put1 * mix(0.62, 1, kept), lock);
      const colour = blend(blend(night, light.violet, wave * 0.32), lock ? blend(light.rose, light.apricot, span(j, 1, 9)) : light.text, lit * (lock ? 0.95 : 0.85));
      put(i - 9, j * 1.06 + 1.62, 0.1 + (lock ? 0.3 + 0.12 * Math.sin(t * 1.6) * kept : 0.18 * lit), 0.44, lock ? 0.48 : mix(0.46, 0.34, lit), 0.22 + 0.12 * lit, colour, lock ? mix(0.42, 0.75, kept) : mix(0.26 + 0.08 * wave, 0.55, lit), 0.45);
    }
    for (let i = 0; i < RACK.cols; i++) for (let j = 0; j < 2; j++) {
      const lamp = !j && (i === 14 || i === 16), v = !j && i < 12 ? Math.max(0, Math.sin(t * 2.3 - i * 0.7)) : 0, on = lamp ? (Math.sin(t * (i === 14 ? 7.3 : 4.1) + Math.sin(t * 1.9)) > -0.2 ? 1.1 : 0.12) : 0;
      put(i - 9, j * 1.06 - 1.82, lamp ? 0.25 : 0.1, 0.44, 0.46, 0.22, lamp ? (i === 14 ? light.ok : ember) : blend(night, light.violet, 0.2 + v * 0.8), lamp ? on : 0.24 + 0.5 * v, lamp ? 1 : 0.45);
    }
    frame();
    // Between phone and server everything is scrambled: blocks of any size and colour that never spell a word.
    for (let k = 0; k < 34; k++) {
      const way = k % 2 ? 1 : 0, v = (k / 34 + t * 0.16 * (way ? 1 : -1) + 40) % 1, n = Math.floor(t * 7 + k * 0.7), s = scramble(k, 3, n), lane = (k % 3) - 1, [x, y, z] = along(HAND, DOOR, v, 1), here = coded * Math.min(1, Math.sin(v * Math.PI) * 3), size = (0.16 + 0.3 * s) * here;
      put(x, y + lane * 1.15, z + lane * 0.4, size, size, size, s > 0.75 ? light.text : blend(light.violet, light.rose, s), 0.35 + 0.4 * s, s > 0.5 ? 0.4 : 0.9);
    }
    const carry = (v, colour, on) => { if (on < 0.01 || v <= 0 || v >= 1) return; const [x, y, z] = along(DOOR, HAND, smooth(v), 1.4), s = 0.85 * on * Math.sin(v * Math.PI) ** 0.4; frame([x, y, z], v * 2, v * 3); put(0, 0, 0, s, s, s, colour, 0.5, 0.4); frame(); };
    carry(there, ember, yes); carry(1 - back, light.ok, yes);
    // The AI gets a little, one piece at a time, and answers.
    const g = t % 3.2, spark = beat(g, 1, 2.1, 0.3) * asked, wake = mix(0.35, 1, asked), r = 3.9 + 0.12 * Math.sin(t * 1.7) + spark * 0.25;
    frame(MIND, 0.3, t * 0.4);
    SHELL.forEach(([x, y, z], i) => {
      const ripple = 0.5 + 0.5 * Math.sin(t * 2.6 - y * 4 + x), s = mix(0.36, 0.5, ripple * wake);
      put(x * r, y * r, z * r, s, s, s, blend(blend(light.violet, light.rose, clamp(0.5 - y * 0.5) * 2), light.apricot, clamp(-y * 1.1 + spark * 0.5)), wake * (0.12 + 0.4 * ripple) + spark * 0.5, 0.9);
    });
    put(0, 0, 0, 2.7, 2.7, 2.7, blend(light.rose, light.apricot, 0.35 + 0.4 * spark), 0.1 + 0.3 * wake + spark * 0.5, 1);
    frame();
    for (const [at, high, there1] of [[0.1, 1.2, 1], [0.45, -1, 1], [1.9, 0.2, 0], [2.2, -1.6, 0]]) {
      const v = span(g, at, at + 0.85), [x, y, z] = along(BACK, NEAR, there1 ? smooth(v) : 1 - smooth(v), 0.6), s = 0.5 * asked * Math.sin(v * Math.PI) ** 0.4;
      if (v > 0 && v < 1) put(x, y + high, z, s, s, s, there1 ? light.text : gold, 0.7, 0.6);
    }
  },
};
