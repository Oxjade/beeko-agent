// The programs on the screen of this machine. Keeper holds the yes for one program, the numbers of its buttons, and what is going on right now, and ends it as soon as the person takes the mouse.
import { PlainError } from '../checks.js';
import { nameOf } from '../machines/joined.js';
import { definitions } from './definitions.js';
import { Linux } from './linux.js';
import { Mac } from './mac.js';
import { notTried } from './others.js';
import { refusal, USE_MS } from './rules.js';
import { screenDo, screenLook } from './tools.js';
import { View } from './view.js';
import { Wayland } from './wayland.js';
import { Windows } from './windows.js';

/** @typedef {import('../tools/index.js').Here} Here */
/** @typedef {import('../run.js').Run} Run */
/** @typedef {import('./linux.js').Eyes} Eyes */
/** @typedef {import('./linux.js').Program} Program */

const WATCH_MS = 50;       // How often it looks where the mouse is.
const STILL_MS = 700, PATIENCE_MS = 15_000; // The mouse has to rest so long before the first step, and Beeko waits so long for it.
const IDLE_MS = 60_000;    // Without anybody who looks, the line to the screen is closed.
const AHEAD = 200;         // Numbers that are taken out of the book at once.
const MOST_KNOWN = 5000;
const SYSTEMS = [Linux, Wayland, Windows, Mac];

/** What ended the use, for the AI. */
const ENDED = {
  mouse: 'The person took the mouse or a key, and that stops everything on the screen.', button: 'The person pressed Stop on the screen.', phone: 'The person pressed Stop on the phone.',
  window: 'A window of another program came to the front, and I do not press anything there.', gone: 'The line to the screen broke.',
  line: 'The line to the server broke.', may: 'From now on this machine only lets me look.',
};
const NOT_AGAIN = 'Do not use the screen again before the person writes to you. Say what is done and what is left.';
/** The sentence for one of the reasons above, and nothing for any other word. */
export const sayEnded = (why) => (Object.hasOwn(ENDED, why ?? '') ? `${ENDED[why]} ${NOT_AGAIN}` : undefined);
/** Pages of the app that are open on this very machine. The app of the phone calls itself https://localhost, so that is not one of them. */
const OWN_PAGE = /^(?:beeko:\/\/|http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d)/; // Without a port it is the app on an Android phone.

export class Keeper {
  /** @type {Eyes|null} */ eyes = null;
  /** What is going on: { app, run, stop, steps, timer }. */ use = null;
  /** Why the screen cannot be reached, when somebody has to do something at the machine. */ problem = null;
  /** For the phones that watch. It goes to whoever onView gives it to. */ view = new View((message) => this.onView(message)); onView = (message) => this.show(message); #watching = new Map();
  #opening = null; #idle = null; #line = Promise.resolve(); #yes = new Map(); #seen = new Map(); #past = new Map(); #ended = new WeakMap(); #numbers = new Map(); #next = 0; #booked = 0; #looking = false;

