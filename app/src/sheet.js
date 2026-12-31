// A sheet that comes up from the bottom, over the place that is open. Beeko waits above it and looks down at it.
import { after, calm, clamp, onMove, Spring } from '../../look/motion.js';
import { el } from './dom.js';
import { drag } from './places.js';

const AGAIN = 700, NEAR = 44; // Milliseconds and pixels. So soon and so near, a tap belongs to the one before it.

/** Whoever taps on and on still means what was there, not what the page below has at that spot once the sheet leaves. last: the last touch in it. */
function deafen(sheet, last) {
  const hear = (event) => {
    if (!event.detail && event.type === 'click') return; // From a key or a screen reader.
    if (Math.hypot(event.clientX - last.clientX, event.clientY - last.clientY) < NEAR && (sheet.isConnected || event.timeStamp - last.timeStamp < AGAIN)) { last = event; event.stopPropagation(); event.preventDefault(); }
    else for (const kind of ['pointerdown', 'click']) removeEventListener(kind, hear, true);
  };
  for (const kind of ['pointerdown', 'click']) addEventListener(kind, hear, true);
}

/**
 * openSheet(app, { title, label, children, orb, onclose }) returns { el, body, close(reason), arrived, closed }.
 * title     the h2. Without it, give a label for screen readers.
 * children  what stands under the title. Give the part that scrolls the class "scroll".
 * orb       false when Beeko should stay out of the way.
 * back(why) may return false to stay open. why is 'pull', 'shade' or 'back'.
 * onclose   gets the reason once: 'pull', 'shade', 'back', 'gone' when another page took its place, or what close() was given.
 * Nothing in a sheet can be pressed before it has fully arrived, so a tap meant for the page below never answers a question.
 */
export function openSheet(app, { title, label = title, children = [], orb = true, back, onclose, kind = '' } = {}) {
  const perch = el('div.perch', { 'aria-hidden': 'true', 'data-orb': '' });
  const body = el('div.body', {}, children);
  const sheet = el('section.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, el('i.grip', { 'aria-hidden': 'true' }), title && el('h2', {}, title), body);
  if (kind) sheet.classList.add(...kind.split(' '));
  const veil = el('div.veil', { 'aria-hidden': 'true' });
  const pulled = new Spring(0, { time: 0.4, bounce: 0.15 });
  let reason = null, ready = false, held = false, done, landed;
  const closed = new Promise((ok) => { done = ok; }), arrived = new Promise((ok) => { landed = ok; });
  sheet.inert = true;
  app.root?.querySelector('.toasts')?.classList.add('high'); // A note that is there already makes room, so that it never lies over a button of the sheet. See createToast.

  function leave(why) { if (back?.(why) === false) return false; close(why); return true; }
  let told = false, touched = null;
  function over(why) { if (told) return; told = true; reason = why; sheet.inert = true; sheet.classList.add('leaving'); if (touched) deafen(sheet, touched); onclose?.(why); done(why); }
  function close(why = 'done') { if (reason) return; reason = why; sheet.inert = true; sheet.classList.add('leaving'); app.places.take(layer); }
  const place = {
    el: el('div.over', {}, veil, perch, sheet), orb: orb ? perch : undefined, focus: title ? sheet.querySelector('h2') : sheet,
    back: () => { leave('back'); return true; },
    move(at) {
      const v = clamp(at);
      veil.style.opacity = v.toFixed(3);
      if (calm) sheet.style.opacity = v.toFixed(3); else sheet.style.transform = `translateY(${((1 - at) * 104).toFixed(2)}%) translateY(${pulled.value.toFixed(1)}px)`;
      if (!ready && !reason && at > 0.985) { ready = true; sheet.inert = false; place.focus.tabIndex = -1; place.focus.focus({ preventScroll: true }); landed(); }
    },
    closing() { over(reason ?? 'back'); },
    gone() { over('gone'); }, // Another page sweeps it away. Whoever waits for its answer is told at once.
    remove() { off(); over(reason ?? 'gone'); },
  };
  if (!orb) place.orb = null;
  veil.addEventListener('click', () => ready && leave('shade'));
  place.el.addEventListener('pointerdown', (event) => { touched = event; }, true);

  const off = onMove((dt) => { if (!held && !pulled.still) { pulled.move(dt); app.places.touch(layer); } });
  drag(sheet, {
    ready: (dx, dy, event) => (event.target.closest('.scroll, textarea, input') ? false : Math.abs(dy) > Math.abs(dx)),
    start: () => { held = true; },
    move: (dx, dy) => { pulled.value = pulled.to = dy > 0 ? dy : -Math.log1p(-dy) * 4; pulled.speed = 0; app.places.touch(layer); },
    end: (dx, dy, vx, vy) => {
      held = false; pulled.to = 0; pulled.speed = vy;
      const tall = sheet.offsetHeight || 1;
      if ((dy + vy * 0.2 > tall * 0.4 || vy > 900) && leave('pull')) { layer.at.speed = -Math.max(0, vy) / tall; pulled.to = pulled.value; }
      app.places.touch(layer);
    },
  });
  const layer = app.places.lay('sheet', place, { kind: 'sheet' });
  return { el: sheet, body, close, arrived, closed, get open() { return !reason; } };
}

/** A small note at the bottom, with Undo when there is a way back. Only one at a time. */
export function createToast(root) {
  const box = el('div.toasts', { role: 'status', 'aria-live': 'polite' });
  root.append(box);
  let note = null, stop = null;
  function clear(old = note) {
    if (!old) return;
    stop?.(); stop = null;
    if (old === note) note = null;
    old.classList.add('gone');
    old.inert = true;
    after(320, () => old.remove());
  }
  return function toast(text, { action = 'Undo', onaction, bad = false, high = false, seconds = onaction ? 7 : 4.5 } = {}) {
    clear();
    box.classList.toggle('high', high || Boolean(root.querySelector('.asking, .calling, .sheet:not(.leaving)'))); // Out of the way of a card and of the buttons of every other sheet. It stays up there when the sheet goes.
    const mine = note = el(`div.toast${bad ? '.bad' : ''}`, {}, el('span', {}, text), onaction && el('button', { type: 'button', onclick: () => { clear(mine); onaction(); } }, action));
    const wait = () => { stop = after(seconds * 1000, () => clear(mine)); };
    mine.addEventListener('focusin', () => stop?.());
    mine.addEventListener('focusout', wait);
    box.append(mine);
    wait();
    return () => clear(mine);
  };
}
