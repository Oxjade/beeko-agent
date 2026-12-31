// The brain at the top of the Memory page. Each thing Beeko knows is one light on it, always at the same place. A finger
// turns the brain, and a tap on a light says which one it is.
import { after, clamp, mix, span } from '../../look/motion.js';
import { el } from './dom.js';
import { renamed } from './pages/words.js';
import { drag } from './places.js';

const LIT = 1, DARK = 0.08, ASIDE = 0.4, NEW = 1.9, CHOSEN = 2; // How bright a light is. Aside: while another one is chosen.
const SIDE = 0.44, NOD = 0.24; // How far the brain can be turned, so that nobody sees its open back.
const SPEED = 1 / 210; // Of the turning, for each point the finger goes.

let ground = null; // One canvas for every time the page opens: a phone allows only a few.
async function open() {
  const [{ createStage }, { mountBlocks }, { Straight }, { mountMarks }] = await Promise.all([import('../../look/stage.js'), import('../../look/blocks.js'), import('../../look/straight.js'), import('../../look/marks.js')]);
  if (!ground) { const canvas = el('canvas'), stage = createStage(canvas); stage?.renderer.setClearAlpha(0); ground = { canvas, stage }; } // See through from the start.
  return { ...ground, mount: (stage, canvas) => mountBlocks(stage, canvas, { quality: 0.5, at: 'brain', alone: true, Straight, mountMarks }) };
}

/**
 * mind(app) gives { el, facts(list, { matches }), choose(id), onpick, show(), hide(), remove() }.
 *   facts     everything Beeko knows, the whole list each time. matches: the ones a search found, as facts or ids, null without a search
 *   choose    lights the place of one of them and turns it to the front. choose(null) lets go of it
 *   onpick    a function you set: onpick(id), when somebody taps a light
 */
export function mind(app) {
  const box = el('div.mind', { 'aria-hidden': 'true' });
  const me = { el: box, onpick: null, facts, choose, show: () => away(false), hide: () => away(true), remove };
  let blocks = null, canvas = null, gone = false, hidden = false;
  let all = null, found = null, chosen = null, before = null, was = {}; // before: { id: place } from the last time somebody looked.
  let turn = 0, from = 0, dragged = false, looked = null, letGo = null, aim = false;
  const fresh = new Set();

  const ready = Promise.all([open(), app.demo ? null : app.device.saved.get('mind')]).then(([place, old]) => {
    if (gone) return;
    if (!place.stage) return box.classList.add('none'); // This phone cannot draw it. The page works without.
    before = old; canvas = place.canvas;
    canvas.style.display = hidden ? 'none' : '';
    box.append(canvas);
    blocks = place.mount(place.stage, canvas);
    blocks.set('zoom', 1.12); blocks.set('y', -0.02);
    blocks.rest(true);
    dim();
    if (all) { news(all, []); light(); }
  }).catch(() => box.classList.add('none'));

  const dim = () => blocks.set('light', all?.length ? mix(0.42, 0.62, span(all.length, 1, 50)) : 0.16);

  // ---- Lights ----
  function facts(list, { matches = null } = {}) {
    const old = all, name = old && renamed(old, list);
    all = list.map(({ id }) => ({ id })); found = matches && new Set([...matches].map((one) => one?.id ?? one));
    if (name) { was = { [name[1]]: name[0] }; if (chosen === name[0]) [, chosen] = name; }
    if (!blocks) return;
    if (old) news(list.filter(({ id }) => id !== name?.[1]), old);
    else news(list, []);
    dim(); light();
  }
  // What came since somebody last looked glows brighter for a moment. The very first time that would be everything.
  function news(list, old) {
    const seen = new Set(old.map(({ id }) => id));
    for (const { id } of list) if (!seen.has(id) && (old.length || (before && !(id in before)))) fresh.add(id);
    look();
  }
  function look() {
    looked?.();
    looked = after(2400, () => {
      if (hidden || blocks.near(4) < 0.9) return look();
      const spots = blocks.marks.spots(), had = fresh.size;
      looked = null; fresh.clear();
      before = Object.fromEntries(all.map(({ id }) => [id, spots[id]]));
      if (!app.demo) app.device.saved.set('mind', before);
      if (had) light();
    });
  }
  function light() {
    if (!all.length) blocks.marks.begin(); // The first one ever flies in too.
    const bright = (id) => (id === chosen ? CHOSEN : found && !found.has(id) ? DARK : fresh.has(id) ? NEW : chosen !== null ? ASIDE : LIT);
    blocks.marks.set(all.map(({ id }) => ({ id, lit: bright(id), spot: before?.[id], was: was[id] })));
    was = {};
    if (aim) face();
  }
  function face() {
    aim = false;
    const at = blocks.marks.where(chosen), to = blocks.marks.toFront(chosen);
    if (!to || at?.front > 0.5) return;
    turn = clamp(to[0], -SIDE, SIDE);
    blocks.set('turn', turn); blocks.set('nod', clamp(to[1], -NOD, NOD));
  }
  function choose(id) {
    const next = id ?? null;
    letGo?.(); letGo = null;
    if (next === chosen) return;
    chosen = next; aim = chosen !== null;
    if (!blocks || !all) return;
    if (chosen === null) blocks.set('nod', 0);
    light();
  }

  // ---- The finger ----
  const soft = (v) => { const over = Math.abs(v) - SIDE; return over > 0 ? Math.sign(v) * (SIDE + 0.12 * (1 - Math.exp(-over / 0.3))) : v; };
  const set = (v) => { turn = v; blocks?.set('turn', soft(v)); };
  box.addEventListener('pointerdown', () => { dragged = false; });
  drag(box, {
    ready: (dx, dy) => Math.abs(dx) > Math.abs(dy),
    start() { dragged = true; from = turn; box.classList.add('held'); },
    move: (dx) => set(from + dx * SPEED),
    end(dx, dy, vx) { box.classList.remove('held'); set(clamp(from + (dx + vx * 0.1) * SPEED, -SIDE, SIDE)); },
  });
  box.addEventListener('click', ({ clientX, clientY }) => {
    const id = dragged ? null : blocks?.marks.at(clientX, clientY);
    if (!id) { if (!dragged) choose(null); return; }
    app.device.buzz?.('light');
    choose(id); me.onpick?.(id);
    letGo?.(); letGo = after(3500, () => choose(null)); // Somebody looked at it. Then all of them shine again.
  });

  function away(yes) { hidden = yes; if (canvas?.parentNode === box) canvas.style.display = yes ? 'none' : ''; }
  function remove() {
    if (gone) return;
    gone = true; looked?.(); letGo?.(); blocks?.remove();
    if (canvas?.parentNode === box) canvas.remove();
  }
  return Object.assign(me, { ready });
}