  /** @param {any} parts @param {{ system?: { fits: (parts: any) => boolean, open: (parts: any) => Promise<Eyes> }, still?: number, patience?: number }} [stand] for tests */
  constructor(parts, stand) {
    const { platform, net } = parts;
    /** Decided once, so that the prompt stays the same. A hub in a test never touches the real screen. */
    this.system = stand?.system ?? (net.plain && !stand ? null : platform.hasScreen() ? SYSTEMS.find((one) => one.fits(parts)) : null) ?? null;
    Object.assign(this, { parts, still: stand?.still ?? STILL_MS, patience: stand?.patience ?? PATIENCE_MS, possible: Boolean(this.system) });
  }
  close() { this.#finish(); this.#let(); }

  // ---- The line to the screen ----

  /** @returns {Promise<Eyes>} */
  async open() {
    clearTimeout(this.#idle);
    if (!this.use) { this.#idle = setTimeout(() => this.#let(), IDLE_MS); this.#idle.unref(); }
    if (this.eyes) return this.eyes;
    this.#opening ??= this.system.open(this.parts).finally(() => { this.#opening = null; });
    let eyes;
    try { eyes = await this.#opening; } catch (error) { console.error('The screen cannot be used:', error.message); this.problem = error instanceof PlainError ? error.message : null; throw new PlainError(`Not done. I cannot reach the screen of this machine: ${error.message}`); }
    this.problem = null;
    this.eyes = eyes;
    eyes.onPerson = () => this.stop('mouse');
    eyes.onClose = () => { if (this.eyes === eyes) { this.stop('gone'); this.#let(); } };
    return eyes;
  }
  #let() { clearTimeout(this.#idle); const { eyes } = this; this.eyes = null; eyes?.close(); }
  /** One step after the other: there is one mouse. @template T @param {() => Promise<T>} work @returns {Promise<T>} */
  async work(work) {
    const before = this.#line;
    let next;
    this.#line = new Promise((done) => { next = done; });
    await before;
    try { return await work(); } finally { next(); }
  }

  // ---- The yes ----

  /** Whether this program may be looked at and used in this chat. @param {Run} run @param {Program} app */
  may(run, app) { return (this.#yes.get(run.room)?.get(app.id) ?? 0) > this.parts.clock.now(); }
  /** Each program has its own yes, so work between two of them does not ask at every change. */
  grant(run, app) { this.#yes.set(run.room, new Map(this.#yes.get(run.room)).set(app.id, this.parts.clock.now() + USE_MS)); }
  takeBack() { this.#yes.clear(); }
  /** The chat was cleared, and with it what the person allowed in it. */
  forget() { if (this.use?.run.room === 'main') this.#finish(); this.#yes.delete('main'); this.#seen.delete('main'); this.#past.delete('main'); }
  isOver(run) { return run.gone || run.stop.signal.aborted || !this.parts.log.state(`open:${run.id}`); }
  /** Why nothing can be done now, or null. @param {Run} run */
  closedFor(run) {
    const why = this.#ended.get(run);
    if (why) return `Not done. ${ENDED[why]} ${NOT_AGAIN}`;
    if (run.helper) return 'Not done. A helper cannot use the screen. Write in your result what should be done there.';
    return this.use && this.use.run !== run && !this.isOver(this.use.run) ? 'Not done. Another job is using the screen right now. Do the rest first and try again later.' : null;
  }
  /** What a program is refused for as a whole, or null. @param {Program} app @param {Here} here */
  refusal(app) { return refusal(app, { me: process.getuid?.() ?? 0, has: (name) => name !== 'open_page' || Boolean(this.parts.browser?.possible) }); }

  // ---- Numbers ----

  /** The number of a part. The same part keeps it, and none is ever used twice, also after a restart. */
  numberOf(part) {
    const key = `${part.id} ${part.name}`, known = this.#numbers.get(key);
    if (known) return known;
    if (this.#numbers.size >= MOST_KNOWN) this.#numbers.clear();
    if (this.#next >= this.#booked) { this.#next = this.parts.log.state('screen:number', 0); this.#booked = this.#next + AHEAD; this.parts.log.setState('screen:number', this.#booked); }
    this.#numbers.set(key, ++this.#next);
    return this.#next;
  }
  /** What the AI saw last in this chat: { app, parts: Map of number and part, lines }. */
  seenBy(run) { return this.#seen.get(run.room); }
  saw(run, seen) { this.#seen.set(run.room, seen); }

  /** Where a system tells only what is in view, what was seen in the same window before still counts as scrolled away. @param {any[]} windows @param {any[]} parts */
  recall(run, app, windows, parts) {
    const all = this.#past.get(run.room) ?? new Map(), now = new Set(parts.map(({ id }) => id));
    for (const window of windows) {
      if (window.away) continue;
      const key = `${app.id} ${window.id ?? window.name}`, before = all.get(key) ?? new Map();
      window.away = [...before.values()].filter(({ id }) => !now.has(id)).map((part) => ({ ...part, window }));
      for (const part of parts) if (part.window === window && part.id) before.set(part.id, part);
      while (before.size > MOST_KNOWN) before.delete(before.keys().next().value);
      all.set(key, before);
    }
    this.#past.set(run.room, all);
  }

  // ---- Who watches ----

  /** A phone shows what goes on here, or stops doing that. @param {any} phone @param {boolean} on */
  watch(phone, on) {
    if (on) this.#watching.set(phone, 0); else if (!this.#watching.delete(phone)) return;
    this.#watchAll();
  }
  #watchAll() { const any = this.#watching.size > 0; this.view.watch(any); this.parts.machines?.watchScreens(any); }
  /** The next picture goes when the slowest phone has this one. */
  seen(phone, n) {
    if (!this.#watching.has(phone)) return;
    this.#watching.set(phone, n);
    if (![...this.#watching.values()].every((one) => one === n)) return;
    if (this.use) this.view.seen(n); else this.parts.machines?.seenScreens(n);
  }
  /** Only of the program that the phones have been told about. @param {object} message @param {string} [machine] the other machine that it comes from */
  show(message, machine) { const [now] = this.now(); if (now && now.machine === machine) for (const phone of this.#watching.keys()) this.parts.send(phone, { type: 'screenView', ...message }); }

  // ---- Using it ----

  /** Takes the mouse, once it rests, and says so on the screen and on every phone. @param {Program} app @param {Here} here */
  async begin(app, here) {
    if (this.use?.app.id === app.id && this.use.run === here.run) return this.use;
    this.#finish();
    const eyes = await this.open(), end = Date.now() + this.patience;
    for (let calm = 0; calm < this.still;) {
      here.signal.throwIfAborted();
      if (Date.now() > end) return null;
      await eyes.settle();
      await new Promise((done) => setTimeout(done, WATCH_MS));
      calm = await eyes.moved() ? 0 : calm + WATCH_MS;
    }
    await eyes.settle();
    const use = this.use = { app, run: here.run, stop: new AbortController(), steps: 0, timer: setInterval(() => this.#watch(), WATCH_MS) };
    clearTimeout(this.#idle);
    this.tell();
    this.view.begin(async () => eyes.picture?.(app));
    await eyes.show(app.name, () => this.stop('button'), app).catch((error) => console.error('The notice on the screen cannot be shown:', error.message)); // The phone shows it too.
    return this.use === use ? use : null;
  }
  async #watch() {
    const { use, eyes } = this;
    if (!use || this.#looking) return;
    if (this.isOver(use.run) || !this.may(use.run, use.app)) return this.#finish();
    this.#looking = true;
    try { if (await eyes.moved()) this.stop('mouse'); } catch { this.stop('gone'); } finally { this.#looking = false; }
  }
  /** Ends everything on the screen at once. @param {'mouse'|'button'|'phone'|'window'|'gone'} why */
  stop(why) {
    const { use } = this;
    if (!use) return;
    this.#ended.set(use.run, why);
    this.#yes.delete(use.run.room);
    use.stop.abort(new PlainError(`Stopped. ${ENDED[why]}`));
    this.#finish();
    this.onStop(use.run, why);
  }
  /** Somebody or something ended it before the work was done. */
  onStop = (run) => closeCards(this.parts, run);
  endedBy(run) { return sayEnded(this.#ended.get(run)); }
  #finish() {
    const { use, eyes } = this;
    if (!use) return;
    this.use = null;
    this.view.end();
    clearInterval(use.timer);
    if (!use.stop.signal.aborted) use.stop.abort(new PlainError('Stopped.'));
    if (eyes) { eyes.forget(); eyes.hide(); }
    this.tell();
    this.#idle = setTimeout(() => this.#let(), IDLE_MS);
    this.#idle.unref();
  }
  /** The screens that are in use now, also those of other machines. */
  now() { return [...(this.use ? [{ type: 'screenUse', on: true, app: this.use.app.name }] : []), ...(this.parts.machines?.screens() ?? [])]; }
  tell() { this.parts.sendAll(this.now()[0] ?? { type: 'screenUse', on: false }); }

  /** While Beeko has the mouse here, a window on this machine can only say no: it could be Beeko that presses there. @param {import('../server.js').ConnectedPhone} phone @returns {string|undefined} */
  closed(phone) {
    const { remoteAddress: from, localAddress: to } = phone.socket?._socket ?? {};
    if (!this.use || !OWN_PAGE.test(phone.page ?? '') || !(from === to || /^(?:::ffff:)?127\.|^::1$/.test(from ?? ''))) return undefined;
    return `Answer on your phone. While I use ${this.use.app.name}, a window on this screen cannot.`;
  }
}

/** Closes the open cards of a run that are about a screen: a yes to them would do nothing any more. @param {any} parts @param {Run} run @param {string} [machine] the other machine that they are about */
export function closeCards({ allow }, { id, message, job }, machine) {
  if (allow.cards().some((card) => card.about === 'screen' && card.machine === machine && (card.job ? card.job.id === job?.id : card.messageId === message.id))) allow.close(id);
}

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'screen', parts: { screen: Keeper }, definitions,
  bodies: [screenDo, screenLook].map((body) => ({ ...body, works: ({ screen }) => Boolean(screen?.possible) })),
  drawers: [{ name: 'screen', says: ({ screen, machines }) => { const others = (machines?.with('screen_look') ?? []).map(nameOf); return `press buttons and fill in fields in the programs on ${[...(screen?.possible ? ['this screen'] : []), ...others.map((name) => `the screen of ${name}`)].join(' and ') || 'this screen'}`; }, tools: ['screen_look', 'screen_do'],
    when: ['screen', 'window', 'program', 'dark mode', 'settings', 'menu', 'button', 'click', 'press', 'type into', 'bildschirm', 'fenster', 'programm', 'klick', 'klicke', 'einstellungen', 'pantalla', 'ventana', 'programa', 'écran', 'fenêtre', 'logiciel', 'schermo', 'finestra'] }],
  cannot: ({ has, mode }) => (has('screen_look') || mode === 'none' ? null : { says: has('open_item') ? `${notTried() ?? 'You cannot click or type in the programs on this screen.'} open_item still opens them.` : 'You cannot click or type in programs. That needs a PC on which the person is signed in with a screen, and this server has none.' }),
  actions: {
    screenStop: ({ screen, machines }) => { screen.stop('phone'); machines?.stopScreens(); },
    screenWatch: ({ screen }, phone, { on }) => screen.watch(phone, on), screenSeen: ({ screen }, phone, { n }) => screen.seen(phone, n),
  },
  left: ({ screen }, phone) => screen.watch(phone, false),
  sent({ screen, machines }, { type }) { if (type === 'cleared') { screen?.forget(); machines?.forgetScreens(); } },
  now: ({ screen }) => screen.now(),
};
