// Buttons that cannot be pressed by accident. A press counts only when it began and ended while the card was at rest:
// not when the finger was down before the card came, not twice, not from a key that is held, and not when something changed under the finger.
import { after, calm, clamp, easeOut, now, onMove, Spring } from '../../look/motion.js';
import { colors, glow } from '../../look/theme.js';

export const REST = 0.4; // Seconds without a change before a press counts.
const TAPS = 1.2; // At least so long after a touch that came too early. Whoever taps on and on, also calmly, never allows anything.

/** One for each card. clock gives seconds. */
export function createGuard({ clock = now, rest = REST } = {}) {
  const blocks = new Set();
  let from = Infinity, turn = 0, read = false, pressed = null, long = TAPS; // long: the longest rest that was asked for.
  const guard = {
    /** Goes up with every change, so a press can be compared with the card it was meant for. */
    get turn() { return turn; },
    /** May something be pressed now? yes: for a button that allows something, which also needs everything to be read. */
    can: (yes = false) => clock() >= from && !blocks.size && (!yes || read),
    /** Something changed. Presses that began before no longer count, and new ones only after a rest. */
    stir(seconds = rest) { turn += 1; long = Math.max(long, seconds); from = Math.max(from === Infinity ? 0 : from, clock() + seconds); },
    /** Nothing counts as long as one of these reasons stands. */
    block(why, on = true, seconds = rest) { if (on === blocks.has(why)) return; if (on) blocks.add(why); else blocks.delete(why); guard.stir(seconds); },
    has: (why) => blocks.has(why),
    /** The whole text was on the screen. */
    get read() { return read; },
    set read(value) { if (value === read) return; read = value; guard.stir(); },

    // ---- What fingers and keys do. The page tells it here, also about touches beside the buttons ----
    down(yes) { if (clock() < from && from !== Infinity) from = Math.max(from, clock() + long); pressed = { turn, good: guard.can(yes) }; },
    /** The click that follows. Without a finger or key before it, it comes from a screen reader or voice control of the phone. */
    click(yes) { const began = pressed ?? { turn, good: true }; pressed = null; return began.good && began.turn === turn && guard.can(yes); },
    get byHand() { return Boolean(pressed); },
    /** The press ended without a click, so it must not be taken for the next one. */
    get last() { return pressed; },
    forget(press) { if (press === pressed) pressed = null; },
    /** Nothing stands in the way, whatever moved a moment ago. For words that somebody typed here. */
    get free() { return !blocks.size; },
  };
  return guard;
}

/** Tells the guard about every finger and key in the whole window, before anything else hears of them. Returns a function that ends it. */
export function watchHands(guard, area, { onsecond = () => {} } = {}) {
  const yes = (event) => Boolean(event.target.closest?.('[data-yes]'));
  const down = (event) => { if (!event.isPrimary) return onsecond(); if (!event.button) guard.down(yes(event)); };
  const key = (event) => {
    if ((event.key !== 'Enter' && event.key !== ' ') || event.target.matches?.('textarea, input')) return;
    if (event.repeat) { if (area.contains(event.target)) event.preventDefault(); return; }
    guard.down(yes(event));
  };
  const up = () => { const { last } = guard; if (last) after(400, () => guard.forget(last)); }; // The click, if there is one, comes at once.
  const ears = { pointerdown: down, keydown: key, pointerup: up, pointercancel: up, keyup: up };
  for (const kind in ears) addEventListener(kind, ears[kind], true);
  return () => { for (const kind in ears) removeEventListener(kind, ears[kind], true); };
}

/** act() is called for a click that counts. yes: the button allows something. */
export function press(node, guard, act, yes = false) {
  if (yes) node.dataset.yes = '';
  node.addEventListener('click', (event) => { if (guard.click(yes)) act(event); else event.preventDefault(); });
  return node;
}

/** Holding for one second. Pure numbers, so that it can be tested: begin(), let(), move(dt) and at from 0 to 1. */
export function createHold(guard, { seconds = 1, ondone, onlet = () => {} }) {
  let at = 0, held = null, full = false, back = 0;
  return {
    get at() { return at; }, get held() { return held !== null; }, get full() { return full; },
    begin() { if (full || held !== null || !guard.can(true)) return false; held = guard.turn; return true; },
    let(changed = false) { if (held === null) return; held = null; back = 0; onlet(at, changed); },
    /** Ready to be held again, after something went wrong. */
    again() { full = false; held = null; back = 0; },
    move(dt) {
      if (held !== null) {
        if (guard.turn !== held || !guard.can(true)) return this.let(true); // The card changed under the finger.
        at = Math.min(1, at + dt / seconds);
        if (at === 1) { held = null; full = true; ondone(); }
      } else if (!full && at > 0) { back += dt; at = Math.max(0, at - dt * (0.6 + back * 9)); } // It lets go slowly and then falls back.
    },
  };
}

