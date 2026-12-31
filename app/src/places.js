// Places lie on top of each other. The top one is in use, the others wait below and cannot be touched.
// It also keeps the browser's back button, the focus and the orb in step with the top one.
import { calm, clamp, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';
import { el } from './dom.js';

const x = (part) => `translate3d(${(part * 100).toFixed(3)}%,0,0)`;
// at is 0 when a place is away and 1 when it is here. show and under are parts of the width: how far the place itself is from its
// seat while it is away, and how far it pushes what it covers.
const kinds = {
  push: { time: 0.5, solid: true, show: 1, under: -0.25, dim: 0.55, shadow: true },
  menu: { time: 0.5, solid: true, show: -1, under: 0.16, dim: 0.7 },
  morph: { time: 0.6, solid: true },
  grow: { time: 0.62, solid: true },
  rise: { time: 0.7, solid: true, fade: true },
  fade: { time: 0.5, solid: true, fade: true },
  sheet: { time: 0.46, bounce: 0.14 },
};
if (calm) for (const kind of Object.values(kinds)) Object.assign(kind, { show: 0, under: 0, shadow: false, bounce: 0, time: 0.4, fade: kind !== kinds.sheet && kind !== kinds.morph });

const seats = '[data-orb], .orb, .ribbon, .spark';
const GONE = 0.4; // How far a place that only fades in has come when the one it replaces cannot be seen any more.
const CRUMB = 0.0025, SLOW = 0.05; // So near to the edge, and so slow, a place that leaves is gone. Nobody sees the rest of its way.

// table: { name: { kind, make: (app, options) => place, or a promise of it } }. A place is { el } and, when it needs them:
//   orb        the element Beeko sits in, or null for nowhere. Without it the first .orb, .ribbon or .spark is taken
//   focus      what gets the focus when it opens
//   show()     it is on top now, also after something above it closed      hide() something covers it
//   move(at)   called while it comes and goes, 0 to 1                     cover(at) the same for the place above
//   back()     return true when it handled the back button itself         remove() take away listeners
//   closing()  it was closed and is on its way out                        gone()   another place takes its seat, and it does not come back
/** The page with the code of this phone. Nothing that comes from the server lies over it, or that could show another code there: no card, no notice, no call and no strip. It waits until the person leaves the page. */
const BARE = 'code';
export function createPlaces({ app, root, column, side, table, orb, onchange = () => {} }) {
  const layers = [], claims = [];
  const live = () => layers.filter((layer) => !layer.leaving && !layer.over);
  const top = () => live().at(-1), isBare = () => top()?.name === BARE;
  const wideScreen = matchMedia('(min-width: 760px), (orientation: landscape) and (max-height: 520px)');
  let moving = true, target = null, opening = 0;

  // ---- The orb ----
  function rest(node, wrap) {
    const box = node.getBoundingClientRect(), from = root.getBoundingClientRect(), frame = column.getBoundingClientRect(), shift = wrap?.getBoundingClientRect() ?? frame;
    if (!box.height) return null;
    // The ball fills a seat, and 0.72 of any other box. A seat that is still opening counts as open, so its height says how large it is.
    const seat = node.classList.contains('spark') ? box.height / 0.72 : 0;
    return { x: box.left - shift.left + frame.left - from.left + box.width / 2, y: box.top - shift.top + frame.top - from.top + box.height / 2, w: seat || box.width, h: seat || box.height, ribbon: node.classList.contains('ribbon') };
  }
  function seatOf(layer) {
    if (!layer) return null;
    const node = layer.place.orb !== undefined ? layer.place.orb : layer.place.el.querySelector(seats);
    if (!node) return null;
    return wideScreen.matches && !node.classList.contains('ribbon') ? { node: side } : { node, wrap: layer.wrap };
  }
  function aim() {
    const seat = claims.length ? claims.at(-1).node && { node: claims.at(-1).node, wrap: null } : seatOf(top());
    if (seat?.node === target?.node) return;
    target = seat;
    root.dataset.orb = !seat ? 'none' : seat.node === side ? 'side' : seat.node.classList.contains('spark') ? 'seat' : 'open';
    orb.to(seat ? () => rest(seat.node, wideScreen.matches && seat.node.classList.contains('ribbon') ? null : seat.wrap) : null);
  }
  function fit() { root.classList.toggle('wide-screen', wideScreen.matches); aim(); paint(true); }
  wideScreen.addEventListener('change', fit);

  // ---- The browser's history: one entry for each place above the first ----
  let mark = history.state?.beeko ?? 0, asked = false, following = false;
  const depth = () => live().length - 1;
  function sync() {
    if (asked || following || depth() < 0) return;
    while (mark < depth()) history.pushState({ beeko: ++mark }, '');
    if (mark > depth()) { asked = true; history.go(depth() - mark); }
  }
  addEventListener('popstate', (event) => {
    if (!event.state && location.hash) return; // A link with a "#" was opened. main.js looks at it.
    mark = event.state?.beeko ?? 0;
    if (asked) asked = false;
    else {
      following = true;
      for (let steps = depth() - mark; steps > 0; steps--) { const before = depth(); back(); if (depth() === before) break; }
      following = false;
    }
    sync();
  });

  // ---- Opening and closing ----
  function settle() {
    const now = top();
    for (const layer of layers) {
      const used = layer === now;
      layer.wrap.classList.toggle('first', layer === live()[0]);
      layer.wrap.inert = !used;
      if (layer.used && !used) layer.place.hide?.();
      if (!layer.used && used) layer.place.show?.();
      layer.used = used;
    }
    if (now) root.dataset.place = now.name;
    root.classList.toggle('is-bare', isBare());
    moving = true;
    aim();
    onchange(now?.name ?? null);
    sync();
  }
  function lay(name, place, { kind = 'push', instant = false, under = 'stay', made = false } = {}) {
    // The chat comes in between home and a menu that is on its way out.
    const menu = kind === 'morph' && under === 'replace' && top()?.kind === 'menu' ? top() : null;
    if (menu) { under = 'stay'; take(menu); }
    const typing = isTyping(), how = kinds[kind];
    // instead: what it replaces. Those stay below until it has fully arrived, and go with it when it turns round before that.
    const layer = { name, place, kind, how, made, instead: [], opener: document.activeElement, at: new Spring(0, { time: how.time, bounce: how.bounce }), wrap: el('div.place', { 'data-kind': kind }, place.el) };
    if (kind === 'push') layer.wrap.append(edge(layer));
    if (under === 'replace' && top()) { layer.instead = [top()]; layer.opener = top().opener; }
    if (under === 'all') layer.instead = live();
    for (const old of layer.instead) { old.over = true; old.place.gone?.(); }
    if (instant || !layers.length) layer.at.jump(1); else layer.at.to = 1;
    layers.splice(menu ? layers.indexOf(menu) : layers.length, 0, layer);
    column.insertBefore(layer.wrap, menu?.wrap ?? null);
    paint(true);
    settle();
    focusOn(layer, typing);
    return layer;
  }
  const isTyping = () => Boolean(document.activeElement?.matches?.('textarea, input'));
  function focusOn({ kind, place }, typing) {
    const field = kind === 'morph' && typing && place.el.querySelector('.composer textarea'); // Keeps the keyboard open.
    const wanted = field || (place.focus ?? place.el.querySelector('[autofocus], h1, h2') ?? place.el);
    if (layers.length < 2 && !field) return;
    if (wanted.tabIndex < 0 && !wanted.hasAttribute('tabindex')) wanted.tabIndex = -1;
    wanted.focus({ preventScroll: true });
  }
  function away(layer, now = false) {
    layer.leaving = true; layer.over = false;
    if (now) layer.at.jump(0); else layer.at.to = 0;
    for (const old of layer.instead.splice(0)) if (old.over && layers.includes(old)) {
      if (layer.how.fade) old.at.value = Math.min(old.at.value, 1 - span(clamp(layer.at.value), 0, GONE)); // It goes on from what is left of it.
      away(old, now);
    }
  }
  function take(layer) {
    if (layer.leaving) return;
    away(layer, layers.slice(layers.indexOf(layer) + 1).some((other) => other.how.solid && !other.leaving && other.at.value > 0.999));
    const had = layer.wrap.contains(document.activeElement) || document.activeElement === document.body;
    settle();
    layer.place.closing?.();
    // What was tapped may be gone in the meantime. Then the place below knows what stands there instead. A field would open the keyboard.
    const { opener } = layer;
    if (!had || opener?.matches?.('textarea, input')) return;
    paint(true); // Only what can be seen can have the focus.
    (opener?.isConnected && opener !== document.body && !opener.closest('[inert]') ? opener : top()?.place.seat?.(layer.place))?.focus({ preventScroll: true });
  }
  /** A place that is still on its way out turns round and comes back, so there are never two of it. */
  function turnBack(layer, instant) {
    const typing = isTyping(), menu = layer.kind === 'morph' && top()?.kind === 'menu' ? top() : null, below = live().at(menu ? -2 : -1);
    if (!below || layers.indexOf(layer) < layers.indexOf(below)) return false;
    if (menu) take(menu);
    layer.leaving = false; layer.opener = document.activeElement;
    if (instant) layer.at.jump(1); else layer.at.to = 1;
    settle();
    focusOn(layer, typing);
    return true;
  }
  function drop(layer) {
    layers.splice(layers.indexOf(layer), 1);
    for (const other of layers) other.instead = other.instead.filter((old) => old !== layer);
    layer.wrap.remove();
    layer.place.remove?.();
  }

  /** Opens a place. under: 'stay', 'replace' (the top one goes) or 'all' (a new first place). Going to one that is already open goes back to it. */
  function go(name, options = {}, { under, instant, kind } = {}) {
    const open = under !== 'all' && live().findIndex((layer) => layer.name === name);
    if (open !== false && open >= 0) { backTo(open); return Promise.resolve(live()[open].place); }
    const entry = table[name], turn = ++opening;
    if (!entry) throw new Error(`There is no place called ${name}`);
    const going = under !== 'all' && !Object.keys(options).length && layers.findLast((layer) => layer.made && layer.leaving && layer.name === name);
    if (going && turnBack(going, instant)) return Promise.resolve(going.place);
    const put = (place) => { if (turn === opening) lay(name, place, { made: true, kind: kind ?? entry.kind, instant, under: under ?? (top()?.kind === 'menu' ? 'replace' : 'stay') }); return place; };
    const place = entry.make(app, options);
    return place.then ? place.then(put) : Promise.resolve(put(place));
  }
  /** Closes the top one. False when there is nothing below it. */
  function back(certain = false) {
    const layer = top();
    opening += 1; // A page that is still being fetched does not open any more.
    if (!certain && layer?.place.back?.() === true) return true;
    if (live().length < 2) return false;
    take(layer);
    return true;
  }
  function backTo(index) {
    opening += 1;
    const above = live().slice(index + 1).reverse(), first = above[0];
    for (const layer of above) if (layer !== first && first.how.solid) away(layer, true);
    if (first) take(first);
  }

  // ---- Movement ----
  let painted = false;
  const offMove = onMove((dt) => {
    if (!moving) return;
    moving = painted = false; // Also while a finger holds a layer, or nothing would be drawn before it lets go.
    for (const layer of layers) if (!layer.held) { layer.at.move(dt); if (!layer.at.still) moving = true; else if (layer.at.value !== layer.at.to) { layer.at.jump(layer.at.to); moving = true; } }
  });
  function paint(all) {
    if (!moving && painted && !all) return;
    painted = !moving;
    let hidden = false;
    const above = []; // What lies over it, the nearest first.
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i], { how, wrap, place } = layer, at = layer.at.value, v = clamp(at);
      wrap.style.visibility = hidden ? 'hidden' : '';
      if (!hidden) {
        // Two may lie over it at once, one that leaves and one that comes. The chat matters most, then the nearest.
        const near = above.find((other) => other.kind === 'morph') ?? above[0], share = (other) => clamp(other.at.value);
        const cover = Math.max(0, ...above.filter((other) => other.kind === near.kind).map(share));
        const shift = (how.show ?? 0) * (1 - v) + above.reduce((sum, other) => sum + (other.how.under ?? 0) * share(other), 0);
        wrap.style.transform = shift ? x(shift) : '';
        // One that is replaced by a place without a ground of its own is gone before that one is there.
        const next = layer.over ? above.find((other) => other.instead.includes(layer)) : null, left = next?.how.fade ? 1 - smooth(span(share(next), 0, GONE)) : 1;
        // What it goes back to is leaving as well. Then it goes with that, and the name at the top is shown once.
        const below = layers[i - 1], twin = Boolean(layer.leaving && below?.leaving && below.kind === 'morph'), shown = (how.fade ? smooth(v) * left : left) * (twin ? smooth(span(clamp(below.at.value), 0.42, 0.98)) : 1);
        wrap.classList.toggle('twin', twin);
        wrap.style.opacity = shown < 1 ? shown.toFixed(3) : '';
        shade(layer, Math.max(0, ...above.map((other) => (other.how.dim ?? 0) * share(other))));
        if (how.shadow) lift(layer, smooth(span(v, 0, 0.12)));
        place.move?.(at);
        if (layer.kind === 'morph') arrive(place, at);
        if (near) place.cover?.(cover, near.kind); else if (layer.covered) place.cover?.(0);
        layer.covered = Boolean(near);
      }
      if (how.solid && at > 0.999 && !layer.leaving) hidden = true;
      above.unshift(layer);
    }
    for (const layer of [...layers]) {
      const { at } = layer, over = layers.slice(layers.indexOf(layer) + 1);
      if (layer.leaving && at.to === 0 && (at.still || (Math.abs(at.value) < CRUMB && Math.abs(at.speed) < SLOW))) drop(layer);
      else if (layer.over && over.some((other) => other.how.solid && !other.over && other.at.value > 0.999)) drop(layer);
    }
  }
  /** The shadow at the edge of a page comes and goes with it, or it would lie on the page below before anything moves. */
  function lift(layer, amount) {
    const next = amount.toFixed(3);
    if (layer.lift !== next) layer.wrap.style.setProperty('--lift', layer.lift = next);
  }
  function shade({ wrap }, amount) {
    let dark = wrap.querySelector(':scope > .dark');
    if (!amount) { dark?.remove(); return; }
    if (!dark) wrap.append(dark = el('i.dark', { 'aria-hidden': 'true' }));
    dark.style.opacity = amount.toFixed(3);
  }
  // From home to the chat only the middle changes: the bar and the field are the same ones for the eye.
  function arrive({ el: screen }, at) {
    screen.querySelector('.bar')?.seat?.(wideScreen.matches ? 0 : calm ? 1 : at);
    const list = screen.querySelector('.scroll'), v = smooth(span(at, 0.42, 0.98));
    if (!list) return;
    list.style.opacity = v < 1 ? v.toFixed(3) : '';
    list.style.transform = v < 1 && !calm ? `translateY(${((1 - v) * 26).toFixed(1)}px)` : '';
  }
  const offDraw = onDraw(() => paint());

  // Pull a page away with a finger that starts at the left edge.
  function edge(layer) {
    const strip = el('i.edge', { 'aria-hidden': 'true' });
    drag(strip, {
      start: () => { layer.held = true; },
      move: (dx) => { layer.at.value = layer.at.to = clamp(1 - dx / column.clientWidth); moving = true; },
      end: (dx, dy, vx) => {
        layer.held = false; layer.at.speed = -vx / column.clientWidth;
        if (dx + vx * 0.18 > column.clientWidth * 0.4) back(); else { layer.at.to = 1; moving = true; }
      },
    });
    return strip;
  }

  addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); back(); } });
  root.classList.toggle('wide-screen', wideScreen.matches);

  return {
    go, back, sync, aim, lay, take,
    get top() { return top()?.name ?? null; },
    get list() { return live().map((layer) => layer.name); },
    has: (name) => live().some((layer) => layer.name === name),
    get bare() { return isBare(); },
    get wide() { return wideScreen.matches; },
    touch(layer) { moving = true; return layer; },
    /** Something that is no place, such as the voice panel, takes the orb: an element, or null to hide it. Returns a function that gives it back. */
    claim(node) { const mine = { node }; claims.push(mine); aim(); return () => { const at = claims.indexOf(mine); if (at >= 0) claims.splice(at, 1); aim(); }; },
    fit,
    end() { offMove(); offDraw(); for (const layer of [...layers]) drop(layer); },
  };
}

