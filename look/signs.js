// The small living signs that say what Beeko is doing: dotSign, loader and pixelMark. thinkingSphere is in spheres.js.
import { calm, clamp, mix, span, smooth, after, onMove, onDraw, Spring, dice } from './motion.js';
import { colors, glowAt, rgb } from './theme.js';

const TAU = Math.PI * 2;
export const make = (tag, name) => { const el = document.createElement(tag); if (name) el.className = name; return el; };
export const shade = (a, b = a, t = 0) => `rgb(${a.map((v, k) => Math.round(mix(v, b[k], t) * 255)).join(' ')})`;
const WHITE = [1, 1, 1], TEXT = rgb(colors.text), LINE = rgb(colors.line), PANEL = rgb(colors.panel), BLACK = [0, 0, 0];
const OK = rgb(colors.ok);
// Safari 15 has no round corners on a canvas. There they are square.
export const roundBox = (ctx, x, y, w, h, r) => (ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h));

// All signs share one mover and one painter. A sign that is off screen, not on the page, or told to rest, is not in `awake`.
const all = new Set(), awake = new Set();
let stopClock = null, watcher = null;
const rouse = (s) => awake[s.near && !s.still ? 'add' : 'delete'](s);
function tend() {
  if (awake.size && !stopClock) {
    const offs = [
      onMove((dt) => { for (const s of awake) s.move(dt); }),
      onDraw(() => { for (const s of awake) s.paint(); }),
    ];
    stopClock = () => offs.forEach((off) => off());
  } else if (!awake.size && stopClock) { stopClock(); stopClock = null; }
}
const repaint = () => { for (const s of all) s.paint(true); };

// A small canvas of w by h that is always as sharp as the screen. If `quiet()` is true
// nothing has changed and the drawing is kept. `each` runs on every frame.
export function sign(el, canvas, w, h, { move, draw, quiet, each }) {
  const ctx = canvas.getContext('2d');
  let ratio = 0;
  const s = {
    move, near: true, still: false,
    paint(force) {
      each?.();
      const wanted = Math.min(4, window.devicePixelRatio || 1);
      if (wanted !== ratio) {
        ratio = wanted;
        canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
        canvas.style.width = canvas.width / ratio + 'px'; canvas.style.height = canvas.height / ratio + 'px';
      } else if (!force && quiet?.()) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(ctx, ratio);
    },
  };
  canvas.setAttribute('aria-hidden', 'true');
  s.paint();
  if (!all.size) addEventListener('resize', repaint);
  all.add(s);
  if (!calm) {
    watcher ??= new IntersectionObserver((list) => {
      for (const { target, isIntersecting } of list) { target.bkSign.near = isIntersecting; rouse(target.bkSign); }
      tend();
    }, { rootMargin: '60px' });
    el.bkSign = s;
    watcher.observe(el);
    rouse(s);
    tend();
  }
  // rest(true) is for a sign that is there but cannot be seen: it keeps still and costs nothing until rest(false).
  el.rest = (yes) => { s.still = yes; if (!calm) { rouse(s); tend(); } };
  const ends = [];
  el.remove = () => {
    all.delete(s); awake.delete(s); tend();
    if (!all.size) removeEventListener('resize', repaint);
    watcher?.unobserve(el);
    ends.forEach((end) => end());
    Element.prototype.remove.call(el);
  };
  el.leave = () => new Promise((done) => {
    el.classList.add('bk-away');
    ends.push(done, after(320, () => el.remove()));
  });
  Object.defineProperty(s, 'awake', { get: () => awake.has(s) });
  s.onEnd = (fn) => ends.push(fn);
  return s;
}

/* ---------- dotSign ---------- */

// How bright a dot is while a light passes: it brightens as the light arrives and fades behind it.
function comet(gap, loop, tail = 3, lead = 0.8) {
  const g = ((gap % loop) + loop) % loop;
  return g > loop - lead ? smooth(1 - (loop - g) / lead) : clamp(1 - g / tail) ** 1.3;
}
// The order in which the thinking light visits each dot. It crosses the middle twice and leaves two corners alone.
const EIGHT = [-1, 1, 2, 7, 0, 3, 6, 5, -1];
const LENS = [[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5]];
// When each dot of the tick is drawn, and how much of the stroke passes over it.
const TICK = { 3: [0, 1], 7: [1, 1], 4: [1.7, 0.16], 5: [2, 0.62], 2: [3, 1] };
const DONE = [3, 7, 5, 2];
const near = (a, b) => smooth(clamp(1.5 - Math.abs(a - b)));

