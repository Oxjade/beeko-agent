// The handshake. Two hands reach for each other while the phone finds the server. When they touch, the star between them flares,
// and its light becomes Beeko.
import { calm, clamp, mix, onMove, smooth, span, Spring, wait } from '../../look/motion.js';
import { dotIcon, mountHands } from '../../look/hands.js';
import { loader } from '../../look/signs.js';
import { el } from './dom.js';
import { mountFlare } from './flare.js';
import { headline } from './headline.js';
import { button } from './parts.js';

const REACHING = 'Connecting to your server'; // Its name is not known yet.
const LONG = 5; // Seconds until it says that this takes long. After 10 the connection gives up.

/** A code that was used or has run out needs a new one. Everything else may work with the same code. */
export const spent = (message = '') => /\bcode\b/i.test(message);

/** cubes: the blocks of the code that was found. They fly into the star. */
export function handshake(app, { link = '', cubes } = {}) {
  const { orb, places } = app, light = app.stage?.layer(0), canvas = app.stage?.renderer.domElement;
  const words = headline(REACHING, { delay: 260 }), under = el('div.hand-note', {}), foot = el('div.foot', {});
  const icons = el('div.signs', { 'aria-hidden': 'true' }), slot = el('div.hands-slot', { 'aria-hidden': 'true' });
  const greet = el('div.greet', {}, words, under), screen = el('section.screen.handshake', { 'aria-label': 'Connecting' }, slot, greet, el('div.air'), icons, foot);

  // The hands reach over the whole page, or start lower when the words need the room. On a wide screen they meet beside the column,
  // where Beeko will be.
  const lower = new Spring(0, { time: 0.7 }), side = app.root.querySelector('.side');
  const room = { getBoundingClientRect() {
    const { left, top, width, height } = (places.wide ? side : slot).getBoundingClientRect(), down = places.wide ? 0 : clamp(lower.value, 0, height * 0.6);
    return { left, top: top + down, width, height: height - down };
  } };
  /** The upper hand begins at a quarter of the room. That should be under the words. */
  function makeRoom() { const box = slot.getBoundingClientRect(); lower.to = Math.max(0, (greet.getBoundingClientRect().bottom - box.top - box.height * 0.25) / 0.75); }
  const hands = mountHands(light, room, { quality: places.wide ? 0.9 : 0.6 }), flare = mountFlare(app.stage);
  /** The star in the window, as look/hands.js places it: the middle, and how far its arms reach. */
  function star() {
    const box = room.getBoundingClientRect(), from = canvas.getBoundingClientRect(), { width: w, height: h } = box, tall = smooth(span(w / h, 1.25, 0.7));
    const hand = mix(Math.min(w * 0.275, h * 0.45), Math.min(w * 0.6, h * 0.32), tall);
    return { x: box.left - from.left + w / 2, y: box.top - from.top + h * mix(0.63, 0.61, tall), r: hand * mix(0.37, 0.3, tall) };
  }

  const seen = new Spring(cubes ? 0 : 0.001, { time: 0.9 }), voice = import('./voice-first.js').catch(() => null); // The step that comes next is loaded while the hands meet.
  let here = 0, below = 0, since = null, gone = false, turn = 0, skip = null, late = false, pace = 0.016;
  const off = onMove((dt, t) => {
    seen.move(dt); pace = mix(pace, dt, 0.12);
    if (light && here > 0) { makeRoom(); if (seen.value < 0.02) lower.jump(lower.to); else lower.move(dt); }
    light?.fade(smooth(clamp(here)) * (1 - below) * clamp(seen.value));
    if (since === null) return;
    since += dt;
    // They come closer and closer without arriving, and search a little.
    hands.reach(0.16 + 0.5 * (1 - Math.exp(-since / 1.5)) + 0.035 * Math.sin(t * 1.9) + 0.02 * Math.sin(t * 3.1));
    if (since > LONG && !late) { late = true; under.append(el('p.risen', { role: 'status' }, 'This takes longer than usual. Check that the server is running and that this phone is on its network or VPN.')); foot.replaceChildren(home('plain') ?? button('Start again', () => app.leave(), 'plain')); }
  });
  /** Back to the server this phone belongs to, or null when there is none. A link that does not work must not cost anybody that one. */
  const home = (kind) => (app.computer ? button(`Back to ${app.computer}`, goHome, kind, { 'aria-label': `Back to ${app.demo ? app.computer : app.called({ whole: true })}` }) : null);
  const goHome = () => app.go('home', {}, { under: 'all' });
  /** Waits so many seconds, or the short time where movement is unwelcome or the device can hardly draw it. */
  const pause = (long, short) => new Promise((done) => { let left = long; const stop = onMove((dt) => { left -= dt; if (left <= (calm || pace > 0.08 ? long - short : 0) || gone) { stop(); done(); } }); });
  screen.addEventListener('click', () => skip?.());

  const last = el('span.end-sign');
  icons.append(...['phone', 'key', 'lock', 'server'].map((name, i) => { const icon = dotIcon(name, { size: 40 }); icon.style.setProperty('--i', i); return icon; }), last);
  /** Once the two are connected the others make room and a tick is written. */
  function signs(done) { icons.classList.toggle('done', done); last.replaceChildren(...(done ? [dotIcon('tick', { size: 40 })] : [])); }
  async function start() {
    const mine = ++turn, stale = () => gone || mine !== turn;
    since = 0; late = false;
    screen.classList.remove('failed');
    words.change(REACHING);
    under.replaceChildren(loader('pixels', { label: 'Connecting', size: 44, live: true }));
    foot.replaceChildren();
    signs(false);
    hands.part(); orb.scatter(1);
    seen.to = 1;
    const least = pause(2.1, 0.7);
    let error;
    try { await (link ? app.pair(link) : pretend()); } catch (problem) { error = problem; }
    await least; // Also when it fails at once, or nobody sees that it tried.
    if (stale()) return;
    if (error) return failed(error);
    since = null;
    await hands.touch();
    if (stale()) return;
    app.device.buzz('done');
    foot.replaceChildren();
    const name = app.called(), share = `Your phone and ${name} now share a key that nobody else has.`;
    words.change(`Connected to ${name}`);
    if (name.length > 14) words.lastElementChild.classList.add('long');
    under.replaceChildren(el('p.risen', {}, share));
    app.announce(`Connected to ${name}. ${share}`);
    signs(true);
    await Promise.race([pause(2.3, 1.2), new Promise((done) => { skip = done; })]); // A tap goes on at once.
    if (!stale()) await become();
  }
  /** The light of the star swells, and Beeko gathers itself out of it. */
  async function become() {
    screen.classList.add('leaving');
    if (app.stage && !calm) {
      const spot = star();
      flare.rise(spot);
      await wait(430);
      hands.part(); seen.to = 0; seen.tune(0.55);
      if (gone) return;
      const size = spot.r * 2.5;
      orb.from({ x: spot.x, y: spot.y, w: size, h: size });
      orb.scatter(0);
      flare.follow(() => orb.box);
      await wait(520);
    } else { seen.tune(0.4).to = 0; orb.scatter(0); await wait(300); }
    const step = await voice, enter = () => app.enter();
    if (gone) return;
    if (step && app.prefs.get('all')) step.welcomeVoice(app, enter); else enter(); // The voice can wait. It is in Settings.
  }
  function failed(error) {
    since = null;
    hands.part(); hands.reach(0);
    seen.to = 0.55;
    screen.classList.add('failed');
    words.change('That did not work');
    under.replaceChildren(el('p', { role: 'alert' }, error?.message || 'Something went wrong. Try again.'));
    const first = home('wide white'), used = spent(error?.message), kind = first ? 'plain' : 'wide white';
    const fresh = (kind) => button('Scan a new code', () => app.go('connect', {}, { under: 'all' }), kind);
    foot.replaceChildren(...[first, !used && button('Try again', () => start(), kind), fresh(used ? kind : 'plain')].filter(Boolean));
    words.focus({ preventScroll: true });
  }
  const pretend = () => wait(1600); // Only in the demo, which has no server to find.

  if (cubes) { seen.to = 0; cubes.fade(1); cubes.fly(star, () => { cubes.remove(); cubes = null; }); wait(520).then(() => { seen.to = 1; }); }
  start();
  if (cubes) seen.to = 0;
  return {
    el: screen, orb: null, focus: words,
    back() { if (!app.computer || !(late || screen.classList.contains('failed'))) return false; goHome(); return true; },
    move(at) { here = at; }, cover(at) { below = at; },
    remove() { gone = true; off(); skip?.(); hands.remove(); flare.remove(); cubes?.remove(); orb.scatter(0); },
  };
}
