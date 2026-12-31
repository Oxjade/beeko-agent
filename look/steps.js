// face(): Beeko's face, two eyes that slide around a curved surface.
// stepsCard(): the face with a job card, so people can see Beeko work through something.
import { after, calm, clamp, dice, easeInOut, mix, onDraw, onMove, smooth, span, Spring } from './motion.js';

const make = (tag, name, parent, text) => {
  const el = document.createElement(tag);
  if (name) el.className = name;
  if (text != null) el.textContent = text;
  parent?.append(el);
  return el;
};
const set = (el, values) => { for (const key in values) el.setAttribute(key, values[key]); };
const n2 = (v) => Math.round(v * 100) / 100;
let count = 0;

// Skips drawing while something is off the screen, once it has been drawn: marks that were never drawn show all their
// shapes at the same time for a moment after a jump. Time keeps running.
function watch(el) {
  const state = { seen: true, drawn: false, skip: () => !state.seen && state.drawn || !(state.drawn = true), end() {} };
  if (typeof IntersectionObserver === 'undefined') return state;
  const eye = new IntersectionObserver(([e]) => { state.seen = e.isIntersecting; }, { rootMargin: '80px' });
  eye.observe(el);
  state.end = () => eye.disconnect();
  return state;
}

// ---------- the face ----------
// Drawn in a 114 by 79 box. The eyes live on a ball a little smaller than the face.
const W = 114, H = 79, BALL_X = 52.5, BALL_Y = 36.5, APART = 0.31, MOUTH = 0.6;
const TALL = { w: 12.8, h: 26.5 }, FLAT = { w: 21.5, h: 5.2 }, SHUT = 3.4;

// Where each mood looks next. x and y run from -1 to 1 (y down), hold is in seconds.
const moods = {
  wander(n, r) {
    if (n % 3 === 2) return { x: (r() - 0.5) * 0.3, y: (r() - 0.5) * 0.2, hold: 0.7 + r() * 1.4 };
    const side = r() < 0.5 ? -1 : 1;
    return { x: side * (0.35 + r() * 0.6), y: (r() - 0.45) * 0.9, hold: 0.7 + r() * 1.5 };
  },
  reading(n, r) {
    const at = n % 6, line = Math.floor(n / 6) % 3;
    return { x: -0.86 + at * 0.33 + (r() - 0.5) * 0.08, y: 0.02 + line * 0.16, hold: at ? 0.17 + r() * 0.15 : 0.3, blink: at === 0 && line === 1 };
  },
  thinking(n, r) {
    const [x, y] = [[0.4, -0.9], [0.66, -0.7], [0.52, -0.84], [-0.42, -0.86], [-0.6, -0.72], [0.3, -0.92]][n % 6];
    return { x: x + (r() - 0.5) * 0.08, y, hold: 0.8 + r() * 0.8, blink: n % 6 === 3 };
  },
  writing(n, r) {
    const at = n % 9;
    return { x: -0.36 + at * 0.09, y: 0.6 + (at % 2) * 0.05, hold: at ? 0.14 + r() * 0.13 : 0.26 };
  },
  checking(n, r) {
    const x = [0.92, -0.95, -0.3, 0.86, 0.1, -0.88][n % 6];
    return { x, y: 0.08 + r() * 0.3, hold: 0.24 + r() * 0.3 + (n % 6 === 1 ? 0.25 : 0) };
  },
  done: () => ({ x: 0, y: 0, hold: 9 }),
  asleep: () => ({ x: 0, y: 0.34, hold: 9 }),
};
const still = { wander: [0, 0], reading: [-0.4, 0.15], thinking: [0.52, -0.84], writing: [0, 0.6], checking: [0.8, 0.15], done: [0, 0], asleep: [0, 0.34] };

