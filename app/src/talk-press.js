// Pressing the wave button: a ring of light closes in around it, the button gives, and both spring back.
import { calm, now, onDraw, onMove, Spring } from '../../look/motion.js';
import { el } from './dom.js';

const SHORT = 0.15; // Even a quick tap shows the ring closing.

export function pressRing({ root }) {
  const ring = el('i.voice-ring', { 'aria-hidden': 'true' });
  const size = new Spring(1.5), seen = new Spring(0), key = new Spring(1), slide = new Spring(1);
  let button = null, offs = [], down = 0, held = false, let_ = false;

  function press(node) {
    if (button && button !== node) rest();
    if (!button) { button = node; node.before(ring); offs = [onMove(move), onDraw(draw)]; }
    down = now(); held = true; let_ = false;
    if (seen.value < 0.05) { size.jump(1.72); slide.jump(1); }
    size.tune(0.34, 0.1).to = 1.14; slide.tune(0.36).to = 0; seen.tune(0.2).to = 1; key.tune(0.24).to = 0.9;
  }
  function open() { let_ = true; key.tune(0.42, 0.5).to = 1; size.tune(0.44).to = 1.62; seen.tune(0.42).to = 0; }
  function rest() { offs.forEach((off) => off()); offs = []; if (button) button.style.scale = ''; ring.remove(); button = null; }
  function move(dt, t) {
    for (const spring of [size, seen, key, slide]) spring.move(dt);
    if (!held && !let_ && t - down > SHORT) open();
    if (let_ && seen.value < 0.01 && key.still) rest();
  }
  function draw() {
    if (!button) return;
    const wide = button.offsetWidth;
    Object.assign(ring.style, { left: `${button.offsetLeft}px`, top: `${button.offsetTop}px`, width: `${wide}px`, height: `${button.offsetHeight}px`, opacity: Math.max(0, seen.value).toFixed(3) });
    if (calm) return;
    ring.style.transform = `translate(${(-0.5 * wide * slide.value).toFixed(2)}px,${(0.14 * wide * slide.value).toFixed(2)}px) scale(${size.value.toFixed(4)})`;
    button.style.scale = key.value.toFixed(4);
  }
  const wave = (event) => event.target.closest?.('.composer .speak[data-mode=wave]');
  root.addEventListener('pointerdown', (event) => { const node = !event.button && wave(event); if (node) press(node); }, true);
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, () => { held = false; }, true);
  root.addEventListener('click', (event) => { const node = event.detail === 0 && wave(event); if (node) { press(node); held = false; } }, true);
}
