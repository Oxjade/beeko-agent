// The menu on a phone: the round button opens a black screen that spreads from under the finger, and the words rise in it
// one after another. Everything follows one number, so it can be turned round at any moment.
import { after, calm, clamp, mix, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';
import { fold } from './menu-panel.js';

// How far the black screen spreads beyond the farthest corner, and how much of it is black inside its rim of light.
const SPREAD = 1.6, RIM = 0.78;

export function mountSheet({ root, menu, more, burger, entries }) {
  const page = document.documentElement, moreWord = more.querySelector('.nav-word'), box = more.querySelector('.nav-panel'), list = box.querySelector('ul');
  const curtain = document.createElement('div');
  curtain.className = 'nav-curtain';
  const cover = new Spring(), cross = new Spring(0, { time: 0.36, bounce: 0.28 }), room = new Spring(), chevron = new Spring(0, { time: 0.34, bounce: 0.2 });
  // The words, and the two lines at the bottom.
  const rows = [...menu.querySelectorAll('.nav-word'), ...menu.querySelectorAll('.nav-foot > *')].map((node, i) => ({ node, from: 0.34 + i * 0.07, rise: new Spring() }));
  const [top, bottom] = burger.children;
  let on = false, used = false, awake = false, unfolded = false, reach = 0, x = 0, y = 0;

  function set(open) {
    if (!used || on === open) return;
    on = open;
    burger.setAttribute('aria-expanded', on);
    burger.setAttribute('aria-label', on ? 'Close menu' : 'Open menu');
    root.classList.toggle('open', on);
    page.classList.toggle('menu-open', on);
    for (const node of document.body.children) if (node !== root) node.inert = on;
    cover.tune(calm ? 0.3 : on ? 0.6 : 0.5);
    cross.to = on ? 1 : 0;
    if (on && !awake) { menu.scrollTop = 0; fit(); }
    awake = true;
    menu.style.visibility = 'visible';
    if (!curtain.isConnected) menu.before(curtain);
  }
  function unfold(open) {
    if (unfolded === open) return;
    unfolded = open;
    moreWord.setAttribute('aria-expanded', unfolded);
    more.classList.toggle('open', unfolded);
    room.tune(unfolded ? 0.5 : 0.4, unfolded ? 0.1 : 0);
    if (unfolded) box.style.visibility = 'visible';
  }
  function sleep() {
    awake = false;
    menu.style.visibility = '';
    curtain.remove();
    unfold(false); fold(moreWord, 0); room.jump(0); chevron.jump(0); entries.rest();
    box.removeAttribute('style');
  }
  function fit() {
    if (!used) return;
    const { left, top, width, height } = burger.getBoundingClientRect();
    x = left + width / 2; y = top + height / 2;
    curtain.style.left = `${x}px`; curtain.style.top = `${y}px`;
    reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) / 100;
  }

  onMove((dt) => {
    if (!awake) return;
    cover.to = on ? 1 : 0; room.to = unfolded ? 1 : 0; chevron.to = unfolded ? 1 : 0;
    for (const spring of [cover, cross, room, chevron]) { spring.move(dt); if (calm && spring !== cover) spring.jump(spring.to); }
    for (const { rise, from } of rows) { rise.to = on && cover.value > from ? 1 : 0; rise.tune(rise.to ? 0.42 : 0.6); rise.move(dt); }
    entries.show(unfolded ? room.value : 0);
    entries.move(dt);
    if (!on && cover.value < 0.003) { cover.jump(0); cross.jump(0); sleep(); }
  });
  let painted = false;
  onDraw(() => {
    if (!used || (!awake && !painted)) return;
    painted = awake;
    // The menu is cut out along the black inside the rim, so nothing in it ever hangs over the page.
    const v = clamp(cover.value), size = calm ? reach * SPREAD : mix(0.1, reach * SPREAD, v), full = size * RIM > reach;
    // Without movement the black comes first and the words after it, and they leave the other way round.
    page.classList.toggle('menu-full', full && (calm ? v > 0.995 : on));
    menu.style.clipPath = full ? '' : `circle(${(size * RIM * 100).toFixed(1)}px at ${x}px ${y}px)`;
    if (calm) menu.style.opacity = smooth(span(v, 0, 0.6)).toFixed(3);
    curtain.style.transform = `scale(${size.toFixed(4)})`;
    curtain.style.opacity = calm ? '0' : span(size, 0.22, 0.8).toFixed(3);
    rows.forEach(({ node, rise }, i) => {
      const seen = clamp(rise.value);
      if (calm) node.style.opacity = smooth(span(v, 0.55, 1)).toFixed(3);
      else if (i < rows.length - 2) for (const part of node.children) part.style.transform = `translateY(${((1 - seen) * 114).toFixed(2)}%)`;
      else { node.style.opacity = seen.toFixed(3); node.style.translate = `0 ${((1 - seen) * 26).toFixed(1)}px`; }
    });
    const c = cross.value;
    top.style.transform = `translateY(${(-3.5 * (1 - c)).toFixed(2)}px) rotate(${(45 * c).toFixed(2)}deg)`;
    bottom.style.transform = `translateY(${(3.5 * (1 - c)).toFixed(2)}px) rotate(${(-45 * c).toFixed(2)}deg) scaleX(${(0.62 + 0.38 * clamp(c)).toFixed(3)})`;
    fold(moreWord, chevron.value);
    if (calm) box.style.opacity = smooth(span(v, 0.55, 1)).toFixed(3);
    box.style.height = `${(room.value * list.offsetHeight).toFixed(1)}px`;
    if (!unfolded && room.still) box.style.visibility = '';
    entries.draw();
  });

  const stops = () => [burger, ...menu.querySelectorAll('a, button'), root.querySelector('.nav-brand')].filter((node) => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
  function close() {
    if (!on) return;
    const back = root.contains(document.activeElement);
    set(false);
    if (back) burger.focus({ preventScroll: true });
  }
  return {
    get open() { return on; },
    use(yes) { used = yes; },
    fit,
    toggle() { if (on) close(); else set(true); },
    unfold() { unfold(!unfolded); },
    escape: close,
    // The page jumps to its new place behind the black screen, which then opens on it.
    leave(link) {
      if (!on) return;
      if (link.hash && link.pathname === location.pathname) { page.classList.add('menu-jump'); after(120, () => page.classList.remove('menu-jump')); }
      set(false);
    },
    // Tab goes round inside the open menu.
    tab(e) {
      if (!on) return;
      const all = stops(), at = all.indexOf(document.activeElement);
      e.preventDefault();
      all.at((e.shiftKey ? Math.max(at, 0) - 1 : at + 1) % all.length).focus();
    },
    current(word) { for (const { node } of rows) node.classList.toggle('lit', node === word); },
    rest() {
      if (on) set(false);
      for (const s of [cover, cross]) s.jump(0);
      for (const { node, rise } of rows) { rise.jump(0); node.style.opacity = node.style.translate = ''; for (const part of node.children) part.style.transform = ''; }
      page.classList.remove('menu-full'); menu.style.clipPath = menu.style.opacity = '';
      top.style.transform = bottom.style.transform = '';
      sleep();
    },
  };
}
