// The marks of the three systems, made of the same glossy blocks as the things on the shelf: four panes for Windows, a
// penguin for Linux and an apple for the Mac. One unit is one block, and everything stands on the floor at y 0.
import { clamp, dice, mix, smooth, span } from '../../look/motion.js';
import { blend, light } from '../../look/shapes.js';
import { dim, eyes, look, night, vary, wink } from './thing-shapes.js';

const dusk = (v) => blend(blend(light.violet, light.rose, clamp(v * 2)), light.apricot, clamp(v * 2 - 1));
const egg = (x, y, z, [a, b, c, rx, ry, rz]) => ((x - a) / rx) ** 2 + ((y - b) / ry) ** 2 + ((z - c) / rz) ** 2;
const NEXT = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
// The cells of a solid that can be seen: at least one neighbour is empty.
function skin(inside, [x0, x1], [y0, y1], [z0, z1]) {
  const cells = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (inside(x, y, z) && NEXT.some(([a, b, c]) => !inside(x + a, y + b, z + c))) cells.push([x, y, z]);
  return cells;
}

// ---------- Windows: four panes. A light runs over them, and one after the other opens a little ----------
const SIDE = 7, PANE = SIDE * 0.98, GAP = 1.05, panes = [[-1, 1], [1, 1], [-1, 0], [1, 0]].map(([x, up]) => [x * (PANE + GAP) / 2, PANE / 2 + 0.6 + up * (PANE + GAP)]);
export const windows = {
  wide: 17, high: 17, turn: [0.12, 0.46], count: 420,
  air: [[[0, 8, -8], 18, light.indigo, 0.6], [[0, 0.02, 3], -17, light.violet, 0.4], [[1, 0.02, 2], -8, light.rose, 0.16]],
  build({ put }) { for (const [x, y] of panes) put(x, y, -0.75, PANE / 2 - 0.08, PANE / 2 - 0.08, 0.4, dim(light.indigo, 0.7), 0.1, 0.5); },
  play({ put, frame }, t) {
    panes.forEach(([px, py], n) => {
      const f = (t + 7.2 - n * 1.5) % 9, open = smooth(span(f, 0, 0.7)) * (1 - smooth(span(f, 1.3, 2.3)));
      frame([px, py, open * 1.5], open * -0.1, open * (px < 0 ? 0.34 : -0.34));
      for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
        const x = (i - (SIDE - 1) / 2) * 0.98, y = (j - (SIDE - 1) / 2) * 0.98, far = (px + x) * 0.6 + (py + y - 8) * 0.8;
        const wave = 0.5 + 0.5 * Math.sin(far * 0.34 - t * 1.15), streak = Math.exp(-(((far + 13 - ((t * 7) % 44)) / 1.7) ** 2));
        put(x, y, 0.12 * wave + 0.3 * streak, 0.455, 0.455, 0.62, blend(blend(blend(light.indigo, light.violet, clamp(0.35 + 0.75 * wave)), light.rose, 0.4 * clamp((px + x) * 0.09 - (py + y - 8) * 0.05)), light.text, 0.6 * streak), 0.2 + 0.2 * wave + 0.4 * streak + 0.12 * open, 0.42);
      }
    });
  },
};