/** Follows one finger, or the mouse. vx and vy are the speed at the end, in pixels a second. ready(dx, dy) may wait for a direction. */
export function drag(node, { start, move, end, ready = () => true }) {
  node.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    const { pointerId, clientX, clientY } = event, trail = [[event.timeStamp, clientX, clientY]];
    let on = false;
    const follow = (e) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - clientX, dy = e.clientY - clientY;
      if (!on) {
        const go = Math.hypot(dx, dy) < 6 ? null : ready(dx, dy, event);
        if (go === null) return;
        if (!go) return stop();
        on = true;
        try { node.setPointerCapture(pointerId); } catch { /* The finger is already gone. */ }
        start?.(event);
      }
      trail.push([e.timeStamp, e.clientX, e.clientY]);
      if (trail.length > 6) trail.shift();
      move(dx, dy);
    };
    const stop = (e) => {
      node.removeEventListener('pointermove', follow);
      for (const kind of ['pointerup', 'pointercancel']) node.removeEventListener(kind, stop);
      if (!on) return;
      const [t, px, py] = trail[0], [t2, qx, qy] = trail.at(-1), time = Math.max(16, t2 - t) / 1000, late = e && e.timeStamp - t2 > 90;
      end(qx - clientX, qy - clientY, late ? 0 : (qx - px) / time, late ? 0 : (qy - py) / time);
    };
    node.addEventListener('pointermove', follow);
    for (const kind of ['pointerup', 'pointercancel']) node.addEventListener(kind, stop);
  });
}