// Each verb has its own pattern: (seconds, column, row, index) to brightness.
const patterns = {
  // A light walks a figure of eight through the middle, slowing now and then as if turning something over.
  thinking(t, x, y, i) {
    const at = t * 6.2 + 0.7 * Math.sin(t * 2.3);
    if (i === 4) return comet(at, 4, 2.4);
    return EIGHT[i] < 0 ? 0 : comet(at - EIGHT[i], 8, 2.6);
  },
  // A two by two lens slides from corner to corner and stops to look.
  searching(t, x, y) {
    const p = t / 0.46, n = Math.floor(p), go = smooth(span(p - n, 0.3, 1));
    const a = LENS[n % 4], b = LENS[(n + 1) % 4];
    return near(x, mix(a[0], b[0], go)) * near(y, mix(a[1], b[1], go));
  },
  // Left to right, line after line.
  reading: (t, x, y, i) => comet(t * 8.4 - i, 11.5, 4.2),
  // The bottom line fills, then the page moves up.
  writing(t, x, y) {
    const p = t / 0.86, line = Math.floor(p), f = p - line, up = smooth(span(f, 0.68, 1));
    const ink = (n) => (n < line ? (n < 0 ? 0 : 1) : n > line ? 0 : smooth(span(span(f, 0, 0.6) * 3.2, x, x + 1)));
    const old = line - 2 + y;
    return mix(ink(old), ink(old + 1), up) * [0.26, 0.55, 1][y];
  },
  // A tick is drawn, stays a moment, and is wiped the way it came. A trace of it stays.
  checking(t, x, y, i) {
    const [n, full] = TICK[i] ?? [0, 0], f = t % 1.6;
    return full * mix(0.13, 1, smooth(span(f, 0.08 + n * 0.12, 0.26 + n * 0.12)) * (1 - smooth(span(f, 1.08 + n * 0.09, 1.3 + n * 0.09))));
  },
  // Starts in the middle and pushes out past the corners. The middle never goes dark.
  sending(t, x, y, i) {
    const f = t % 1.02 - Math.hypot(x - 1, y - 1) * 0.19;
    return mix(i === 4 ? 0.27 : 0, 1, smooth(span(f, 0, 0.16)) * (1 - smooth(span(f, 0.2, 0.62))));
  },
  // Chevrons march to the right.
  running: (t, x, y) => comet(t * 7 - x - Math.abs(y - 1) * 0.95, 4, 2.3, 0.7),
  // One slow breath, from the middle out.
  waiting(t, x, y) {
    const d = Math.hypot(x - 1, y - 1), breath = 0.5 - 0.5 * Math.cos((t - 0.25 * d) * TAU / 3.6);
    return mix(0.34, 0.1, d / 1.42) * 0.8 + breath * mix(0.72, 0.26, d / 1.42);
  },
};
export const verbs = Object.keys(patterns);
// The end of every verb: a tick is drawn once and stays.
patterns.done = (t, x, y, i) => (DONE.includes(i) ? smooth(span(t - DONE.indexOf(i) * 0.09, 0.05, 0.25)) : 0);
const PUSH = { sending: 0.2, waiting: 0.1 };
const STILL = { done: 2, thinking: 0.55, searching: 1.38, reading: 0.92, writing: 1.6, checking: 0.9, sending: 0.42, running: 0.32, waiting: 1.8 };