export function face({ width = 84, tone = 'light', mood = 'wander', seed = ++count } = {}) {
  const el = make('div', 'bk-face');
  el.dataset.tone = tone;
  el.setAttribute('aria-hidden', 'true');
  el.style.width = `${width}px`;
  const id = `bk-face-${++count}`;
  el.innerHTML = `<i class="bk-face-glow"></i><svg viewBox="0 0 ${W} ${H}"><defs>
<clipPath id="${id}-c"><rect width="${W}" height="${H}" rx="39.5"/></clipPath>
<linearGradient id="${id}-l" x1=".08" y1="0" x2=".92" y2="1"><stop class="bk-g1"/><stop class="bk-g2" offset=".42"/><stop class="bk-g3" offset=".76"/><stop class="bk-g4" offset="1"/></linearGradient>
<radialGradient id="${id}-d" gradientUnits="userSpaceOnUse" r="60"><stop class="bk-d1"/><stop class="bk-d2" offset=".5"/><stop class="bk-d3" offset="1"/></radialGradient>
<linearGradient id="${id}-r" x1="0" y1="0" x2="0" y2="1"><stop class="bk-r1"/><stop class="bk-r2" offset=".45"/></linearGradient></defs>
<g class="bk-face-body"><g clip-path="url(#${id}-c)"><rect class="bk-face-fill" width="${W}" height="${H}" rx="39.5" fill="url(#${id}-l)"/><rect class="bk-face-deep" width="${W}" height="${H}" fill="url(#${id}-d)"/>
<rect class="bk-face-rim" x=".6" y=".6" width="${W - 1.2}" height="${H - 1.2}" rx="38.9" fill="none" stroke="url(#${id}-r)" stroke-width="1.2"/>
<g class="bk-face-eyes"><path class="bk-face-eye"/><path class="bk-face-eye"/><path class="bk-face-eye"/></g></g></g></svg>`;
  const body = el.querySelector('.bk-face-body'), deep = el.querySelector('radialGradient'), shine = el.querySelector('.bk-face-glow'), eyes = el.querySelector('.bk-face-eyes');
  const [left, right, lips] = el.querySelectorAll('.bk-face-eye');
  const chance = dice(seed * 7919), screen = watch(el);

  const x = new Spring(0), y = new Spring(0), lean = new Spring(0, { time: 0.9 }), roll = new Spring(0, { time: 0.8, bounce: 0.15 });
  const flat = new Spring(0, { time: 0.3 }), bend = new Spring(0, { time: 0.45 }), lid = new Spring(0);
  const mouth = new Spring(0, { time: 0.35, bounce: 0.2 }), talk = new Spring(0, { time: 0.13 });
  const squash = new Spring(0, { time: 0.34, bounce: 0.45 }), warm = new Spring(0, { time: 0.9 });
  const veil = new Spring(1, { time: 0.16 });
  let now = '', turn = 0, hold = 0, held = false, blinkIn = 1, shutFor = 0, again = false, sinceBlink = 0, blinkGap = 0, talkIn = 0, clock = chance() * 9;
  blinkIn = 0.7 + chance() * 2.6;
  let hop = 0, crouch = 0, up = 0, rise = 0, closed = false, spot = [0, 0], moved = false;

  function aim(nx, ny) {
    const far = Math.hypot(nx - x.to, ny - y.to), time = 0.27 + Math.min(1.6, far) * 0.07;
    x.tune(time, 0.3).to = nx;
    y.tune(time, 0.3).to = ny;
  }
  function blink() {
    if (shutFor > 0 || closed || calm) return;
    lid.tune(0.13).to = 1;
    shutFor = 0.1 + chance() * 0.03;
    sinceBlink = 0;
    blinkIn = Math.max(blinkIn, 1);
  }
  // With reduced motion the eyes fade out, change while nobody sees them, and fade back in.
  function settle() {
    moved = false;
    x.jump(spot[0]);
    y.jump(spot[1]);
    lean.jump(spot[0]);
    for (const s of [flat, bend, mouth, talk]) s.jump(s.to);
  }
  const stopMove = onMove((dt) => {
    if (calm) {
      veil.to = moved ? 0 : 1;
      if (veil.move(dt) < 0.04 && moved) settle();
      return;
    }
    clock += dt;
    sinceBlink += dt;
    if (!held && (hold -= dt) <= 0) {
      const next = moods[now](turn++, chance);
      hold = next.hold;
      aim(next.x, next.y);
      if (now === 'thinking') roll.to = -5 * next.x;
      if (next.blink && sinceBlink > 1.1 && chance() < 0.5) { blinkGap = 2 + chance() * 2; blink(); }
    }
    if (shutFor > 0 && (shutFor -= dt) <= 0) {
      lid.tune(0.24).to = 0;
      again = !again && chance() < 0.2;
      blinkIn = again ? 0.16 : blinkGap || 1.1 + 6 * chance() ** 1.4;
      if (!again) blinkGap = 0;
    } else if (shutFor <= 0 && (blinkIn -= dt) <= 0) blink();
    if (now === 'writing' && (talkIn -= dt) <= 0) {
      talkIn = 0.08 + chance() * 0.11;
      talk.to = chance() < 0.25 ? 0 : 0.35 + chance() * 0.65;
    }
    if (hop === 1 && (crouch -= dt) <= 0) { hop = 2; rise = 118; squash.to = 0; squash.speed = -2.6; }
    if (hop === 2) {
      up += rise * dt;
      rise -= 760 * dt;
      if (up <= 0) { up = 0; hop = 0; squash.speed += 1.9; warm.speed = 14; }
    }
    // Eyes caught shut stay shut until they are flat, so they never open on the way to sleep.
    if (closed && lid.to && flat.value > 0.7) lid.tune(0.2).to = 0;
    lean.to = x.to;
    for (const s of [x, y, lean, roll, flat, bend, lid, mouth, talk, squash, warm]) s.move(dt);
  });

  function place(path, lon, lat, w, h, curve, side, twist = 0.8) {
    const sx = Math.sin(lon), cx = Math.cos(lon), sy = Math.sin(lat), near = cx * Math.cos(lat);
    const px = W / 2 + BALL_X * sx, py = H / 2 + BALL_Y * sy * mix(1, cx, 0.75);
    const size = mix(0.62, 1, clamp(near)), wide = w * size * mix(0.72, 1, clamp(cx)), high = h * size;
    const thick = Math.min(wide, high), half = Math.max(0.01, Math.abs(wide - high) / 2), across = wide > high;
    const tilt = Math.atan(twist * Math.sin(side + (lon - side) * 0.12) * sy) * 180 / Math.PI;
    // A thick line folds over itself when it bends, so it only curves once it is thin.
    const lift = across ? curve * half * 0.55 * smooth(clamp((wide / high - 1.8) / 2)) : 0;
    set(path, {
      d: across ? `M${n2(-half)} ${n2(lift / 2)}Q0 ${n2(-lift * 1.5)} ${n2(half)} ${n2(lift / 2)}` : `M0 ${n2(-half)}V${n2(half)}`,
      'stroke-width': n2(thick),
      transform: `translate(${n2(px)} ${n2(py)}) rotate(${n2(tilt)})`,
    });
  }
  const stopDraw = onDraw(() => {
    if (screen.skip()) return;
    const idle = calm ? 0 : 1, sleepy = now === 'asleep';
    const yaw = (x.value + (Math.sin(clock * 0.9) + Math.sin(clock * 2.3) * 0.3) * 0.028 * idle) * 0.64;
    const pitch = (y.value + Math.sin(clock * 0.67 + 1) * 0.034 * idle) * 0.78;
    const shut = clamp(lid.value), level = clamp(flat.value, 0, 1.1);
    // Closing eyes get low first and wide after, like a lid coming down.
    const low = level < 1 ? 1 - (1 - level) ** 2 : level, broad = level ** 1.4;
    const w = mix(mix(TALL.w, FLAT.w, broad), 14, shut * (1 - level)), h = mix(mix(TALL.h, FLAT.h, low), SHUT, shut * (1 - level * 0.4));
    place(left, yaw - APART, pitch, w, h, bend.value, yaw);
    place(right, yaw + APART, pitch, w, h, bend.value, yaw);
    const open = clamp(mouth.value, 0, 1.2);
    if (calm) eyes.style.opacity = n2(clamp(veil.value));
    lips.style.opacity = clamp(open * 3);
    if (open > 0.001) place(lips, yaw, Math.min(1.18, pitch + MOUTH), 13.5 * open - talk.value * 2.5 * open, (2.8 + talk.value * 5.4) * open, 0, yaw, 0.3);

    const breath = Math.sin(clock * (sleepy ? 1.5 : 1.9)) * (sleepy ? 0.017 : 0.005) * idle, q = squash.value - breath;
    body.style.transform = `translate(${n2(lean.value * 1.6)}px,${n2(-up)}px) rotate(${n2(roll.value)}deg) scale(${(1 + q).toFixed(4)},${(1 - q * 1.15).toFixed(4)})`;
    set(deep, { cx: n2(W / 2 + yaw * 20), cy: n2(H * 0.4 + pitch * 14) });
    shine.style.opacity = n2(0.5 + warm.value * 0.4);
    shine.style.transform = `translate(${n2(lean.value * 3)}%,${n2(-up * 0.4)}%) scale(${n2(1 - up * 0.006 + breath * 2)})`;
  });

  el.mood = (name) => {
    if (!moods[name] || name === now) return el;
    const first = !now;
    now = name;
    el.dataset.mood = name;
    held = false;
    turn = hold = talkIn = 0;
    closed = name === 'done' || name === 'asleep';
    flat.to = closed ? 1 : 0;
    bend.to = name === 'done' ? 0.32 : name === 'asleep' ? -0.75 : 0;
    mouth.to = name === 'writing' ? 1 : 0;
    talk.to = name === 'writing' ? 0.4 : 0;
    roll.to = 0;
    if (closed) shutFor = 0; else if (shutFor <= 0) lid.tune(0.24).to = 0;
    if (name === 'done' && !calm) { hop = 1; crouch = 0.13; squash.to = 0.1; } else if (hop === 1) { hop = 0; squash.to = 0; }
    if (calm) { spot = still[name]; if (first) settle(); else moved = true; }
    return el;
  };
  // look(x, y) holds the eyes on a point, each from -1 to 1 with y down. look() gives them back to the mood.
  el.look = (nx, ny = 0) => {
    held = nx != null;
    hold = 0;
    const to = held ? [clamp(nx, -1, 1), clamp(ny, -1, 1)] : still[now];
    if (calm) { spot = to; moved = true; } else if (held) aim(...to);
    return el;
  };
  el.blink = () => { blink(); return el; };
  const drop = el.remove.bind(el);
  el.remove = () => { stopMove(); stopDraw(); screen.end(); drop(); };
  return el.mood(mood);
}