// ---------- Linux: the penguin. It looks around, blinks and moves its wings ----------
const BODY = [0, 6.9, 0, 6.3, 7, 5], HEAD = [0, 14.6, 0.3, 4.5, 4.35, 4.1], NECK = [0, 11.4, 0, 4.7, 3.6, 4], FOOT = [3.3, 0.6, 4.2, 2.7, 1.25, 3.1], WING = [0, 0, 0, 1.15, 4.6, 2.3];
const bird = (x, y, z) => y >= 0 && (egg(x, y, z, BODY) < 1 || egg(x, y, z, HEAD) < 1 || egg(x, y, z, NECK) < 1);
const birdSkin = skin(bird, [-7, 7], [0, 20], [-6, 6]).filter(([, , z]) => z > -4), feet = skin((x, y, z) => y >= 0 && egg(Math.abs(x), y, z, FOOT) < 1, [-7, 7], [0, 2], [0, 8]), wing = skin((x, y, z) => egg(x, y, z, WING) < 1, [-2, 2], [-5, 5], [-3, 3]);
const coat = blend(blend(light.raised, light.indigo, 0.34), light.violet, 0.1), milk = blend(light.text, light.violet, 0.06);
export const linux = {
  wide: 17, high: 19.6, turn: [0.12, -0.34], count: 1300,
  air: [[[0, 10, -8], 20, light.violet, 0.5], [[0, 0.02, 4], -18, light.violet, 0.36], [[0, 0.02, 5], -9, light.apricot, 0.2]],
  build({ put }) {
    const rnd = dice(8);
    for (const [x, y, z] of birdSkin) {
      const belly = z > 1 && egg(x, y, 0, [0, 6.2, 0, 4.4, 6, 1]) < 1, face = z > 1 && y < 17 && (egg(Math.abs(x), y, 0, [1.7, 14.8, 0, 2, 2.3, 1]) < 1 || egg(x, y, 0, [0, 12.8, 0, 2.9, 1.7, 1]) < 1);
      put(x, y + 0.5, z, 0.48, 0.48, 0.48, belly || face ? vary(rnd, blend(milk, light.rose, 0.12 * span(y, 6, 0)), 0.12) : vary(rnd, blend(coat, light.violet, 0.3 * span(y, 4, 18)), 0.34), belly || face ? 0.14 : 0.05, 0.42);
    }
    for (const [x, y, z] of feet) put(x, y + 0.5, z, 0.48, 0.48, 0.48, vary(rnd, blend(light.apricot, light.rose, 0.25 * span(z, 7, 1)), 0.2), 0.16, 0.45);
    for (const side of [-1, 1]) put(side * 7.4, 6.6, 0, 0.01, 0.01, 0.01, coat, 0, 1); // The wings move, so their widest place is marked here.
  },
  play({ put, frame }, t) {
    const [lx, ly] = look(t + 1.2, 1.9), flap = 0.5 + 0.5 * Math.sin(t * 1.5), wave = smooth(span((t + 4) % 8, 0, 0.4)) * (1 - smooth(span((t + 4) % 8, 1.7, 2.2)));
    for (const side of [-1, 1]) {
      const lift = 0.13 + 0.07 * flap + (side > 0 ? wave * (0.75 + 0.22 * Math.sin(t * 11)) : 0);
      frame([side * 5.7, 10.6, 0.4], 0, 0, side * lift);
      for (const [x, y, z] of wing) put(x + side * 0.35, y - 4.2, z, 0.48, 0.48, 0.48, blend(coat, light.violet, 0.12 + 0.2 * span(y, -5, 5)), 0.06, 0.42);
    }
    frame();
    // The beak opens a little while it waves.
    const say = wave * (0.5 + 0.5 * Math.sin(t * 9)), warm = blend(light.apricot, light.rose, 0.12);
    put(0, 13.35, 5.2, 1.75, 0.42, 0.9, warm, 0.24, 0.8); put(0, 13.3, 6.1, 1, 0.36, 0.7, warm, 0.26, 0.9); put(0, 12.65 - say * 0.35, 5.1, 1.3, 0.3, 0.8, blend(light.apricot, light.rose, 0.45), 0.18, 0.9);
    eyes(put, lx * 0.35, 15.5 + ly * 0.2, 4.75, 2.9, wink(t, 4.1), dim(light.indigo, 0.03));
    for (const side of [-1, 1]) put(side * 1.74 + 0.22 + lx * 0.35, 15.95 + ly * 0.2, 5.5, 0.19, 0.24 * wink(t, 4.1), 0.1, light.text, 1, 1);
  },
};

// ---------- Mac: the apple. The app for it is not finished, so its blocks are still being put in place ----------
const U = 0.8, round = (x, y, a, b, rx, ry) => ((x - a) / rx) ** 2 + ((y - b) / ry) ** 2;
function fruit(x, y) {
  const m = Math.abs(x);
  if (Math.hypot(x - 9.2, y - 9.3) < 4.7 || Math.hypot(x, (y - 15.9) * 0.9) < 2.7 || Math.hypot(x, (y + 0.7) * 1.1) < 1.7) return 9;
  return Math.min(round(m, y, 3.1, 9, 4.5, 5.3), round(m, y, 2.5, 5.6, 4.1, 5.5));
}
const leaf = (x, y) => Math.hypot(x + 0.6, y - 18.6) < 3.5 && Math.hypot(x - 3, y - 14.9) < 3.5;
const inApple = (i, j, k) => { const x = i * U, y = (j + 0.5) * U, z = Math.abs(k * U); return leaf(x, y) ? z < 1 : fruit(x, y) < 1 - (z / 3.1) ** 2.4; };
const appleSkin = skin(inApple, [-11, 11], [0, 24], [-4, 4]).filter(([, , z]) => z > -3), rough = dice(4), late = appleSkin.map(() => rough());
export const mac = {
  wide: 16, high: 18.6, turn: [0.1, -0.24], count: 1500,
  air: [[[0, 9, -8], 19, light.rose, 0.42], [[0, 0.02, 3], -17, light.rose, 0.3], [[0, 0.02, 3], -8, light.apricot, 0.2]],
  build({ put }) { for (const [x, y] of [[-7.6, 9], [7.6, 6], [0, 0.4], [1.2, 18.1]]) put(x, y, 0, 0.01, 0.01, 0.01, night, 0, 1); },
  play({ put }, t) {
    const f = (t + 4.5) % 13, level = mix(4.5, 21, smooth(span(f, 0, 8))) * (1 - smooth(span(f, 11.6, 13))) + 4.5 * smooth(span(f, 11.6, 13));
    appleSkin.forEach(([i, j, k], n) => {
      const x = i * U, y = (j + 0.5) * U, z = k * U, on = clamp((level - y - late[n] * 2.4) / 1.5), e = 1 - (1 - on) ** 3, away = (1 - e) * (on > 0 ? 1 : 0), glow = 0.5 + 0.5 * Math.sin(t * 1.1 - y * 0.35 + x * 0.2);
      const warm = dusk(clamp(1.05 - y / 17)), half = U * 0.5 * mix(on > 0 ? 0.5 : 0.62, 0.96, e);
      put(x * (1 + away * 0.05), y + away * 2.6, z + away * 1.4, half, half, half, blend(blend(night, light.violet, 0.3), warm, e), mix(0.1, 0.17 + 0.1 * glow, e) + away * 0.4, 0.45);
    });
  },
};
