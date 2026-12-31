// thinkingSphere: four small balls that stand for remembering, planning, doing and checking.
import { calm, mix, smooth, span, Spring } from './motion.js';
import { make, roundBox, shade, sign } from './signs.js';
import { colors, rgb } from './theme.js';

const TAU = Math.PI * 2, WHITE = [1, 1, 1], TEXT = rgb(colors.text), LINE = rgb(colors.line), PANEL = rgb(colors.panel), DIM = LINE.map((v, k) => mix(PANEL[k], v, 0.55));

// Timings are written in fifteenths of a second.
const F = 15;
// Sphere 1. Rows are waves over the five bands: [starts, step, full, step, fades, step, gone, step].
const WAVES = [[1, 0.5, 5.5, 3.6, 6.5, 3.7, 10.5, 4.3], [23, 3.25, 28, 3.25, 40, 2.75, 45, 3], [60, 2.5, 67, 3, 75, 2, 83, 1.5]];
const band = (f, i) => Math.max(...WAVES.map((w) => smooth(span(f, w[0] + w[1] * i, w[2] + w[3] * i)) * (1 - smooth(span(f, w[4] + w[5] * i, w[6] + w[7] * i)))));
// The three curved gaps under the cap: [lowest point, roundness], for a ball of radius 1.
const EDGES = [[-0.17, 1.3], [0.252, 1.64], [0.63, 1.86]];
// Sphere 2. When each pass of dots starts, and how steep its V is.
const DROPS = [[0, 0.21], [5.6, 0.42], [12, 0.21], [18, 0.42], [24.3, 0.42], [31, 0.21]];

// Sphere 3. Four rows of dashes follow each other. Sphere 4. Passes lean one way, then the other: [start, lean].
const ROWS_OF_FOUR = [0, 1, 2, 3], COLUMNS = [[3, 1], [7.3, -1], [12, 1], [16.3, -1]];

const spheres = {
  1: { loop: 90, still: 14, draw(ctx, R, ratio, f) {
    const r = R * 0.95;
    const level = [0, 1, 2, 3, 4].map((i) => shade(DIM, WHITE, band(f, i)));
    const edge = ([low, round]) => { const wide = Math.asin(1.08 / round); ctx.arc(0, (low - round) * r, round * r, Math.PI / 2 - wide, Math.PI / 2 + wide); };
    const cap = () => ctx.ellipse(0, -0.794 * r, 0.507 * r, 0.21 * r, 0, 0, TAU);
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip();
    ctx.fillStyle = level[1]; ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.fillStyle = level[0]; ctx.beginPath(); cap(); ctx.fill();
    EDGES.forEach((it, i) => {
      ctx.fillStyle = level[i + 2];
      ctx.beginPath(); edge(it); ctx.lineTo(-r * 1.1, r * 1.1); ctx.lineTo(r * 1.1, r * 1.1); ctx.fill();
    });
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineWidth = Math.max(1 / ratio, r * 0.058);
    ctx.beginPath(); cap(); ctx.stroke();
    for (const it of EDGES) { ctx.beginPath(); edge(it); ctx.stroke(); }
    ctx.restore();
  } },
  2: { loop: 48, still: 10.5, draw(ctx, R, ratio, f) {
    const gap = rails(ctx, R, ratio, false);
    // The ball ends a little outside the lines, so the outer dots are whole in the middle and cut only near the ends.
    ctx.beginPath(); ctx.arc(0, 0, R * 1.065, 0, TAU); ctx.clip();
    ctx.fillStyle = shade(WHITE);
    ctx.beginPath();
    for (const [start, steep] of DROPS) for (let i = -2; i <= 2; i++) {
      const y = (f - start) * 0.39 - 1.12 - Math.abs(i) * steep;
      if (Math.abs(y) < 1.2) { ctx.moveTo(i * 2 * gap + R * 0.124, y * R); ctx.arc(i * 2 * gap, y * R, R * 0.124, 0, TAU); }
    }
    ctx.fill();
  } },
  3: { loop: 33, still: 7.4, draw: (ctx, R, ratio, f) => dashes(ctx, R, ratio, true, ROWS_OF_FOUR.map((n) => [(f - 2) * 0.53 - n * 2.25, -1, -2])) },
  4: { loop: 30, still: 7.6, draw: (ctx, R, ratio, f) => dashes(ctx, R, ratio, false, COLUMNS.map(([start, lean]) => [(f - start) * 0.42 - 0.78, lean, 0])) },
};

