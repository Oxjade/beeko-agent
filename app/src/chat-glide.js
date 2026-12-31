// Nothing in the chat jumps. Every change of the page is made inside change(): it looks where the parts are, lets the page lay itself
// out again, and then every part travels from where it was to where it belongs. A part never covers the one below it: what has no room
// yet is not shown yet. So a new line of text opens like a door, and a card that folds becomes the line it leaves behind.
import { calm, onDraw, onMove, Spring } from '../../look/motion.js';

const NEAR = 48;     // So close to the bottom counts as being there.
const BEYOND = 300;  // Parts this far outside the picture still travel.
const SETTLE = 0.46; // Seconds.
const SOFT = 24;     // How far the lower edge of a part fades out while it is still partly hidden.
const HIGH = 1100;   // A higher part has a plain edge: fading so much of the page out would cost more than it shows.

/** view scrolls. It is laid out from the bottom (column-reverse), so the browser itself keeps the end where it is.
 *  inner holds the messages, and each message holds its parts. */
export function glide(view, inner) {
  const moving = new Map();  // element -> { y: Spring, drawn } of the parts that travel
  const leaving = new Set(); // { el, line, into, y, start, home, tall, age, end }
  let order = [], entering = null, on = false, end = true, last = 0, held = false, ride = null, still = true;

  // ---- Where the reader is ----
  const place = (top) => { view.scrollTop = top; last = view.scrollTop; };
  function onscroll() {
    const top = view.scrollTop;
    if (Math.abs(top - last) < 0.5) return;
    if (top > -4) end = true; else if (top < last) end = false; else if (top > -NEAR && !held) end = true;
    last = top;
  }
  const touch = () => { held = true; ride = null; }, release = () => { held = false; if (view.scrollTop > -NEAR) end = true; };
  const listen = { passive: true };
  view.addEventListener('scroll', onscroll, listen);
  view.addEventListener('touchstart', touch, listen);
  for (const kind of ['touchend', 'touchcancel']) view.addEventListener(kind, release, listen);
  for (const kind of ['wheel', 'keydown', 'pointerdown']) view.addEventListener(kind, () => { ride = null; }, listen);

  // ---- Looking ----
  /** The parts in and around the picture, from top to bottom. top is where a part belongs, at is where it is seen now. */
  function look() {
    const frame = view.getBoundingClientRect(), out = [];
    for (let line = inner.lastElementChild; line; line = line.previousElementSibling) {
      const edge = line.getBoundingClientRect();
      if (edge.top > frame.bottom + BEYOND) continue;
      const parts = [];
      for (const el of line.children) {
        if (el.classList.contains('ghost') || el.classList.contains('apart')) continue;
        const box = el.getBoundingClientRect(), way = moving.get(el), top = box.top - (way?.drawn ?? 0);
        parts.push({ el, top, tall: box.height, at: top + (way?.y.value ?? 0) });
      }
      out.unshift(...parts);
      if (edge.bottom < frame.top - BEYOND) break;
    }
    return { frame, parts: out };
  }
  const topOf = (el) => el.getBoundingClientRect().top;
  /** Where a part that leaves stands now. */
  const now = (ghost) => { const into = ghost.into && order.find((part) => part.el === ghost.into); return into ? into.top + (moving.get(into.el)?.y.value ?? 0) + ghost.y.value : ghost.start; };

  function change(fn, { time = SETTLE } = {}) {
    if (entering) return void fn(); // A change within a change.
    const { frame, parts: before } = look(), follow = end && !ride, simple = calm || !on;
    for (const ghost of leaving) { const home = topOf(ghost.line), shift = home - ghost.home; ghost.start += shift; ghost.home = home; }
    entering = new Map();
    try { fn(); } finally { var fresh = entering; entering = null; }
    if (follow) { if (view.scrollTop) place(0); } else if (!ride) {
      // Someone is reading further up: what they read stays where it is, whatever happens around it.
      const keep = before.find(({ el, top, tall }) => top + tall > frame.top + 8 && el.isConnected && !el.classList.contains('ghost'));
      const off = keep ? topOf(keep.el) - (moving.get(keep.el)?.drawn ?? 0) - keep.top : 0;
      if (Math.abs(off) > 0.4) { place(view.scrollTop + off); end = false; }
    }
    if (simple) return;
    const was = new Map(before.map((part) => [part.el, part])), { parts } = look(), offs = new Map();
    let near = 0;
    for (let i = parts.length - 1; i >= 0; i--) { // From below, so that a part that comes into the picture moves like its neighbour.
      const { el, top } = parts[i], old = was.get(el);
      if (old) near = old.at - top;
      if (old || !fresh.has(el)) offs.set(el, near);
    }
    parts.forEach(({ el, top }, i) => {
      if (!offs.has(el)) { const { from, below = false, by = 14 } = fresh.get(el), old = from && was.get(from); offs.set(el, old ? old.at + (below ? old.tall : 0) - top : Math.max(0, i ? offs.get(parts[i - 1].el) : 0) + by); }
      const off = offs.get(el), way = moving.get(el);
      if (way) { way.y.value = off; way.y.tune(time); } else if (Math.abs(off) > 0.4) { const y = new Spring(off, { time }); y.to = 0; moving.set(el, { y, drawn: 0 }); el.classList.add('travels'); }
    });
    order = parts;
    for (const el of moving.keys()) if (!parts.some((part) => part.el === el)) rest(el);
    for (const ghost of leaving) {
      const at = was.get(ghost.el)?.at ?? now(ghost);
      ghost.home = topOf(ghost.line); ghost.start = at;
      if (ghost.into) { const into = parts.find((part) => part.el === ghost.into); if (into) ghost.y.to = (ghost.y.value = at - into.top - (moving.get(into.el)?.y.value ?? 0)) * 0.55; else ghost.into = null; }
    }
    still = !(moving.size || leaving.size);
    draw();
  }

  /** Inside change(), before the part is put in: it is new. It comes from below, or from where another part is. below: from the lower
   *  edge of that part, which stays in sight above it. */
  const enter = (el, { by, from, below } = {}) => { back(el); if (entering && on) { entering.set(el, { by, from, below }); if (!calm) el.classList.add('arrives'); } };
  inner.addEventListener('animationend', ({ target }) => target.classList.remove('arrives'));
  /** Inside change(): the part goes. It fades while it moves into another one, and what stands below closes the gap. */
  function leave(el, { into = null, ms = 200 } = {}) {
    const line = el.parentElement;
    if (!line || el.classList.contains('ghost')) return;
    if (calm || !on || !entering) { el.remove(); el.end?.(); return; }
    const box = el.getBoundingClientRect(), edge = line.getBoundingClientRect();
    rest(el);
    el.style.cssText += `;left:${(box.left - edge.left).toFixed(1)}px;width:${(box.width + 1).toFixed(1)}px;height:${box.height.toFixed(1)}px;--ms:${ms}ms`;
    el.classList.remove('arrives');
    el.classList.add('ghost');
    el.setAttribute('aria-hidden', 'true');
    el.inert = true;
    line.append(el);
    const y = new Spring(0, { time: 0.4 });
    leaving.add({ el, line, into, y, start: box.top, home: edge.top, tall: box.height, age: 0, end: ms / 1000 });
  }
  /** The same part may come back while it is still leaving, or later. */
  function back(el) {
    if (!el.classList.contains('ghost')) return;
    for (const ghost of leaving) if (ghost.el === el) leaving.delete(ghost);
    el.classList.remove('ghost');
    el.removeAttribute('aria-hidden');
    el.inert = false;
    for (const name of ['left', 'width', 'height', '--ms', 'transform']) el.style.removeProperty(name);
    cover(el);
  }
  function rest(el) { moving.delete(el); el.classList.remove('travels'); el.style.transform = ''; cover(el); }
  /** Hides the lower part of an element, so many pixels of it. What is large ends softly. */
  function cover(el, over = 0, tall = 0) {
    const soft = over > 0.5 && tall > 40 && tall < HIGH, edge = tall - Math.min(over, tall);
    el.style.clipPath = over > 0.5 && !soft ? `inset(-40px -40px ${Math.min(over, tall).toFixed(1)}px -40px)` : '';
    el.style.maskImage = soft ? `linear-gradient(#000 ${(edge - Math.min(SOFT, over)).toFixed(1)}px, #0000 ${edge.toFixed(1)}px)` : '';
  }

  // ---- Moving ----
  const offMove = onMove((dt) => {
    if (ride) { ride.move(dt); if (ride.value < 0.5) ride.jump(0); }
    if (still) return;
    for (const { y } of moving.values()) { y.move(dt); if (Math.abs(y.value) < 0.06 && Math.abs(y.speed) < 2) y.jump(0); }
    for (const ghost of leaving) { ghost.age += dt; if (ghost.into) ghost.y.move(dt); if (ghost.age >= ghost.end) { leaving.delete(ghost); ghost.el.remove(); ghost.el.end?.(); } }
  });
  const offDraw = onDraw(() => {
    if (ride) { place(-ride.value); if (!ride.value) { ride = null; end = true; } }
    if (!still) draw();
  });
  function draw() {
    if (!leaving.size && [...moving.values()].every(({ y }) => y.still)) { for (const el of moving.keys()) rest(el); still = true; return; }
    const below = (i) => { const next = order[i + 1]; return next ? next.top + (moving.get(next.el)?.y.value ?? 0) : Infinity; };
    order.forEach(({ el, top, tall }, i) => {
      const way = moving.get(el);
      if (!way) return;
      const y = way.y.value, over = top + tall + y - below(i);
      way.drawn = y;
      el.style.transform = y ? `translate3d(0,${y.toFixed(2)}px,0)` : '';
      cover(el, over, tall);
    });
    for (const ghost of leaving) {
      const top = now(ghost), i = order.findIndex((part) => part.el === ghost.into);
      ghost.el.style.transform = `translate3d(0,${(top - ghost.home).toFixed(2)}px,0)`;
      if (i >= 0) cover(ghost.el, top + ghost.tall - below(i), ghost.tall);
    }
  }

  return {
    change, enter, leave,
    /** Rides back to the newest message. A long way is jumped, and only the last of it is seen. */
    toEnd() {
      const far = -view.scrollTop;
      if (far < 1) { end = true; return; }
      if (calm || !on) { place(0); end = true; return; }
      ride = new Spring(Math.min(far, view.clientHeight * 1.2), { time: 0.6 });
      ride.to = 0;
      place(-ride.value);
    },
    get atEnd() { return end || Boolean(ride); },
    /** Until it is on, everything is simply there. */
    set on(value) { on = value; },
    stop() { offMove(); offDraw(); for (const { el } of leaving) { el.remove(); el.end?.(); } leaving.clear(); for (const el of moving.keys()) rest(el); },
  };
}
