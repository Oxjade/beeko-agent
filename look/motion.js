// One clock for everything that moves. Each frame is cut into small steps of the same length, and nothing is left over for
// the next one, so movement is even at 60, 90 and 144 pictures a second.
// With window.beekoManual set, time only moves when step(ms) is called, which lets tests look at any moment.
const STEP = 1 / 120; // No step is much longer, or the quickest springs would shake.
const movers = new Set(), painters = new Set();
let time = 0, last = 0, ticket = 0; // ticket: the next frame we asked for, 0 while everything rests
const manual = typeof window !== 'undefined' && window.beekoManual;

export const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const now = () => time;

function advance(seconds) {
  if (seconds <= 0) return;
  const n = Math.max(1, Math.ceil(seconds / STEP - 0.25)), dt = seconds / n;
  for (let i = 0; i < n; i++) {
    time += dt;
    for (const move of [...movers]) move(dt, time);
  }
}
const paint = () => { for (const draw of [...painters]) draw(time); };
function frame(stamp) {
  // Asking first means that one error does not stop the page.
  ticket = requestAnimationFrame(frame);
  const passed = Math.min(0.1, (stamp - last) / 1000);
  last = stamp;
  advance(passed);
  paint();
}
function wake() {
  if (manual || ticket || document.hidden || !(movers.size + painters.size)) return;
  last = performance.now();
  ticket = requestAnimationFrame(frame);
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelAnimationFrame(ticket); ticket = 0; } else wake();
});
const join = (set, fn) => { set.add(fn); wake(); return () => set.delete(fn); };
// move(seconds, time) changes numbers. draw(time) puts them on screen. Both return a function that removes them.
export const onMove = (fn) => join(movers, fn);
export const onDraw = (fn) => join(painters, fn);

// Use these in place of setTimeout, so pauses follow the same clock.
export function after(ms, fn) {
  const due = time + ms / 1000;
  const off = onMove((_, t) => { if (t >= due) { off(); fn(); } });
  return off;
}
export const wait = (ms) => new Promise((done) => after(ms, done));

export const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const span = (v, from, to) => clamp((v - from) / (to - from));
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) ** 4;
export const easeInOut = (t) => (t < 0.5 ? 8 * t ** 4 : 1 - 8 * (1 - t) ** 4);

// A number that moves like a real thing: set .to and it follows. time is roughly how long it takes to settle, in
// seconds. bounce 0 never overshoots, 0.3 is lively.
export class Spring {
  constructor(value = 0, { time: settle = 0.5, bounce = 0 } = {}) {
    this.value = this.to = value;
    this.speed = 0;
    this.tune(settle, bounce);
  }
  tune(settle, bounce = 0) {
    this.pull = (2 * Math.PI / settle) ** 2;
    this.drag = 4 * Math.PI * (1 - bounce) / settle;
    return this;
  }
  jump(value) { this.value = this.to = value; this.speed = 0; return this; }
  move(dt) {
    this.speed += ((this.to - this.value) * this.pull - this.speed * this.drag) * dt;
    this.value += this.speed * dt;
    return this.value;
  }
  get still() { return Math.abs(this.to - this.value) < 1e-3 && Math.abs(this.speed) < 1e-3; }
}

// Repeatable chance, so a shape is built the same way every time.
export function dice(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// The height of the window while a phone still shows its address bar. Unlike innerHeight it does not change when the bar
// slides away, so nothing that depends on it jumps during scrolling.
let ruler = null, view = 0;
const measure = () => { view = ruler.offsetHeight || innerHeight; };
export function viewHeight() {
  if (!ruler) {
    ruler = document.createElement('div');
    ruler.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none';
    document.body.append(ruler);
    addEventListener('resize', measure);
    measure();
  }
  return view;
}

// How far an element has travelled through the screen: 0 when its top enters at the bottom, 1 when its bottom leaves
// at the top. through(el, 'pin') is 0 when its top touches the top and 1 when its bottom touches the bottom.
export function through(el, how) {
  const box = el.getBoundingClientRect(), tall = viewHeight();
  return how === 'pin' ? clamp(-box.top / Math.max(1, box.height - tall)) : clamp((tall - box.top) / (box.height + tall));
}

if (manual) window.step = (ms) => {
  for (const a of document.getAnimations()) {
    const end = a.effect?.getComputedTiming().endTime ?? Infinity;
    a.pause();
    const at = Number(a.currentTime ?? 0) + ms;
    if (at >= end) a.finish(); else a.currentTime = at;
  }
  advance(ms / 1000);
  paint();
};