// Nine fine lines across the sphere, on whole screen pixels so they stay crisp.
function rails(ctx, R, ratio, flat) {
  const gap = Math.round(R * 0.2205 * ratio) / ratio, thick = Math.max(1, Math.round(R * 0.044 * ratio)) / ratio;
  ctx.fillStyle = shade(LINE, TEXT, 0.12);
  for (let i = -4; i <= 4; i++) {
    const at = Math.round((i * gap - thick / 2) * ratio) / ratio, long = Math.sqrt(Math.max(0, R * R - (i * gap) ** 2));
    if (flat) ctx.fillRect(-long, at, long * 2, thick); else ctx.fillRect(at, -long, thick, long * 2);
  }
  return gap;
}
// passes: [where the middle dash is, how much each next line lags, shift], in radii and dash lengths.
function dashes(ctx, R, ratio, flat, passes) {
  const gap = rails(ctx, R, ratio, flat), long = R * 0.485, wide = Math.round(R * 0.172 * ratio) / ratio;
  ctx.beginPath(); ctx.arc(0, 0, R * 1.02, 0, TAU); ctx.clip();
  ctx.fillStyle = shade(flat ? WHITE : TEXT);
  ctx.beginPath();
  for (const [at, lean, shift] of passes) for (let i = -2; i <= 2; i++) {
    const along = (at + (i * lean + shift) * 0.475) * R - long / 2, across = Math.round((i * 2 * gap - wide / 2) * ratio) / ratio;
    if (Math.abs(along) > R * 1.6) continue;
    if (flat) roundBox(ctx, along, across, long, wide, R * 0.025); else roundBox(ctx, across, along, wide, long, R * 0.025);
  }
  ctx.fill();
}

// Where in its loop a sphere may slow down, so that it stands still with its bands or dashes in sight and not in a rest.
const STOPS = { 1: [[33.2, 42.6], [69.6, 78.2]], 2: [[0.5, 2.6], [7.2, 8.5], [12.5, 14.6], [19.6, 20.9], [25.9, 27.2], [31.5, 33.6]], 3: [[0.8, 4.5], [5.1, 13], [13.6, 15.8]], 4: [[3.9, 5.3], [8.5, 9.7], [12.9, 14.3]] };

// thinkingSphere(1) to (4). { size, label, note, start: seconds into the loop, so neighbours do not move together }
// run(false) lets it come to a standstill, run(true) goes on from there. One that never ran shows its best moment.
export function thinkingSphere(kind = 1, { size = 48, label, note, start = 0, enter = false } = {}) {
  const el = make('span', 'bk-sphere' + (enter ? ' bk-enter' : '')), canvas = make('canvas'), it = spheres[kind] ?? spheres[1];
  el.style.setProperty('--h', size + 'px');
  el.append(canvas);
  if (label) {
    const words = make('span'), title = make('b');
    title.textContent = label;
    words.append(title);
    if (note) { const small = make('small'); small.textContent = note; words.append(small); }
    el.append(words);
  } else el.setAttribute('aria-hidden', 'true');
  const room = Math.ceil(size * 0.05), full = size + room * 2;
  canvas.style.margin = -room + 'px';
  const pace = new Spring(1, { time: 0.5 }), stops = STOPS[kind] ?? STOPS[1];
  let t = start, going = true, began = false;
  const s = sign(el, canvas, full, full, {
    move(dt) {
      if (going) pace.to = 1;
      else if (pace.to) {
        const at = (t * F) % it.loop;
        if (stops.some(([from, to]) => at >= from && at <= to)) pace.to = 0; else pace.to = 1.6; // On to the next good place, a little faster.
      } else if (pace.still) return;
      began = true; pace.move(dt); t += dt * pace.value;
    },
    quiet: () => !going && !pace.to && pace.still,
    draw(ctx, ratio) {
      const mid = Math.round(full * ratio / 2) / ratio;
      ctx.save();
      ctx.translate(mid, mid);
      it.draw(ctx, size / 2.06, ratio, calm ? it.still : (t * F) % it.loop);
      ctx.restore();
    },
  });
  el.run = (on = true) => {
    going = Boolean(on);
    if (!going && !began && !calm) { t = it.still / F; pace.jump(0); s.paint(true); }
    return el;
  };
  return el;
}