// The word of a sign. Letters both words share stay or slide along, the others leave upwards and arrive from below.
// Everything is written straight to the letters from the shared clock, so no letter needs a layer of its own.
const ARRIVE = 0.17, DEPART = 0.1;
function wording(box) {
  const width = new Spring(0, { time: 0.46, bounce: 0.16 });
  let letters = [], leaving = [], hold = 0, busy = false, next = null, target = '';

  function add(char, at, wait) {
    const el = make('span');
    el.textContent = char;
    box.append(el);
    return { char, el, at, x: new Spring(at), y: new Spring(0.5, { time: 0.3, bounce: 0.12 }), ink: 0, wait, goal: 1, fresh: true };
  }
  function change(text) {
    const old = letters, short = text.length < old.length;
    let tail = 0;
    while (tail < Math.min(old.length, text.length) && old[old.length - 1 - tail].char === text[text.length - 1 - tail]) tail++;
    const stem = text.length - tail, oldStem = old.length - tail;
    const stays = (i) => i < stem && i < oldStem && old[i].char === text[i];
    const gone = old.slice(0, oldStem).filter((l, i) => !stays(i) && l.ink > 0);
    // Letters hand over from left to right. Past the end of the new word they are in the way of what slides in,
    // so there the last one goes first.
    const under = gone.filter((l) => l.at < stem), past = gone.filter((l) => l.at >= stem).reverse();
    for (const list of [under, past]) list.forEach((l, n) => { l.goal = 0; l.wait = n * Math.min(0.012, 0.06 / list.length); });
    old.forEach((l, i) => { if (i < oldStem && !stays(i) && l.ink <= 0) l.el.remove(); });
    leaving.push(...gone);
    hold = short && past.length ? 0.07 : 0;
    // The ending has further to go when a word grows a lot, and the last letter waits for it.
    const time = text.length - old.length > 3 ? 0.38 : 0.46;
    width.tune(time, 0.16);
    let turn = 0;
    letters = [...text].map((char, at) => {
      const l = at >= stem ? old[at - stem + oldStem] : stays(at) ? old[at] : null;
      if (!l) {
        const here = gone.find((g) => Math.abs(g.x.value - at) < 0.9);
        return add(char, at, Math.max(turn++ * 0.014, here ? here.wait + DEPART * 0.55 : 0));
      }
      // The letter in front goes first, so the group opens up a little and never bunches.
      const place = at > l.at ? text.length - 1 - at : at - stem;
      if (at !== l.at) l.x.tune(time + place * 0.02, 0.16);
      l.at = at;
      l.fresh = false;
      return l;
    });
    busy = true;
  }
  function settle() {
    for (const l of leaving) l.el.remove();
    leaving = []; hold = 0; busy = false;
    width.jump(letters.length);
    for (const l of letters) { l.x.jump(l.at); l.y.jump(0); l.ink = 1; l.wait = 0; l.fresh = false; }
    place();
  }
  // How much of a letter is covered by others that go before it. A full stop is narrow and covers little.
  const covered = (l, others) => { let most = 0; for (const o of others) most = Math.max(most, clamp(((o.char === '.' ? 0.86 : 1) - Math.abs(o.x.value - l.x.value)) * 3.6 - 0.2) * o.seen); return most; };
  function place() {
    box.style.width = width.value.toFixed(3) + 'ch';
    const steady = letters.filter((l) => !l.fresh), fresh = letters.filter((l) => l.fresh);
    for (const l of steady) l.seen = smooth(l.ink);
    for (const l of leaving) l.seen = smooth(l.ink) * (1 - covered(l, steady));
    for (const l of fresh) l.seen = smooth(l.ink) * (1 - covered(l, steady)) * (1 - covered(l, leaving));
    for (const list of [letters, leaving]) for (const l of list) {
      l.el.style.opacity = l.seen.toFixed(3);
      l.el.style.transform = `translate(${l.x.value.toFixed(3)}ch, ${l.y.value.toFixed(3)}em)`;
    }
  }
  return {
    get busy() { return busy; },
    place,
    // With `now` the word is simply there. Otherwise it moves, and a word that comes too soon waits until this one can be read.
    say(text, now) {
      next = null;
      if (text === target) return;
      if (!now && letters.some((l) => l.ink < 0.75)) { next = text; return; }
      target = text;
      change(text);
      if (now) settle();
    },
    move(dt) {
      if (!busy) return;
      if (next && letters.every((l) => l.ink >= 0.75)) { target = next; next = null; change(target); }
      hold -= dt;
      if (hold <= 0) { width.to = letters.length; for (const l of letters) l.x.to = l.at; }
      width.move(dt);
      let still = width.still && hold <= 0 && !leaving.length;
      for (const list of [letters, leaving]) for (const l of list) {
        if (l.wait > 0) l.wait -= dt;
        else { l.ink = clamp(l.ink + (l.goal ? dt / ARRIVE : -dt / DEPART)); l.y.to = l.goal ? 0 : -0.42; }
        l.x.move(dt); l.y.move(dt);
        if (l.ink < 1 || !l.x.still || !l.y.still) still = false;
      }
      leaving = leaving.filter((l) => l.ink > 0 || l.el.remove());
      if (still) settle();
    },
  };
}

