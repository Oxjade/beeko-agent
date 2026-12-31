// The five small pictures of the menu, drawn with dots and blocks. They build themselves when they come into view, and
// live only while someone points at them.
import { calm, clamp, mix, smooth, span, Spring } from '../../look/motion.js';
import { colors, glowAt, rgb } from '../../look/theme.js';

const SIZE = 56, TAU = Math.PI * 2;
const WHITE = rgb(colors.text), WARM = rgb(colors.apricot);
const paint = (colour, alpha) => `rgb(${colour.map((v) => Math.round(v * 255)).join(' ')} / ${alpha.toFixed(3)})`;
const blend = (a, b, t) => a.map((v, k) => mix(v, b[k], t));
// The colour of a place in the picture: Beeko's light from the top left to the bottom right, a little brighter.
const tint = (x, y, light = 0.2) => blend(glowAt(0.08 + 0.92 * clamp((x + y) / (2 * SIZE))), WHITE, light);

// Drawings on a grid. Every sign is one kind of block, which its picture lights in its own way.
const COMPUTER = [
  '.###########.',
  '.#---------#.',
  '.#-ooooo---#.',
  '.#---------#.',
  '.#-ooooooo-#.',
  '.#---------#.',
  '.#-oooo----#.',
  '.#---------#.',
  '.###########.',
  '.............',
  '#############',
];
const HOME = [
  '......#......',
  '.....###.....',
  '....#####....',
  '...#######...',
  '..#########..',
  '.###########.',
  '..#aa###bb#..',
  '..#aa###bb#..',
  '..#########..',
  '..#cc#--###..',
  '..#cc#--###..',
  '..####--###..',
];
const PLANS = [
  '##.aaaaaaaa..',
  '##.aaaaaaaa..',
  '.............',
  '.............',
  '##.bbbbbbbbbb',
  '##.bbbbbbbbbb',
  '.............',
  '.............',
  '##.cccccc....',
  '##.cccccc....',
];
const CELL = 3.9, BLOCK = 3.1;
const read = (rows) => rows.flatMap((row, y) => [...row].flatMap((kind, x) => (kind === '.' ? [] : [{ kind, column: x, row: y, x: (x + 0.5) * CELL + (SIZE - 13 * CELL) / 2, y: (y + 0.5) * CELL + (SIZE - rows.length * CELL) / 2 }])));
const pop = (grow, x, y) => { const v = span(grow * 1.7 - (x + y) / (2 * SIZE) * 0.9, 0, 0.8); return v * (1 + 0.5 * Math.sin(v * Math.PI) * (1 - v)); };
function grid(rows, shine) {
  const cells = read(rows);
  return (pen, t, live, grow) => {
    for (const cell of cells) {
      const size = BLOCK * pop(grow, cell.x, cell.y), [alpha, heat = 0, warm = 0] = shine(cell, t, live);
      if (size < 0.1) continue;
      pen.fillStyle = paint(blend(blend(tint(cell.x, cell.y), WHITE, heat), WARM, warm), alpha);
      pen.beginPath();
      pen.roundRect(cell.x - size / 2, cell.y - size / 2, size, size, 0.9);
      pen.fill();
    }
  };
}
const beat = (t, from, to, soft = 0.12) => smooth(span(t, from, from + soft)) * (1 - smooth(span(t, to, to + soft)));

