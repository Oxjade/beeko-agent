// Rows as things you can handle: they open in place, slide away under a finger, come in and leave.
import { after, calm, clamp, smooth, span, Spring } from '../../../look/motion.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { drag } from '../places.js';
import { awake, room } from './room.js';

/** Only one row of a page is open at a time. Give the same one to every row of the page. */
export function oneOpen() {
  let now = null;
  return {
    get now() { return now; },
    take(row) { if (now && now !== row) now.shut(); now = row; },
    leave(row) { if (now === row) now = null; },
  };
}

/**
 * One row. line is what row() of parts.js made.
 * inside()   makes what stands in the opened row: { el, focus?, shut? }. shut() is called when it starts to close
 * swap       the opened part takes the place of the line, for a text that turns into a field
 * swipe      { icon, text, run, buzz }: pulling the row to the left does run(). When that gives false the row comes back
 */
export function living(line, { inside, among, swap = false, swipe } = {}) {
  const lane = el('div.lane', {}, line), drawer = el('div.drawer');
  const slot = el(`div.slot${swap ? '.swap' : inside ? '.opens' : ''}`, {}, lane, inside && drawer);
  const hit = line.querySelector('.hit'), seen = new Spring(0, { time: 0.5, bounce: 0.08 });
  let opened = false, here = true, content = null;

  const box = room(slot, {
    parts: [line, drawer],
    want: () => (!here ? 0 : swap && opened ? drawer.offsetHeight : line.offsetHeight + (opened ? drawer.offsetHeight : 0)),
    move: (dt) => { if (dt > 1) seen.jump(seen.to); else seen.move(dt); },
    still: () => seen.still,
    draw,
  });
  function draw() {
    const v = clamp(seen.value);
    slot.style.setProperty('--seen', seen.value.toFixed(4));
    if (swap) lane.style.opacity = v ? (1 - smooth(span(v, 0, 0.5))).toFixed(3) : '';
    [...(content?.el.children ?? [])].forEach((part, i) => {
      const k = smooth(span(v, 0.12 + 0.09 * i, 0.62 + 0.09 * i));
      part.style.opacity = k < 1 ? k.toFixed(3) : '';
      part.style.transform = k < 1 && !calm ? `translateY(${((1 - k) * 16).toFixed(1)}px)` : '';
    });
    if (opened && v < 0.995) keepInView();
    if (!opened && seen.still && content) { content.el.remove(); content = null; slot.classList.remove('opened'); }
  }
  /** The page follows, so the opened row does not end below the screen, and its top does not leave it. */
  function keepInView() {
    const scroll = slot.closest('.scroll');
    if (!scroll) return;
    const all = scroll.getBoundingClientRect(), mine = slot.getBoundingClientRect();
    const low = mine.bottom + 24 - all.bottom, high = mine.top - all.top - 76;
    const by = high < 0 ? high : Math.min(high, Math.max(0, low));
    if (Math.abs(by) > 0.5) scroll.scrollTop += by;
  }

  const row = {
    el: slot, hit, line,
    get opened() { return opened; }, get content() { return content; },
    open() {
      if (opened || !inside || !here) return;
      opened = true;
      among?.take(row);
      content?.el.remove();
      content = inside(row);
      drawer.append(content.el);
      drawer.inert = false; // Opened again before it had closed.
      slot.classList.add('opened');
      hit.setAttribute('aria-expanded', 'true');
      if (swap) lane.inert = true;
      seen.to = 1; draw(); box.check();
      content.focus?.focus({ preventScroll: true });
    },
    shut() {
      if (!opened) return;
      opened = false;
      among?.leave(row);
      hit.setAttribute('aria-expanded', 'false');
      const had = drawer.contains(document.activeElement);
      content.shut?.();
      drawer.inert = true; lane.inert = false;
      box.rest().then(() => { if (!opened) drawer.inert = false; });
      if (had) hit.focus({ preventScroll: true });
      seen.to = 0; box.check();
    },
    toggle() { if (opened) row.shut(); else row.open(); },
    /** Grows out of nothing. It has to be in the page already. */
    come() { box.closed(); box.check(); },
    /** Closes up and is taken away. */
    async go() {
      if (!here) return;
      row.shut();
      here = false;
      slot.classList.add('going'); slot.inert = true;
      box.check();
      await box.rest();
      slot.remove(); row.end();
    },
    /** Hides it or shows it, for a search. */
    show(on) { if (here === on || slot.classList.contains('going')) return; if (!on) row.shut(); here = on; slot.inert = !on; box.check(); },
    /** A soft light runs over it: this is what just changed. */
    light() { slot.classList.remove('lit'); void slot.offsetWidth; slot.classList.add('lit'); },
    end() { box.end(); pull?.end(); },
  };
  if (inside) { hit.addEventListener('click', row.toggle); hit.setAttribute('aria-expanded', 'false'); }
  const pull = swipe && swiping(slot, lane, line, swipe);
  return row;
}

