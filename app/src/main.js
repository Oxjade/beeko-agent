// Starts everything and holds the one stage and the one orb.
import brand from '../../brand.json' with { type: 'json' };
import { isLikeCode } from '../../shared/machine-name.js';
import { Connection, pair } from '../../shared/connection.js';
import { later } from '../../shared/later.js';
import { parsePairLink } from '../../shared/protocol.js';
import { createStage } from '../../look/stage.js';
import { after, calm, wait } from '../../look/motion.js';
import * as device from './device.js';
import { el } from './dom.js';
import { pages } from './abilities.js';
import { createAway, reach, reasonOf } from './away.js';
import { called, serverSays } from './called.js';
import { conversation, createHub } from './hub.js';
import { flyingOrb } from './flight.js';
import { createPlaces } from './places.js';
import { loadPrefs } from './prefs.js';
import { createToast, openSheet } from './sheet.js';
import { home } from './home.js';
import { now } from './now.js';
import { chat } from './chat.js';
import { spoken as saidBefore, stepsOf } from './chat-steps.js';
import { cards } from './cards.js';
import { lively } from './talk-button.js';

window.ready = false; // True once the first place stands. Photographs and tests wait for it.
const ask = new URLSearchParams(location.search);
const AGE = 30 * 60_000; // After this long the app opens on the home screen.
const AWAY = 5 * 60_000; // After this long the app is closed, and finger, face or PIN come first.

/** Every place, how it comes in, and who makes it. The ones behind import() are loaded when they are needed. */
/** Nothing but the first screen loads with the start. The rest that a paired phone needs comes at the first touch, or else in a quiet moment, so that it is there when the server is not. build-app.mjs counts it. */
const QUIET_MS = 1500; let isQuiet; const quiet = new Promise((done) => { isQuiet = done; });
const welcome = () => import('./welcome.js'), question = () => import('./welcome-link.js');
const withButton = (make) => (...all) => { const place = make(...all); lively(place.el, column.querySelector('.place:not([inert]) .composer .speak')); return place; };
const table = {
  home: { kind: 'fade', make: (...all) => (prefs.get('all') ? withButton(home)(...all) : now(...all)) }, // prefs.all: the person wants to see everything at once, see settings.js.
  chat: { kind: 'morph', make: withButton(chat) },
  welcome: { kind: 'fade', make: async (...all) => (await welcome()).welcome(...all) },
  connect: { kind: 'push', make: async (...all) => (await welcome()).connect(...all) },
  scan: { kind: 'rise', make: async (...all) => (await welcome()).scan(...all) },
  handshake: { kind: 'fade', make: async (...all) => (await welcome()).handshake(...all) },
  ai: { kind: 'push', make: async (...all) => (await welcome()).ai(...all) },
  call: { kind: 'rise', make: async (...all) => (await import('./talk.js')).call(...all) },
  work: { kind: 'grow', make: async (...all) => (await import('./work.js')).work(...all) },
  menu: { kind: 'menu', make: async (...all) => (await import('./menu.js')).menu(...all) },
  schedules: { kind: 'push', make: async (...all) => (await import('./pages/schedules.js')).schedules(...all) },
  memory: { kind: 'push', make: async (...all) => (await import('./pages/memory.js')).memory(...all) },
  skills: { kind: 'push', make: async (...all) => (await import('./pages/skills.js')).skills(...all) },
  ...(later.smartHome && { house: { kind: 'push', make: async (...all) => (await import('./pages/house.js')).house(...all) } }),
  phones: { kind: 'push', make: async (...all) => (await import('./pages/phones.js')).phones(...all) },
  voice: { kind: 'push', make: async (...all) => (await import('./pages/voice.js')).voice(...all) },
  settings: { kind: 'push', make: async (...all) => (await import('./pages/settings.js')).settings(...all) },
  code: { kind: 'push', make: async (...all) => (await import('./pages/code.js')).code(...all) },
  ...pages,
};

