// The list of parts. On a laptop it stands beside the text. On a phone it is one pill at the bottom, "On this page:
// Install", which grows upwards into the whole list and back into the pill.
import { calm, clamp, mix, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';

export function mountToc(root) {
  const button = root.querySelector('.toc-button'), list = root.querySelector('.toc-list'), word = button.querySelector('b'), chevron = button.querySelector('svg');
  const links = [...list.querySelectorAll('a')], rows = links.map((link) => link.parentElement);
  const open = new Spring(0, { time: 0.5 }), wide = new Spring(0, { time: 0.4 });
  let on = false, slim = false, current = -1, full = { w: 0, h: 0 }, pill = { w: 0, h: 0 }, drawn = '';

  // The button's own width, measured without the list around it.
  function measure() { pill = { w: button.offsetWidth, h: button.offsetHeight }; wide.to = pill.w; }
  function fit() {
    slim = getComputedStyle(button).display !== 'none';
    root.style.clipPath = ''; drawn = '';
    for (const row of rows) row.style.opacity = row.style.transform = '';
    if (!slim) { on = false; open.jump(0); list.inert = false; list.style.visibility = ''; button.setAttribute('aria-expanded', false); return; }
    list.inert = !on;
    full = { w: root.offsetWidth, h: root.offsetHeight };
    measure(); wide.jump(pill.w);
  }
  function set(next) {
    if (!slim || on === next) return;
    on = next;
    button.setAttribute('aria-expanded', on);
    list.inert = !on;
    open.tune(on ? 0.5 : 0.36, on ? 0.14 : 0).to = on ? 1 : 0;
    if (on) { const link = links[current]; list.scrollTop = link.offsetTop - list.clientHeight / 2; }
  }
  button.addEventListener('click', () => set(!on));
  list.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('pointerdown', (e) => { if (on && !root.contains(e.target)) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && on) { if (list.contains(document.activeElement)) button.focus(); set(false); } });
  root.addEventListener('focusout', (e) => { if (on && e.relatedTarget && !root.contains(e.relatedTarget)) set(false); });

  onMove((dt) => { if (!slim) return; open.move(dt); wide.move(dt); if (calm) { wide.jump(wide.to); open.jump(open.to); } });
  onDraw(() => {
    if (!slim) return;
    const v = Math.max(0, open.value), state = `${v.toFixed(4)} ${wide.value.toFixed(2)}`;
    if (state === drawn) return;
    drawn = state;
    // First it spreads to the sides, then it rises. The edge of the pill never leaves the bottom.
    const w = mix(wide.value, full.w, smooth(span(v, 0, 0.55))), h = mix(pill.h, full.h, span(v, 0.06, 1) + Math.max(0, v - 1)), side = (full.w - w) / 2;
    root.style.clipPath = `inset(${Math.max(0, full.h - h).toFixed(1)}px ${side.toFixed(1)}px 0 round ${mix(pill.h / 2, 26, clamp(v)).toFixed(1)}px)`;
    list.style.visibility = v > 0.01 ? 'visible' : 'hidden';
    root.classList.toggle('open', v > 0.01);
    // The rows appear from the bottom up, as the edge passes them.
    // Not before the pill is wide enough for them.
    const ready = smooth(span(w, full.w - 34, full.w - 4));
    rows.forEach((row) => { const at = full.h - row.offsetTop + list.scrollTop, up = smooth(span(h, at - row.offsetHeight * 0.4, Math.min(full.h, at + 34))) * ready; row.style.opacity = up.toFixed(3); row.style.transform = calm ? '' : `translateY(${((1 - up) * 14).toFixed(1)}px)`; });
    chevron.style.transform = `scaleY(${(1 - 2 * clamp(v)).toFixed(3)})`;
  });

  function go(next) {
    if (next === current) return;
    const first = current < 0, down = next > current;
    current = next;
    links.forEach((link, i) => { if (i === next) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current'); });
    // The old word leaves and the new one follows it, upwards on the way down the page.
    const old = word.lastElementChild, fresh = document.createElement('span');
    fresh.textContent = links[next].textContent;
    for (const node of [...word.children]) if (node !== old) node.remove();
    if (first) { old.replaceWith(fresh); return; }
    old.className = down ? 'up out' : 'down out'; fresh.className = down ? 'up' : 'down';
    old.setAttribute('aria-hidden', 'true');
    word.append(fresh);
    if (slim) measure();
  }
  fit();
  addEventListener('resize', fit);
  document.fonts?.ready.then(fit);
  return { links, go };
}