// Pulled to the left it shows what will happen. Beyond the mark the sign grows, and letting go does it.
function swiping(slot, lane, line, { icon: name, text, run, buzz }) {
  const x = new Spring(0, { time: 0.44, bounce: 0.2 }), ready = new Spring(0, { time: 0.26, bounce: 0.4 });
  const sign = el('i', {}, icon(name, 22)), below = el('div.below', { 'aria-hidden': 'true', hidden: true }, sign, el('span', {}, text));
  lane.prepend(below);
  let held = false, wide = 1, mark = 120, busy = false;
  const life = awake({
    move(dt) { if (!held) x.move(dt); ready.move(dt); },
    still: () => !held && x.still && ready.still,
    onrest() { if (x.value === 0 || Math.abs(x.value) < 0.01) { below.hidden = true; line.style.transform = ''; slot.classList.remove('pulled'); } },
    draw() {
      const shown = clamp(-x.value / mark);
      line.style.transform = `translateX(${x.value.toFixed(1)}px)`;
      below.style.opacity = smooth(shown).toFixed(3);
      below.style.setProperty('--ready', clamp(ready.value, 0, 1.4).toFixed(3));
      sign.style.transform = `scale(${(0.7 + 0.3 * shown + 0.16 * ready.value).toFixed(3)})`;
    },
  });
  const past = (on) => { if (on !== (ready.to === 1)) { ready.to = on ? 1 : 0; if (on) buzz?.('light'); } };
  drag(line, {
    ready: (dx, dy, event) => !busy && dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.3 && !event.target.closest('.end'),
    start() { held = true; below.hidden = false; slot.classList.add('pulled'); life.wake(); wide = line.offsetWidth; mark = Math.min(132, wide * 0.36); addEventListener('click', swallow, { capture: true, once: true }); },
    move(dx) { x.value = x.to = dx > 0 ? Math.log1p(dx) * 3 : dx; x.speed = 0; past(-dx > mark); },
    async end(dx, dy, vx) {
      held = false; x.speed = vx;
      after(40, () => removeEventListener('click', swallow, true)); // The finger may have caused no click at all.
      const yes = -(dx + vx * 0.1) > mark && vx < 400;
      past(yes);
      if (!yes) { x.to = 0; return; }
      busy = true; x.to = -wide - 20;
      if ((await run()) === false) { busy = false; x.to = 0; past(false); life.wake(); }
    },
  });
  const swallow = (event) => { if (line.contains(event.target) || event.target === line) { event.preventDefault(); event.stopPropagation(); } };
  return { end: life.sleep };
}

/**
 * A list that follows an array: new rows grow in, missing ones close up, the others stay where they are.
 * box          the .rows element. Rows that are already in it stay at the end
 * make(item)   a living row, with update(item) when it can change
 * same(before, now)   [old key, new key] when a row only got a new name
 */
export function list({ box, make, key = (item) => item.id, same }) {
  const rows = new Map(), last = box.firstElementChild;
  let items = null;
  return {
    get(name) { return rows.get(name); },
    get size() { return rows.size; },
    /** Returns the keys that came or changed. */
    show(next) {
      const first = items === null, fresh = [];
      const moved = !first && same?.(items, next);
      if (moved && rows.has(moved[0])) { rows.set(moved[1], rows.get(moved[0])); rows.delete(moved[0]); }
      const keys = new Set(next.map(key));
      for (const [name, row] of [...rows]) if (!keys.has(name)) { rows.delete(name); leave(box, row); }
      let spot = box.firstElementChild;
      const skip = () => { while (spot && spot !== last && spot.classList.contains('going')) spot = spot.nextElementSibling; };
      const old = new Map(first ? [] : items.map((item) => [key(item), item]));
      for (const item of next) {
        const name = key(item), known = rows.get(name), row = known ?? make(item);
        rows.set(name, row); row.el.dataset.id = name; // later.js looks for it.
        skip();
        if (row.el === spot) spot = spot.nextElementSibling;
        else box.insertBefore(row.el, spot);
        if (known) { row.update?.(item); if (JSON.stringify(old.get(name)) !== JSON.stringify(item)) fresh.push(name); }
        else if (!first) { row.come(); fresh.push(name); }
      }
      items = next;
      return fresh;
    },
    each(fn) { for (const [name, row] of rows) fn(row, name); },
    end() { for (const row of rows.values()) row.end(); },
  };
}
/** The focus must not fall out of the page when its row goes. */
function leave(box, row) {
  if (row.el.contains(document.activeElement)) {
    const all = [...box.querySelectorAll('.slot:not(.going)')], at = all.indexOf(row.el);
    // Of a line that is no button itself, the one at its end.
    const next = (all[at + 1] ?? all[at - 1])?.querySelector('button.hit, .end :is(button, input)') ?? box.closest('.screen')?.querySelector('h1');
    row.go();
    next?.focus({ preventScroll: true });
  } else row.go();
}