// ---- The screen: a column with the places, the light over it, and room for the orb beside it on a wide screen ----
const canvas = el('canvas.light', { 'aria-hidden': 'true' }), side = el('div.side', { 'aria-hidden': 'true' }), column = el('main.column');
const spoken = el('p.said', { 'aria-live': 'polite' });
const root = el('div.app.beeko', {}, side, column, canvas, spoken);
document.body.prepend(root);
const stage = createStage(canvas, { ratio: 2 });
stage?.renderer.setClearAlpha(0); // Otherwise the light is black until something has been drawn on it.
const orb = flyingOrb(stage, { quality: matchMedia('(max-width: 759px)').matches ? 0.6 : 0.9, onland: () => caught() });

const prefs = await loadPrefs(device.saved);
const hub = createHub({ kind: device.kind, can: device.can, unlock: () => door(), keep: (name, value) => { if (!app.demo) device.saved.set(name, value); } });
const show = createToast(root), away = createAway(hub);
let late = null; // The last notice that came while the page with the code of this phone was open.
const toast = (...all) => { if (!app.places?.bare) return show(...all); late = all; return () => { if (late === all) late = null; }; };

/** What every place gets. See APP-INTERFACES. */
const app = {
  hub, away, prefs, device, orb, stage, root, brand, toast, sound: null, speaking: null, // Made by soundOf() in sound.js and speakingOf() in speaking.js when they are needed, so that the start stays light.
  /** Everybody can get the code. While it is not public, no page here says so or leads there. */
  free: __FREE__,
  demo: false, draft: '', about: null,
  /** What the person calls the agent. It comes from the server, and in a window the menu with it stands beside the page with the code, so a name that reads like a code never counts. */
  get name() { const own = hub.state.settings?.names?.beeko; return own && !isLikeCode(own) ? own : brand.name; },
  /** The server this phone belongs to, in words, or '' when there is none. */
  get computer() { return app.demo ? 'the demo' : hub.state.link === 'none' || hub.state.link === 'denied' ? '' : called(hub.state.hubName); },
  /** The name of the server for a sentence, see called.js. */
  called: (how) => called(hub.state.hubName, how),
  /** What may use mail, machines and the browser of the person opens only to somebody who was here with finger, face or PIN just now. */
  go: (name, options, how) => (name === 'connections' && closes() && Date.now() - opened > AWAY ? door().then((yes) => yes && places.go(name, options, how)) : places.go(name, options, how)),
  back: () => places.back(),
  /** Opens a place that is not in the table, such as the details of a schedule. */
  open: (name, place, how) => places.lay(name, place, how),
  sheet: (options) => openSheet(app, options),
  sure: async (options) => (await import('./sure.js')).confirmSheet(app, options),
  /** For screen readers only. */
  announce(text) { if (app.closed || app.places?.bare) return; spoken.textContent = ''; after(60, () => { if (!app.places.bare) spoken.textContent = text; }); },
  /** Asks for the finger, face or code when the person wants that and the phone can. */
  unlock: (reason) => (prefs.get('lock') ? device.confirm(reason) : Promise.resolve(true)),
  /** Nothing of what is behind the door may be seen or heard. */
  get closed() { return root.classList.contains('closed'); },
  /** Finger, face or PIN were here. */
  opened() { opened = Date.now(); hub.looking(!document.hidden); },
  talk: talkLater(),
  pair: connectTo, enter, startDemo, leave, arrive,
};
const places = app.places = createPlaces({ app, root, column, side, table, orb, onchange: look });
app.cards = cards(app);

/** The panel and the call are loaded with the first touch or before it, but only started by hand. A browser wants the microphone opened in the same moment as the tap. */
function talkLater() {
  let made = null, coming = null;
  const load = () => (coming ??= import('./talk.js').then((module) => { made = module.talk(app); return made; }, (error) => { coming = null; throw error; })); // Without the server it is tried again with the next tap.
  return { load, start: (size) => (made ? made.start(size) : load().then((talk) => talk.start(size), () => toast(reasonOf(hub.state), { bad: true }))), stop: () => made?.stop(), get active() { return made?.active ?? false; } };
}