const drawings = {
  // A light reads down the screen and stops at the line it was looking for.
  computer: grid(COMPUTER, ({ kind, row, column }, t, live) => {
    if (kind === '#') return [0.92];
    const f = t % 2.6, at = mix(0.4, 6, smooth(span(f, 0.1, 1.1))), near = Math.max(0, 1 - Math.abs(row - at) / 1.3) * beat(f, 0.05, 1.7, 0.2) * live;
    if (kind === '-') return [0.13 + near * 0.25];
    const found = row === 6 ? beat(f, 1.15 + column * 0.03, 2.3, 0.2) * live : 0;
    return [0.85, 0.75 + near * 0.25, found];
  }),
  // The lamps go out one after another and come back.
  home: grid(HOME, ({ kind }, t, live) => {
    if (kind === '#') return [0.92];
    if (kind === '-') return [0.18];
    const off = beat(t % 3.2, 0.15 + 'abc'.indexOf(kind) * 0.42, 1.9 + 'abc'.indexOf(kind) * 0.3, 0.1) * live;
    return [mix(1, 0.14, off), 0.55, 0.9 * (1 - off)];
  }),
  // One line after another is worked through, and its box fills.
  plans: grid(PLANS, ({ kind, row, column }, t, live) => {
    const line = kind === '#' ? row >> 2 : 'abc'.indexOf(kind), f = t % 3.4, end = 1 - smooth(span(f, 3, 3.3));
    const done = kind === '#' ? smooth(span(f, 0.75 + line * 0.75, 0.95 + line * 0.75)) : smooth(span(f, 0.1 + line * 0.75 + (column - 3) * 0.055, 0.25 + line * 0.75 + (column - 3) * 0.055));
    const lit = done * end * live, still = [1, 0.8, 0.3][line] * (1 - live);
    return kind === '#' ? [mix(0.35, 1, Math.max(lit, still)), 0.7 * lit] : [mix(0.28, 0.95, Math.max(lit, still)), 0.25 * lit];
  }),
  // A small world of dots. A look goes round it and warms what it finds.
  internet(pen, t, live, grow) {
    const R = 24, tip = 0.36;
    for (let ring = 0; ring < 9; ring++) {
      const up = ((ring - 4) / 4.6) * (Math.PI / 2), wide = Math.cos(up), count = Math.max(3, Math.round(wide * 19));
      for (let i = 0; i < count; i++) {
        const turn = (i / count) * TAU + ring * 0.7 + 0.6 + t * 0.9, a = Math.sin(turn) * wide, c = Math.cos(turn) * wide, b = Math.sin(up);
        const y = b * Math.cos(tip) - c * Math.sin(tip), z = c * Math.cos(tip) + b * Math.sin(tip), X = SIZE / 2 + a * R, Y = SIZE / 2 + y * R;
        const front = smooth(span(z, -0.35, 0.75)), size = mix(0.7, 1.9, front) * pop(grow, X, Y);
        if (size < 0.05) continue;
        const seen = Math.max(0, 1 - Math.abs(Math.sin(t * 1.5) * 1.15 - (a * 0.8 + y * 0.6)) / 0.5) * front * live;
        pen.fillStyle = paint(blend(blend(tint(X, Y), WHITE, seen * 0.35), WARM, seen), mix(0.16, 0.95, front));
        pen.beginPath(); pen.arc(X, Y, size * (1 + seen * 0.35), 0, TAU); pen.fill();
      }
    }
  },
  // The line of a voice: it rests as a shape and speaks when pointed at.
  voice(pen, t, live, grow) {
    const still = [0.1, 0.3, 0.62, 0.36, 0.95, 0.7, 0.42, 0.78, 0.3, 0.16, 0.08], gap = 4.6;
    still.forEach((rest, i) => {
      const x = SIZE / 2 + (i - 5) * gap, middle = 1 - (Math.abs(i - 5) / 6.5) ** 2;
      const loud = middle * (0.24 + 0.76 * Math.abs(Math.sin(t * 5.2 - i * 0.62) * Math.sin(t * 3.1 + i * 0.9 + 1.2)));
      const tall = 3 + 38 * mix(rest, loud, live) * smooth(span(grow * 1.6 - i * 0.06, 0, 1)), w = 3 * smooth(span(grow * 2.4 - i * 0.1, 0, 0.5));
      if (w < 0.1) return;
      pen.fillStyle = paint(tint(x, SIZE / 2 + (i - 5) * 3, 0.24 + 0.16 * live), 0.95);
      pen.beginPath(); pen.roundRect(x - w / 2, (SIZE - tall) / 2, w, tall, w / 2); pen.fill();
    });
  },
};

function picture(slot) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), draw = drawings[slot.dataset.picture];
  const live = new Spring(0, { time: 0.4 });
  let t = 0, drawn = '', sharp = 0;
  slot.append(canvas);
  return {
    live,
    move(dt) { live.move(dt); if (!calm) t += dt * clamp(live.value); },
    draw(grow) {
      const now = Math.min(3, devicePixelRatio || 1), state = [t.toFixed(3), live.value.toFixed(3), grow.toFixed(3), now].join();
      if (state === drawn) return;
      drawn = state;
      if (now !== sharp) { sharp = now; canvas.width = canvas.height = Math.round(SIZE * sharp); }
      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      pen.clearRect(0, 0, SIZE, SIZE);
      if (grow > 0.002) draw(pen, t, calm ? 0 : clamp(live.value), grow);
      slot.style.setProperty('--live', clamp(live.value).toFixed(3));
    },
  };
}

// The entries behind a word: they come in one after another, each with its picture.
export function mountEntries(nodes) {
  const all = nodes.map((node, i) => ({ node, from: 0.12 + i * 0.13, picture: picture(node.querySelector('[data-picture]')), rise: new Spring(0, { time: 0.5 }) }));
  return {
    // How far the panel around them is open, 0 to 1.
    show(v) { for (const { rise, from } of all) rise.to = v > from ? 1 : 0; },
    point(node) { for (const entry of all) entry.picture.live.to = entry.node === node ? 1 : 0; },
    get still() { return all.every(({ rise, picture }) => rise.still && picture.live.still); },
    move(dt) { for (const { rise, picture } of all) { rise.tune(rise.to ? 0.5 : 0.25); rise.move(dt); if (calm) rise.jump(rise.to); picture.move(dt); } },
    draw() {
      for (const { node, rise, picture } of all) {
        const v = clamp(rise.value);
        node.style.opacity = smooth(clamp(v * 1.4)).toFixed(3);
        node.style.transform = v > 0.999 ? '' : `translateY(${((1 - v) * 16).toFixed(2)}px)`;
        picture.draw(v);
      }
    },
    rest() { for (const { rise, picture, node } of all) { rise.jump(0); picture.live.jump(0); node.style.opacity = node.style.transform = ''; } },
  };
}