// ---------- words that change ----------
// The old words blur and rise away while the new ones come into focus, a moment apart from left to right.
class Swap {
  constructor(el, { far = 9, blur = 7, gap = 0.028, lag = 0.02, enter = 0.5, leave = 0.32, split = true } = {}) {
    if (calm) { gap = 0; lag = 0.2; }
    Object.assign(this, { el, far, blur, gap, lag, enter, leave, split, layers: [], text: null });
  }
  set(text, { kind = '', jump = false, lag = this.lag } = {}) {
    if (text === this.text) return;
    const at = jump || this.text === null;
    this.text = text;
    if (jump) { for (const layer of this.layers) layer.line.remove(); this.layers = []; }
    for (const layer of this.layers) { layer.going = true; layer.bits.forEach((bit, i) => { bit.wait = Math.min(bit.wait, i * this.gap * 0.6); bit.leave = true; }); }
    if (!text) return;
    const line = make('span', `bk-swap-line ${kind}`, this.el), bits = [];
    (this.split ? text.split(' ') : [text]).forEach((word, i) => {
      if (i) line.append(' ');
      const el = make('span', 'bk-swap-bit', line, word), enter = new Spring(0, { time: this.enter }), out = new Spring(0, { time: this.leave });
      // Not drawn yet, a word that is still to come must not show in full.
      if (at) enter.jump(1); else el.style.opacity = 0;
      bits.push({ el, enter, out, wait: at ? 0 : lag + i * this.gap, leave: false, fresh: true, left: 0 });
    });
    this.layers.push({ line, bits, going: false, wide: 0, age: 0 });
    this.measure();
  }
  measure() {
    for (const layer of this.layers) {
      layer.wide = layer.line.offsetWidth;
      for (const bit of layer.bits) bit.left = bit.el.offsetLeft - layer.line.offsetLeft;
    }
  }
  move(dt) {
    this.layers = this.layers.filter((layer) => {
      layer.age += dt;
      for (const bit of layer.bits) {
        if ((bit.wait -= dt) <= 0) { if (bit.leave) bit.out.to = 1; else bit.enter.to = 1; }
        bit.enter.move(dt);
        bit.out.move(dt);
      }
      if (!layer.going || layer.bits.some((bit) => bit.out.value < 0.985 && bit.enter.value > 0.01)) return true;
      layer.line.remove();
      return false;
    });
  }
  draw() {
    for (const { bits } of this.layers) for (const bit of bits) {
      const resting = bit.enter.still && bit.out.still && bit.enter.value > 0.9 && bit.out.value < 0.1;
      if (resting && !bit.fresh) continue;
      bit.fresh = !resting;
      const away = 1 - bit.enter.value, gone = bit.out.value, blur = calm || resting ? 0 : clamp(away) * this.blur + gone * this.blur;
      bit.el.style.opacity = resting ? '' : n2(clamp(bit.enter.value * 1.7) * (1 - clamp(gone * 1.1)));
      bit.el.style.filter = blur > 0.05 ? `blur(${n2(blur)}px)` : '';
      bit.el.style.transform = resting || calm ? '' : `translateY(${n2(away * this.far - gone * this.far * 1.1)}px)`;
    }
  }
}

