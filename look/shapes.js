// Where every block sits in each thing Beeko can build. Every slot is a place, a facing, a size and a paint.
// A slot's local z points out of the surface it belongs to, so light and travel know which way is outside.
import { colors, rgb } from './theme.js';
import { clamp, dice, mix, smooth, span } from './motion.js';

export const order = ['loose', 'laptop', 'globe', 'house', 'brain'];
export const jobs = { none: 0, page: 1, float: 2, smoke: 3, drift: 4, brain: 5, core: 6, light: 10 };

const linear = (hex) => rgb(hex).map((v) => v ** 2.2);
export const light = Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, linear(v)]));
export const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// The warm light once it lies on something: lit by cool light it comes out as apricot, not as pink.
export const ember = light.apricot.map((v) => v ** 1.4);
const dim = (c, k) => c.map((v) => v * k);

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const far = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

// The turn that points local z along n and local y as near to up as it can.
export function facing(n, up = [0, 1, 0]) {
  const z = unit(n);
  if (Math.abs(dot(z, unit(up))) > 0.999) up = Math.abs(z[1]) > 0.9 ? [0, 0, -1] : [0, 1, 0];
  const x = unit(cross(up, z)), y = cross(z, x), trace = x[0] + y[1] + z[2];
  let q;
  if (trace > 0) { const s = Math.sqrt(trace + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  else if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  else if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  else { const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
  return q;
}

const UP = [0, 1, 0], FRONT = [0, 0, 1], SIDE = [1, 0, 0];
// p place, n outward, up, h half sizes, round 0 sharp to 1 ball, tri 1 makes a triangle, ao how open to light it is.
const slot = (p, h, color, rest = {}) => ({ p, h, color, n: FRONT, up: UP, round: 0.3, glow: 0, ao: 1, tri: 0, job: 0, amount: 0, ...rest });

// ---------- loose ----------
// Middles of the loose groups: 8 slabs, then 12 dotted grids. The shader opens and turns each one around its middle.
export const groups = [[-2.8, -1.15, 0.25], [-1.25, 1.36, -0.4], [2.15, -0.1, -0.2], [3.55, 0.46, -0.35], [0.45, -1.62, 0.1], [2.75, -1.85, -0.9], [-4.2, 1.1, -1.4], [3.7, 2.05, -1.5],
  [-2.62, 0.06, -1.1], [0.1, 0.72, -2.6], [1.45, 0.8, -1.4], [1.85, 1.9, -2.2], [-1.15, -0.32, -2.0], [-1.35, -1.6, -1.1], [1.6, -0.98, -1.2], [4.2, -1.08, -1.8], [0.5, 2.2, -2.4], [-4.3, 2.45, -2.6], [5.5, 1.75, -2.8], [-5.4, -0.1, -2.8]];
const gridTurns = [[0.4, 0.2], [0, 0], [-0.3, -0.2], [-0.5, 0.1], [0.35, -0.1], [0.5, 0.3], [-0.45, 0.25], [-0.6, 0.2], [0.1, -0.4], [0.6, -0.3], [-0.6, -0.1], [0.6, 0]];
// Solid slabs of mixed cubes and balls, only the pieces near the skin.
function slab(out, rnd, group, [nx, ny, nz], cell, color, yaw, glow = 0, pale = light.text) {
  const at = groups[group], job = jobs.float + group * 0.02;
  const turnX = [Math.cos(yaw), 0, -Math.sin(yaw)], turnZ = [Math.sin(yaw), 0, Math.cos(yaw)], phase = rnd() * 6.28;
  // Lit from above: a slab is bright along its top and sinks into shade towards the ground.
  const paint = (y) => dim(tone(), mix(0.55, 1.15, y / ny));
  const tone = () => { const r = rnd(); return r < 0.08 ? dim(color, 0.06) : r < 0.18 ? dim(color, 0.36) : r < 0.27 ? blend(color, pale, pale === light.text ? 0.28 : 0.6) : dim(color, 0.75 + rnd() * 0.45); };
  const put = (x, y, z, w, tall, ball) => {
    const edge = [x === 0 ? -1 : x + w >= nx ? 1 : 0, y === 0 ? -1 : y + tall >= ny ? 1 : 0, z === nz - 1 ? 1 : 0];
    const n = edge[2] ? turnZ : edge[1] > 0 ? UP : edge[0] ? turnX.map((v) => v * edge[0]) : [0, -1, 0];
    const off = [(x + w / 2 - nx / 2) * cell, (y + tall / 2 - ny / 2) * cell, (z + 0.5 - nz / 2) * cell];
    const p = add(add(add(at, turnX, off[0]), UP, off[1]), turnZ, off[2]);
    const k = cell * 0.485, poke = (rnd() - 0.3) * cell * 0.24;
    const swap = n === UP || n[1] < 0;
    const h = ball ? [k, k, k] : edge[2] || swap ? [k * w, k * tall, k] : [k, k * tall, k * w];
    out.push(slot(add(p, n, poke), h, paint(y + tall / 2), { n, up: swap ? turnZ : UP, round: ball ? 1 : 0.3 + rnd() * 0.24, glow, job, amount: phase }));
  };
  const taken = new Set();
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (!(z === nz - 1 || x === 0 || x === nx - 1 || y === ny - 1 || y === 0) || taken.has(x + y * 99 + z * 9999)) continue;
    const r = rnd(), wide = z === nz - 1 && x < nx - 1 && !taken.has(x + 1 + y * 99 + z * 9999);
    if (r < 0.06 && wide) { taken.add(x + 1 + y * 99 + z * 9999); put(x, y, z, 2, 1, false); }
    else if (r < 0.15 && z === nz - 1) {
      const base = add(add(add(at, turnX, (x + 0.5 - nx / 2) * cell), UP, (y + 0.5 - ny / 2) * cell), turnZ, (z + 0.6 - nz / 2) * cell), c = paint(y + 0.5);
      for (let i = 0; i < 4; i++) out.push(slot(add(add(base, turnX, (i % 2 - 0.5) * cell * 0.5), UP, (i > 1 ? 0.5 : -0.5) * cell * 0.5), [cell * 0.23, cell * 0.23, cell * 0.3], c, { n: turnZ, round: rnd() < 0.5 ? 1 : 0.4, glow, job, amount: phase }));
    } else put(x, y, z, 1, 1, r > 0.78);
  }
}
function loose(n) {
  const out = [], rnd = dice(11), k = n > 3500 ? 1 : 0.78, c = 0.165 / k;
  const cells = (...v) => v.map((x) => Math.max(2, Math.round(x * k)));
  const gold = blend(ember, light.apricot, 0.35), paints = [gold, light.rose, light.violet, light.violet, blend(light.indigo, light.violet, 0.2), gold, light.indigo, light.rose];
  const sizes = [[8, 8, 6], [6, 6, 6], [16, 3, 3], [6, 5, 4], [7, 5, 5], [6, 5, 5], [6, 7, 4], [5, 6, 4]], yaws = [0.42, -0.4, -0.1, -0.3, 0.25, -0.4, 0.5, -0.6];
  sizes.forEach((size, i) => slab(out, rnd, i, cells(...size), c, paints[i], yaws[i], 0, paints[i] === gold ? light.apricot : light.text));
  // Dotted grids: rows of small rods seen a little from the side, so they show their depth.
  const per = n > 3500 ? [9, 7] : [7, 6];
  gridTurns.forEach(([yaw, pitch], g) => {
    const [x, y, z] = groups[g + 8], face = unit([Math.sin(yaw), Math.sin(pitch), Math.cos(yaw)]), right = unit(cross(UP, face)), up = cross(face, right), phase = rnd() * 6.28, gap = 0.125 * (9 / per[0]);
    const tint = [light.violet, blend(light.indigo, light.violet, 0.3), light.rose][g % 3], depth = span(z, -3.4, -0.8);
    for (let i = 0; i < per[0]; i++) for (let j = 0; j < per[1]; j++) {
      const p = add(add([x, y, z], right, (i - (per[0] - 1) / 2) * gap), up, (j - (per[1] - 1) / 2) * gap);
      out.push(slot(p, [0.012, 0.012, 0.055 + 0.03 * Math.sin(i * 0.7 + j)], dim(tint, 0.6 + 0.5 * depth), { n: face, up, round: 1, job: jobs.float + (g + 8) * 0.02, amount: phase + i * 0.12 }));
    }
  });
  for (let i = 0; i < n * 0.05; i++) {
    const size = 0.012 + 0.075 * rnd() ** 6, z = -3 + rnd() * 3.8;
    const p = [(rnd() * 2 - 1) * (5.2 - z * 0.5), (rnd() * 2 - 1) * (2.8 - z * 0.3), z];
    const color = blend([light.violet, light.indigo, light.apricot, light.rose][Math.floor(rnd() * 4)], light.text, rnd() * 0.25);
    out.push(slot(p, [size, size, size], dim(color, 0.5 + rnd() * 0.7), { n: unit([rnd() - 0.5, rnd() - 0.5, rnd()]), round: rnd() < 0.4 ? 1 : 0.35, job: jobs.drift, amount: rnd() * 6.28 }));
  }
  return out;
}

// ---------- laptop ----------
const lean = 0.3;
export const screen = { n: [0, Math.sin(lean), Math.cos(lean)], up: [0, Math.cos(lean), -Math.sin(lean)], foot: [0, 0.03, -0.92], width: 2.62, height: 1.66 };
screen.at = (x, y, z = 0) => add(add(add(screen.foot, screen.up, y), SIDE, x), screen.n, z);
export const pageAt = screen.at(0.3, 0.86);
function* laptop(n, s) {
  const out = [], rnd = dice(21), W = 1.38, D = 0.92, shift = [0, -0.72, 0.1];
  const metal = blend(light.soft, light.indigo, 0.3), dark = blend(light.raised, light.indigo, 0.12);
  const put = (p, h, color, rest) => out.push(slot(add(p, shift), h, color, rest));
  const vary = (c, a = 0.28) => dim(c, 1 - a / 2 + rnd() * a);
  // Deck, with a well for the keys and another for the trackpad.
  const step = 0.088 * s, nx = Math.round(2 * W / step), nz = Math.round(2 * D / step), dx = 2 * W / nx, dz = 2 * D / nz;
  const keys = { x: 1.2, from: -0.72, to: 0.2 }, pad = { x: 0.43, from: 0.3, to: 0.84 };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = -W + (i + 0.5) * dx, z = -D + (j + 0.5) * dz;
    if ((Math.abs(x) < keys.x && z > keys.from && z < keys.to) || (Math.abs(x) < pad.x && z > pad.from && z < pad.to)) continue;
    put([x, -0.035, z], [dx * 0.475, dz * 0.475, 0.035], vary(blend(metal, light.violet, 0.3 * span(z, 0.3, -0.9))), { n: UP, up: [0, 0, -1], round: 0.55, glow: 0.02 + 0.13 * span(z, 0.2, -0.9) ** 2 });
  }
  yield;
  const edge = Math.round(nx * 0.8);
  for (let i = 0; i < edge; i++) for (const [z, dir] of [[D, 1], [-D, -1]]) put([-W + (i + 0.5) * 2 * W / edge, -0.115, z * 0.975], [W / edge * 0.95, 0.035, 0.03], vary(metal, 0.2), { n: [0, 0, dir], ao: 0.75 });
  const edgeZ = Math.round(nz * 0.8);
  for (let i = 0; i < edgeZ; i++) for (const dir of [-1, 1]) put([dir * W * 0.985, -0.115, -D + (i + 0.5) * 2 * D / edgeZ], [D / edgeZ * 0.95, 0.035, 0.03], vary(metal, 0.2), { n: [dir, 0, 0], ao: 0.75 });
  // Keys: rows with the wide keys where hands expect them.
  const rows = [Array(14).fill(1), [...Array(13).fill(1), 1.6], [1.5, ...Array(12).fill(1), 1.1], [1.8, ...Array(11).fill(1), 1.8], [2.3, ...Array(10).fill(1), 2.3], [1, 1, 1, 1.3, 5.4, 1.3, 1, 1, 1]];
  const tall = [0.6, 1, 1, 1, 1, 1], total = tall.reduce((a, b) => a + b), unitZ = (keys.to - keys.from) / total;
  let z = keys.from;
  rows.forEach((row, r) => {
    const sum = row.reduce((a, b) => a + b), unitX = 2 * keys.x / sum, h = unitZ * tall[r];
    let x = -keys.x;
    for (const w of row) {
      const one = rnd();
      put([x + w * unitX / 2, 0.0, z + h / 2], [w * unitX / 2 - 0.011, h / 2 - 0.011, 0.034], one < 0.07 ? light.violet : one < 0.2 ? dim(metal, 0.7) : vary(dark, 0.5), { n: UP, up: [0, 0, -1], round: 0.75, glow: one < 0.07 ? 0.5 : 0.02 });
      x += w * unitX;
    }
    z += h;
  });
  for (let i = 0; i < 24; i++) put([-keys.x + (i + 0.5) * keys.x / 12, -0.052, (keys.from + keys.to) / 2], [keys.x / 24, (keys.to - keys.from) / 2, 0.012], light.violet, { n: UP, up: [0, 0, -1], round: 0.1, glow: 0.42 });
  put([0, -0.014, (pad.from + pad.to) / 2], [pad.x - 0.012, (pad.to - pad.from) / 2 - 0.012, 0.018], dim(metal, 0.8), { n: UP, up: [0, 0, -1], round: 1 });
  yield;
  // Lid: rim, back and a glowing screen.
  const { width: sw, height: sh } = screen, rim = 0.055, inFace = { n: screen.n, up: screen.up };
  const bars = Math.round(18 / s);
  for (let i = 0; i < bars; i++) for (const y of [rim / 2, sh - rim / 2]) put(screen.at(-sw / 2 + (i + 0.5) * sw / bars, y, 0), [sw / bars * 0.48, rim * 0.48, 0.032], vary(metal, 0.2), { ...inFace, round: 0.6 });
  const posts = Math.round(11 / s);
  for (let i = 0; i < posts; i++) for (const x of [-1, 1]) put(screen.at(x * (sw - rim) / 2, rim + (i + 0.5) * (sh - 2 * rim) / posts, 0), [rim * 0.48, (sh - 2 * rim) / posts * 0.48, 0.032], vary(metal, 0.2), { ...inFace, round: 0.6 });
  for (let i = 0; i < 26; i++) put([(-1 + (i + 0.5) / 13) * W * 0.8, 0.0, -D + 0.01], [W * 0.8 / 26 * 0.96, 0.034, 0.034], dim(metal, 0.5), { n: UP, up: [0, 0, -1], round: 1 });
  const cell = 0.062 * s, w = sw - 2 * rim - 0.03, t = sh - 2 * rim - 0.03, cx = Math.round(w / cell), cy = Math.round(t / cell);
  for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    if (i === 0 && j % 8 === 7) yield;
    const x = (i + 0.5) / cx - 0.5, y = (j + 0.5) / cy;
    const bar = y > 0.93, list = x < -0.25 && !bar, wave = 0.5 + 0.5 * Math.sin(x * 7 + y * 4 + Math.sin(y * 9) * 0.8);
    let color = blend(dim(light.indigo, 0.55), light.violet, smooth(wave) * 0.4), glow = 0.34 + 0.1 * rnd();
    if (list) { color = dim(light.indigo, 0.5); glow = 0.3; const row = Math.floor((1 - y) * cy / 3), inRow = Math.floor((1 - y) * cy) % 3 === 0; if (inRow && row > 0 && x > -0.46 && x < -0.46 + 0.1 + 0.08 * ((row * 7) % 5) / 4) { color = row === 2 ? light.text : light.violet; glow = 0.8; } }
    if (bar) { color = dim(light.indigo, 0.8); glow = 0.35; }
    put(screen.at(x * w, rim + 0.015 + y * t, 0.004), [w / cx * 0.46, t / cy * 0.46, 0.014], color, { ...inFace, round: 0.7, glow });
  }
  for (let i = 0; i < 3; i++) put(screen.at(-w / 2 + 0.07 + i * 0.075, sh - rim - 0.07, 0.035), [0.022, 0.022, 0.022], [light.rose, light.apricot, light.violet][i], { ...inFace, round: 1, glow: 0.8 });
  // The page: a sheet of light tiles with words, a heading and a small picture raised on it.
  const pw = 1.04, ph = 1.3, px = 0.3, py = 0.86, tile = 0.074 * s, tx = Math.round(pw / tile), ty = Math.round(ph / tile);
  const page = (x, y, z, h, color, rest) => put(screen.at(px + x, py + y, z), h, color, { ...inFace, job: jobs.page, amount: clamp(0.5 - y / ph), ...rest });
  for (let j = 0; j < ty; j++) for (let i = 0; i < tx; i++) page(((i + 0.5) / tx - 0.5) * pw, ((j + 0.5) / ty - 0.5) * ph, 0.034, [pw / tx * 0.478, ph / ty * 0.478, 0.014], vary(blend(light.text, light.violet, 0.07), 0.14), { round: 0.8, glow: 0.3 });
  const word = (x, y, len, color, thick = 0.017, glow = 0.12) => page(x + len / 2, y, 0.056, [len / 2, thick, 0.012], color, { round: 1, glow });
  word(-0.41, 0.5, 0.34, light.indigo, 0.034, 0.25); word(-0.04, 0.5, 0.2, light.violet, 0.034, 0.25);
  for (let i = 0; i < 40; i++) { const a = i % 10, b = Math.floor(i / 10), k = (a + b) / 12; page(-0.41 + 0.041 + a * 0.082, 0.37 - b * 0.075, 0.058, [0.038, 0.034, 0.016], k < 0.5 ? blend(light.violet, light.rose, k * 2) : blend(light.rose, light.apricot, k * 2 - 1), { round: 0.6, glow: 0.4 }); }
  for (let line = 0; line < 8; line++) { let x = -0.41; const y = 0.03 - line * 0.076, end = line === 3 || line === 7 ? 0.02 : 0.41; while (x < end - 0.04) { const len = Math.min(end - x, 0.06 + rnd() * 0.14); word(x, y, len, blend(light.line, light.indigo, 0.25)); x += len + 0.028; } }
  return out;
}

