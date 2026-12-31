// The door of the app: what opens it, what does not, and to whom a lock is offered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pass } from './still.js';
import { chip, ORIGIN, saved } from './browser.js';
import { paper } from './paper.js';
import { checkProof, passkeyFrom } from '../../hub/src/proof.js';
import { randomId } from '../../shared/protocol.js';

paper();
// The loader in a button draws itself on a canvas. Here it has one that takes everything and shows nothing.
const plain = document.createElement, nothing = new Proxy(() => nothing, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : nothing), set: () => true });
document.createElement = (name) => { const node = plain(name); if (name === 'canvas') node.getContext = () => nothing; return node; };
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
globalThis.Element ??= plain('i').constructor; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
const { able, forgetKeys, keys, learn, prepare } = await import('../src/sign.js');
const { door, offerFinger, setUp } = await import('../src/lock.js');

/** As much of the app as a door needs. The server in it makes a new challenge each time, and each is good once. */
function app({ closed = true, link = 'online', abilities = ['connect'], more = {} } = {}) {
  const good = new Set(), names = new Set(closed ? ['closed'] : []), prefs = {}, it = { opened: [], sheets: [], laid: [], toasts: [], left: 0, known: null };
  const hub = {
    state: { link, abilities, phones: [], last: {} },
    want: async () => { const challenge = randomId(32); good.add(challenge); hub.state.last = { challenge: { challenge } }; return { ok: true }; },
    change: async ({ clientData, authData }) => { const last = [...good].at(-1); it.known = passkeyFrom({ clientData, authData }, { challenge: last, origin: ORIGIN }); return { ok: true }; },
    opened(proof) { const fits = [...good].find((challenge) => checkProof(challenge, { ...it.known, count: 0 }, proof).ok); good.delete(fits); it.opened.push(Boolean(fits)); },
    watch: (fn) => { fn(hub.state, hub.state); return () => {}; }, follow: (pick, fn) => { fn(pick(hub.state)); return () => {}; },
  };
  it.app = {
    hub, demo: false, brand: { name: 'Beeko' }, orb: { happy() {}, tell() {} }, called: ({ start, whole } = {}) => (whole ? 'the server "atlas"' : start ? 'Atlas' : 'atlas'),
    root: { classList: { contains: (name) => names.has(name), remove: (name) => names.delete(name) } }, get closed() { return names.has('closed'); },
    device: { kind: 'web', lock: async () => null, confirm: async () => true, buzz() {} },
    prefs: { get: (name) => prefs[name], set: (name, value) => { prefs[name] = value; } }, opened: () => { it.fresh = true; }, toast: (text) => it.toasts.push(text),
    places: { lay: (name, place) => { it.laid.push(place); return place; }, take: (layer) => { layer.taken = true; } },
    sheet: (options) => { it.sheets.push(options); return { close() {}, closed: new Promise(() => {}) }; },
    sure: async () => true, leave: () => { it.left++; hub.state.link = 'none'; }, back() {}, ...more,
  };
  it.prefs = prefs;
  return it;
}
const button = (place, words) => place.el.querySelectorAll('button').find((node) => node.textContent.includes(words));
const until = async (look) => { for (let i = 0; i < 1000 && !look(); i++) await new Promise((done) => setTimeout(done, 5)); assert.ok(look()); };
/** Presses and waits until the button is done with it. */
const press = async (node) => { node.heard.click({}); await new Promise((done) => setTimeout(done)); await until(() => !node.classList.contains('waiting')); };

test('where nothing can be asked for there is no door, and nobody is offered one', async () => {
  saved.set('hub', { deviceId: 'phone-1' });
  chip.there = false;
  const it = app();
  assert.equal(await door(it.app), true);
  assert.deepEqual([it.laid.length, it.app.closed], [0, false]);
  assert.equal(offerFinger(it.app), false);
  assert.equal(it.prefs.offered, undefined, 'it is offered later, when this phone can');
  // A page without HTTPS, or with a number in the place of a name.
  chip.there = true; globalThis.location = new URL('http://192.168.1.5:4747');
  await learn();
  assert.equal(able.cannot, 'page');
  assert.equal(offerFinger(it.app), false);
  globalThis.location = new URL(ORIGIN);
});

