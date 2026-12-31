// A box that glides to the height of what is in it, so that nothing on the page jumps when something comes or goes.
import { calm, onDraw, onMove, Spring } from '../../look/motion.js';

const CUT = 'inset(-99px -99px 0px)'; // Only below. What shines over the other sides stays.

export function follow(box, { time = 0.45 } = {}) {
  const high = new Spring(0, { time });
  let offs = null, over = null;
  const free = () => { offs?.forEach((off) => off()); offs = null; box.style.height = box.style.clipPath = ''; };
  function draw() {
    if (Math.abs(high.to - high.value) < 0.4 && Math.abs(high.speed) < 4) { free(); const then = over; over = null; then?.(); return; }
    box.style.height = `${Math.max(0, high.value).toFixed(2)}px`;
  }
  const height = () => box.getBoundingClientRect().height;
  /** From a height to the one that is needed now, or to another one. then() is called when it is there. speed: when it is moving already. */
  function glide(from, to, then, speed = 0) {
    if (offs) from = high.value;
    box.style.height = '';
    to ??= height();
    over = then ?? null;
    if (calm || Math.abs(to - from) < 0.5) { free(); over = null; then?.(); return; }
    if (!offs) { high.jump(from); high.speed = speed; }
    high.to = to;
    box.style.clipPath = CUT;
    offs ??= [onMove((dt) => high.move(dt)), onDraw(draw)];
    box.style.height = `${high.value.toFixed(2)}px`;
  }
  return { glide, height, change(fn) { const from = height(); fn(); glide(from); }, end: free };
}