// ---------- globe ----------
const land = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP//wC//9AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7////////4AAAAAAAQAAAAOAAAAAAAAAAAAAAAAAAAD9/wf////+AAAP6AAAAAAAA+AAAAAAAAAAAAAAAAAICwP4//////wAAAeYAAAAAAAAEAAAAAAAAAAAAAAAB4IBp/A//////AAAAAAAAAAQAAAPYAAAAAAAAAAAAAAAf4S/4AA////8AAAAAAAADwAAH//4AAPkAAAAAAAAAA+AAOAAAA////gAAAAAAAAYAAL///AAAAAAAAAAAAAAH/+ej+wAB///8AAAAAAAAHAHR/////8B+AAACAAMAAAI/8HP/4AD///wAAAABYAAMA7/////////EAAAAP//C9R/8+HH8Af//+AAAAB/4AABj//////////9h8wD/////+HCecDwA//+AAAAAf//CP/3f////////////8D/////////gP8D//AAAAAD//+L//7////////////xx/////////0B8gH/AA/AAA/j+P////////////////AAP///////8+D8Af4ABwAAH+//////////////////4AH////////AADAA/AAAAAD/n//////////////////gA////////4AHgAB8AAAAAP8f///////////////i/gAAfsD/////gAfgAAAAAAAA/4D//////////////8MAAAAOAD/////AB/4AAAAAAIDPB/////////////8ABgAAABoAB/////AD/wAAAAAAwCcf/////////////gAfAAAAwAAD/////gf/gAAAAADgLB/////////////4AB4AAAAAAAH/////j//gAAAABzA9//////////////0AHAAAAAAAAP/////P//AAAAAGef///////////////8AYAAAAAAAAf///////8AAAAAB7////////////////QBAAAAAAAAB///////kQAAAAAAf///////////////9AAAAAAAAAABf/////7DwAAAAAf////////////////0AAAAAAAAAAD//////8AAAAAAA////////////////+QAAAAAAAAAAP//////+AAAAAAB///5n8P/////////wAAAAAAAAAAA//////9AAAAAAAH/n/Afj/////////+EAAAAAAAAAAH//////AAAAAAAf8DP8AfH/////////gwAAAAAAAAAAP/////4AAAAAAA/wHPxx+H////////wAAAAAAAAAAAA/////+AAAAAAAD8CEx//4///////+eAIAAAAAAAAAAD/////4AAAAAAAfwARn//j///////wYBgAAAAAAAAAAH/////AAAAAAAA+ACEf//P///////4wMAAAAAAAAAAAP////8AAAAAAAAD/AAA/////////+DBwAAAAAAAAAAA/////gAAAAAAAH/4AAD/////////4B4AAAAAAAAAAAAf///4AAAAAAAA//wAAf/////////wOAAAAAAAAAAAAB////AAAAAAAAH//48B//////////gAAAAAAAAAAAAAA//+cAAAAAAAAf//////////////+AAAAAAAAAAAAAAD/8AYAAAAAAAD//////8////////4AAAAAAAAAAAAAA3/gBgAAAAAAAf////9/5////////AAAAAAAAAAAAAAAv+ACAAAAAAAD/////z/wf//////4AAAAAAAAAAAAAACf4AAAAAAAAAf/////n/kA//////IAAAAAAAAAAAAAAA/AAAAAAAAAD/////+P/8B/////5AAAAAAAAAAAAAAAB+ABgAAAAAAP/////8//wH/+f/8AAAAAAAAAAAAAAAAH4MBgAAAAAA//////z/+AD/w/8gAAAAAAAAAAAAAAAAPxwA4AAAAAD//////n/4AP8B/mAAAAAAAAAAAAAAAAAP+AAAAAAAAP/////+P/AA/gH/ACAAAAAAAAAAAAAAAAN4AAAAAAAA//////8/gAD8AX+AIAAAAAAAAAAAAAAAAD+AAAAAAAD//////54AAHgAP8AAAAAAAAAAAAAAAAAAB4AAAAAAAP//////2AAAeAAvwBAAAAAAAAAAAAAAAAADAAAAAAAA///////gAAA4ACfAAAAAAAAAAAAAAAAAAAGD+gAAAAA//////+8AADgAIwAQAAAAAAAAAAAAAAAAANv/gAAAAD///////wAANAAgAAQAAAAAAAAAAAAAAAAAL//AAAAAH//////+AAAEAAAAHAAAAAAAAAAAAAAAAAAH/+AAAAAP//////4AAAQAGAEIAAAAAAAAAAAAAAAAAAf//gAAAAMg/////AAAAADYAwAAAAAAAAAAAAAAAAAAB///AAAAAAAf///8AAAAAGwHAAAAAAAAAAAAAAAAAAAP//8AAAAAAB////AAAAAANB8AAAAAAAAAAAAAAAAAAB///wAAAAAAH///4AAAAAA4PwgAAAAAAAAAAAAAAAAAH///wAAAAAA////AAAAAABw/ACAAAAAAAAAAAAAAAAA////wAAAAAB///4AAAAAADj5gNgAAAAAAAAAAAAAAAB////8AAAAAD///AAAAAAAGBGA/wAAAAAAAAAAAAAAAP////8AAAAAP//8AAAAAAAIAUAfwAAAAAAAAAAAAAAAf////4AAAAAf//wAAAAAAAYAAA/ggAAAAAAAAAAAAAB/////gAAAAB///AAAAAAAAOAAD+AAAAAAAAAAAAAAAD////+AAAAAH//8AAAAAAAAACABMAAAAAAAAAAAAAAAH////wAAAAAP//4AAAAAAAAAAAAAAAAAAAAAAAAAAAAf///+AAAAAA///gAAAAAAAAAAgQAAAAAAAAAAAAAAAA////wAAAAAH//+BAAAAAAAAAHhAAAAAAAAAAAAAAAAD////AAAAAAf//4MAAAAAAAAG8GAAAAAAAAAAAAAAAAD///8AAAAAD///DwAAAAAAAA/84AAAAAAAAAAAAAAAAH///wAAAAAP//4eAAAAAAAAH/7wAAAgAAAAAAAAAAAAP///AAAAAAf/+B4AAAAAAAA///AAAAAAAAAAAAAAAAA///4AAAAAB//4HgAAAAAAAP///AAAAAAAAAAAAAAAAD///gAAAAAD//gcAAAAAAAD///8ACAAAAAAAAAAAAAAP//4AAAAAAP/+BwAAAAAAAf///4AAAAAAAAAAAAAAAA//8AAAAAAA//4HAAAAAAAB////wAAAAAAAAAAAAAAAD//gAAAAAAB/+AAAAAAAAAH////gAAAAAAAAAAAAAAAP/+AAAAAAAH/4AAAAAAAAAf///+AAAAAAAAAAAAAAAB//4AAAAAAAP/gAAAAAAAAA////4AAAAAAAAAAAAAAAH//AAAAAAAA/8AAAAAAAAAD////gAAAAAAAAAAAAAAAf/4AAAAAAAB/gAAAAAAAAAP/P/+AAAAAAAAAAAAAAAB//gAAAAAAAH8AAAAAAAAAA/AP/wAAAAAAAAAAAAAAAH/8AAAAAAAAIAAAAAAAAAADgAv+AAAAAAAAAAAAAAAA/+AAAAAAAAAAAAAAAAAAAAAAAf4AAQAAAAAAAAAAAAD/4AAAAAAAAAAAAAAAAAAAAAAA/gAAgAAAAAAAAAAAAP/AAAAAAAAAAAAAAAAAAAAAAAAAAADgAAAAAAAAAAAA/wAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAAAAAAAAAAH8AAAAAAAAAAAAAAAAAAAAAAAAGAADAAAAAAAAAAAAAPwAAAAAAAAAAAAAAAAAAAAAAAAIAAYAAAAAAAAAAAAB/AAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAAAAAAHwAAAAAAAAAAAAAAAAAAAAAAAAAAA4AAAAAAAAAAAAAfgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeBgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAAAAAAAAAAAPgAACAOPh/4AAAAAAAAAAAAAAAAAAwAAAAAAAAAAAAP//gH///////4AAAAAAAAAAAAAAAAfgAAAAAAAAAAHv//+B/////////4AAAAAAAAAAAAAABvAAAAAAED///////4///////////wAAAAAAAAAA4AAE+AAAAAH/////////////////////gAAAAAAAAAH//9/4AAAAB/////////////////////4AAAAAH////////8AAAAAf////////////////////+AAAAAH////////sAAAAD//////////////////////wAAAA/////////+AABwH///////////////////////gAAAQD////////gAAPgR//////////////////////4AAAAAH////////8ODgA///////////////////////AAAAAH//////////4P/////////////////////////AAAAAf/////////////////////////////////////wD/+AA//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////w==';
let landBits;
export function isLand(lat, lon) {
  landBits ??= Uint8Array.from(atob(land), (c) => c.charCodeAt(0));
  const x = Math.floor((lon + 540) % 360 / 360 * 256), y = clamp(Math.floor((90 - lat) / 180 * 128), 0, 127);
  return (landBits[(y * 256 + x) >> 3] & (128 >> (x & 7))) > 0;
}
export const globeSize = 1.3;
export function onGlobe(lat, lon, r = globeSize) {
  const a = lat * Math.PI / 180, b = lon * Math.PI / 180;
  return [Math.cos(a) * Math.sin(b) * r, Math.sin(a) * r, Math.cos(a) * Math.cos(b) * r];
}
export const cities = [[6.5, 3.4], [51.5, -0.1], [40.7, -74], [-23.5, -46.6], [30, 31.2], [28.6, 77.2], [35.7, 139.7], [-33.9, 18.4], [1.3, 103.8], [37.8, -122.4], [-33.9, 151.2], [55.7, 37.6], [19.4, -99.1], [-1.3, 36.8], [25.2, 55.3], [64.1, -21.9]];
export const routes = [[0, 1], [0, 2], [1, 2], [0, 7], [4, 1], [3, 0], [5, 14], [13, 5], [2, 9], [5, 8], [6, 9], [8, 10], [11, 6], [12, 2], [14, 1], [13, 7], [3, 12], [15, 2], [4, 13], [8, 6]];
function* globe(n, s) {
  const out = [], rnd = dice(31), step = 0.0425 * s;
  const rows = function* (gap, wantLand) {
    const count = Math.round(Math.PI / gap);
    for (let j = 0; j < count; j++) {
      if (j % 8 === 7) yield;
      const lat = 90 - (j + 0.5) / count * 180, around = Math.max(3, Math.round(2 * Math.PI * Math.cos(lat * Math.PI / 180) / gap));
      for (let i = 0; i < around; i++) {
        const lon = (i + (j % 2) * 0.5) / around * 360 - 180;
        if (isLand(lat, lon) !== wantLand) continue;
        const n = onGlobe(lat, lon, 1), g = gap * globeSize, wide = 2 * Math.PI * Math.cos(lat * Math.PI / 180) / around * globeSize;
        if (wantLand) {
          const hill = 0.5 + 0.5 * Math.sin(lon * 0.13 + 2 * Math.sin(lat * 0.11)) * Math.cos(lat * 0.17 + lon * 0.05), tall = 0.03 + 0.05 * hill * hill + rnd() * 0.018;
          const shore = [[3, 0], [-3, 0], [0, 4], [0, -4]].some(([a, b]) => !isLand(clamp(lat + a, -89, 89), lon + b));
          const r = rnd(), color = r < 0.05 ? blend(light.violet, light.text, 0.6) : r < 0.12 ? dim(light.violet, 0.3) : blend(blend(light.violet, light.indigo, 0.35 - hill * 0.35), light.rose, shore ? 0.3 : hill * 0.18);
          out.push(slot(n.map((v) => v * (globeSize + tall * 0.6)), [wide * 0.47, g * 0.47, tall], dim(color, 0.95 + rnd() * 0.35), { n, round: r > 0.86 ? 1 : 0.5, glow: 0.1 + (shore ? 0.05 : 0) }));
        } else out.push(slot(n.map((v) => v * globeSize * 0.99), [wide * 0.46, g * 0.46, 0.016], dim(blend(light.indigo, light.violet, rnd() * 0.25), 0.16 + rnd() * 0.12), { n, round: 0.9, ao: 0.42 }));
      }
    }
  };
  yield* rows(step, true); yield* rows(step * 1.5, false);
  for (const [lat, lon] of cities) { const n = onGlobe(lat, lon, 1); out.push(slot(n.map((v) => v * (globeSize + 0.12)), [0.026, 0.026, 0.026], light.apricot, { n, round: 1, glow: 1.4 })); }
  return out;
}