// ---- The orb follows what happens ----
function look() {
  const top = places?.top;
  if (places.bare) spoken.textContent = ''; else if (late) { const all = late; late = null; show(...all); }
  if (top === 'sheet') orb.look(places.wide ? 0.85 : 0, places.wide ? -0.3 : -0.95);
  else if (top === 'work') orb.look(0, -0.7);
  else if (document.activeElement?.matches?.('.composer textarea')) orb.look(places.wide ? 0.8 : 0, -0.8);
  else if (root.dataset.orb === 'seat' && top !== 'chat' && top !== 'home') orb.look(-0.7, -0.45);
  else orb.look();
}
root.addEventListener('focusin', look);
root.addEventListener('focusout', () => after(30, look));
function mood({ link, busy, status, loaded } = hub.state) {
  orb.mood((app.closed && link !== 'none') || link === 'offline' || link === 'denied' ? 'asleep' : link === 'connecting' && loaded ? 'asleep' : !busy || status?.verb === 'waiting' ? 'idle' : status?.verb === 'writing' ? 'speaking' : 'thinking');
}
hub.watch((state, before) => {
  const { link, busy } = state;
  mood(state);
  if (before.busy && !busy && link === 'online') {
    const last = state.messages.find((message) => message.id === before.reply);
    if (last && !last.status && (last.steps?.length || last.plan?.length)) orb.happy();
    if (last?.text && !app.talk.active) app.announce([...stepsOf(last).filter(saidBefore).slice(-3).map(({ text }) => text), last.text].join('\n').replace(/[*_#`]/g, ''));
  }
  const newest = state.messages !== before.messages && conversation(state).findLast(({ id }) => id !== state.own)?.at;
  if (newest && !app.demo) prefs.set('last', newest + state.ahead);
  if (state.update && state.update !== before.update) toast(`${state.update}. Some things may not work until then.`, { seconds: 8 });
  if (state.upcoming !== before.upcoming && !app.demo) device.notify.sync(state.upcoming, app.name).then((rang) => hub.shown(rang)).catch(() => {});
  if (link === 'denied' && before.link !== 'denied') leave({ note: `This phone was removed on ${called(before.hubName)}. Connect it again to go on.` });
});
hub.hear('lend', (message) => import('./lend.js').then(({ lend }) => lend(app, message)).catch(() => {}));
hub.hear('told', ({ text }) => toast(serverSays(text), { high: true, seconds: 6 })); // Another phone changed something that matters.
hub.follow(({ last }) => last.screenUse?.on, (on) => { if (on) import('./screen-notice.js').then(({ screenNotice }) => screenNotice(app)).catch(() => {}); }); // It lies over every page, so it belongs to none.
hub.hear('line', ({ changed }) => changed && toast(changed.text, { onaction: () => hub.tell({ type: 'removeNever', number: changed.number }) })); // Somebody does not want to be called or written to any more.
hub.follow(({ last }) => last.call?.call.state, (state) => { if (state && state !== 'over') import('./call.js').then(({ phoneCall }) => phoneCall(app)).catch(() => {}); }); // It may begin and go on while any page is open.
hub.hear('settingsError', ({ about, of, error }) => { if (about === 'locked' && of === 'opened') toast(error, { bad: true }); });
hub.hear('ready', () => { hub.looking(!document.hidden && !app.closed); if (!app.demo && hub.state.abilities.length) quiet.then(keysOf).then(({ settleKeys }) => settleKeys(app)).catch(() => {}); });
/** The voice is asked about once: when reading aloud is switched on, or after the first conversation (talk.js calls app.meet()). */
app.meet = async () => { const { isFirst, askVoice } = await import('./voice-first.js'); if (isFirst({ met: prefs.get('met'), voice: hub.state.settings?.voice, link: hub.state.link })) askVoice(app); };
let started = false;
prefs.follow('aloud', (on) => { if (started && on && places.top !== 'voice') app.meet(); });
started = true;
/** Who cannot see the pill is told when the server goes and when it comes back. A conversation says it itself. */
let gone = false;
away.follow((now) => {
  if (now !== gone && !app.talk.active) app.announce(!now ? reach.back(hub.state) : hub.state.busy ? reach.during(hub.state) : `${reasonOf(hub.state)} ${reach.later}`);
  gone = now;
});
/** The pill gives a little when Beeko lands in it. */
function caught() {
  const pill = root.dataset.orb === 'seat' && column.querySelector('.place:not([inert]) .who');
  if (!pill || calm) return;
  pill.classList.remove('caught'); void pill.offsetWidth; pill.classList.add('caught');
}

// ---- The door. lock.js has the page, sign.js the keys ----
const keysOf = () => import('./sign.js');
let opened = 0, doorway = null; // opened: when finger, face or PIN were here last. doorway: the door that stands now.
/** Can this phone be closed at all? A browser only when it was given a passkey, see sign.js. */
const closes = () => !app.demo && Boolean(app.computer) && prefs.get('lock') && (device.kind !== 'web' || prefs.get('finger'));
/** Resolves true once it was opened. There is one door, whoever asks for it. */
const door = () => (doorway ??= import('./lock.js').then((lock) => lock.door(app), () => location.reload()).then((yes) => { doorway = null; if (yes) app.opened(); mood(); return yes; }));
/** After a while away the app is closed: what was open is hidden in the same moment, and then the door comes. */
function shut() {
  if (app.closed || !closes() || Date.now() - prefs.get('left') < AWAY) return false;
  root.classList.add('closed'); document.activeElement?.blur(); app.talk.stop(); mood(); // A field that kept the keys would still send what stands in it.
  return true;
}
/** Where a tap on a notification leads: "#card=<id>" opens this card, "#chat" the newest message, "#phones" what other phones changed. */
async function arrive(place) {
  const [, what, id] = /^#(card|chat|phones)(?:=([\w-]{1,64}))?$/.exec(place) ?? [];
  if (!what || app.demo || hub.state.link === 'none') return;
  if (location.hash === place) history.replaceState(history.state, '', location.pathname + location.search);
  await doorway;
  await places.go(what === 'phones' ? what : !prefs.get('all') && !hub.state.settings?.ready ? 'home' : 'chat', {}, { instant: true }); // Without an AI only an alarm comes that way, and the first screen has the button that puts it right.
  if (!id) return;
  await loaded();
  if (await loaded(({ cards }) => cards.some((card) => card.id === id), 2500)) app.cards.show(id); // A phone that was asleep hears of it in a moment.
  else if (hub.state.link === 'online') toast('This question is over already.');
}

// ---- Connecting ----
/** Resolves when the server has sent everything the app needs, or this part of it. After so many milliseconds it gives up. */
const loaded = (is = (state) => state.loaded, ms = 0) => new Promise((done) => { const off = hub.watch((state) => { if (is(state)) { done(state); queueMicrotask(() => off()); } }); if (ms) setTimeout(() => { off(); done(null); }, ms); });
let mine = null; // The id of this phone on the server it talks to.
function open(saved, kept) {
  app.demo = false; mine = saved.deviceId;
  hub.connect((onLink, onMessage) => new Connection(saved, onLink, onMessage), { kept, hubName: saved.hubName, https: saved.origin.startsWith('https:'), own: saved.own });
}
/** A server that was given another name is called by it, also when it is offline the next time the app starts. */
hub.follow((state) => state.hubName, async (hubName) => {
  if (app.demo || !hub.state.loaded) return;
  const saved = await device.saved.get('hub');
  if (saved?.deviceId === mine && saved.hubName !== hubName && hub.state.link === 'online' && hub.state.hubName === hubName) device.saved.set('hub', { ...saved, hubName });
});
/** Uses a pairing link. Resolves once the connection stands, or rejects with a sentence for the person. */
async function connectTo(text) {
  const link = parsePairLink(text);
  // In a browser every server has its own app, so another one is opened there.
  if (link && device.kind === 'web' && link.origin !== location.origin) {
    if (!(await sure(link, true))) throw new Error('That is another server, and its page was not opened.');
    location.assign(text.trim());
    return new Promise(() => {});
  }
  const old = await device.saved.get('hub'), saved = await pair(text, device.phoneName());
  await device.saved.set('hub', saved);
  await device.saved.remove('kept');
  prefs.set('finger', false); prefs.set('offered', false); opened = Date.now(); // A new pairing begins without a finger key, so it is offered once more.
  open(saved);
  await loaded();
  const own = hub.own(device.phoneName());
  if (own) device.saved.set('hub', { ...saved, own });
  if (old?.origin === saved.origin) question().then(({ replaceEntry }) => replaceEntry(hub, old.deviceId, saved.deviceId)).catch(() => {});
}
/** Goes in after connecting. The first screen needs no AI, so nobody has to choose one before they have seen what Beeko does. */
function enter(how) { return places.go(hub.state.settings?.ready || !prefs.get('all') ? 'home' : 'ai', {}, { under: 'all', kind: 'fade', ...how }); }
/** The app without a server. scene: how it starts, see demo.js. */
async function startDemo({ scene, how } = {}) {
  const { Pretend } = await import('./demo.js');
  app.demo = true;
  hub.connect((onLink, onMessage) => new Pretend({ scene }, onLink, onMessage), { hubName: 'atlas' });
  await loaded();
  return how === false ? null : enter(how);
}
/** Ends the demo, or forgets the server, and starts again from the beginning. */
async function leave({ note, tell = false } = {}) {
  const demo = app.demo, saved = demo && await device.saved.get('hub');
  app.talk.stop();
  if (tell && !demo) hub.unpair();
  hub.leave();
  app.demo = false; app.draft = ''; app.about = null;
  if (saved) {
    open(saved, (await device.saved.get('kept')) ?? []);
    const closed = shut(), first = await places.go('home', {}, { under: 'all', instant: closed }); // As in start(): the demo is no way past the door.
    if (closed) door();
    return first;
  }
  if (!demo) { await device.saved.remove('hub'); await device.saved.remove('kept'); await device.saved.remove('mind'); prefs.set('finger', false); keysOf().then(({ forgetKeys }) => forgetKeys()).catch(() => {}); }
  return places.go('welcome', { note }, { under: 'all' });
}
/** A pairing link this page was opened with. Its secret leaves the address bar at once. */
function openedLink() {
  if (!location.hash.startsWith('#pair=')) return null;
  const link = `${location.origin}/${location.hash}`;
  history.replaceState(history.state, '', location.pathname + location.search);
  return link;
}
/** Asks whether this phone may go to the server a link leads to. page: its own page would be opened. */
async function sure(link, page = false) {
  if (!app.demo && hub.state.link === 'connecting') await Promise.race([loaded(), wait(2500)]); // At the start it is not known yet whether the own server is there.
  const { askFirst, questionOf } = await question(), saved = await device.saved.get('hub');
  const asked = questionOf(link.origin, { own: saved && { origin: saved.origin, online: hub.state.link === 'online' }, name: app.computer ? hub.state.hubName : null, demo: app.demo, page });
  if (!asked.error) return askFirst(app, asked);
  toast(asked.error, { bad: true });
  return false;
}
/** A link that came from outside. It never takes the place of a server that works without asking. On a phone any other app
 *  can send one, so there it always asks. */
let asking = false;
async function follow(link, ask = false) {
  if (asking) return; // One question at a time, however many links another app opens.
  await doorway;
  if (app.computer || ask) {
    const to = parsePairLink(link);
    if (!to) return void toast('That link does not lead to a server.', { bad: true });
    asking = true;
    try { if (!(await sure(to))) return; } finally { asking = false; }
  }
  places.go('handshake', { link }, { under: 'all' });
}
addEventListener('hashchange', () => { const link = openedLink(); if (link) follow(link); else arrive(location.hash); });

// ---- The keyboard, waking up, going back ----
const view = globalThis.visualViewport;
function fitKeyboard() {
  if (!view || view.scale > 1.01) return;
  const typing = document.activeElement?.matches?.('input, textarea') && view.height < screen.height * 0.72 && matchMedia('(pointer: coarse)').matches;
  root.style.setProperty('--tall', `${Math.round(view.height)}px`);
  root.style.translate = view.offsetTop > 1 ? `0 ${Math.round(view.offsetTop)}px` : '';
  root.classList.toggle('typing', Boolean(typing));
}
view?.addEventListener('resize', fitKeyboard);
view?.addEventListener('scroll', fitKeyboard);
/** When an open app was left. The demo never counts, and neither does the time before the start has its server: with it shut() decides at once. */
device.onsleep(() => { if (closes() && !app.closed) prefs.set('left', Date.now()); hub.looking(false); });
device.onwake(() => { hub.wake(); if (shut()) door(); hub.looking(!app.closed); });
addEventListener('online', () => hub.wake());
device.onback(() => places.back());

// ---- Which place first ----
async function start() {
  const link = openedLink(), saved = await device.saved.get('hub'), name = ask.get('place');
  if (ask.has('demo')) {
    await startDemo({ scene: ask.get('scene') ?? undefined, how: false });
    const alone = ['welcome', 'connect', 'scan', 'handshake', 'ai'].includes(name);
    await places.go(alone ? name : 'home', {}, { under: 'all', instant: true }); // Never with a link from the address: it would lead away without a question.
    if (table[name] && !alone && name !== 'home') await places.go(name, {}, { instant: !ask.has('move') });
    for (const text of ask.getAll('say')) hub.say(text);
    if (ask.has('talk')) app.talk.start(ask.get('talk') || 'panel');
  } else if (link && !saved) await places.go('handshake', { link }, { instant: true });
  else if (!saved) await places.go(['connect', 'scan'].includes(name) ? name : 'welcome', {}, { instant: true });
  else {
    open(saved, (await device.saved.get('kept')) ?? []);
    const closed = shut(); // Before the first place stands.
    await places.go('home', {}, { instant: true });
    if (closed) door(); // It comes a moment later than the places below, so it lies over all of them.
    if (link) follow(link); else if (/^#(card|chat|phones)/.test(location.hash)) arrive(location.hash); else if (prefs.get('all') && Date.now() - prefs.get('last') < AGE) places.go('chat', {}, { instant: true });
    if (prefs.get('awaited')) import('./voice-first.js').then(({ waitForVoice }) => waitForVoice(app)); // The app was closed while the voice was on its way to the server.
    // Paired, but the AI was never chosen.
    loaded().then(async (state) => { await doorway; if (prefs.get('all') && !state.settings.ready) places.go('ai', {}, { under: 'all', kind: 'fade' }); });
  }
}
if (globalThis.beekoManual || ask.has('demo')) window.beeko = app;
fitKeyboard();
await start();
window.ready = true;
device.onlink((link) => follow(link, true));
if (closes()) import('./lock.js').catch(() => {}); // It has to be there when the server is not.
for (const touch of ['pointerdown', 'keydown']) addEventListener(touch, isQuiet, { once: true, capture: true });
setTimeout(() => (globalThis.requestIdleCallback ? requestIdleCallback(isQuiet, { timeout: 2000 }) : isQuiet()), QUIET_MS);
quiet.then(() => { app.cards.load(); app.talk.load().catch(() => {}); import('./push.js').then(({ ringing }) => ringing(app)).catch(() => {}); question().catch(() => {}); });