// dotSign('searching') is a dark pill. .verb('reading') changes the word and the pattern. .done() ends in a green tick,
// and verb() starts it again.
// { size: height in px, word: your own word, live: true to have screen readers announce changes, enter: true }
export function dotSign(verb = 'thinking', { size = 42, word, live = false, enter = false } = {}) {
  const el = make('span', 'bk-sign' + (enter ? ' bk-enter' : '')), canvas = make('canvas'), box = make('span', 'bk-sign-word'), said = make('span', 'bk-sign-said');
  el.style.setProperty('--h', size + 'px');
  el.style.setProperty('--type', Math.round(size * 0.375) + 'px');
  box.setAttribute('aria-hidden', 'true');
  if (live) said.setAttribute('role', 'status');
  el.append(canvas, box, said);

  // A new pattern starts a little way in, so none of them opens on an empty grid. It plays at once, and what is left
  // of the old one (how far off each dot was, and how fast it was going) dies away on top of it.
  const START = 0.1, off = new Float32Array(9), speed = new Float32Array(9);
  let now = verbs.includes(verb) ? verb : 'thinking', t = START, since = 9, push = PUSH[now] ?? 0;
  const tick = new Spring(0, { time: 0.45 });
  const wants = (name, at, i) => patterns[name](at, i % 3, (i / 3) | 0, i);
  function turnTo(name) {
    const tick = 1 / 120;
    for (let i = 0; i < 9; i++) {
      const old = wants(now, t, i), fresh = wants(name, START, i);
      off[i] = clamp(old + off[i]) - fresh;
      speed[i] += (old - wants(now, t - tick, i) - wants(name, START + tick, i) + fresh) / tick;
    }
    now = name; t = START; since = 0;
  }
  const text = wording(box);

  const s = sign(el, canvas, size * 0.95, size, {
    move(dt) {
      t += dt;
      if (since < 1) {
        since += dt;
        for (let i = 0; i < 9; i++) {
          // The dots in the corners let go a little later than the one in the middle.
          const pull = TAU / (0.3 + 0.07 * Math.hypot(i % 3 - 1, ((i / 3) | 0) - 1));
          speed[i] -= (off[i] * pull + speed[i] * 2) * pull * dt;
          off[i] = since < 1 ? off[i] + speed[i] * dt : 0;
        }
      }
      push = mix(push, PUSH[now] ?? 0, dt * 9);
      tick.to = now === 'done' ? 1 : 0;
      tick.move(dt);
      text.move(dt);
    },
    each() { if (text.busy) text.place(); },
    quiet: () => now === 'done' && since > 1 && tick.still,
    draw(ctx, ratio) {
      const snap = (v) => Math.round(v * ratio) / ratio;
      const pitch = snap(size * 0.158), dot = Math.min(snap(size * 0.131), pitch - 1 / ratio);
      const left = snap(size * 0.63 - pitch - dot / 2) + dot / 2, top = snap(size / 2 - pitch - dot / 2) + dot / 2;
      const ended = calm ? +(now === 'done') : clamp(tick.value), faint = 0.045 * (1 - ended);
      ctx.fillStyle = shade(TEXT, OK, ended);
      for (let i = 0; i < 9; i++) {
        // Three by three dots make a poor tick, so its third dot moves in between its neighbours.
        const x = i % 3 - (i === 5 ? ended / 2 : 0), y = (i / 3) | 0;
        const v = calm ? wants(now, STILL[now], i) : clamp(wants(now, t, i) + off[i]);
        const out = v * push * pitch;
        ctx.globalAlpha = faint + (1 - faint) * v;
        ctx.beginPath();
        ctx.arc(left + x * pitch + (x - 1) * out, top + y * pitch + (y - 1) * out, dot / 2 * (1 + 0.1 * ended), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  });
  const title = (name) => name[0].toUpperCase() + name.slice(1);
  let shown = '';
  function say(words, dots = '..') {
    if (words + dots === shown) return;
    const first = !shown;
    said.textContent = words;
    text.say(shown = words + dots, calm || !s.awake || first);
    if (calm && !first) box.animate({ opacity: [0, 1] }, 200);
  }
  function turn(name) {
    if (name !== now && patterns[name]) turnTo(name);
    if (calm) s.paint(true);
    return el;
  }
  say(word || title(verb || now));
  el.verb = (name, own) => {
    const words = own || (name && title(name));
    if (words) say(words);
    return turn(verbs.includes(name) ? name : now === 'done' ? 'thinking' : now);
  };
  el.done = (words = 'Done') => { say(words, ''); return turn('done'); };
  return el;
}

/* ---------- pixel Beeko ---------- */

const ROWS = ['..####..', '.######.', '########', '##o##o##', '##o##o##', '########', '.######.', '..####..'];

function pixels({ built = true, pace = 1.7 } = {}) {
  const list = [];
  ROWS.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === '.') return;
    const far = Math.hypot(x - 3.5, y - 3.5) / 4, light = mix(0.46, 1.06, smooth(clamp(far * 1.08)));
    const tint = glowAt(((x * 0.6 + y * 1.4) - 1.2) / 11.4).map((v) => clamp(v * light * ((x + y) % 2 ? 1 : 0.92)));
    list.push({ x, y, eye: c === 'o', color: shade(tint), socket: shade(tint, BLACK, 0.72), size: new Spring(built ? 1 : 0, { time: 0.24, bounce: 0.22 }), wait: 0, goal: built ? 1 : 0 });
  }));
  list.sort((a, b) => a.x + a.y - b.x - b.y || a.y - b.y);
  const lit = new Spring(built ? 1 : 0, { time: 0.34, bounce: 0.3 }), lid = new Spring(0, { time: 0.13 }), glad = new Spring(0, { time: 0.5, bounce: 0.25 });
  const chance = dice(7);
  let changed = true, busy = false, done = [], blinkIn = 2.2, shut = 0, sheen = -1, sheenIn = 1.2, building = built, heat = 0, since = 0, happy = false;
  const finish = () => { done.forEach((fn) => fn()); done = []; };
  function start(goal, quick) {
    building = !!goal;
    busy = true;
    since = 0;
    blinkIn = 2.2;
    finish();
    const each = goal && !quick ? pace / list.length : 0.0105;
    // Pixels caught half way turn round at once, the nearest to done first. The others follow in turn, and they wait
    // only if there are enough of the first to see.
    const caught = clamp(list.filter((p) => Math.abs(p.size.value - 0.5) < 0.48).length - 3, 0, 10) * 0.013;
    let turn = 0;
    for (const p of goal ? list : [...list].reverse()) {
      const far = Math.abs(p.size.value - goal);
      p.wait = far < 0.02 ? 0 : far < 0.98 ? far * 0.06 : caught + turn++ * each;
      p.goal = goal;
    }
    if (!goal) { sheen = -1; sheenIn = 1.2; } else if (list[0].size.value < 0.5) lit.jump(0);
    if (calm) { list.forEach((p) => p.size.jump(goal)); lit.jump(goal); busy = false; changed = true; return Promise.resolve(); }
    return new Promise((ok) => done.push(ok));
  }
  return {
    get busy() { return busy; },
    quiet: () => !changed,
    build: () => start(1),
    leave: () => start(0),
    blink() { shut = 0.09; },
    // Whatever it was doing, it ends complete, with a light passing over it and laughing eyes.
    cheer() {
      happy = true;
      if (!building || busy) start(1, true);
      sheenIn = 0.12;
      if (calm) { glad.jump(1); changed = true; }
    },
    finish,
    move(dt) {
      if (busy) {
        let still = true;
        since += dt;
        for (const p of list) {
          // While it waits, a pixel finishes what it was doing.
          if (p.wait > 0) { p.wait -= dt; still = false; since = 0; }
          else if (p.size.to !== p.goal) { p.size.to = p.goal; p.size.tune(p.goal ? 0.26 : 0.2, p.goal ? 0.22 : 0); }
          if (!p.size.still) { p.size.move(dt); still = false; } else p.size.jump(p.size.to);
        }
        changed = true;
        if (building && since > 0.24) lit.to = 1;
        heat = mix(heat, building ? 0.55 : 0, dt * 12);
        if (still) { busy = false; if (!building) lit.jump(0); finish(); }
      } else if (building) {
        blinkIn -= dt; sheenIn -= dt;
        if (blinkIn < 0) { shut = 0.09; blinkIn = chance() < 0.25 ? 0.26 : 2.4 + chance() * 2.6; }
        if (sheenIn < 0) { sheen = 0; sheenIn = 4.2; }
      }
      if (sheen >= 0) { sheen += dt / 1.1; changed = true; if (sheen > 1) sheen = -1; }
      shut -= dt;
      lid.to = shut > 0 && !happy ? 1 : 0;
      glad.to = happy && lit.value > 0.8 ? 1 : 0;
      if (!lid.still || !lit.still || !glad.still) { lid.move(dt); lit.move(dt); glad.move(dt); changed = true; }
    },
    // Fills a square of `size` around the origin.
    draw(ctx, ratio, size) {
      changed = false;
      // When a pixel is under four screen pixels there is no room for gaps, so the tiles touch.
      const room = size * ratio / 8, tiny = room < 4;
      const cell = Math.max(1, tiny ? Math.round(room) : Math.floor(room)) / ratio, gap = tiny ? 0 : Math.max(1, Math.round(cell * 0.1 * ratio)) / ratio;
      const body = cell - gap, left = -Math.round((cell * 8 - gap) / 2 * ratio) / ratio, fine = body * ratio > 6;
      // Glad eyes first close to a line, then the line widens and bends into one round arch. Small squares would read as noise.
      const arch = Math.max(0, (glad.value - 0.3) / 0.7);
      const tile = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.beginPath(); roundBox(ctx, x - w / 2, y - h / 2, w, h, tiny ? 0 : Math.min(w, h) * 0.16); ctx.fill(); };
      for (const p of list) {
        const s = Math.max(0, p.size.value) * body;
        if (s * ratio < 0.3) continue;
        const x = left + p.x * cell + body / 2, y = left + p.y * cell + body / 2, grown = Math.min(1, p.size.value);
        tile(x, y, s, s, p.eye ? p.socket : p.color);
        if (p.eye) { if (arch > 0) { ctx.globalAlpha = clamp(arch) * 0.75; tile(x, y, s, s, p.color); ctx.globalAlpha = 1; } continue; }
        if (fine) { ctx.globalAlpha = 0.16; ctx.lineWidth = Math.max(1 / ratio, body * 0.07); ctx.strokeStyle = shade(WHITE); ctx.beginPath(); roundBox(ctx, x - s / 2 + ctx.lineWidth / 2, y - s / 2 + ctx.lineWidth / 2, Math.max(0, s - ctx.lineWidth), Math.max(0, s - ctx.lineWidth), s * 0.13); ctx.stroke(); }
        const pass = sheen < 0 ? 0 : 0.34 * Math.exp(-((((p.x + p.y) / 14 - mix(-0.35, 1.35, sheen)) / 0.13) ** 2));
        const flash = heat * (1 - grown);
        if (pass + flash > 0.015) { ctx.globalAlpha = pass + flash; tile(x, y, s, s, shade(WHITE)); }
        ctx.globalAlpha = 1;
      }
      const on = clamp(lit.value, 0, 1.2);
      if (on < 0.01) return;
      const open = 1 - 0.86 * Math.max(clamp(lid.value), span(glad.value, 0, 0.35)), shine = Math.max(open, clamp(arch));
      for (const col of [2, 5]) {
        const x = left + col * cell + body / 2, mid = left + 3.5 * cell + body / 2, there = list.find((p) => p.eye && p.x === col).size.value;
        const halo = ctx.createRadialGradient(x, mid, cell * 0.4, x, mid, cell * 2.4);
        halo.addColorStop(0, `rgb(255 214 244 / ${0.42 * clamp(on) * shine * clamp(there)})`);
        halo.addColorStop(1, 'rgb(255 214 244 / 0)');
        // The light lands on the pixels around the eye, not on the gaps between them.
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = halo;
        ctx.fillRect(x - cell * 2.4, mid - cell * 2.4, cell * 4.8, cell * 4.8);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = clamp(on * 1.4);
        if (arch > 0) {
          const half = cell * mix(0.5, 0.92, arch), rise = cell * 0.62 * arch;
          ctx.strokeStyle = shade(WHITE);
          ctx.lineWidth = mix(Math.max(1 / ratio, body * 0.14), cell * 0.52, clamp(arch * 2));
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x - half, mid + rise * 0.5); ctx.quadraticCurveTo(x, mid - rise * 1.5, x + half, mid + rise * 0.5); ctx.stroke();
        } else for (const p of list) if (p.eye && p.x === col) {
          const y = left + p.y * cell + body / 2, s = clamp(p.size.value, 0, 1.2) * body * mix(0.5, 1, on);
          tile(x, mix(mid, y, open), s, Math.max(1 / ratio, s * open), shade(WHITE));
        }
        ctx.globalAlpha = 1;
      }
    },
  };
}