// ---------- house ----------
const H = { w: 0.86, d: 0.8, wall: 1.28, rise: 0.82, floor: -1.05 };
// Windows in the order they go dark: downstairs first. face 'front' or 'side', centre along the wall, height, half sizes.
export const lamps = [
  { face: 'side', x: 0.38, y: 0.42, w: 0.17, h: 0.19 }, { face: 'side', x: -0.36, y: 0.42, w: 0.17, h: 0.19 }, { face: 'front', x: 0.42, y: 0.42, w: 0.2, h: 0.2 }, { face: 'front', x: -0.34, y: 0.66, w: 0.15, h: 0.055, door: true },
  { face: 'side', x: 0.38, y: 0.98, w: 0.14, h: 0.15 }, { face: 'side', x: -0.36, y: 0.98, w: 0.14, h: 0.15 }, { face: 'front', x: 0.0, y: 1.0, w: 0.3, h: 0.15 }, { face: 'front', x: 0, y: 1.58, w: 0.13, h: 0.13, disc: true },
];
export const lampPlace = (l, out = 0) => l.face === 'front' ? [l.x, H.floor + l.y, H.d + out] : [H.w + out, H.floor + l.y, -l.x];
const door = { x: -0.34, w: 0.17, h: 0.58 };
function* house(n, s) {
  const out = [], rnd = dice(41), f = H.floor, vary = (c, a = 0.3) => dim(c, 1 - a / 2 + rnd() * a);
  const put = (p, h, color, rest) => out.push(slot(p, h, color, rest));
  const wall = blend(blend(light.text, light.rose, 0.3), light.apricot, 0.22), trim = blend(light.text, light.apricot, 0.12), roof = blend(light.rose, light.violet, 0.12);
  const nearLamp = (face, x, y) => { let best = 0, id = 0; lamps.forEach((l, i) => { if (l.face !== face) return; const d = Math.hypot(Math.max(0, Math.abs(x - l.x) - l.w), Math.max(0, Math.abs(y - l.y) - l.h)), k = Math.exp(-d * 13); if (k > best) { best = k; id = i; } }); return best > 0.04 ? { job: jobs.light + id, amount: best * 0.22 } : {}; };
  const step = 0.074 * s;
  const face = function* (name, half, top) {
    const ny = Math.round((H.wall + (name === 'front' ? H.rise : 0)) / step), dir = name === 'front' ? FRONT : SIDE;
    for (let j = 0; j < ny; j++) {
      if (j % 6 === 5) yield;
      const y = (j + 0.5) * step, reach = top(y);
      const count = Math.round(2 * half / step / 1.35), wide = 2 * half / count;
      for (let i = 0; i <= count; i++) {
        const x = -half + (i + (j % 2) * 0.5) * wide, a = Math.max(-reach, x - wide / 2), b = Math.min(reach, x + wide / 2), mid = (a + b) / 2;
        if (b - a < 0.02) continue;
        if (lamps.some((l) => l.face === name && (l.disc ? Math.hypot(mid - l.x, y - l.y) < l.w + 0.03 : Math.abs(mid - l.x) < l.w + (b - a) * 0.3 && Math.abs(y - l.y) < l.h + step * 0.35))) continue;
        if (name === 'front' && Math.abs(mid - door.x) < door.w + (b - a) * 0.3 && y < door.h + 0.17) continue;
        const poke = rnd() * 0.012, r = rnd();
        const under = name === 'front' ? 1 : mix(1, 0.45, smooth(span(y, H.wall - 0.32, H.wall)));
        const p = name === 'front' ? [mid, f + y, H.d - 0.03 + poke] : [H.w - 0.03 + poke, f + y, -mid];
        put(p, [(b - a) / 2 - 0.004, step * 0.465, 0.035], vary(r < 0.07 ? blend(wall, light.rose, 0.45) : wall, 0.26), { n: dir, round: 0.5, ao: under * mix(0.6, 1, span(y, 0, 0.25)), ...nearLamp(name, mid, y) });
      }
    }
  };
  const slope = (y) => y < H.wall ? H.w : H.w * (1 - (y - H.wall) / H.rise) - 0.03;
  yield* face('front', H.w, slope); yield* face('side', H.d, () => H.d);
  yield;
  // Windows: glowing panes, a frame, a cross and a sill.
  lamps.forEach((l, id) => {
    const front = l.face === 'front', nrm = front ? FRONT : SIDE, at = (x, y, z) => { const p = lampPlace(l, z); return front ? [p[0] + x, p[1] + y, p[2]] : [p[0], p[1] + y, p[2] - x]; };
    const on = { n: nrm, job: jobs.light + id }, bar = (x, y, w, h, z = 0.02, d = 0.028) => put(at(x, y, z), [w, h, d], vary(trim, 0.1), { n: nrm, round: 0.5, job: jobs.light + id, amount: 0.05 });
    const cols = l.door ? 3 : Math.max(2, Math.round(l.w / 0.085)), rows = l.door ? 1 : 2, pane = dim(blend(light.indigo, light.violet, 0.2), 0.3);
    if (l.disc) {
      for (let i = 0; i < 4; i++) put(at((i % 2 - 0.5) * l.w, (i > 1 ? 0.5 : -0.5) * l.w, -0.03), [l.w * 0.46, l.w * 0.46, 0.012], pane, { ...on, round: 0.6, amount: 0.85 });
      for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; put(at(Math.cos(a) * (l.w + 0.015), Math.sin(a) * (l.w + 0.015), 0.01), [0.034, 0.024, 0.03], vary(trim, 0.1), { n: nrm, up: front ? [Math.cos(a), Math.sin(a), 0] : UP, round: 0.7 }); }
      return;
    }
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) put(at(((i + 0.5) / cols * 2 - 1) * l.w, ((j + 0.5) / rows * 2 - 1) * l.h, -0.03), [l.w / cols * 0.94, l.h / rows * 0.94, 0.012], pane, { ...on, round: 0.4, amount: 0.62 + 0.3 * (1 - j) + 0.12 * rnd() });
    bar(0, l.h + 0.018, l.w + 0.03, 0.02); bar(-l.w - 0.018, 0, 0.018, l.h); bar(l.w + 0.018, 0, 0.018, l.h);
    if (!l.door) { bar(0, -l.h - 0.025, l.w + 0.055, 0.022, 0.05, 0.055); if (l.w > 0.18) bar(0, 0, 0.011, l.h, 0, 0.02); bar(0, 0, l.w, 0.01, 0, 0.02);
      if (!front || l.y < 0.8) for (const side of [-1, 1]) for (let i = 0; i < 4; i++) put(at(side * (l.w + 0.078), ((i + 0.5) / 4 * 2 - 1) * l.h, 0.018), [0.036, l.h / 4 * 0.9, 0.018], vary(light.violet, 0.3), { n: nrm, round: 0.5, job: jobs.light + id, amount: 0.05 }); }
  });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) put([door.x + ((i + 0.5) / 4 * 2 - 1) * door.w, f + 0.02 + (j + 0.5) * door.h / 5, H.d - 0.005], [door.w / 4 * 0.94, door.h / 10 * 0.95, 0.03], vary(blend(light.violet, light.indigo, 0.3), 0.35), { round: 0.4, job: jobs.light + 3, amount: j === 4 ? 0.12 : 0.02 });
  put([door.x + 0.11, f + 0.3, H.d + 0.045], [0.018, 0.018, 0.018], light.apricot, { round: 1, glow: 0.5 });
  for (const x of [-1, 1]) for (let j = 0; j < 5; j++) put([door.x + x * (door.w + 0.025), f + 0.02 + (j + 0.5) * 0.13, H.d + 0.015], [0.02, 0.062, 0.035], vary(trim, 0.15), { round: 0.4 });
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) put([door.x + (i - 1.5) * 0.115, f + 0.1 - j * 0.03, H.d + 0.07 + j * 0.085], [0.054, 0.04, 0.035], vary(trim, 0.25), { n: UP, up: [0, 0, -1], round: 0.5, job: jobs.light + 3, amount: 0.2 });
  // Roof: overlapping shingles on both slopes, then the ridge and the white edge boards.
  const over = 0.15, run = Math.hypot(H.w, H.rise), slant = (run + over) / run, sn = unit([H.rise, H.w, 0]), down = unit([H.w, -H.rise, 0]);
  const shingle = 0.115 * s, courses = Math.round(run * slant / shingle), deep = 2 * (H.d + 0.12);
  for (const dir of [1, -1]) for (let j = 0; j < courses; j++) {
    if (j % 5 === 4) yield;
    const along = (j + 0.5) / courses * run * slant, count = Math.round(deep / shingle / 0.95);
    for (let i = 0; i <= count; i++) {
      const z = -deep / 2 + (i + (j % 2) * 0.5) * deep / count, a = Math.max(-deep / 2, z - deep / count / 2), b = Math.min(deep / 2, z + deep / count / 2);
      if (b - a < 0.02) continue;
      const tip = unit(add(sn, down, 0.16)), nrm = [tip[0] * dir, tip[1], 0], base = add(add([0, f + H.wall + H.rise, 0], down, along), sn, 0.045 + rnd() * 0.012), r = rnd();
      put([base[0] * dir, base[1], (a + b) / 2], [(b - a) / 2 * 0.955, run * slant / courses * 0.58, 0.026], vary(r < 0.08 ? blend(roof, light.apricot, 0.5) : r < 0.2 ? dim(roof, 0.5) : roof, 0.35), { n: nrm, up: [-down[0] * dir, -down[1], 0], round: 0.7 });
    }
  }
  for (let i = 0; i < 16; i++) put([0, f + H.wall + H.rise + 0.06, -deep / 2 + (i + 0.5) * deep / 16], [0.055, deep / 32 * 0.94, 0.05], vary(blend(roof, light.text, 0.12), 0.2), { n: UP, up: [0, 0, 1], round: 0.8 });
  for (const dir of [1, -1]) for (let i = 0; i < 11; i++) { const p = add(add([0, f + H.wall + H.rise, 0], down, (i + 0.5) / 11 * run * slant), sn, 0.005); put([p[0] * dir, p[1], H.d + 0.13], [0.045, run * slant / 22 * 0.96, 0.02], vary(trim, 0.12), { up: [-down[0] * dir, -down[1], 0], round: 0.5 }); }
  // Chimney with slow smoke.
  for (let j = 0; j < 9; j++) for (let i = 0; i < 4; i++) { const a = [[1, 1], [1, -1], [-1, 1], [-1, -1]][i], wide = j > 6 ? 0.075 : 0.064; put([0.42 + a[0] * wide, f + 1.62 + j * 0.068, -0.3 + a[1] * wide], [wide * 0.95, 0.032, wide * 0.95], vary(j > 6 ? trim : blend(light.apricot, light.rose, 0.5), 0.4), { round: 0.35 }); }
  for (let i = 0; i < 16; i++) put([0.42 + (rnd() - 0.5) * 0.13, f + 2.27, -0.3 + (rnd() - 0.5) * 0.1], Array(3).fill(0.035 + 0.045 * rnd()), blend(light.soft, light.rose, 0.3), { round: 1, job: jobs.smoke, amount: i / 16 });
  // The garden: an island of tiles that catches the light from the windows and the shade of the walls.
  const g = 0.1 * s, reach = Math.ceil(1.75 / g);
  for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
    if (i === -reach && j % 5 === 0) yield;
    const x = (i + (j & 1) * 0.5) * g, z = j * g, r = Math.hypot(x * 0.95, z), a = Math.atan2(z, x), rim = 1.62 + 0.07 * Math.sin(a * 5 + 1) + 0.05 * Math.sin(a * 9);
    if (r > rim || (Math.abs(x) < H.w - 0.08 && Math.abs(z) < H.d - 0.08)) continue;
    if (Math.abs(x - door.x) < 0.235 + g * 0.3 && z > H.d - 0.1 && z < H.d + 0.28 + g * 0.3) continue;
    const path = z > H.d && Math.abs(x - door.x - 0.12 * Math.sin((z - H.d) * 3)) < 0.17;
    const gap = Math.hypot(Math.max(0, Math.abs(x) - H.w), Math.max(0, Math.abs(z) - H.d)), shade = mix(0.3, 1, smooth(span(gap, 0, 0.35)));
    let best = 0, id = 0;
    lamps.forEach((l, k) => { if (l.y > 0.8) return; const [out1, side, high] = l.face === 'front' ? [z - H.d, x - l.x, l.y] : [x - H.w, -z - l.x, l.y]; if (out1 < -0.02) return; const lit = Math.exp(-((side / (l.w * (1 + out1 * 1.3) + 0.03)) ** 4)) * Math.exp(-(((out1 - high * 0.55) / 0.42) ** 2)) * (l.door ? 0.5 : 1); if (lit > best) { best = lit; id = k; } });
    const color = path ? blend(light.soft, light.apricot, 0.2) : blend(blend(light.indigo, light.violet, rnd() * 0.6), light.raised, 0.35), drop = Math.max(0, r - rim + 0.3) ** 2 * 0.6;
    put([x, f - 0.04 - drop + rnd() * 0.018 + (path ? 0.02 : 0), z], [g * 0.47, g * 0.47, 0.05], vary(dim(color, path ? 0.6 : 0.5), 0.5), { n: UP, up: [0, 0, -1], round: path ? 0.8 : 0.45, ao: shade, job: best > 0.03 ? jobs.light + id : 0, amount: best * (path ? 0.5 : 0.42) });
  }
  yield;
  // Round bushes and one tree.
  const ballTree = (x, y, z, size, count, a, b) => { for (let i = 0; i < count; i++) { const u = 1 - 2 * (i + 0.5) / count, r = Math.sqrt(1 - u * u), t = i * 2.39996, nrm = [r * Math.cos(t), u, r * Math.sin(t)], k = size * (0.92 + rnd() * 0.16), q = size * 1.75 / Math.sqrt(count) * (0.85 + rnd() * 0.4); put(add([x, y, z], nrm, k), [q, q, q], vary(blend(a, b, span(u, -0.4, 1)), 0.4), { n: nrm, round: rnd() < 0.7 ? 1 : 0.5, ao: mix(0.4, 1, span(u, -0.9, 0.3)) }); } };
  const c = Math.round(56 / s / s), leaf = blend(light.indigo, light.violet, 0.5);
  ballTree(1.22, f + 0.1, 1.0, 0.2, c, light.indigo, leaf); ballTree(1.0, f + 0.07, 1.18, 0.13, c / 2 | 0, light.indigo, light.violet);
  ballTree(0.98, f + 0.06, -1.05, 0.2, c / 2 | 0, light.indigo, leaf); ballTree(-0.98, f + 0.08, 1.0, 0.15, c / 2 | 0, light.indigo, leaf);
  for (let i = 0; i < 6; i++) put([-1.32, f + 0.05 + i * 0.09, 0.5], [0.045, 0.045, 0.045], vary(blend(light.raised, light.apricot, 0.25), 0.3), { round: 0.6 });
  ballTree(-1.32, f + 0.88, 0.5, 0.36, c * 2, light.indigo, blend(light.violet, light.rose, 0.35));
  return out;
}