// A number whose figures change one at a time. A figure that is added or taken away opens or closes its own place, so
// the words around it slide and never step.
class Figures {
  constructor(el) { Object.assign(this, { el, places: [], text: null }); }
  set(text, jump = false) {
    if (text === this.text) return;
    if (this.text === null) jump = true;
    this.text = text;
    const figures = [...text].reverse();
    while (this.places.length < figures.length) {
      const el = make('span', 'bk-swap');
      this.el.prepend(el);
      const swap = new Swap(el, { far: 3.5, blur: 1.5, gap: 0, lag: 0.02, enter: 0.3, leave: 0.24, split: false });
      swap.text = '';
      this.places.push({ el, swap, room: new Spring(0, { time: 0.34 }), wide: 0, fresh: true });
    }
    this.places.forEach((place, i) => {
      // One figure turns into the next with no gap. One that needs a new place waits until the old number is gone.
      const settled = place.room.value > 0.99;
      place.swap.set((figures[i] ?? '').replace(' ', '\u00a0'), { jump: jump || (calm && settled), lag: settled ? 0.02 : 0.08 });
      if (jump) place.room.jump(figures[i] ? 1 : 0);
      else if (figures[i] && place.room.value < 0.99) {
        const look = getComputedStyle(place.swap.layers.at(-1).line);
        place.wide = parseFloat(look.width) / parseFloat(look.fontSize) || 0;
      }
      place.fresh = true;
    });
    this.tidy();
  }
  tidy() {
    for (let last; (last = this.places.at(-1)) && !last.swap.layers.length && last.room.value < 0.01;) this.places.pop().el.remove();
  }
  move(dt) {
    for (const { swap, room } of this.places) {
      swap.move(dt);
      room.to = swap.layers.some(({ bits }) => bits[0].out.value < 0.5) ? 1 : 0;
      room.move(dt);
    }
    this.tidy();
  }
  draw() {
    for (const place of this.places) {
      place.swap.draw();
      const full = place.room.still && place.room.to === 1;
      if (full && !place.fresh) continue;
      place.fresh = !full;
      place.el.style.width = full ? '' : `${(place.wide * clamp(place.room.value)).toFixed(3)}em`;
    }
  }
}
const clockText = (s) => (s < 60 ? `${Math.floor(s)}s` : `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`);

// ---------- the job card ----------
const PASS = 1.45, REST = 0.75, CLOSE = 0.62;
// How far the passing light has come at an age in seconds, 0 to 1, then it waits a little and comes again.
const sweep = (age) => (age < 0 ? 0 : clamp((age % (PASS + REST)) / PASS));