// The pixel Beeko alone. .build() and .leave() return promises and can interrupt each other.
// { size, built: false to start empty }
export function pixelMark({ size = 96, built = true } = {}) {
  const el = make('span', 'bk-pixel'), canvas = make('canvas'), mark = pixels({ built });
  const room = Math.ceil(size * 0.06);
  el.style.cssText = `width:${size}px;height:${size}px`;
  canvas.style.margin = -room + 'px';
  el.append(canvas);
  el.setAttribute('aria-hidden', 'true');
  const s = sign(el, canvas, size + room * 2, size + room * 2, {
    move: mark.move,
    quiet: mark.quiet,
    draw(ctx, ratio) { const mid = Math.round((size / 2 + room) * ratio) / ratio; ctx.translate(mid, mid); mark.draw(ctx, ratio, size); },
  });
  s.onEnd(mark.finish);
  const act = (what) => () => { const end = mark[what](); if (calm) s.paint(true); return end; };
  el.build = act('build');
  el.leave = act('leave');
  el.blink = () => mark.blink();
  return el;
}

/* ---------- loaders ---------- */

// Each kind draws in a pill of height 1 with the picture around (0, 0), about 0.63 wide.
const kinds = {
  pixels() {
    const mark = pixels({ built: calm });
    let rest = 0.15, stage = 0, ended = false;
    return {
      quiet: mark.quiet,
      done() { ended = true; mark.cheer(); },
      move(dt) {
        mark.move(dt);
        if (ended || mark.busy || (rest -= dt) > 0) return;
        stage = (stage + 1) % 4;
        if (stage === 1) { mark.build(); rest = 0.6; }
        if (stage === 2) { mark.blink(); rest = 0.55; }
        if (stage === 3) { mark.leave(); rest = 0.22; }
      },
      draw: (ctx, ratio, H) => mark.draw(ctx, ratio, H * 0.64),
    };
  },
  bee() {
    let t = calm ? 0.42 : 0;
    return { move(dt) { t += dt; }, draw(ctx, ratio, H) { ring(ctx, H, t); bee(ctx, H, t); } };
  },
  run() {
    let t = calm ? 0.28 : 0, blink = 1.6;
    const lid = new Spring(0, { time: 0.13 }), chance = dice(11);
    return {
      move(dt) { t += dt; blink -= dt; if (blink < -0.09) blink = 1.8 + chance() * 2.2; lid.to = blink < 0 ? 1 : 0; lid.move(dt); },
      draw(ctx, ratio, H) { speedLines(ctx, H, t / STRIDE); runner(ctx, H, t, lid.value); },
    };
  },
};

