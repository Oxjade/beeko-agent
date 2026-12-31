// A box whose height follows what is in it, with a spring. Rows that open, close, come and go are made of it.
import { calm, onDraw, onMove, Spring } from '../../../look/motion.js';
import { el } from '../dom.js';

/** Runs move(dt) and draw() from wake() on until still() is true, so nothing is counted while everything rests. */
export function awake({ move, draw, still, onrest }) {
  let offs = null;
  const sleep = () => { offs?.forEach((off) => off()); offs = null; };
  return {
    get on() { return Boolean(offs); }, sleep,
    wake() { offs ??= [onMove(move), onDraw(() => { draw(); if (offs && still()) { sleep(); onrest?.(); } })]; },
  };
}

/**
 * box       the element that gets the height. At rest it has none of its own, so text can wrap as it likes
 * parts     the elements inside whose size matters
 * want()    the height it should have now, in pixels
 * move(dt), draw(), still()    other springs that belong to the same movement
 * Returns { check(), rest(), end() }. Call check() after a change. rest() is a promise of the end of the movement.
 */
export function room(box, { parts, want, move, draw, still = () => true, time = 0.46, bounce = 0.2 }) {
  const tall = new Spring(0, { time, bounce });
  let known = null, wide = 0, waiting = [];
  const life = awake({
    move(dt) { tall.move(dt); move?.(dt); },
    draw() { set(); draw?.(); },
    still: () => Math.abs(tall.to - tall.value) < 0.3 && Math.abs(tall.speed) < 4 && still(),
    onrest: settle,
  });
  const eyes = new ResizeObserver(() => check());
  for (const part of parts) eyes.observe(part);

  function set() { box.style.height = `${Math.max(0, tall.value).toFixed(2)}px`; }
  function settle() {
    life.sleep();
    tall.jump(known);
    box.classList.remove('moving');
    box.classList.toggle('shut', !known);
    box.style.height = known ? '' : '0px';
    const all = waiting; waiting = [];
    for (const done of all) done();
  }
  function check() {
    const now = want(), turned = box.clientWidth !== wide;
    if (!box.isConnected) { known = now; return; }
    // The first look, and a phone that was turned on its side: nothing to move.
    if (known === null || (turned && !life.on) || calm) { wide = box.clientWidth; known = now; move?.(10); draw?.(); settle(); return; }
    wide = box.clientWidth;
    if (now === known && still()) return;
    if (!life.on) tall.jump(known);
    known = tall.to = now;
    box.classList.add('moving'); box.classList.remove('shut');
    life.wake(); set();
  }
  return {
    check,
    /** Starts from nothing, for something that comes in. */
    closed() { known = 0; wide = box.clientWidth; tall.jump(0); box.style.height = '0px'; },
    rest: () => (life.on ? new Promise((done) => waiting.push(done)) : Promise.resolve()),
    end() { eyes.disconnect(); life.sleep(); },
  };
}

/** Something that is there only sometimes, such as a warning. It makes room for itself and closes up again. above and below: the space around it. */
export function reveal(node, { above = 0, below = 0 } = {}) {
  const inner = el('div', { style: `padding: ${above}px 0 ${below}px` }, node), whole = el('div.reveal', {}, inner);
  let on = false;
  const box = room(whole, { parts: [inner], want: () => (on ? inner.offsetHeight : 0) });
  return { el: whole, show(now) { on = Boolean(now); whole.inert = !on; box.check(); }, end: box.end };
}