// ---------- brain ----------
// Where the brain is seen from when it stands still, in its own directions, and what is right and up from there.
const seen = [-0.333, 0.06, 0.941], seenRight = unit(cross(UP, seen)), seenUp = cross(seen, seenRight);
// The folds, drawn the way they run on a real brain with its forehead on the left: x right, y up, point after point.
// The ones that matter most come first. A brain made of few blocks leaves the last ones out.
const folds = [
  [0.2, 1.2, 0.1, 0.92, 0.16, 0.74, -0.02, 0.56, 0.02, 0.36, -0.16, 0.2, -0.18, 0.05],
  [-0.1, 1.2, -0.16, 0.95, -0.1, 0.8, -0.28, 0.62, -0.26, 0.42, -0.44, 0.26, -0.46, 0.04],
  [0.52, 1.2, 0.4, 0.95, 0.44, 0.76, 0.27, 0.58, 0.3, 0.38, 0.12, 0.2, 0.1, 0.06],
  [-1, -0.22, -0.72, -0.13, -0.45, -0.1, -0.18, -0.05, 0.1, -0.08, 0.32, 0, 0.5, 0.05],
  [-0.24, 0.72, -0.5, 0.78, -0.72, 0.66, -0.92, 0.68, -1.2, 0.5],
  [-0.4, 0.34, -0.62, 0.44, -0.8, 0.32, -1.02, 0.38, -1.3, 0.2],
  [-0.6, -0.2, -0.66, 0.06, -0.86, 0.12, -1, 0.02, -1.25, -0.04],
  [0.3, 0.46, 0.52, 0.5, 0.66, 0.4, 0.84, 0.52, 0.92, 0.72, 1.2, 0.8],
  [0.3, -0.15, 0.36, 0.1, 0.54, 0.2, 0.7, 0.08, 0.68, -0.2],
  [0.66, 0.4, 0.8, 0.24, 1, 0.3, 1.16, 0.18, 1.5, 0.24],
  [-0.92, -0.3, -0.66, -0.24, -0.46, -0.32, -0.2, -0.24, 0.04, -0.3, 0.26, -0.2, 0.6, -0.16],
  [-0.8, -0.52, -0.52, -0.45, -0.3, -0.52, -0.04, -0.45, 0.2, -0.48, 0.4, -0.36],
  [0.74, 1.2, 0.68, 0.94, 0.78, 0.78, 0.66, 0.66],
  [-0.5, 1.2, -0.46, 0.98, -0.58, 0.86], [-0.86, 1.1, -0.8, 0.86], [-1.02, 0.68, -1.06, 0.52, -0.96, 0.4], [0.98, 0.06, 1.12, -0.04, 1.4, 0],
  [1, 1, 0.98, 0.84], [-0.14, 0.18, -0.3, 0.1], [0.84, 0.52, 0.98, 0.44], [0.44, 0.76, 0.58, 0.74],
];
const drawn = {};
const cellOf = (x, y) => Math.round(x / 0.1) * 100 + Math.round(y / 0.1);
// The folds as short straight pieces, sorted by place so that the nearest one is found quickly.
function foldLines(many) {
  if (drawn[many]) return drawn[many];
  const near = drawn[many] = new Map();
  for (const p of folds.slice(0, many)) {
    const n = p.length / 2, at = (i, k) => p[clamp(i, 0, n - 1) * 2 + k];
    const curve = (i, t) => [0, 1].map((k) => { const [a, b, c, d] = [at(i - 1, k), at(i, k), at(i + 1, k), at(i + 2, k)]; return (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) / 2; });
    for (let i = 0; i < (n - 1) * 5; i++) {
      const [x, y] = curve(Math.floor(i / 5), i % 5 / 5), to = curve(Math.floor(i / 5), i % 5 / 5 + 0.2), piece = [x, y, to[0] - x, to[1] - y];
      for (let a = -3; a < 4; a++) for (let b = -3; b < 4; b++) { const k = cellOf(x + a / 10, y + b / 10); if (!near.has(k)) near.set(k, []); near.get(k).push(piece); }
    }
  }
  return near;
}
// How deep in a fold a point is, 0 to 1, and which way the fold falls. wide is half the width of a fold.
function crease(p, { lines, wide }) {
  let x = dot(p, seenRight), y = dot(p, seenUp), best = 1, wayX = 0, wayY = 1;
  // Nothing in a brain runs straight.
  [x, y] = [x + 0.022 * Math.sin(y * 13 + 1) + 0.012 * Math.sin(y * 29), y + 0.022 * Math.sin(x * 12) + 0.012 * Math.sin(x * 27 + 2)];
  for (const [ax, ay, dx, dy] of lines.get(cellOf(x, y)) ?? []) {
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy + 1e-9)), a = x - ax - dx * t, b = y - ay - dy * t, d = a * a + b * b;
    if (d < best) { best = d; wayX = a; wayY = b; }
  }
  // A narrow cut between two round backs.
  return { deep: 0.78 * Math.exp(-best / wide ** 2) + 0.22 * Math.exp(-best / (wide * 2.6) ** 2), way: add(seenRight.map((v) => v * wayX), seenUp, wayY) };
}
// The stem flares out of the underside, bends back and gets lost in the dark before it ends.
const stemAt = (t) => [0.3 + 0.1 * t + 0.24 * t * t, -0.36 - 1.06 * t, 0], stemWide = (t) => mix(0.13, 0.36, (1 - t) ** 2.6), stemGone = (t) => smooth(span(t, 0.42, 0.98));
// Each part maps a direction to a point on its skin. deep is how far down in a fold the point is, 0 to 1.
const parts = [
  { name: 'top', area: 1, skin: ([x, y, z]) => [x * (1.42 - 0.06 * y) + 0.02, y * (y > 0 ? 0.92 - 0.1 * x * x + 0.05 * x : 0.56 - 0.1 * x) + 0.2 - 0.05 * x, z * (0.9 + 0.08 * x)], fold: crease, depth: 0.09 },
  { name: 'temple', area: 0.4, skin: ([x, y, z]) => { const a = x * 0.88, b = y * 0.35; return [a * 0.98 - b * 0.16 - 0.26, b + a * 0.15 - 0.25, z * 0.56 + 0.34]; }, fold: crease, depth: 0.09 },
  { name: 'small', area: 0.3, skin: ([x, y, z]) => [x * 0.5 + 0.86, y * 0.33 - 0.52 + 0.12 * x, z * 0.6 + 0.08], fold: (p, { tight }) => ({ deep: Math.exp(-((Math.sin((p[1] - 0.25 * p[0] + 0.06 * Math.sin(p[0] * 7)) * 20 * tight) / 0.45) ** 2)), way: [-0.25, 1, 0] }), depth: 0.075 },
  { name: 'stem', area: 0.16, skin: ([x, y, z]) => { const t = (1 - y) / 2, r = stemWide(t), l = Math.hypot(x, z) || 1, p = stemAt(t); return [p[0] + x / l * r, p[1], z / l * r]; }, fold: () => ({ deep: 0, way: [1, 0, 0] }), depth: 0 },
];
const inside = (part, p) => {
  if (part === 'top') { const [x, y, z] = [(p[0] - 0.02) / 1.42, p[1] - 0.2 + 0.035 * p[0], p[2] / 0.9]; return x * x + (y / (y > 0 ? 0.9 : 0.56)) ** 2 + z * z < 0.97; }
  if (part === 'temple') { const x = (p[0] + 0.26) / 0.88; return x * x + ((p[1] + 0.25 - (p[0] + 0.26) * 0.15) / 0.35) ** 2 + ((p[2] - 0.34) / 0.56) ** 2 < 0.97; }
  if (part === 'small') return ((p[0] - 0.86) / 0.5) ** 2 + ((p[1] + 0.52 - 0.24 * (p[0] - 0.86)) / 0.33) ** 2 + ((p[2] - 0.08) / 0.6) ** 2 < 0.97;
  return false;
};
// Points along the brain's outline, for the glow that hugs it.
export function outline(n) {
  const list = [], right = seenRight, up = seenUp;
  for (const part of parts) { if (part.name === 'stem') continue; for (let i = 0; i < n * part.area; i++) { const a = i / (n * part.area) * 6.283, p = part.skin(add(right.map((v) => v * Math.cos(a)), up, Math.sin(a))); if (!parts.some((o) => o !== part && inside(o.name, p))) list.push({ p: add(p, seen, -0.4), x: Math.cos(a), y: Math.sin(a) }); } }
  return list;
}
// 60 places for lights: [part, x, y] of a direction, three numbers each. They lie on ridges, face the viewer and are as
// far from each other as they can be. They never change, because a light belongs to its place.
const spots = [0,-.25,-.01,2,.71,.27,0,-.96,-.24,0,.6,.61,1,-.64,-.62,2,-.97,-.19,0,-.34,.91,0,.08,.92,0,.41,-.47,0,-.62,.26,0,.84,-.1,1,-.24,-.07,0,-.7,-.44,0,.1,.29,2,-.16,-.58,0,-.24,.53,1,.39,.14,0,-.44,-.23,2,-.33,.63,0,-.13,.94,0,-.92,.34,0,.41,.18,0,.38,.7,2,.19,.75,0,-.46,.12,0,-.45,.42,1,-.98,-.14,0,-.77,-.03,0,.03,.03,1,-.53,0,0,-.08,.41,0,.81,.32,0,.6,-.28,0,-.61,-.11,1,.04,-.73,1,-.11,.62,0,-.83,-.51,1,-.33,-.73,2,.34,-.36,1,-.78,.13,2,-.63,-.61,0,.11,.57,0,-.33,.7,0,-.1,-.28,0,-.08,.68,0,.23,.08,0,.31,.4,0,-.26,.26,1,.71,-.3,0,-.79,.31,1,.39,-.62,0,-.5,.71,0,.58,.37,0,.27,.87,2,-.68,.17,1,.06,.14,0,-.9,.05,0,.19,-.34,1,-.56,.64,0,.64,.13];
export const spotCount = spots.length / 3;
export function brainSpot(i) {
  const [k, x, y] = spots.slice(i * 3, i * 3 + 3), { skin } = parts[k], d = [x, y, Math.sqrt(1 - x * x - y * y)], p = skin(d);
  const t1 = unit(cross(d, UP)), t2 = cross(d, t1), next = (t) => add(skin(unit(add(d, t, 0.012))), p, -1), n = unit(cross(next(t1), next(t2)));
  return { p, n: dot(n, d) < 0 ? n.map((v) => -v) : n };
}
function* brain(n, s) {
  const out = [], rnd = dice(51), gap = 0.0455 * s, cell = gap * 1.6, near = new Map(), key = (a, b, c) => (a + 200) * 160000 + (b + 200) * 400 + c + 200;
  const many = n > 3500, grooves = { lines: foldLines(many ? 99 : 13), wide: many ? 0.024 : 0.027, tight: many ? 0.94 : 0.74 }, deeper = 1.15, core = many ? 260 : 150, fat = many ? 1 : 1.2;
  let rested = 0;
  const free = (p, room) => {
    const x = Math.floor(p[0] / cell), y = Math.floor(p[1] / cell), z = Math.floor(p[2] / cell);
    for (let a = x - 1; a < x + 2; a++) for (let b = y - 1; b < y + 2; b++) for (let c = z - 1; c < z + 2; c++) { const list = near.get(key(a, b, c)); if (list) for (const q of list) if (far(p, q) < room) return false; }
    return true;
  };
  const keep = (p) => { const k = key(...p.map((v) => Math.floor(v / cell))), list = near.get(k); if (list) list.push(p); else near.set(k, [p]); };
  yield;
  for (const part of parts) {
    const depth = part.depth * deeper, stem = part.name === 'stem';
    // Dark balls just under the skin, so the gaps between flakes look into flesh and not through it.
    if (!stem) for (let i = 0; i < core * part.area; i++) {
      const u = 1 - 2 * (i + 0.5) / (core * part.area), a = i * 2.39996, r = Math.sqrt(1 - u * u), d = [r * Math.cos(a), u, r * Math.sin(a)];
      if (d[2] < -0.15) continue;
      const skin = part.skin(d), mid = part.skin([0, 0, 0]), k = (part.name === 'top' ? 0.2 : 0.13) * fat, inn = unit(add(mid, skin, -1));
      out.push(slot(add(skin, inn, k + depth * 1.2), [k, k, k], dim(blend(light.indigo, light.violet, 0.25), 0.25), { n: d, round: 1, ao: 0.04, glow: 0.05, job: jobs.core }));
    }
    else for (let i = 0; i < 12; i++) { const t = 0.06 + i / 11 * 0.72, k = stemWide(t) * 0.8, lit = 1 - stemGone(t); out.push(slot(stemAt(t), [k, k, k], dim(light.indigo, 0.25 * lit), { round: 1, ao: 0.04, glow: 0.05, job: jobs.core })); }
    const tries = Math.round(26 * part.area / gap / gap);
    for (let i = 0; i < tries; i++) {
      // A flake is far more work than a try that finds no room, so the bites are counted in both.
      if (i % 400 === 399 || out.length - rested > 30) { rested = out.length; yield; }
      const u = rnd() * 2 - 1, a = rnd() * 6.283, r = Math.sqrt(1 - u * u), d = [r * Math.cos(a), u, r * Math.sin(a)];
      if (dot(d, seen) < -0.4) continue;
      const flat = part.skin(d);
      if (!free(flat, gap * 0.88) || parts.some((o) => o !== part && inside(o.name, flat))) continue;
      const t1 = unit(cross(d, Math.abs(d[1]) < 0.9 ? UP : SIDE)), t2 = cross(d, t1), e = 0.012, d1 = unit(add(d, t1, e)), d2 = unit(add(d, t2, e));
      // How much the skin faces the viewer. What nobody ever sees stays empty, the edge gets fewer and bigger flakes, the front the most.
      const level = unit(cross(add(part.skin(d1), flat, -1), add(part.skin(d2), flat, -1))), facing1 = dot(level, seen) * (dot(level, d) < 0 ? -1 : 1), edge = stem ? 1 : mix(1.6, 1, smooth(span(facing1, 0, 0.65)));
      if (facing1 < (stem ? 0 : -0.1)) continue;
      const { deep, way } = part.fold(flat, grooves), high = 1 - deep;
      // Flakes crowd on the ridges and thin out down in the folds, where the dark shows.
      const lost = stem ? stemGone((1 - u) / 2) : 0, seenYet = (1 - lost) ** 2.5;
      if (rnd() < Math.max(deep * 0.4, lost ** 2.5) || !free(flat, gap * edge * (stem ? 1.1 : mix(1.1, 0.88, high)))) continue;
      keep(flat);
      const sink = (at, down) => add(at, unit(add(at, stem ? at : [mix(0, at[0], 0.4), 0, 0], -1)), -down * depth), next = (dir) => { const at = part.skin(dir); return sink(at, part.fold(at, grooves).deep); };
      const here = sink(flat, deep), p1 = next(d1), p2 = next(d2);
      let nrm = unit(cross(add(p1, here, -1), add(p2, here, -1)));
      if (dot(nrm, d) < 0) nrm = nrm.map((v) => -v);
      nrm = unit(add(nrm, d, 0.9));
      const r1 = rnd(), patch = Math.sin(flat[0] * 3.1 + 1) * Math.sin(flat[1] * 4.3 + flat[2] * 2), warm = Math.sin(flat[0] * 4.3 + 2.2) * Math.sin(flat[1] * 5.1 - flat[2] * 1.7 + 0.6);
      const ridge = high ** 1.6;
      let body = blend(blend(light.indigo, light.violet, clamp(0.2 + high * 0.8 - (stem ? 0.5 : 0))), light.rose, clamp(patch * 0.35 + (r1 < 0.12 ? 0.3 : 0)));
      if (!stem) body = blend(body, ember, ridge * smooth(span(warm + rnd() * 0.5, 0.45, 0.95)) * 0.9);
      const color = dim(r1 > 0.96 && high > 0.8 ? blend(body, light.text, 0.6) : body, mix(0.04, 1.2, ridge) * (0.75 + rnd() * 0.5) * (stem ? 0.5 * seenYet : 1)), size = gap * edge * (1 - 0.5 * lost) * mix(0.6, many ? 0.91 : 0.96, high) * (0.85 + rnd() * 0.3);
      // Slivers lie along the folds, like brushed hair.
      const lie = unit(cross(nrm, way)), up = unit(add(lie, cross(nrm, lie), (rnd() - 0.5) * 0.7)), flip = rnd() < 0.5 ? -1 : 1;
      out.push(slot(here, [size * 0.74, size * 1.25, 0.01 + 0.006 * rnd()], color, { n: nrm, up: up.map((v) => v * flip), tri: 1, round: 0.5, glow: 0.05 + 0.05 * ridge, ao: mix(0.08, 1, high) * seenYet ** 2, job: jobs.brain, amount: high * seenYet }));
    }
  }
  return out;
}