function ring(ctx, H, t) {
  const r = H * 0.288, thick = H * 0.047, head = t * TAU / 1.5 + 0.22 * Math.sin(t * TAU / 3) - 1.2, tail = 2.3;
  ctx.lineWidth = thick;
  ctx.strokeStyle = shade(LINE);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  const tone = (u) => shade(LINE, glowAt(0.12 + u * 0.88).map((v) => mix(v, 1, Math.max(0, u - 0.55) * 1.5)), u ** 1.25);
  const arc = (from, to, paint) => { ctx.strokeStyle = paint; ctx.beginPath(); ctx.arc(0, 0, r, from, to); ctx.stroke(); };
  if (ctx.createConicGradient) {
    const paint = ctx.createConicGradient(head - tail, 0, 0);
    for (let k = 0; k <= 8; k++) paint.addColorStop(k / 8 * tail / TAU, tone(k / 8));
    paint.addColorStop((tail + 0.2) / TAU, shade(glowAt(1), WHITE, 0.675));
    paint.addColorStop(0.9, shade(LINE));
    arc(head - tail + 0.03, head, paint);
  } else for (let k = 0; k < 24; k++) arc(head - tail * (1 - k / 24), head - tail * (1 - Math.min(24, k + 1.3) / 24), tone(k / 23));
  ctx.fillStyle = shade(glowAt(1), WHITE, 0.675);
  ctx.beginPath(); ctx.arc(Math.cos(head) * r, Math.sin(head) * r, thick / 2, 0, TAU); ctx.fill();
}

