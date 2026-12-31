// While Beeko uses a screen, a strip at the top of every page says so, shows the window with the place where Beeko goes, and has the button that stops it. It is loaded when the first word of it comes.
import { fromBase64 } from '../../shared/protocol.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { button } from './parts.js';
import { after, calm } from '../../look/motion.js';
import { limit, SOON } from './pages/parts/machines.js';

const BACK = 2000; // After a new line the server says at once when a screen is still in use.
const EMPTY = 8000; // Without a word about the window for so long, no picture comes any more, for example from an older server.
const NEAR = 620;  // So many dots of a window can be read on a phone. A wider one is brought closer to where Beeko goes.
const SHAPE = 1.6; // The frame, see .screen-seen. It never changes, so nothing jumps when a picture comes.
const AWAY = 500;  // The strip has slid away.
/** "Beeko is using GIMP on studio-pc." This server needs no name. Pure. */
export const usedLine = ({ app: program, machine } = {}, server = '') => `Beeko is using ${program || 'a screen'}${machine && machine !== server ? ` on ${machine}` : ''}.`;
const INSTEAD = 'What Beeko does there stands in the chat.';
const MOUSE = (machine) => `Move the mouse${machine ? ` on ${machine}` : ''}, that stops it at once.`;
/** How the picture lies in its frame, so that the place of the step can be seen: as wide as the frame or closer, and moved there. Never a gap at an edge. Pure.
 *  @param {{ width: number, height: number, at?: number[], room: number }} picture room: how wide the frame is, in points @returns {{ zoom: number, tall: number, x: number, y: number }} tall: how high the picture is before it comes closer, in frames. x and y: how far it is moved, in frames */
export function closer({ width, height, at, room }) {
  const tall = SHAPE * height / width, zoom = Math.max(1 / tall, at && room < 560 ? Math.min(2.4, width / NEAR) : 1, 1);
  const moved = (middle, size) => Math.min(0, Math.max(1 - size, 0.5 - middle * size));
  return { zoom, tall, x: moved(at ? at[0] + at[2] / 2 : 0.5, zoom), y: moved(at ? at[1] + at[3] / 2 : 0, tall * zoom) };
}

/** The window of the program, see screenView. isWhole: all of it as large as it is, and it scrolls to where Beeko goes. Else a frame that comes closer. */
function windowOf(isWhole = false) {
  const canvas = el('canvas', { role: 'img' }), ring = el('i.screen-ring', { 'aria-hidden': 'true' }), inner = el('span.screen-in', {}, canvas, ring), node = el('span.screen-seen', {}, inner);
  let size = null, at = null, last = '';
  const lay = () => {
    if (!size) return;
    if (isWhole) { const all = node.closest('.scroll'); if (at && all) all.scrollTo?.({ left: (at[0] + at[2] / 2) * node.clientWidth - all.clientWidth / 2, top: (at[1] + at[3] / 2) * node.clientHeight - all.clientHeight / 2, behavior: calm ? 'auto' : 'smooth' }); return; }
    const { zoom, tall, x, y } = closer({ ...size, at, room: node.clientWidth || 390 });
    inner.style.height = `${(tall * 100).toFixed(2)}%`;
    inner.style.transform = `translate(${(x * 100).toFixed(2)}%, ${(y / tall * 100).toFixed(2)}%) scale(${zoom.toFixed(3)})`;
    ring.style.setProperty('--zoom', zoom.toFixed(3));
  };
  return {
    el: node, lay,
    draw(picture) {
      if (canvas.width !== picture.width || canvas.height !== picture.height) { canvas.width = picture.width; canvas.height = picture.height; if (isWhole) { node.style.setProperty('--shape', picture.width / picture.height); node.style.setProperty('--wide', `${picture.width}px`); } }
      canvas.getContext('2d').drawImage(picture, 0, 0);
      const isNew = size?.width !== picture.width || size?.height !== picture.height;
      size = { width: picture.width, height: picture.height }; node.classList.add('is-there'); if (isNew) lay();
    },
    /** Where Beeko goes, and that it is done there. */
    mark(place, did, says = '') {
      const now = place?.join() ?? '';
      at = place ?? null;
      if (place) { const [left, top, width, height] = place; for (const [side, part] of Object.entries({ left, top, right: 1 - left - width, bottom: 1 - top - height })) ring.style.setProperty(`--${side}`, `${(part * 100).toFixed(2)}%`); }
      ring.classList.toggle('is-there', Boolean(place));
      if (did && last !== `${now} did`) { ring.classList.remove('is-done'); void ring.offsetWidth; ring.classList.add('is-done'); }
      canvas.setAttribute('aria-label', says || 'The window that Beeko uses'); if (last.replace(' did', '') !== now) lay();
      last = did ? `${now} did` : now;
    },
    wipe() { canvas.width = canvas.width; node.classList.remove('is-there'); ring.className = 'screen-ring'; at = size = null; last = ''; },
  };
}

