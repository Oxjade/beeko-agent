// The menu: large words, one of them lit. The light follows the finger, and Beeko looks where it goes.
import { later } from '../../shared/later.js';
import { calm, clamp, onDraw, onMove, Spring } from '../../look/motion.js';
import { entries as more } from './abilities.js';
import { called } from './called.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { button } from './parts.js';
import { reachLine } from './pages/words.js';
import { round } from './screens.js';

const base = [['chat', 'Chat'], ['schedules', 'Schedules'], ['memory', 'Memory'], ['skills', 'Skills'], ['house', 'Lights and home'], ['phones', 'Phones'], ['settings', 'Settings']];
const all = more.reduce((list, [name, text, before]) => list.toSpliced(list.findIndex(([other]) => other === before), 0, [name, text]), base), shown = ([name]) => name !== 'house' || later.smartHome; // An older server has no abilities, so their words stay away.

/** What is there until somebody asks for everything. */
const few = [['home', 'Now'], ['chat', 'Messages'], ['phones', 'Phones'], ['settings', 'Settings']];

export function menu(app) {
  const { hub, places, orb } = app, entries = !app.prefs.get('all') ? few : (hub.state.abilities.length ? all : base).filter(shown);
  const first = places.list.at(-1), here = entries.findIndex(([name]) => name === (first === 'home' && app.prefs.get('all') ? 'chat' : first)); // The start is the beginning of the chat.
  let bright = here, finger = null, chosen = null, at = 0, away = 0, top = false, held = null, pushed = false;

  // lit: 0 dim, 1 bright. late: follows the menu itself, and the lower words are slower.
  const words = entries.map(([name, text], i) => ({
    name, lit: new Spring(i === here ? 1 : 0, { time: 0.3 }), late: new Spring(0, { time: 0.44 + 0.04 * i, bounce: 0.1 }), shown: '',
    el: el('button', { type: 'button', 'aria-current': i === here ? 'page' : undefined, onclick: () => choose(i) }, el('span', {}, text)),
  }));
  function choose(i) { if (pushed) return; chosen = bright = i; app.device.buzz('light'); app.go(words[i].name); }

  // ---- The finger ----
  const nav = el('nav', { 'aria-label': 'Pages' }, words.map((word) => word.el));
  let rows = []; // The middle of each word and the distance between two, on the screen.
  const measure = () => { rows = words.map(({ el: node }) => { const box = node.getBoundingClientRect(); return box.top + box.height / 2; }); };
  const nearest = (y) => rows.reduce((best, row, i) => (Math.abs(row - y) < Math.abs(rows[best] - y) ? i : best), 0);
  nav.addEventListener('pointerdown', (event) => { if (event.button) return; measure(); held = { x: event.clientX, i: nearest(event.clientY) }; finger = event.clientY; });
  nav.addEventListener('pointermove', (event) => { if (!held && event.pointerType !== 'mouse') return; if (!rows.length) measure(); finger = event.clientY; });
  nav.addEventListener('pointerup', (event) => {
    if (!held) return;
    const start = held, i = nearest(event.clientY);
    held = null;
    if (start.x - event.clientX > 70) { finger = null; pushed = true; app.back(); return; } // Pushed back to where it came from.
    if (event.pointerType !== 'mouse') finger = null;
    // On the word where it began, the click does it. Beside the words it means nothing.
    if (i !== start.i && Math.abs(event.clientY - rows[i]) < rows[1] - rows[0]) choose(i); else bright = here;
  });
  nav.addEventListener('pointercancel', () => { held = null; finger = null; });
  nav.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse' && !held) { finger = null; rows = []; } });
  nav.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) bright = words.findIndex((word) => word.el === event.target); });
  nav.addEventListener('focusout', () => { if (chosen === null) bright = here; });

  // ---- Movement ----
  const seat = el('div.orb', { 'aria-hidden': 'true' });
  const wanted = (i) => { if (chosen !== null || finger === null) return i === bright ? 1 : 0; return Math.exp(-2.4 * ((finger - rows[i]) / Math.max(1, rows[1] - rows[0])) ** 2); };
  const offs = [
    onMove((dt) => words.forEach((word, i) => { word.lit.to = wanted(i); word.lit.move(dt); word.late.to = at; word.late.move(dt); })),
    onDraw(() => {
      const wide = nav.clientWidth;
      words.forEach((word, i) => {
        // While the page comes over it, the words make room: the chosen one last.
        const x = calm ? 0 : (word.late.value - at) * wide * 0.36 - away * 16 * Math.abs(i - (chosen ?? bright)), lit = clamp(word.lit.value, 0, 1);
        const next = `${lit.toFixed(3)} ${x.toFixed(1)}`;
        if (next === word.shown) return;
        word.shown = next;
        word.el.style.setProperty('--lit', lit.toFixed(3));
        word.el.style.transform = Math.abs(x) > 0.05 ? `translateX(${x.toFixed(1)}px)` : '';
      });
      if (top) gaze();
    }),
  ];
  /** Beeko looks at the finger, or at the bright word. */
  function gaze() {
    if (places.wide) return;
    if (!rows.length) measure();
    const box = seat.getBoundingClientRect(), y = finger ?? rows[Math.max(0, bright)];
    orb.look(-0.85, clamp((box.top + box.height / 2 - y) / 260, -0.9, 0.9));
  }

  // ---- The server ----
  const name = el('b'), state = el('small'), machine = el('div.machine', {}, el('i.tile', { 'aria-hidden': 'true' }, icon('server', 24)), el('p', { role: 'status' }, name, state));
  offs.push(hub.watch((now) => { name.textContent = called(now.hubName, { start: true }); name.title = now.hubName; state.textContent = app.demo && now.link === 'online' ? 'Made-up server' : reachLine(now); machine.dataset.link = now.link; }));

  const screen = el('section.screen.menu', { 'aria-label': 'Menu' },
    el('header.bar', {}, round('close', 'Close the menu', () => app.back())), seat, nav,
    el('div.foot', {}, app.demo && button('Connect my server', () => app.leave(), 'wide white'), machine));
  // When the words need the whole height, Beeko goes up into the corner.
  const eyes = new ResizeObserver(() => { rows = []; screen.classList.remove('tight'); screen.classList.toggle('tight', nav.scrollHeight > nav.clientHeight + 2); });
  eyes.observe(nav);
  offs.push(() => eyes.disconnect());
  return {
    el: screen, orb: seat, focus: words[Math.max(0, here)].el,
    move(value) {
      at = value;
      if (value === 1 && !words[0].late.value) for (const { late } of words) late.jump(1); // It was opened without movement.
      screen.style.setProperty('--edge', clamp((1 - value) * 6).toFixed(3));
    },
    cover(value) { away = value; },
    show() { top = true; rows = []; }, hide() { top = false; orb.look(); },
    remove() { offs.forEach((off) => off()); },
  };
}