// Seen from the front: a round striped body, two feelers, and two pairs of wings that beat.
function bee(ctx, H, t) {
  const u = H * 0.24, beat = Math.sin(t * TAU / 0.3), late = Math.sin(t * TAU / 0.3 - 0.9);
  ctx.save();
  ctx.translate(Math.sin(t * 1.9) * u * 0.05, u * (0.1 - late * 0.09 + 0.05 * Math.sin(t * 2.6)));
  ctx.rotate(0.13 * Math.sin(t * 1.7));
  ctx.fillStyle = shade(WHITE);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    for (const [y, angle, reach, wide, phase] of [[-0.12, -0.42, 0.72, 0.235, beat], [0.02, 0.24, 0.5, 0.165, late]]) {
      ctx.save();
      ctx.translate(u * 0.2, u * y);
      ctx.rotate(angle - phase * 0.55);
      ctx.scale(1, 0.82 + 0.18 * Math.abs(phase));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(u * reach * 0.35, -u * wide * 1.5, u * reach, -u * wide * 1.5, u * reach, -u * wide * 0.2);
      ctx.bezierCurveTo(u * reach, u * wide * 0.9, u * reach * 0.4, u * wide * 0.7, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  // The body sits in a cut so the wings read as separate from it.
  const body = () => { ctx.beginPath(); ctx.ellipse(0, u * 0.1, u * 0.225, u * 0.36, 0, 0, TAU); };
  ctx.globalCompositeOperation = 'destination-out';
  body(); ctx.lineWidth = u * 0.13; ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  body(); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -u * 0.27, u * 0.165, 0, TAU); ctx.fill();
  ctx.strokeStyle = shade(WHITE); ctx.lineWidth = u * 0.065; ctx.lineCap = 'round';
  for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * u * 0.06, -u * 0.38); ctx.quadraticCurveTo(side * u * 0.09, -u * 0.56, side * u * 0.2, -u * 0.6); ctx.stroke(); }
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'butt'; ctx.lineWidth = u * 0.09;
  for (const y of [0.02, 0.2]) { ctx.beginPath(); ctx.moveTo(-u * 0.3, u * (y - 0.02)); ctx.quadraticCurveTo(0, u * (y + 0.05), u * 0.3, u * (y - 0.02)); ctx.stroke(); }
  ctx.restore();
}

// The run, counted in strides. A stride starts with the push: quickly up, a short hang, a faster drop, and a soft landing.
const STRIDE = 0.68, AIR = 0.7;
function stride(beat) {
  const f = beat - Math.floor(beat);
  if (f < AIR) return { up: 1 - Math.abs(2 * (f / AIR) ** 1.14 - 1) ** 2.3, land: 0 };
  const land = Math.sin((f - AIR) / (1 - AIR) * Math.PI);
  return { up: -0.42 * land, land };
}