// ---------- putting them together ----------
const makers = { loose, laptop, globe, house, brain };
// Block sizes that are nearly right, so the search below is short.
const close = { loose: 1, laptop: 0.665, globe: 1.028, house: 0.706, brain: 0.69 };
// The way each thing builds itself, from one side to the other. The globe grows from its middle ring.
const sweep = { loose: [1, -0.4, 0.2], laptop: [-0.6, 0.75, -0.5], globe: [0.3, 0, 0.1], house: [0.25, 1, 0.1], brain: [1, 0.45, 0] };

// Builds a thing in small bites, so a page can spread the work over many frames. The last value holds the attributes.
export function* shapeSteps(name, count) {
  const make = function* (size) { const made = makers[name](count, size); if (Array.isArray(made)) { yield; return made; } return yield* made; }, extra = name === 'loose' ? 0 : Math.round(count * 0.02);
  let size = Math.sqrt(4200 / count) * close[name] * (count < 3500 ? 1.035 : 1), slots = yield* make(size);
  // Find the block size that uses the blocks we have.
  for (let i = 0; i < 9 && (slots.length > count - extra || (i < 2 && slots.length < count * 0.86 && name !== 'loose')); i++) {
    size *= clamp(Math.sqrt(slots.length / (count - extra)), 0.8, 1.25) * (slots.length > count - extra ? 1.012 : 1.02);
    slots = yield* make(size);
  }
  slots.length = Math.min(slots.length, count - extra);
  const rnd = dice(name.length * 77), dir = unit(sweep[name]);
  // Spare blocks drift around the thing, the rest wait unseen inside it.
  const real = slots.length;
  for (let i = 0; i < extra; i++) {
    const a = rnd() * 6.283, r = 1.9 + rnd() * 2.6, h = 0.01 + 0.045 * rnd() ** 5;
    const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.55 - 0.7;
    slots.push(slot([x, (rnd() * 2 - 1) * 1.7, Math.abs(x) < 1.8 ? -Math.abs(z) - 0.9 : z], [h, h, h * 0.6], blend(i % 2 ? light.violet : light.apricot, light.text, rnd() * 0.35), { n: unit([rnd() - 0.5, rnd() - 0.5, 1]), tri: name === 'brain' && rnd() < 0.7 ? 1 : 0, round: rnd() < 0.5 ? 1 : 0.35, glow: 0.25, job: jobs.drift, amount: rnd() * 6.28 }));
  }
  while (slots.length < count) { const host = slots[Math.floor(rnd() * real)]; slots.push({ ...host, p: add(host.p, host.n, -0.04), h: [0, 0, 0], glow: 0 }); }
  // When it is a piece's turn, by place, with a little disorder at the front of the wave. What lies under the skin comes last.
  let low = Infinity, high = -Infinity;
  for (const o of slots) { const v = name === 'globe' ? Math.abs(o.p[1]) + dot(o.p, dir) * 0.35 : dot(o.p, dir); if (o.job !== jobs.drift) { low = Math.min(low, v); high = Math.max(high, v); } o.v = v; }
  for (const o of slots) o.turn = clamp(span(o.v, low, high) * 0.86 + (o.job === jobs.core ? 0.2 : rnd() * 0.14));
  yield;
  // Neighbours stay near each other on the way to the next thing.
  slots.sort((a, b) => (a.p[0] + a.p[1] * 0.35) - (b.p[0] + b.p[1] * 0.35));
  yield;
  const data = Object.fromEntries(['place', 'size', 'turn', 'paint', 'about'].map((k) => [k, new Float32Array(count * 4)]));
  for (let i = 0; i < count; i++) {
    const o = slots[i];
    data.place.set([...o.p, o.turn], i * 4);
    data.size.set([...o.h, o.round], i * 4);
    data.turn.set(facing(o.n, o.up), i * 4);
    data.paint.set([...o.color, o.glow], i * 4);
    data.about.set([o.ao, o.tri, o.job, o.amount], i * 4);
    if (i % 500 === 499) yield;
  }
  return data;
}