// How the tick of a row looks when the step did not work, or was stopped.
const SHAPES = { done: 'M3.5 10L8.1 14.3L15.9 6.1', bad: 'M5.2 5.2L14.8 14.8M14.8 5.2L5.2 14.8', stop: 'M6 6H14V14H6Z' };
const AFTER = { done: ', done', bad: ', this did not work', stop: ', stopped' };

// real: it follows a real job. Then nobody knows how long a step takes, so its bar only grows when inside() says that something was done.
export function stepsCard({ steps, tone = 'light', idle = 'Ready', finished = 'Done', onfinish = null, real = false } = {}) {
  const el = make('section', real ? 'bk-steps bk-real' : 'bk-steps');
  el.dataset.tone = tone;
  el.dataset.state = 'idle';
  el.setAttribute('aria-label', 'What Beeko is doing');
  el.onfinish = onfinish;
  const card = make('div', 'bk-steps-card', el), total = steps.length;
  const head = face({ tone, mood: 'wander' });
  head.style.width = '';
  card.append(head);

  const titleBox = make('div', 'bk-steps-title bk-swap', card);
  titleBox.setAttribute('aria-hidden', 'true');
  for (const text of [idle, finished, ...steps.map((s) => s.label)]) make('span', 'bk-swap-size', titleBox, text);
  const title = new Swap(titleBox);

  const meta = make('div', 'bk-steps-meta', card);
  meta.setAttribute('aria-hidden', 'true');
  const resting = make('span', 'bk-steps-rest', meta, total === 1 ? '1 step' : `${total} steps`);
  const counting = make('span', 'bk-steps-count', meta), word = make('span', '', counting, 'Step ');
  const number = new Figures(make('span', 'bk-figures', counting));
  make('span', '', counting, ` of ${total}`);
  const clock = make('span', '', counting, ', '), seconds = new Figures(make('span', 'bk-figures', clock));
  number.set('1');
  seconds.set('0s');
  const slide = new Spring(0, { time: 0.45 });
  // Two lines share one spot. The old one rises away before the new one comes up from below.
  const line = (el, shown) => ({ el, shown: new Spring(shown), way: 1, fresh: true });
  const restLine = line(resting, 1), countLine = line(counting, 0);
  function turn(line, wanted, other, dt) {
    const to = wanted && other.shown.value < 0.15 ? 1 : 0, s = line.shown;
    if (to !== s.to) {
      if (to ? s.value < 0.05 : s.value > 0.95) line.way = to ? 1 : -1;
      s.tune(to ? 0.5 : 0.26).to = to;
    }
    s.move(dt);
  }
  function drawLine(line, x) {
    const { still, value } = line.shown, away = calm ? 0 : clamp(1 - value), quiet = still && slide.still;
    if (quiet && !line.fresh) return;
    line.fresh = !quiet;
    line.el.style.opacity = n2(clamp(value));
    line.el.style.filter = away > 0.02 ? `blur(${n2(away * 3)}px)` : '';
    line.el.style.transform = `translate(${n2(x)}px,${n2(line.way * away * 5)}px)`;
  }

  const bar = make('div', 'bk-steps-bar', card);
  bar.setAttribute('aria-hidden', 'true');
  const parts = steps.map((_, i) => {
    const part = make('i', 'bk-steps-part', bar);
    part.style.setProperty('--i', i);
    const tip = make('u', '', part), fill = make('b', '', part), light = make('em', '', fill);
    return { part, tip, light, full: new Spring(0, { time: 0.6 }), lit: new Spring(0, { time: 0.35 }), age: 0, ok: false, bad: false, fresh: true };
  });

  const list = make('ol', 'bk-steps-list', card);
  const rows = steps.map((step) => {
    const row = make('li', 'bk-steps-row', list);
    row.dataset.state = 'wait';
    row.innerHTML = `<svg class="bk-steps-mark" viewBox="0 0 20 20" aria-hidden="true"><circle class="bk-mark-dot" cx="10" cy="10" r="2.7"/><g class="bk-mark-ring"><circle class="bk-mark-track" cx="10" cy="10" r="6.5"/><path class="bk-mark-arc" pathLength="1" d="M3.5 10A6.5 6.5 0 0 0 16.5 10A6.5 6.5 0 0 0 3.5 10"/></g><path class="bk-mark-tick" pathLength="1" d="${SHAPES.done}"/></svg>`;
    const label = make('span', 'bk-steps-label', row);
    label.setAttribute('aria-hidden', 'true');
    step.label.split(/[ \t\n]+/).forEach((word, i) => { if (i) label.append(' '); make('span', '', label, word).dataset.word = word; });
    const [dot, ring, track, arc, tick] = ['dot', 'ring', 'track', 'arc', 'tick'].map((n) => row.querySelector(`.bk-mark-${n}`));
    return { row, dot, ring, track, arc, tick, note: make('span', 'bk-hear', row, step.label), name: step.label, state: 'wait', next: null, wait: 0, on: new Spring(0, { time: 0.42, bounce: 0.18 }), end: 0, spin: 0, cheer: 0, pop: new Spring(0, { time: 0.4, bounce: 0.4 }), fresh: true };
  });
  const hear = make('p', 'bk-hear', card);
  hear.setAttribute('role', 'status');

  let at = -1, state = 'idle', spent = 0, inStep = 0, plan = null, cancel = null;
  let ending = '', held = false; // The word of ending(), and whether hold() is on.
  let closing = '', marks = null, told = false, inside = 0; // What over(), marks() and inside() said.
  const closed = (name) => name in SHAPES, stateOf = (i) => marks?.[i] ?? (i < at || state === 'done' ? 'done' : i === at && state === 'run' ? 'now' : 'wait');
  const drive = new Spring(1, { time: 0.6 }); // How fast everything goes that stands for work.
  const screen = watch(el);

  function mark(i, next, wait = 0) {
    const r = rows[i];
    if ((r.next ?? r.state) === next) return;
    r.next = next;
    r.wait = wait;
  }
  function settle(r) {
    r.state = r.next;
    r.next = null;
    r.row.dataset.state = r.state;
    r.note.textContent = r.name + (AFTER[r.state] ?? '');
    if (closed(r.state)) r.tick.setAttribute('d', SHAPES[r.state]);
    if (r.state === 'now') r.row.setAttribute('aria-current', 'step'); else r.row.removeAttribute('aria-current');
    r.on.to = r.state === 'wait' ? 0 : 1;
    if (r.state === 'now' && r.end === 0) r.spin = 0.1;
    r.fresh = true;
  }
  function show(next, index) {
    const from = at;
    state = next;
    at = index;
    el.dataset.state = next;
    inStep = 0;
    const running = next === 'run';
    if (running && from !== at && parts[at].lit.value < 0.02) parts[at].age = 0;
    if (!ending) head.mood(running ? steps[at].mood ?? 'thinking' : next === 'done' ? 'done' : 'wander');
    const tall = real ? titleBox.offsetHeight : 0;
    title.set(running ? steps[at].label : next === 'done' ? ending || finished : next === 'over' ? closing : idle, { kind: next === 'done' && !ending ? 'bk-ok' : running || ending ? 'bk-run' : '', jump: !screen.seen });
    hear.textContent = running ? `Step ${at + 1} of ${total}, ${steps[at].label}` : next === 'done' ? ending || finished : next === 'over' ? closing : '';
    if (real) stretch(tall);
    if (next !== 'idle') {
      const unseen = countLine.shown.value < 0.02;
      number.set(String(clamp(at + 1, 1, total)), unseen);
      seconds.set(clockText(spent), unseen);
      clock.hidden = !running && !ending && !spent; // done at once, there is no time to tell
      centre(next === 'done', unseen);
    }
    const back = at < from, low = Math.max(0, Math.min(from, at)), high = Math.min(total, Math.max(from, at)) - 1;
    rows.forEach((r, i) => {
      r.cheer = next === 'done' && !ending && r.end === 1 && !calm ? 0.24 + i * 0.07 : 0;
      mark(i, stateOf(i), Math.max(0, back ? high - i : i - low) * 0.07);
    });
    told = false;
  }
  // The room of the title follows its words, so that one line has the height of one line and nothing jumps.
  const high = new Spring(0, { time: 0.42 });
  let stretched = false;
  function stretch(before) {
    const to = title.layers.at(-1)?.line.offsetHeight;
    if (!before || !to || !el.classList.contains('bk-compact')) return;
    if (!stretched) high.jump(before);
    high.to = to;
    stretched = !calm && Math.abs(to - before) > 0.5;
  }
  // 'Step 4 of 4' loses its first word at the end, and what is left moves to the middle, or to the left if it stands there.
  function centre(short, jump = calm) {
    word.dataset.off = short;
    slide.to = short ? -word.offsetWidth * (el.classList.contains('bk-compact') ? 1 : 0.5) : 0;
    if (jump) slide.jump(slide.to);
    countLine.fresh = true;
  }

  const stopMove = onMove((dt) => {
    const pace = held || drive.value !== 1 ? clamp(drive.move(dt)) : 1;
    title.move(dt);
    if (stretched) { high.move(dt); if (high.still) stretched = false; }
    if (told) { told = false; rows.forEach((r, i) => mark(i, stateOf(i))); }
    if (held) for (const layer of title.layers) if (sweep(layer.age - 0.45) % 1 === 0) layer.age -= dt; // The light passes once more, then it stays away.
    number.move(dt);
    seconds.move(dt);
    slide.move(dt);
    turn(restLine, state === 'idle', countLine, dt);
    turn(countLine, state !== 'idle', restLine, dt);
    const unseen = countLine.shown.value < 0.02;
    if (state === 'idle' && unseen && slide.to) centre(false, true);
    if (state === 'run' || ending) {
      spent += dt * pace;
      inStep += dt * pace;
      seconds.set(clockText(spent), unseen);
    }
    parts.forEach((p, i) => {
      const live = state === 'run' && i === at, length = plan ? plan[at] : 5;
      // Without a known length the bar slows down as it goes, so it never claims to be finished.
      const grown = plan ? smooth(clamp(inStep / length)) * 0.86 : 0.9 * (1 - Math.exp(-inStep / length));
      const past = (n) => (marks ? marks[n] === 'done' || marks[n] === 'bad' : n < at || state === 'done');
      p.full.to = past(i) ? 1 : live ? (real ? 0.16 + 0.62 * (1 - 0.72 ** inside) : 0.075 + grown * 0.97) : state === 'over' && i === at ? p.full.to : 0;
      // They fill from the left and empty from the right, each one waiting for the one before it.
      const rises = p.full.to >= p.full.value, before = parts[rises ? i - 1 : i + 1]?.full.value;
      if (before != null && (rises ? before < 0.55 && (!marks || past(i - 1)) : before > 0.5 && !marks)) p.full.to = p.full.value;
      p.full.tune(rises ? 0.6 : 0.46);
      // Green stays until the segment is empty or in use again.
      const bad = marks?.[i] === 'bad';
      if (bad !== p.bad) { p.bad = bad; p.part.dataset.bad = bad; }
      const ok = (state === 'done' && !ending && !bad) || (p.ok && i > at && p.full.value > 0.02);
      if (ok !== p.ok) { p.ok = ok; p.part.dataset.ok = ok; }
      p.lit.to = live && !held ? 1 : 0;
      p.age += dt;
      p.full.move(dt);
      p.lit.move(dt);
    });
    for (const r of rows) {
      if (r.next && (r.wait -= dt) <= 0) settle(r);
      r.on.move(dt);
      const before = r.end;
      if (closed(r.state) ? r.on.value > 0.4 || calm : r.state === 'now' || r.on.value < 0.05) {
        r.end = clamp(r.end + (closed(r.state) ? dt / (calm ? 0.2 : CLOSE) : -dt / 0.3));
      }
      if (before < 0.9 && r.end >= 0.9 && !calm) r.pop.speed = 3.4;
      if (r.cheer > 0 && (r.cheer -= dt) <= 0) r.pop.speed = 2.6;
      r.pop.move(dt);
      if (r.end === 0 && r.on.to && !calm) r.spin = (r.spin + dt * pace / 1.05) % 1;
    }
  });

  function drawMark(r) {
    const quiet = r.on.still && r.pop.still && (r.end === 1 || r.on.value < 0.01 || (calm && r.end === 0));
    if (quiet && !r.fresh) return;
    r.fresh = !quiet;
    const on = clamp(r.on.value, 0, 1.15), seen = clamp(on * 1.6 - 0.1), grow = calm ? 1 : mix(0.42, 1, on);
    // The arc closes into a full ring, rests there for a moment, then runs out through its end into the tick.
    const shut = calm ? 0 : easeInOut(span(r.end, 0, 0.42)), flow = calm ? 0 : smooth(span(r.end, 0.47, 1));
    const long = mix(0.27, 1.02, shut), start = clamp(flow * 1.7), left = Math.max(0, long - start), drawn = calm ? 1 : clamp((flow - 0.4) / 0.6);
    r.dot.style.opacity = n2(clamp(1 - on * (calm ? 1.4 : 2.1)));
    r.dot.style.transform = calm ? '' : `scale(${n2(1 + on * 0.9)})`;
    r.ring.style.opacity = n2(calm ? seen * (1 - r.end) : seen);
    r.ring.style.transform = `rotate(${n2((calm ? 0.1 : mix(r.spin, Math.ceil(r.spin + 0.35), shut)) * 360)}deg) scale(${n2(grow)})`;
    r.track.style.opacity = n2(1 - clamp(flow * 2.2));
    r.arc.style.opacity = start < 1 ? n2(clamp(drive.value)) : 0;
    r.arc.setAttribute('stroke-dasharray', `0 ${start.toFixed(4)} ${left.toFixed(4)} 2`);
    r.tick.style.opacity = drawn > 0.01 ? n2(calm ? seen * r.end : span(on, 0.3, 0.8)) : 0;
    r.tick.setAttribute('stroke-dasharray', `${drawn.toFixed(4)} 2`);
    r.tick.style.transform = `scale(${n2(grow * (1 + r.pop.value))})`;
  }
  function drawPart(p) {
    const quiet = p.full.still && p.lit.value < 0.005 && !p.lit.to;
    if (quiet && !p.fresh) return;
    p.fresh = !quiet;
    // The first bit of the way grows a round dot, the rest makes it longer.
    const v = clamp(p.full.value), dot = span(v, 0, 0.06), full = span(v, 0.06, 1);
    p.part.style.setProperty('--dot', dot.toFixed(3));
    p.part.style.setProperty('--full', full.toFixed(4));
    // The light runs inside the fill. When it reaches the front it spills a little way ahead, as if it pushed.
    const pass = smooth(sweep(p.age - 0.57)), band = clamp(full * 0.8, 0.14, 0.5), mid = pass * (full + band) - band / 2;
    p.light.style.opacity = calm ? 0 : n2(p.lit.value);
    p.light.style.transform = `translateX(calc(${n2((mid - 0.5) * 100)}% + ${n2(pass * (1 - full))} * var(--tall))) scaleX(${n2(band)})`;
    p.tip.style.opacity = calm ? 0 : n2(p.lit.value * Math.min(1, full * 2.2) * clamp((0.5 - Math.abs(mid - full) / band) / 0.45));
  }
  let behind = false;
  const stopDraw = onDraw(() => {
    if (real) { const room = stretched ? `${n2(high.value)}px` : ''; if (titleBox.style.height !== room) titleBox.style.height = room; }
    if (screen.skip()) { behind = true; return; }
    // What came to rest while nobody looked still has to be drawn once.
    if (behind) {
      behind = false;
      const swaps = [title, ...[number, seconds].flatMap(({ places }) => places.map(({ swap }) => swap))];
      for (const bit of swaps.flatMap(({ layers }) => layers.flatMap(({ bits }) => bits))) bit.fresh = true;
      for (const one of [restLine, countLine, ...number.places, ...seconds.places, ...parts, ...rows]) one.fresh = true;
    }
    title.draw();
    number.draw();
    seconds.draw();
    for (const layer of title.layers) {
      const pass = calm ? 0 : sweep(layer.age - 0.45), eased = mix(pass, smooth(pass), 0.6);
      const band = Math.max(70, layer.wide * 0.55), x = mix(-band * 1.1, layer.wide + band * 0.1, eased);
      for (const bit of layer.bits) bit.el.style.backgroundPosition = `${n2(x - bit.left)}px 0`;
      layer.line.style.setProperty('--band', `${Math.round(band)}px`);
    }
    drawLine(restLine, 0);
    drawLine(countLine, slide.value);
    parts.forEach(drawPart);
    rows.forEach(drawMark);
  });
  const sizer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { title.measure(); if (state === 'done') centre(true, true); });
  sizer?.observe(card);
  document.fonts?.ready.then(() => title.measure());

  const halt = () => { cancel?.(); cancel = null; };
  const run = (i) => {
    show('run', i);
    cancel = after(plan[i] * 1000, () => { if (i + 1 < total) run(i + 1); else el.done(); });
  };
  // seconds: one number for every step, or a list with one number each.
  el.play = ({ seconds: each = 2.2 } = {}) => {
    halt();
    plan = steps.map((_, i) => (Array.isArray(each) ? each[i] ?? each.at(-1) : each));
    spent = 0;
    run(0);
    return el;
  };
  el.to = (index) => {
    halt();
    plan = null;
    if (state !== 'run' && !ending) spent = 0;
    ending = '';
    index = clamp(Math.round(index), 0, total - 1);
    if (state !== 'run' || index !== at) show('run', index);
    return el;
  };
  // While it runs, the card is taken along to this step, or to the end if there are not that many. It never goes back.
  el.atLeast = (index) => {
    if (state !== 'run' || index <= at) return el;
    // The steps it skips count with the time they would have taken.
    if (plan) spent += plan.slice(at, index).reduce((sum, time) => sum + time, 0) - Math.min(inStep, plan[at]);
    if (index >= total) return el.done();
    if (!plan) return el.to(index);
    cancel?.();
    run(index);
    return el;
  };
  // Every step is done, but the job goes on: this word stands there instead, and nothing is green before done().
  el.ending = (word) => {
    halt();
    if (word !== ending) { ending = word; show('done', total); }
    return el;
  };
  // It is over, but not done: this word stands there, and nothing runs any more. at: the step it had come to.
  el.over = (word, index = at) => {
    halt();
    if (state === 'over' && word === closing && index === at) return el;
    ending = ''; closing = word;
    show('over', index);
    return el;
  };
  // What is known about every row: 'wait', 'now', 'done', 'bad' or 'stop'. Without it a step counts as done once a later one has begun.
  el.marks = (list) => { if (String(list) !== String(marks)) { marks = list; told = true; } return el; };
  // So many things were done inside the open step.
  el.inside = (n) => { inside = n; return el; };
  // Somebody else has to do something first. What stands for work comes to rest, and the seconds stop.
  el.hold = (on = true) => {
    if (on !== held) { held = on; drive.to = on ? 0 : 1; if (calm) drive.jump(drive.to); for (const r of rows) r.fresh = true; }
    return el;
  };
  // How many seconds went by. With a number: so many had gone by before this card was made.
  el.spent = (s) => { if (s === undefined) return spent; spent = s; seconds.set(clockText(spent), countLine.shown.value < 0.02); if (s) clock.hidden = false; return el; };
  // done('4 steps done') says it in other words.
  el.done = (words = finished) => {
    halt();
    if (state === 'done' && !ending && words === finished) return el;
    ending = ''; finished = words;
    show('done', total);
    el.onfinish?.();
    return el;
  };
  el.reset = () => { halt(); spent = 0; ending = ''; show('idle', -1); return el; };
  el.face = head;
  const drop = el.remove.bind(el);
  el.remove = () => { halt(); stopMove(); stopDraw(); screen.end(); sizer?.disconnect(); head.remove(); drop(); };
  show('idle', -1);
  return el;
}