// One line starts on every push, the other two follow in even steps.
function speedLines(ctx, H, beat) {
  ctx.fillStyle = shade(TEXT);
  for (let i = 0; i < 3; i++) {
    const p = (beat + [0.34, 0, 0.67][i]) % 1, show = smooth(span(p, 0, 0.1)) * (1 - smooth(span(p, 0.25, 1)));
    const long = mix(0.15, 0.06, p) * H, right = mix(-0.215, -0.26, p) * H;
    ctx.globalAlpha = show * 0.8;
    ctx.beginPath(); roundBox(ctx, right - long, (i - 1) * 0.086 * H - H * 0.016, long, H * 0.032, H * 0.016); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// A little orb of light running to the right. Its body is one closed curve: round in front and on top, and at the lower
// back it flows out into three soft tips that trail a quarter stride late.
// Each stop of that hem, in body radii: [x, y, direction in degrees, handle before, handle after, how far it swings].
const HEM = [[-0.13, 1.11, 212, 0.17, 0.08, 0.035], [-0.29, 0.99, 182, 0.07, 0.1, 0.035], [-0.61, 1.07, 223, 0.17, 0.1, 0.05], [-0.77, 0.88, 190, 0.08, 0.1, 0.05], [-1.07, 0.85, 240, 0.17, 0.14, 0.07]];
const RAD = Math.PI / 180, HEM_FROM = 66, HEM_TO = 196;
function runner(ctx, H, t, shut) {
  const r = H * 0.212, beat = t / STRIDE, { up, land } = stride(beat), g = (beat + 0.28) % 1;
  const push = smooth(span(g, 0, 0.28)) * (1 - smooth(span(g, 0.28, 0.9)));
  const lag = (stride(beat - 0.22).up - stride(beat - 0.28).up) / 0.06 / 5;
  const flat = 0.085 * land;
  ctx.save();
  ctx.translate(H * 0.098, H * (0.004 - 0.052 * up) + flat * r);
  ctx.scale((1 + flat * 0.9) * r, (1 - flat) * r);
  ctx.rotate(0.17 + 0.075 * push + 0.03 * Math.sin(t * 1.7));
  ctx.fillStyle = shade(WHITE);
  ctx.beginPath();
  ctx.arc(0, 0, 1, HEM_TO * RAD, (HEM_FROM + 360) * RAD);
  let x = Math.cos(HEM_FROM * RAD), y = Math.sin(HEM_FROM * RAD), way = HEM_FROM + 90, out = 0.3;
  const to = (x2, y2, way2, into, next) => {
    ctx.bezierCurveTo(x + Math.cos(way * RAD) * out, y + Math.sin(way * RAD) * out, x2 - Math.cos(way2 * RAD) * into, y2 - Math.sin(way2 * RAD) * into, x2, y2);
    x = x2; y = y2; way = way2; out = next;
  };
  HEM.forEach(([hx, hy, turn, into, next, swing], k) => {
    const move = swing * (Math.sin((beat - k * 0.09) * TAU) + 0.9 * lag);
    to(hx - move * 0.3, hy + move, turn + move * 70, into, next);
  });
  to(Math.cos(HEM_TO * RAD), Math.sin(HEM_TO * RAD), HEM_TO + 90, 0.42, 0);
  ctx.fill();
  ctx.fillStyle = shade(PANEL);
  const open = Math.max(0.12, 1 - shut);
  for (const [ex, wide] of [[0.04, 0.145], [0.62, 0.125]]) { ctx.beginPath(); ctx.ellipse(ex, -0.16, wide, 0.27 * open, 0, 0, TAU); ctx.fill(); }
  ctx.restore();
}

const FAINT = 0.2;
// loader('pixels' | 'bee' | 'run', { label, size: height in px, bare: true to sit inside another pill })
// .done('Connected') changes the word and takes the dots away. The pixel Beeko then stays, and is glad.
export function loader(kind = 'pixels', { label = 'Loading', size = 64, live = false, enter = false, bare = false } = {}) {
  const el = make('span', 'bk-loader' + (enter ? ' bk-enter' : '') + (bare ? ' bk-bare' : '')), canvas = make('canvas'), word = make('span'), steps = make('span', 'bk-loader-steps');
  el.style.setProperty('--h', size + 'px');
  el.style.setProperty('--type', (size * 0.31).toFixed(2) + 'px');
  if (live) el.setAttribute('role', 'status');
  word.textContent = label;
  steps.setAttribute('aria-hidden', 'true');
  const dots = [0, 1, 2].map(() => { const dot = make('i'); dot.textContent = '.'; steps.append(dot); return { dot, light: calm ? 1 : FAINT, seen: 0 }; });
  el.append(canvas, word, steps);
  const it = (kinds[kind] ?? kinds.pixels)();
  let t = 0, ended = false;
  const s = sign(el, canvas, size * 1.1, size, {
    move(dt) {
      it.move(dt);
      t += dt;
      const n = Math.floor(t / 0.42) % 4;
      dots.forEach((d, i) => { d.light = i < n ? mix(d.light, 1, dt * 26) : mix(d.light, FAINT, dt * 9); });
    },
    each() {
      for (const d of dots) if (Math.abs(d.light - d.seen) > 0.004) d.dot.style.opacity = (d.seen = d.light).toFixed(3);
    },
    quiet: it.quiet,
    draw(ctx, ratio) {
      ctx.translate(Math.round(size * 0.59 * ratio) / ratio, Math.round(size / 2 * ratio) / ratio);
      it.draw(ctx, ratio, size);
    },
  });
  el.done = (next = 'Done') => {
    if (ended) return el;
    ended = true;
    it.done?.();
    if (calm) s.paint(true);
    // The letters both words share stay. The rest cross-fades, and the room it takes slides to the new width.
    let same = 0;
    while (same < label.length && next[same] === label[same]) same++;
    const said = make('span', 'bk-sign-said'), tail = make('span', 'bk-loader-tail'), old = make('span'), fresh = make('span');
    old.append(label.slice(same), steps);
    fresh.append(next.slice(same));
    tail.append(old, fresh);
    word.replaceChildren(label.slice(0, same), tail);
    word.setAttribute('aria-hidden', 'true');
    said.textContent = next;
    el.append(said);
    const [from, to] = [old, fresh].map((n) => getComputedStyle(n).width), soft = { duration: 220, easing: 'ease-in-out' };
    tail.style.width = to;
    old.style.opacity = 0;
    old.animate({ opacity: [1, 0] }, soft);
    fresh.animate({ opacity: [0, 1] }, soft);
    if (!calm) tail.animate({ width: [from, to] }, { duration: 420, easing: 'cubic-bezier(.3, .7, .2, 1)' });
    return el;
  };
  return el;
}
