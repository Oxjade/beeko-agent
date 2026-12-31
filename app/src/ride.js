// A page that goes to a place on it by itself, with the clock of everything else. A finger or a wheel always wins.
import { calm, clamp, onDraw, onMove, Spring } from '../../look/motion.js';

/** onhand() is called when somebody scrolls. Returns { by(points), end() }. */
export function ride(scroll, onhand) {
  const at = new Spring(0, { time: 0.6 });
  let offs = null;
  const stop = () => { offs?.forEach((off) => off()); offs = null; };
  const hand = () => { stop(); onhand?.(); };
  for (const kind of ['touchstart', 'wheel', 'pointerdown']) scroll.addEventListener(kind, hand, { passive: true });
  return {
    by(points) {
      const to = clamp(scroll.scrollTop + points, 0, scroll.scrollHeight - scroll.clientHeight);
      if (calm) { scroll.scrollTop = to; return; }
      if (!offs) at.jump(scroll.scrollTop);
      at.to = to;
      offs ??= [onMove((dt) => at.move(dt)), onDraw(() => { scroll.scrollTop = at.value; if (Math.abs(at.to - at.value) < 0.3 && Math.abs(at.speed) < 3) stop(); })];
    },
    end: stop,
  };
}