let here = false;
/** Puts the strip into the app. A second call does nothing. */
export function screenNotice(app) {
  if (here) return;
  here = true;
  const low = matchMedia('(max-height: 560px)'); // While somebody writes, the keyboard leaves no room for a window. Then the eye shows it large.
  const { hub, root, prefs } = app, words = el('p', { role: 'status' }), stop = button('Stop', ask, 'small white', { 'aria-label': 'Stop using the screen' });
  const eye = el('button.round.screen-eye', { type: 'button', onclick: () => { app.device.buzz('light'); if (low.matches) return void enlarge(); isOpen = !isOpen; prefs.set('watch', isOpen); watch(); } }, icon('eye', 24));
  const small = windowOf(), says = el('p.screen-says'), press = el('button.screen-press', { type: 'button', 'aria-label': 'Show the window large', onclick: enlarge }, small.el), all = el('div', {}, press, says), room = el('div.screen-room', {}, all);
  const line = el('div.screen-line', {}, icon('laptop', 24), words, eye, stop), strip = el('section.screen-notice', { 'aria-label': 'Beeko uses a screen' }, line, room);
  let using = null, soon = null, asked = false, isOpen = prefs.get('watch') !== false, watches = false, large = null, none = null, gone = null;
  low.addEventListener('change', () => watch());
  root.append(strip);
  /** The page makes room at once for the strip as it will be, so both move together. */
  const measure = () => root.style.setProperty('--notice', `${line.offsetHeight + (room.classList.contains('is-open') ? all.scrollHeight : 0)}px`);
  const sizes = new ResizeObserver(measure); for (const one of [line, press, says]) sizes.observe(one);

  function ask() {
    if (!using) return;
    app.device.buzz('medium');
    if (!hub.tell({ type: 'screenStop' })) { words.textContent = `${app.called({ start: true })} cannot be reached. ${MOUSE(using.machine)}`; return; }
    asked = true; stop.disabled = true; words.textContent = 'Beeko is stopping.';
    // It has stopped when the server says so, and not before.
    soon?.(); soon = limit(SOON, () => { asked = false; stop.disabled = false; words.textContent = `Beeko has not stopped yet. ${MOUSE(using?.machine)}`; });
  }
  function show(use) {
    const before = using;
    using = use?.on ? use : null;
    if (!using) { none?.(); none = null; large?.sheet.close(); gone?.(); gone = after(AWAY, small.wipe); } // Nothing in it changes while it slides away.
    else if (before?.app !== using.app || before.machine !== using.machine) { none?.(); none = null; gone?.(); room.classList.remove('is-blind'); small.wipe(); large?.view.wipe(); says.textContent = 'Waiting for the picture.'; }
    watch(); measure();
    root.classList.toggle('screen-used', Boolean(using)); strip.inert = !using;
    if (using && asked) return;
    soon?.(); soon = null; asked = false; stop.disabled = false;
    if (using) words.textContent = usedLine(using, hub.state.hubName);
  }

  // ---- The window ----
  /** The server only sends pictures while somebody looks at them. A card needs the room, and nobody looks at a page in the back or behind the lock. */
  function watch() {
    const hasCard = hub.state.cards.length > 0, folded = hasCard || low.matches || Boolean(large), wants = Boolean(using) && !document.hidden && !app.closed && hub.state.link === 'online' && (isOpen && !folded || Boolean(large && !hasCard));
    room.classList.toggle('is-open', isOpen && !folded); room.inert = !(isOpen && !folded); measure();
    eye.hidden = hasCard || Boolean(large); eye.setAttribute('aria-pressed', String(isOpen && !folded)); eye.setAttribute('aria-label', low.matches ? 'Show the window large' : isOpen ? 'Hide the window' : 'Show the window');
    if (wants && !watches) { none?.(); none = limit(EMPTY, () => { room.classList.add('is-blind'); says.textContent = `No picture came. ${INSTEAD}`; }); }
    if (wants !== watches && (hub.tell({ type: 'screenWatch', on: wants }) || !wants)) watches = wants;
  }
  let turn = 0, marked = [];
  hub.hear('screenView', async (view) => {
    if (!using) return;
    none?.(); none = null;
    marked = [view.at, view.did, view.says]; // The newest word counts, also when an older picture is still being opened.
    if (view.data) {
      const mine = ++turn, picture = await createImageBitmap(new Blob([fromBase64(view.data)], { type: 'image/jpeg' })).catch(() => null);
      hub.tell({ type: 'screenSeen', n: view.n });
      if (!picture || mine !== turn || !using) return void picture?.close();
      for (const one of [small, large?.view]) one?.draw(picture);
      picture.close();
    }
    for (const one of [small, large?.view]) one?.mark(...marked);
    room.classList.toggle('is-blind', Boolean(view.none)); measure();
    says.textContent = marked[2] || (view.none ? `${view.none} ${INSTEAD}` : '');
    if (large) large.says.textContent = says.textContent;
  });
  function enlarge() {
    if (large) return;
    const view = windowOf(true), line = el('p.screen-says', {}, says.textContent), source = small.el.querySelector('canvas');
    if (source.width > 1) view.draw(source);
    // First all of it, as wide as the sheet. A tap brings it closer, and one more goes back.
    const near = el('button.screen-near', { type: 'button', 'aria-label': 'Closer', 'aria-pressed': 'false', onclick: () => { near.setAttribute('aria-pressed', String(view.el.classList.toggle('is-near'))); view.lay(); } }, view.el);
    const sheet = app.sheet({ label: words.textContent, kind: 'large-picture', orb: false, children: [el('div.scroll', {}, near), line, button('Close', () => app.back(), 'plain')], onclose: () => { large = null; watch(); } });
    large = { view, says: line, sheet }; view.mark(...marked); watch();
  }
  document.addEventListener('visibilitychange', watch);
  new MutationObserver(watch).observe(root, { attributes: true, attributeFilter: ['class'] }); // The lock closes the app with a class.
  hub.follow(({ cards }) => cards.length > 0, watch);

  hub.follow(({ last }) => last.screenUse, show);
  // While the line was cut it may have ended there, and nobody could say so here.
  let quiet = null;
  hub.hear('screenUse', () => { quiet?.(); quiet = null; });
  hub.hear('ready', () => { watches = false; if (!using) return; quiet?.(); quiet = limit(BACK, () => show(null)); watch(); });
  hub.follow(({ link }) => link, (link) => { if (link !== 'online') watches = false; if (link === 'none' || link === 'denied') show(null); });
}