const svg = (name, props) => { const node = document.createElementNS('http://www.w3.org/2000/svg', name); for (const key in props) node.setAttribute(key, props[key]); return node; };
let rings = 0;
/** The light that runs round a held button. It starts above the finger. */
function ring(button) {
  const id = `ring${++rings}`, shade = svg('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 1 });
  glow.forEach((color, i) => shade.append(svg('stop', { offset: i / (glow.length - 1), 'stop-color': color })));
  const [rail, haze, run, halo, head] = ['rail', 'haze', 'run', 'halo', 'head'].map((name) => svg('path', { class: name, fill: 'none' }));
  for (const line of [haze, run]) line.setAttribute('stroke', `url(#${id})`);
  head.setAttribute('stroke', colors.text);
  const box = svg('svg', { class: 'card-ring', 'aria-hidden': 'true' });
  box.append(shade, rail, haze, run, halo, head);
  button.append(box);
  let long = 1;
  return {
    /** x: where the finger is, from the left of the button. */
    fit(x) {
      const w = button.offsetWidth, h = button.offsetHeight, r = Math.min(h / 2, 30) - 1.25, start = clamp(x, r + 2, Math.max(r + 2, w - r - 2)), [left, top, right, foot] = [1.25, 1.25, w - 1.25, h - 1.25];
      long = 2 * (right - left - 2 * r) + 2 * (foot - top - 2 * r) + 2 * Math.PI * r;
      const path = `M${start} ${top}H${right - r}A${r} ${r} 0 0 1 ${right} ${top + r}V${foot - r}A${r} ${r} 0 0 1 ${right - r} ${foot}H${left + r}A${r} ${r} 0 0 1 ${left} ${foot - r}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`;
      for (const line of [rail, haze, run, halo, head]) line.setAttribute('d', path);
      shade.setAttribute('x2', w);
    },
    draw(at, lit) {
      const length = at * long;
      for (const line of [haze, run]) { line.style.strokeDasharray = `${length.toFixed(2)} ${(long * 2).toFixed(1)}`; line.style.opacity = at > 0 ? 1 : 0; }
      for (const line of [halo, head]) { line.style.strokeDasharray = `0.01 ${(long * 2).toFixed(1)}`; line.style.strokeDashoffset = (-length).toFixed(2); line.style.opacity = lit.toFixed(3); }
    },
  };
}

/**
 * Makes a button that must be held. ondone(byHand) after a full second, onstep(at) while it moves, onquick() after a short tap.
 * onplain() for a press without a finger, from a screen reader: it cannot hold, so it is asked a second time instead.
 * Returns { again(), end(), let() }.
 */
export function holdable(button, guard, { ondone, onstep = () => {}, onquick = () => {}, onplain = () => {}, onstart = () => {} }) {
  const light = ring(button), lit = new Spring(0, { time: 0.22 });
  let finger = null, shown = -1;
  const hold = createHold(guard, { ondone: () => { finger = null; button.classList.remove('is-held'); button.classList.add('is-full'); ondone(); }, onlet(at, changed) { finger = null; button.classList.remove('is-held'); if (at < 0.3 && !changed) onquick(); } });
  const begin = (x) => { if (!hold.begin()) return false; light.fit(x); button.style.setProperty('--x', `${x.toFixed(0)}px`); button.classList.add('is-held'); onstart(); return true; };
  button.dataset.yes = '';
  button.addEventListener('pointerdown', (event) => {
    event.stopPropagation(); // The sheet must not take this for a pull.
    if (!event.isPrimary || event.button || finger !== null) return;
    if (begin(event.clientX - button.getBoundingClientRect().left)) { finger = event.pointerId; try { button.setPointerCapture(finger); } catch { /* Already gone. */ } }
  });
  button.addEventListener('pointermove', (event) => {
    if (event.pointerId !== finger) return;
    const box = button.getBoundingClientRect(), far = 28;
    if (event.clientX < box.left - far || event.clientX > box.right + far || event.clientY < box.top - far || event.clientY > box.bottom + far) hold.let();
  });
  for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(kind, (event) => { if (event.pointerId === finger) hold.let(); });
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  button.addEventListener('keydown', (event) => { if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) begin(button.offsetWidth / 2); });
  button.addEventListener('keyup', (event) => { if (event.key === 'Enter' || event.key === ' ') hold.let(); });
  button.addEventListener('blur', () => hold.let());
  button.addEventListener('click', () => { const byHand = guard.byHand; if (guard.click(true) && !byHand) onplain(); });
  const hidden = () => { if (document.hidden) hold.let(); };
  document.addEventListener('visibilitychange', hidden);
  const off = onMove((dt) => {
    hold.move(dt);
    lit.to = hold.held ? 1 : 0; lit.move(dt);
    if (hold.at === shown && lit.still) return;
    shown = hold.at;
    light.draw(shown, calm ? 0 : lit.value);
    button.style.setProperty('--at', easeOut(shown).toFixed(3));
    onstep(shown, hold.held);
  });
  const sizes = new ResizeObserver(() => { hold.let(true); light.fit(button.offsetWidth / 2); light.draw(hold.at, 0); });
  sizes.observe(button);
  return { again() { button.classList.remove('is-full'); hold.again(); }, let: () => hold.let(), end() { off(); sizes.disconnect(); document.removeEventListener('visibilitychange', hidden); } };
}
