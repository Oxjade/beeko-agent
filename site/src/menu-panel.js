// The panel behind a word on a laptop. It is one drop: the pill around the word grows down, then flows out to the side,
// and goes back into the word the same way.
import { after, calm, clamp, mix, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';

const TOP = 46, ROUND = 26;

// The two short lines beside the word: 0 points down, 1 points up, and on the way they lie flat.
export const fold = (word, v) => { const deep = 2.5 - 5 * v; word.querySelector('path').setAttribute('d', `M1 ${(4 - deep).toFixed(2)}L6 ${(4 + deep).toFixed(2)}L11 ${(4 - deep).toFixed(2)}`); };

// The outline of the drop. w and h are the word's pill, `right` and `low` say how far the drop has come.
function outline(w, h, right, low) {
  const turn = Math.min(16, h / 2), side = Math.max(0, right - w), under = low - TOP;
  const n = (v) => v.toFixed(1), arc = (r, x, y, way = 1) => `A${n(r)} ${n(r)} 0 0 ${way} ${n(x)} ${n(y)}`;
  if (side < 0.2) { const r = Math.min(ROUND, low / 2, Math.max(turn, under)); return `M0 ${turn}${arc(turn, turn, 0)}H${n(w - turn)}${arc(turn, w, turn)}V${n(low - r)}${arc(r, w - r, low)}H${n(r)}${arc(r, 0, low - r)}Z`; }
  const bend = Math.min(14, side / 2, under / 3), shoulder = Math.min(ROUND, side - bend, under / 2), foot = Math.min(ROUND, under - shoulder);
  return `M0 ${turn}${arc(turn, turn, 0)}H${n(w - turn)}${arc(turn, w, turn)}V${n(TOP - bend)}${arc(bend, w + bend, TOP, 0)}H${n(right - shoulder)}${arc(shoulder, right, TOP + shoulder)}V${n(low - foot)}${arc(foot, right - foot, low)}H${n(foot)}${arc(foot, 0, low - foot)}Z`;
}

export function mountPanel(item, entries) {
  const word = item.querySelector('.nav-word'), box = item.querySelector('.nav-panel');
  const skin = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(skin.namespaceURI, 'path');
  skin.setAttribute('class', 'nav-drop'); skin.setAttribute('aria-hidden', 'true');
  skin.append(path);
  const glide = document.createElement('i'), dim = document.createElement('div');
  glide.className = 'nav-glide'; dim.className = 'nav-dim';
  const low = new Spring(), flow = new Spring(), ink = new Spring(0, { time: 0.13 }), glow = new Spring(0, { time: 0.25 }), top = new Spring(), bottom = new Spring(), chevron = new Spring(0, { time: 0.34, bounce: 0.2 }), shade = new Spring(0, { time: 0.6 });
  let on = false, used = false, awake = false, w = 0, h = 0, wide = 0, tall = 0, lit = null, stop = null, pressed = false;
  let last = null, due = 0;

  function set(open) {
    if (!used || on === open) return;
    on = open;
    if (!on) pressed = false;
    word.setAttribute('aria-expanded', on);
    box.inert = !on;
    item.classList.toggle('open', on);
    low.tune(on ? 0.46 : 0.34, on ? 0.2 : 0); flow.tune(on ? 0.5 : 0.28, on ? 0.14 : 0); shade.tune(on ? 0.6 : 0.45);
    wake();
  }
  function wake() {
    if (awake) return;
    awake = true;
    box.style.visibility = 'visible';
    if (!skin.isConnected) { item.prepend(dim, skin); box.prepend(glide); }
  }
  function sleep() {
    awake = false;
    box.style.visibility = '';
    skin.remove(); glide.remove(); dim.remove();
    for (const spring of [flow, ink, glow, chevron, shade]) spring.jump(0);
    low.jump(h); entries.rest(); fold(word, 0);
  }
  function fit() {
    if (!used) return;
    w = word.offsetWidth; h = word.offsetHeight;
    wide = Math.max(box.offsetWidth, w + 40); tall = box.offsetHeight;
    if (!awake) low.jump(h);
  }

  // Pointing at the word opens it after a moment, so crossing the bar does nothing. Leaving closes it with some
  // patience, and as long as the pointer comes closer to the panel the patience starts again.
  const cancel = () => { stop?.(); stop = null; };
  item.addEventListener('pointerenter', (e) => { if (e.pointerType === 'touch' || !used) return; cancel(); removeEventListener('pointermove', nearer); if (!on) stop = after(70, () => set(true)); });
  item.addEventListener('pointerleave', (e) => {
    cancel();
    if (e.pointerType === 'touch' || !on) return;
    last = far(e);
    leaveSoon();
    addEventListener('pointermove', nearer, { passive: true });
  });
  const far = ({ clientX, clientY }) => { const b = item.getBoundingClientRect(); return Math.hypot(Math.max(0, b.left - clientX, clientX - b.left - wide), Math.max(0, clientY - b.top - tall, b.top + TOP - clientY)); };
  function leaveSoon() { cancel(); stop = after(pressed ? 700 : 320, () => { removeEventListener('pointermove', nearer); set(false); }); }
  function nearer(e) { if (!on) return removeEventListener('pointermove', nearer); const next = far(e); if (next < last - 0.5) { last = next; leaveSoon(); } }
  document.addEventListener('pointerdown', (e) => { if (on && !item.contains(e.target)) set(false); });
  item.addEventListener('focusout', (e) => { if (e.relatedTarget && !item.contains(e.relatedTarget)) set(false); });

  onMove((dt) => {
    if (!awake) return;
    low.to = on && ink.value > 0.7 ? tall : h; flow.to = on ? 1 : 0; ink.to = on || (!calm && low.value > h + 6) ? 1 : 0; chevron.to = shade.to = on ? 1 : 0;
    glow.to = on && lit ? 1 : 0;
    for (const spring of [low, flow, ink, glow, top, bottom, chevron, shade]) spring.move(dt);
    if (calm) { low.jump(tall); flow.jump(1); }
    entries.show(on ? span(low.value, TOP, tall) : 0);
    entries.move(dt);
    if (!on && ink.value < 0.004 && shade.value < 0.004) sleep();
  });
  onDraw(() => {
    if (!awake) { if (due) { due = 0; path.removeAttribute('d'); } return; }
    due = 1;
    const right = mix(w, wide, flow.value * smooth(span(low.value - TOP, 26, 130))), d = outline(w, h, right, Math.max(low.value, h));
    path.setAttribute('d', d);
    box.style.clipPath = `path("${d}")`;
    skin.style.opacity = clamp(ink.value).toFixed(3);
    box.style.opacity = calm ? clamp(ink.value).toFixed(3) : '';
    dim.style.opacity = clamp(shade.value).toFixed(3);
    fold(word, chevron.value);
    glide.style.opacity = clamp(glow.value).toFixed(3);
    glide.style.transform = `translateY(${top.value.toFixed(2)}px)`;
    glide.style.height = `${Math.max(0, bottom.value - top.value).toFixed(2)}px`;
    entries.draw();
  });

  return {
    get open() { return on; },
    use(yes) { used = yes; },
    fit,
    close() { cancel(); set(false); },
    // The first press on a word that opened by pointing keeps it open.
    press() { cancel(); if (on && (pressed || !item.matches(':hover'))) set(false); else { set(true); pressed = true; } },
    escape() { if (!on) return; cancel(); if (box.contains(document.activeElement)) word.focus(); set(false); },
    rest() { cancel(); set(false); sleep(); box.inert = false; box.removeAttribute('style'); },
    // A soft light glides to the entry that is pointed at. Its front edge goes first and the other one follows.
    point(node) {
      const next = node && box.contains(node) ? node.parentElement : null;
      if (next === lit) return;
      lit = next;
      if (!lit) return;
      const from = lit.offsetTop, to = from + lit.offsetHeight;
      if (glow.value < 0.05) { top.jump(from); bottom.jump(to); return; }
      const down = from > top.to;
      top.tune(down ? 0.42 : 0.28, 0.12); bottom.tune(down ? 0.28 : 0.42, 0.12);
      top.to = from; bottom.to = to;
    },
  };
}
