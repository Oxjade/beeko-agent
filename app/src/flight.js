// The one Beeko. It lives in the box it is given, and when it gets another box it flies there.
import { after, calm, clamp, mix, onMove, now, smooth, span, Spring } from '../../look/motion.js';
import { mountOrb } from '../../look/orb.js';
import { trail } from './trail.js';

const nothing = () => {};
const LOST = 0.25; // Seconds. A seat that has no size for longer is squeezed away, not only on its way to another one.
const SMALL = 90; // Pixels. In a smaller seat the grains of its waking add up to a white smudge, so there it only comes into sight.

/** While the window changes its width a seat has no size for a moment. From nothing no size can be worked out ever again, and Beeko would stay away. */
export const seatOf = (found, before) => (found?.w > 0 && found.h > 0 ? found : before);

// place() gives the present box as { x, y, w, h, ribbon } with x and y in the middle, or null when there is none.
export function flyingOrb(stage, { quality = 0.6, onland = nothing } = {}) {
  if (!stage) return { to: nothing, from: nothing, mood: nothing, tell: nothing, level: nothing, look: nothing, happy: nothing, wake: nothing, scatter: nothing, remove: nothing, get box() { return null; } };
  const canvas = stage.renderer.domElement, light = stage.layer(0);
  // Where the orb is, measured from its box. At rest all of these are 0, so it stays with a box that scrolls.
  const x = new Spring(0), y = new Spring(0), wide = new Spring(0), tall = new Spring(0);
  const stretch = new Spring(0, { time: 0.34, bounce: 0.5 }), seen = new Spring(0, { time: 0.28 }), glowing = new Spring(0, { time: 0.4 });
  let place = null, spot = { x: 0, y: 0, w: 100, h: 100 }, next = null, flying = false, shown = false, awake = false, far = 0, lost = 0;
  const box = { x: 0, y: 0, w: 1, h: 1 };
  function read() { const found = place?.(); spot = seatOf(found, spot); return !place || seatOf(found, null) !== null; }
  function settle() {
    box.x = spot.x + x.value; box.y = spot.y + y.value;
    box.w = spot.w * Math.exp(wide.value); box.h = spot.h * Math.exp(tall.value);
    // On its way it never leaves the upper edge: a seat above a rising card can carry it there. It gets slower instead.
    if (flying) { const low = Math.min(spot.y - 20, box.h / 2 + 6), left = box.y - low; if (left < 20) box.y = low + 20 * Math.exp(left / 20 - 1); }
  }
  const edges = {
    getBoundingClientRect() {
      read(); settle();
      const c = canvas.getBoundingClientRect(), pull = calm ? 0 : stretch.value;
      const w = box.w * (1 - pull * 0.55), h = box.h * (1 + pull);
      return { left: c.left + box.x - w / 2, top: c.top + box.y - h / 2, width: w, height: h };
    },
  };
  const tail = calm ? null : trail(stage, canvas, () => {
    const r = Math.min(box.w, box.h) * 0.36 * seen.value, pull = stretch.value;
    return { x: box.x, y: box.y, r, w: r * (1 - pull * 0.55), h: r * (1 + pull), flying };
  });
  // The stage gives the stretched box. The orb is told the true one, so it is drawn round and then stretched.
  const orb = mountOrb({ ...light, add: (scene) => light.add({ el: scene.el, move: (dt, t, b) => scene.move(dt, t, b), draw: (r, b, t) => { if (awake) scene.draw(r, { ...b, width: box.w, height: box.h }, t); } }) }, edges, { quality });

  let mood = 'idle', told = null, happyUntil = -1, level = 0, looks = null;
  const feel = () => orb.state(now() < happyUntil ? 'happy' : told ?? mood);

  function launch() {
    far = Math.hypot(x.value, y.value);
    const k = smooth(span(far, 20, 420));
    flying = far > 24 || Math.abs(wide.value) > 0.2;
    y.tune(mix(0.42, 0.72, k), 0.1 + 0.08 * k); x.tune(mix(0.42, 0.62, k), 0.1);
    // It shrinks early and grows late, so it is small while it is quick.
    const size = wide.value > 0 ? mix(0.4, 0.56, k) : mix(0.46, 0.8, k);
    wide.tune(size, 0.08 * k); tall.tune(size, 0.08 * k);
    // It leans back before it goes, and swings out to one side on the way: a small one that stays small only a little.
    const swing = clamp(Math.max(box.w, spot.w) / 300, 0.12, 1) * k;
    const above = y.value < 0 ? clamp((box.y - box.h / 2 - 24) / 120) : 1; // Close to the upper edge it would lean out of the screen.
    y.speed += y.value * 1.5 * swing * above; x.speed += x.value * 1.5 * swing - y.value * 0.95 * swing;
    if (flying) stretch.speed -= 1.6 * k;
  }
  function go(to) {
    const flat = spot.ribbon;
    place = to; next = null; lost = 0;
    read();
    if (tail) tail.quiet = Boolean(flat || spot.ribbon);
    orb.ribbon(spot.ribbon ? 1 : 0, calm);
    if (!shown || calm) { for (const s of [x, y, wide, tall]) s.jump(0); settle(); tail?.cut(); seen.to = 1; shown = true; return; }
    x.value = box.x - spot.x; y.value = box.y - spot.y;
    wide.value = Math.log(box.w / spot.w); tall.value = Math.log(box.h / spot.h);
    if (seen.value < 0.05) { for (const s of [x, y, wide, tall]) s.jump(0); settle(); tail?.cut(); } else launch();
    seen.to = 1;
  }

  /** A sheet that grew may have squeezed the seat above it to nothing. There Beeko would lie on its words, so it goes, and comes back with the seat. */
  function keepSeat(dt) {
    if (!place || next) { lost = 0; return; }
    const was = lost;
    if (read()) { lost = 0; if (was >= LOST) go(place); } else { lost += dt; if (lost >= LOST) seen.to = 0; }
  }
  const offMove = onMove((dt, t) => {
    keepSeat(dt);
    for (const s of [x, y, wide, tall]) s.move(dt);
    settle();
    if (shown && !awake) { // Now it is known where it begins: the app may go on from the first seat at once.
      awake = true;
      if (Math.min(spot.w, spot.h) >= SMALL) orb.wake(); else { seen.jump(0); seen.to = 1; after(120, () => orb.wake()); } // Once it is there, only light runs round it.
    }
    const size = Math.max(40, Math.min(box.w, box.h)), quick = Math.hypot(x.speed, y.speed);
    const upright = (Math.abs(y.speed) - Math.abs(x.speed)) / size;
    stretch.to = spot.ribbon ? 0 : clamp(upright * 0.055, -0.2, 0.34);
    stretch.move(dt); seen.move(dt);
    glowing.to = flying ? clamp(quick / 1400) * 0.5 : 0; glowing.move(dt);
    orb.level(Math.max(level, glowing.value));
    light.fade(smooth(clamp(seen.value)));
    if (flying && Math.hypot(x.value, y.value) < 5 && Math.abs(wide.value) < 0.12) { flying = false; stretch.speed -= clamp(quick / 260, 0.4, 2.4); if (far > 60) onland(far); }
    if (next && seen.value < 0.04) go(next);
    if (happyUntil > 0 && t >= happyUntil) { happyUntil = -1; feel(); }
  });

  return {
    // Flies to another box. to(null) lets it fade where it is.
    to(target) {
      if (!target) { place = null; next = null; seen.to = 0; return; }
      const there = calm && shown && target();
      if (there && Math.hypot(there.x - box.x, there.y - box.y) < 16 && Math.abs(there.w - box.w) < 16) return void go(target); // It is there already.
      if (calm && shown && seen.value > 0.05) { next = target; seen.to = 0; return; }
      go(target);
    },
    // The next flight starts here: { x, y, w, h }. Used when a light on the page becomes Beeko.
    from(start) { shown = true; Object.assign(box, start); spot = { ...start }; for (const s of [x, y, wide, tall]) s.jump(0); seen.jump(1); tail?.cut(); awake = true; orb.wake(); },
    mood(name) { mood = name; feel(); },            // what follows from the state of the app
    tell(name = null) { told = name; feel(); },      // what a conversation wants, until tell()
    happy(ms = 1700) { happyUntil = now() + ms / 1000; feel(); },
    level(v) { level = v; },
    look(a, b) { looks = a ?? null; orb.look(looks, b); },
    wake: (replay) => orb.wake(replay),
    scatter: (v) => orb.scatter(v),
    get box() { return shown && seen.to ? { ...box } : null; },
    get flying() { return flying; },
    remove() { offMove(); orb.remove(); tail?.remove(); },
  };
}