test('it is offered once, and not in the demo and not by an older server', async () => {
  await learn();
  assert.equal(offerFinger(app({ more: { demo: true } }).app), false);
  assert.equal(offerFinger(app({ abilities: [] }).app), false);
  const it = app();
  assert.equal(offerFinger(it.app), true);
  assert.equal(it.sheets[0].title, 'Use your fingerprint for important things?');
  assert.deepEqual(it.sheets[0].children.filter((node) => node.nodeName === 'button').map((node) => node.textContent), ['Set up', 'Not now']);
  assert.equal(offerFinger(it.app), false);
  assert.equal(it.sheets.length, 1);
});

test('set up, away, closed: only the finger opens it, and the server hears of it with a proof that counts once', async () => {
  const it = app();
  chip.yes = false;
  assert.match(await setUp(it.app, prepare(it.app.hub)), /not confirmed/);
  assert.equal(it.prefs.finger, undefined);
  chip.yes = true;
  assert.equal(await setUp(it.app, prepare(it.app.hub)), '');
  assert.deepEqual([it.prefs.finger, it.fresh, it.toasts.length], [true, true, 1]);

  const coming = door(it.app);
  let answer = 'open question';
  coming.then((yes) => { answer = yes; });
  await until(() => it.laid.length === 1);
  const [place] = it.laid, words = () => place.el.textContent;
  assert.match(words(), /AtlasBeeko is closed\./);
  assert.equal(place.back(), true, 'going back is caught, and nothing happens');
  const open = button(place, 'Open'), again = button(place, 'Connect this phone again');
  assert.equal(again.hidden, true);
  chip.yes = false;
  await press(open);
  assert.deepEqual([answer, it.opened, it.app.closed], ['open question', [], true]);
  assert.match(words(), /not confirmed with your fingerprint, face or PIN/);
  assert.equal(again.hidden, false, 'a key may be gone for good, so there is a way out');
  chip.yes = true;
  await press(open);
  assert.equal(await coming, true);
  assert.deepEqual([it.opened, it.app.closed, place.taken], [[true], false, true]);
});

test('without the server the phone alone opens the app, and the server is told nothing', async () => {
  const it = app({ link: 'offline' }), coming = door(it.app);
  await until(() => it.laid.length === 1);
  await press(button(it.laid[0], 'Open'));
  assert.equal(await coming, true);
  assert.deepEqual(it.opened, []);
});

test('whatever else takes the door away or covers it opens nothing: the app stays closed, and the door comes back', async () => {
  const it = app({ more: { sure: async () => { it.laid.at(-1).hide(); return false; } } }), coming = door(it.app), ways = [(place) => place.gone(), (place) => place.hide(), (place) => place.remove()];
  let answer = 'open question';
  coming.then((yes) => { answer = yes; });
  for (const [i, way] of ways.entries()) {
    await until(() => it.laid.length === i + 1);
    way(it.laid[i]); it.laid[i].remove();
    await until(() => it.laid.length === i + 2);
    assert.deepEqual([answer, it.app.closed], ['open question', true]);
  }
  // The question of the door itself lies over it as well, and that is no reason to go.
  await press(button(it.laid.at(-1), 'Connect this phone again'));
  await pass(50);
  assert.deepEqual([it.laid.length, it.app.closed], [4, true]);
  await press(button(it.laid.at(-1), 'Open'));
  assert.deepEqual([await coming, it.app.closed], [true, false]);
});

test('in front of one page the door can be left alone, and then that page stays shut', async () => {
  const it = app({ closed: false }), coming = door(it.app);
  await until(() => it.laid.length === 1);
  assert.equal(it.laid[0].back(), false, 'back goes back');
  assert.equal(await coming, false);
});

test('whoever cannot open it any more may forget the server, and sees nothing on the way', async () => {
  const it = app(), coming = door(it.app);
  await until(() => it.laid.length === 1);
  await press(button(it.laid[0], 'Connect this phone again'));
  assert.equal(it.left, 1);
  assert.equal(it.app.closed, true, 'the door stays until another page takes its place');
  it.laid[0].gone();
  assert.equal(await coming, false);
  it.laid[0].remove();
  assert.deepEqual([it.app.closed, it.laid.length], [false, 1], 'without a server there is nothing left to hide');
  await forgetKeys();
  assert.equal((await keys()).finger, undefined);
  await pass(50);
});
