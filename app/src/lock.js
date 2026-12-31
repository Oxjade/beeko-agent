// The door of the app, and how it gets a lock. A phone that somebody found shows nothing: after five minutes away finger, face or PIN come first.
// The server keeps the same lock for what matters most, so a page that somebody changed does not get around it.
import { after } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { randomId } from '../../shared/protocol.js';
import { el } from './dom.js';
import { button } from './parts.js';
import { round } from './screens.js';
import { able, answerChallenge, learn, prepare, setUpFinger } from './sign.js';

const FRESH = 90_000;

/** Asks for finger, face or PIN. With a challenge of the server, which is good once, the server hears of it too. Without one the phone alone decides. @returns {Promise<string>} '' when it was the person, otherwise a sentence. */
export async function certain(app, reason, challenge = null) {
  if (!able.finger) return (await app.device.confirm(reason)) ? '' : 'Your phone could not make sure that it is you.';
  try {
    const proof = await answerChallenge(challenge ?? randomId(24), reason);
    if (challenge) app.hub.opened(proof);
    return '';
  } catch (error) { return error.message; }
}

/**
 * The closed door. While the app is closed, main.js hides everything else and there is no way back. Otherwise something behind it wants finger, face
 * or PIN once more, and the person may leave it alone. Resolves true when it was opened, and false when they went back or the app forgot this server.
 * Whatever else takes the door away or lies down on it opens nothing: the app stays closed, and the door comes back.
 */
export async function door(app) {
  for (;;) {
    const yes = await stand(app);
    if (yes || !app.closed || app.hub.state.link === 'none') return yes;
  }
}
/** One door, until it is opened or something takes it away. */
async function stand(app) {
  const { hub, root } = app;
  await learn();
  if (!able.finger && (app.device.kind === 'web' || !(await app.device.lock()))) { root.classList.remove('closed'); return true; } // There is nothing here that could be asked for.
  let coming = null, soon = null, over = false, asks = false, forgotten = false, done;
  const opened = new Promise((ok) => { done = ok; });
  const name = el('p'), problem = el('p.card-problem', { role: 'alert' });
  const open = button('Open', async () => {
    problem.textContent = '';
    open.wait(loader('run', { label: 'Waiting for you', size: 44 }));
    const wrong = await certain(app, `Open ${app.brand.name}`, hub.state.link === 'online' ? await coming?.catch(() => null) : null);
    open.wait(null);
    if (over) return;
    ask();
    if (!wrong) return end(true);
    problem.textContent = wrong; again.hidden = false; app.device.buzz('medium');
  }, 'wide');
  // A finger or a passkey may be gone for good, for instance when the browser was cleaned. The way out forgets everything on this phone first.
  const again = button('Connect this phone again', async () => {
    asks = true;
    const sure = await app.sure({ title: 'Connect this phone again?', text: `It forgets ${app.called({ whole: true })} first. Then you need a new pairing code.`, yes: 'Disconnect', no: 'Cancel' });
    asks = false;
    if (!sure) return;
    app.leave({ tell: true }); // The first page takes the place of the door, and nothing behind it is seen on the way.
  }, 'plain');
  again.hidden = true;
  // A challenge is good for a few minutes only, and the door may stand for hours.
  const ask = () => { soon?.(); soon = after(FRESH, ask); if (hub.state.link === 'online' && able.finger) coming = prepare(hub); };
  function end(yes) { if (over) return; over = true; forgotten = hub.state.link === 'none'; offs.forEach((off) => off()); done(yes); }
  const offs = [hub.watch(() => { name.textContent = app.called({ start: true }); }), hub.follow((state) => state.link, ask), () => soon?.()];
  const title = el('h1', { tabindex: '-1' }, `${app.brand.name} is closed.`);
  const place = {
    el: el('section.screen.door', { 'aria-label': `${app.brand.name} is closed` }, el('header.bar', {}, round('back', 'Back', () => app.back())), el('div.orb'), el('div.greet', {}, name, title), el('div.door-ways', {}, problem, open, again)),
    focus: title,
    back() { if (app.closed && !over) return true; end(false); return false; },
    hide() { if (app.closed && !asks) end(false); }, // Something that nobody asked for here lies over it.
    gone: () => end(false), remove() { end(false); if (forgotten) root.classList.remove('closed'); }, // Without the server there is nothing left to hide.
  };
  const layer = app.places.lay('door', place, { kind: 'fade', instant: app.closed }), yes = await opened;
  if (yes) root.classList.remove('closed');
  app.places.take(layer);
  if (yes) { app.orb.happy(); app.device.buzz('done'); }
  return yes;
}

// ---- How the phone gets its lock ----

/** Offered once, with the first card that matters: this phone could ask for finger, face or PIN and does not yet. @returns {boolean} true when the sheet is open now */
export function offerFinger(app) {
  if (app.demo || app.prefs.get('offered') || able.finger || able.cannot || !app.hub.state.abilities.length) return false;
  app.prefs.set('offered', true);
  setUpSheet(app);
  return true;
}
/** @returns {Promise<boolean>} whether this phone has a finger key now */
export function setUpSheet(app) {
  const coming = { now: prepare(app.hub) }, problem = el('p.card-problem', { role: 'alert' });
  const yes = button('Set up', async () => {
    problem.textContent = '';
    yes.wait(loader('run', { label: 'Waiting for you', size: 44 }));
    const wrong = await setUp(app, coming.now);
    yes.wait(null);
    if (!wrong) return sheet.close('yes');
    problem.textContent = wrong; coming.now = prepare(app.hub);
  });
  // The plan said "Then only this phone can say yes to them." With two phones that is not true, so it says what is.
  const sheet = app.sheet({ title: 'Use your fingerprint for important things?', kind: 'offer', children: [el('p.soft', {}, 'Then nobody else who holds this phone can say yes to them.'), problem, yes, button('Not now', () => sheet.close('no'), 'plain')] });
  return sheet.closed.then(() => able.finger);
}
/** @returns {Promise<string>} '' when it worked, otherwise a sentence for the person */
export async function setUp(app, coming) {
  try { await setUpFinger(app, coming); } catch (error) { return error.why === 'cancelled' ? error.message : error.message || 'That did not work. Try again.'; }
  app.prefs.set('finger', true); app.opened();
  app.toast('This phone asks for your fingerprint, face or PIN now.');
  return '';
}
