// The screen of a Linux desktop with Wayland. There a program sees neither the mouse nor the windows of others, so nothing is done with the mouse: buttons are pressed and fields are filled through the
// programs themselves (AT-SPI), and only what needs a key goes through the portal of the desktop, which asks the person once at the screen.
import { connect } from 'node:net';
import { join } from 'node:path';
import { PlainError } from '../checks.js';
import { Bus } from './dbus.js';
import { Linux } from './linux.js';
import { isTried, now, Person, sleep } from './others.js';
import { activeIn, apps, focus, openTree, press, tidy } from './tree.js';
import { KEYS, Screen } from './x11.js';

/** @typedef {import('./linux.js').Eyes} Eyes */

const PIECE = 8;           // Signs that are typed between two looks at the window in front.
const ASK_MS = 45_000;     // So long a step waits for the yes at the screen. The question stays there afterwards.
const CALM_MS = 700, CALM_MOST_MS = 10_000; // Whoever said yes there still has a hand on the mouse.
const HELD = { ctrl: 0xffe3, shift: 0xffe1, alt: 0xffe9 };
const symbolOf = (sign) => { const code = sign.codePointAt(0); return code === 10 ? KEYS.Enter : code === 9 ? KEYS.Tab : code < 0x100 ? code : 0x01000000 + code; };

// ---- When the person last did something ----

const IDLE = 'org.gnome.Mutter.IdleMonitor';
/** GNOME says how long nobody has touched mouse or keys. */
async function gnomeIdle(bus) {
  const ask = async () => { const at = now(), [ms] = await bus.call(IDLE, '/org/gnome/Mutter/IdleMonitor/Core', IDLE, 'GetIdletime'); return at - ms; };
  await ask();
  return { last: ask, close() {} };
}

const TICK = 10; // Milliseconds without a touch until the desktop says that nobody is there.
/** Other desktops say it to a Wayland client that has no window: once when nobody touches anything any more, and once when somebody does. */
export async function waylandIdle(path) {
  const socket = connect({ path });
  await new Promise((resolve, reject) => { socket.once('connect', resolve).once('error', reject); });
  let rest = Buffer.alloc(0), touched = now(), isActive = true, gone = false;
  const found = {}, word = (text) => { const bytes = Buffer.from(`${text}\0`), out = Buffer.alloc(4 + ((bytes.length + 3) & ~3)); out.writeUInt32LE(bytes.length); bytes.copy(out, 4); return out; };
  const u32 = (...values) => Buffer.from(new Uint32Array(values).buffer), send = (id, op, ...parts) => { const body = Buffer.concat(parts); socket.write(Buffer.concat([u32(id, ((body.length + 8) << 16) | op), body])); };
  const [REGISTRY, SYNC, SEAT, NOTIFIER, WATCH, READY] = [2, 3, 4, 5, 6, 7], waiting = new Map();
  const heard = (id, op, body) => {
    if (id === REGISTRY && op === 0) { const size = body.readUInt32LE(4); found[body.toString('utf8', 8, 7 + size)] ??= { name: body.readUInt32LE(0), version: body.readUInt32LE(8 + ((size + 3) & ~3)) }; }
    else if (waiting.has(id)) waiting.get(id)();
    else if (id === WATCH) { isActive = op === 1; touched = now() - (isActive ? 0 : TICK); }
    else if (id === 1 && op === 0) socket.destroy(); // An error, and after one the line is of no use.
  };
  socket.on('data', (data) => {
    rest = Buffer.concat([rest, data]);
    while (rest.length >= 8) { const size = rest.readUInt32LE(4) >>> 16; if (size < 8) return void socket.destroy(); if (rest.length < size) return; heard(rest.readUInt32LE(0), rest.readUInt32LE(4) & 0xffff, rest.subarray(8, size)); rest = rest.subarray(size); }
  }).on('close', () => { gone = true; for (const done of waiting.values()) done(); });
  const round = (id) => { send(1, 0, u32(id)); return new Promise((resolve) => { const timer = setTimeout(resolve, 3000); waiting.set(id, () => { clearTimeout(timer); waiting.delete(id); resolve(); }); }); };
  send(1, 1, u32(REGISTRY));
  await round(SYNC);
  const { wl_seat: seat, ext_idle_notifier_v1: notifier } = found;
  if (gone || !seat || !notifier) { socket.destroy(); return null; }
  const version = Math.min(notifier.version, 2);
  send(REGISTRY, 0, u32(seat.name), word('wl_seat'), u32(1, SEAT));
  send(REGISTRY, 0, u32(notifier.name), word('ext_idle_notifier_v1'), u32(version, NOTIFIER));
  send(NOTIFIER, version > 1 ? 2 : 1, u32(WATCH, TICK, SEAT)); // The second one also counts while a film keeps the screen awake.
  await round(READY);
  if (gone) return null;
  return { last: async () => { if (gone) throw new Error('The desktop is gone.'); return isActive ? now() : touched; }, close: () => socket.destroy() };
}

// ---- The portal ----

const PORTAL = 'org.freedesktop.portal.Desktop', DESKTOP = '/org/freedesktop/portal/desktop', REMOTE = 'org.freedesktop.portal.RemoteDesktop', KEYBOARD = 1, UNTIL_TAKEN_BACK = 2;
const NO_KEYS = 'This desktop lets no program press keys. I can press buttons and fill in fields here, but not this.';

/** The keyboard of the desktop, lent by the portal after a yes at the screen. */
export class Portal {
  #session = null; #asked = null; #answers = new Map(); #serial = 0;
  onClose = () => {};
  /** @param {{ word: () => string|null, keep: (word: string|null) => void }} memory the word that the portal gives back, so that it does not ask again */
  constructor(memory) { this.memory = memory; }

  /** @returns {Promise<void>} once keys may be pressed */
  async ready(signal) {
    if (this.#session) return;
    this.#asked ??= this.#ask().finally(() => { this.#asked = null; });
    const asked = this.#asked;
    asked.catch(() => {}); // A step that was stopped does not wait for it any more.
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new PlainError('Not done. For this step the desktop asks on the screen of this machine whether Beeko may use the keyboard, and nobody has answered yet. Somebody has to say yes there once.')), ASK_MS);
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    try { await Promise.race([asked, late]); } finally { clearTimeout(timer); }
  }
  get isReady() { return Boolean(this.#session); }

  async #ask() {
    const bus = this.bus = await Bus.open();
    try {
      const types = await bus.get(PORTAL, DESKTOP, REMOTE, 'AvailableDeviceTypes').catch(() => 0), [owner] = await bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'GetNameOwner', 's', [PORTAL]).catch(() => []);
      if (!(types & KEYBOARD)) throw new PlainError(`Not done. ${NO_KEYS}`);
      bus.onSignal = ({ 1: path, 3: name, 7: from }, values) => {
        if (from !== owner) return;
        if (name === 'Response') { const answer = this.#answers.get(path); if (answer?.resolve) answer.resolve(values); else this.#answers.set(path, { values }); }
        if (name === 'Closed' && path === this.#session) this.close(); // The person ended it at the screen.
      };
      await bus.match("type='signal',interface='org.freedesktop.portal.Request'");
      await bus.match("type='signal',interface='org.freedesktop.portal.Session'");
      await bus.call(PORTAL, DESKTOP, 'org.freedesktop.host.portal.Registry', 'Register', 'sa{sv}', ['beeko', []]).catch(() => {}); // Newer portals want to know who asks. Older ones do not have it.
      const [, made] = await this.#request('CreateSession', 'a{sv}', [[['session_handle_token', ['s', `beeko${process.pid}`]]]]), session = made?.session_handle, word = this.memory.word();
      if (!session) throw new PlainError(`Not done. ${NO_KEYS}`);
      await this.#request('SelectDevices', 'oa{sv}', [session, [['types', ['u', KEYBOARD]], ['persist_mode', ['u', UNTIL_TAKEN_BACK]], ...(word ? [['restore_token', ['s', word]]] : [])]]);
      const [code, given] = await this.#request('Start', 'osa{sv}', [session, '', []]);
      this.memory.keep(given?.restore_token || null); // Each word is good for one time only.
      if (code !== 0) throw new PlainError('Not done. For this step the desktop asked on the screen of this machine whether Beeko may use the keyboard, and the answer was no.');
      if (!(given.devices & KEYBOARD)) throw new PlainError('Not done. The keyboard was not among what was allowed at the screen of this machine.');
      this.#session = session;
      bus.onClose = () => { if (this.#session) this.close(); };
    } catch (error) { bus.close(); throw error instanceof PlainError ? error : new PlainError(`Not done. ${NO_KEYS}`); }
  }
  /** Asks the portal for something and waits for its answer, which comes as a signal of its own, for as long as the person needs. */
  async #request(method, signature, args) {
    const token = `beeko${process.pid}_${++this.#serial}`;
    args.at(-1).push(['handle_token', ['s', token]]);
    const [path] = await this.bus.call(PORTAL, DESKTOP, REMOTE, method, signature, args, 20_000), early = this.#answers.get(path);
    const [code, all] = early?.values ?? await new Promise((resolve, reject) => { this.#answers.set(path, { resolve }); this.bus.onClose = () => reject(new Error('The bus is gone.')); });
    this.#answers.delete(path);
    return [code, Object.fromEntries(all)];
  }
  /** @param {number} sign as X11 counts them @param {boolean} down */
  press(sign, down) { return this.bus.call(PORTAL, DESKTOP, REMOTE, 'NotifyKeyboardKeysym', 'oa{sv}iu', [this.#session, [], sign, down ? 1 : 0]); }
  close() { const was = this.#session; this.#session = null; this.bus?.close(); if (was) this.onClose(); }
}

// ---- What tree.js does not need elsewhere ----

const FACE = 'org.a11y.atspi.', A = `${FACE}Accessible`, ACTIVE = 1, SHOWING = 25, VERTICAL = 29, SCROLL_BAR = 48;
const isIn = (states, bit) => Boolean(((states[bit >> 5] ?? 0) >>> (bit & 31)) & 1);
const childrenOf = async (bus, to, path) => (await bus.call(to, path, A, 'GetChildren').catch(() => [[]]))[0];
const statesOf = async (bus, to, path) => (await bus.call(to, path, A, 'GetState').catch(() => [[]]))[0];

/** The windows of a program that can be seen. */
async function windowsOf(bus, { to, path }) {
  const all = await Promise.all((await childrenOf(bus, to, path)).map(async ([at, where]) => { const states = await statesOf(bus, at, where); return (isIn(states, SHOWING) || isIn(states, ACTIVE)) && { path: where, name: tidy(await bus.get(at, where, A, 'Name').catch(() => '')) }; }));
  return all.filter(Boolean);
}
/** Selects a row without opening it, which its own action would do. */
async function select(bus, { to, path }) {
  const [parent, index] = await Promise.all([bus.get(to, path, A, 'Parent'), bus.call(to, path, A, 'GetIndexInParent').then(([one]) => one)]).catch(() => []);
  if (!parent || index < 0) return false;
  return bus.call(...parent, `${FACE}Selection`, 'SelectChild', 'i', [index]).then(([did]) => did, () => false);
}
/** The bar at the side of a window that can be turned. */
async function sideBar(bus, window) {
  for (let row = [[window.to, window.path]], seen = 0; row.length && seen < 800; seen += row.length) {
    const found = await Promise.all(row.map(async ([to, path]) => {
      const states = await statesOf(bus, to, path);
      if (path !== window.path && !isIn(states, SHOWING)) return null;
      const [role] = await bus.call(to, path, A, 'GetRole').catch(() => [0]);
      if (role !== SCROLL_BAR || !isIn(states, VERTICAL)) return { below: await childrenOf(bus, to, path) };
      const [at, least, most] = await Promise.all(['CurrentValue', 'MinimumValue', 'MaximumValue'].map((name) => bus.get(to, path, `${FACE}Value`, name).catch(() => NaN)));
      return most > least ? { bar: { to, path, at, least, most } } : { below: [] };
    })), one = found.find((it) => it?.bar);
    if (one) return one.bar;
    row = found.flatMap((it) => it?.below ?? []);
  }
  return null;
}

// ---- What stands for the mouse and the keys ----

/** What Linux needs from a screen, without a place for anything: there is no mouse here. */
class Desk {
  width = 0; height = 0;
  onPerson = () => {}; onClick = () => {}; onCovered = () => {}; onClose = () => {};

  constructor({ bus, idle, portal, notice }) {
    Object.assign(this, { bus, idle, portal, notice, person: new Person(idle.last) });
    if (notice) { this.width = notice.width; this.height = notice.height; this.root = notice.root; notice.onClick = (window) => this.onClick(window); notice.onCovered = (window) => this.onCovered(window); }
  }

  // Windows
  async windows() { return (await Promise.all((await apps(this.bus)).map(async (app) => (await windowsOf(this.bus, app)).map(({ path, name }) => ({ id: `${app.to}${path}`, pid: app.pid, title: name, kind: '' }))))).flat(); }
  /** The one window that has the keys. Each program says it of itself, so when two say it, nobody knows. */
  async front() {
    const found = (await Promise.all((await apps(this.bus)).map(async (app) => { const path = await activeIn(this.bus, app).catch(() => null); return path && { id: `${app.to}${path}`, pid: app.pid }; }))).filter(Boolean);
    return found.length === 1 ? found[0] : null;
  }
  async at() { return null; }
  async placeOf() { return null; }

  // The person
  async settle() { this.person.settle(); }
  forget() { this.person.forget(); }
  moved() { return this.person.moved(); }

  // Keys
  /** Gets the keyboard. Whoever says yes at the screen uses the mouse for it, so for that time the mouse stops nothing. */
  async lend(signal) { if (!this.portal.isReady) await this.person.let(() => this.portal.ready(signal), CALM_MS, CALM_MOST_MS); }
  async #tap(sign, held = []) {
    const down = [];
    try { for (const one of [...held.map((name) => HELD[name]), sign]) { down.push(one); await this.portal.press(one, true); } } finally { for (const one of down.reverse()) await this.portal.press(one, false).catch(() => {}); }
  }
  /** Presses something in one go when nobody is at the mouse and sure() says yes. */
  async #do(sure, work) { return !await this.moved() && await sure() && await this.person.own(work) !== 'moved'; }
  async key({ held, key }, sure) { await this.lend(); return this.#do(sure, () => this.#tap(KEYS[key] ?? symbolOf(key), held)); }
  /** Like Screen.type(): how many signs were typed. A line break is Shift with Enter, because Enter alone sends in many programs. */
  async type(text, { sure, arrived, signal }) {
    const all = [...text.replace(/\r\n?/g, '\n')];
    await this.lend(signal);
    for (let done = 0; done < all.length;) {
      signal?.throwIfAborted();
      const piece = all.slice(done, done ? done + PIECE : 1);
      if (!await this.#do(sure, async () => { for (const sign of piece) await this.#tap(symbolOf(sign), sign === '\n' ? ['shift'] : []); })) return done;
      done += piece.length;
      if (done === 1 && arrived && !await arrived()) return done;
    }
    return all.length;
  }

  // The notice. Only a program of the old kind may put a window above the others, and most desktops still have room for those.
  property(...args) { return this.notice ? this.notice.property(...args) : null; }
  show(picture) { return this.notice.show(picture); }
  lift(window) { this.notice?.lift(window); }
  hide(window) { this.notice?.hide(window); }
  close() { this.idle.close(); this.portal.close(); this.notice?.close(); }
}

const TURN = 0.15; // So much of the whole way one step of the wheel goes, when a window does not say how high it is.
const FAR = 'lies behind another window, and this desktop lets no program bring one to the front. Somebody has to click on it once.';

/** @implements {Eyes} */
export class Wayland extends Linux {
  static fits = ({ store } = {}) => process.platform === 'linux' && Boolean(process.env.WAYLAND_DISPLAY) && isTried(store);
  /** @param {any} parts the word of the portal is kept in the log of this server, which only it can read */
  static async open(parts) {
    const { bus, own } = await openTree(), end = () => { bus.close(); own?.close(); };
    try {
      const { XDG_RUNTIME_DIR: folder = '', WAYLAND_DISPLAY: name = '' } = process.env;
      const idle = await gnomeIdle(own).catch(() => waylandIdle(name.startsWith('/') ? name : join(folder, name)).catch(() => null));
      if (!idle) throw new PlainError('this desktop does not tell whether somebody is at the mouse, and then I could not stop when the person takes it.');
      const portal = new Portal({ word: () => parts?.log.state('screen:portal') ?? null, keep: (word) => parts?.log.setState('screen:portal', word) });
      const notice = process.env.DISPLAY ? await Screen.open().catch(() => null) : null;
      return new Wayland({ bus, own, hands: new Desk({ bus, idle, portal, notice }) });
    } catch (error) { end(); throw error; }
  }
  #behind = null; #toast = 0;

  async programs() {
    const all = await super.programs();
    for (const app of all) if (app.exe.endsWith('/xdg-dbus-proxy')) app.boxed = true; // Flatpak lets only this one speak for a program in it.
    return all;
  }

  /** A window that cannot come to the front is used where it is, as long as the same one stays in front of it. */
  async isInFront(app, window) {
    if (await super.isInFront(app, window)) { this.#behind = null; return true; }
    const behind = this.#behind;
    return behind?.app === app.id && behind.window === window.path && (await this.front())?.id === behind.front;
  }
  async raise(app, window) {
    if (!window) return (await this.front())?.pid === app.pid;
    this.#behind = null;
    await focus(this.bus, window);
    for (let i = 0; i < 15; i++) { if (await super.isInFront(app, window)) return true; await sleep(50); }
    this.#behind = { app: app.id, window: window.path, front: (await this.front())?.id };
    return true;
  }
  async #needsFront(app) { if (this.#behind?.app === app.id) throw new PlainError(`Not done. ${app.name} ${FAR}`); }

  async click(app, part, how) {
    if (await this.moved()) return 'moved';
    if (/^(?:row|icon)$/.test(part.kind) && (await select(this.bus, part) || await focus(this.bus, part))) return 'did';
    if (this.#behind?.app === app.id && !/^(?:field|password|number|slider)$/.test(part.kind)) { if (await press(this.bus, part)) return 'did'; await this.#needsFront(app); }
    return super.click(app, part, how);
  }
  async key(app, combo) { await this.#needsFront(app); return super.key(app, combo); }
  async scroll(app, { window }, ticks) {
    if (await this.moved()) return 'moved';
    const bar = await sideBar(this.bus, window);
    if (!bar) return 'none';
    const to = Math.max(bar.least, Math.min(bar.most, bar.at + (bar.most - bar.least) * TURN * Math.sign(ticks)));
    return await this.bus.set(bar.to, bar.path, `${FACE}Value`, 'CurrentValue', 'd', to).then(() => true, () => false) ? 'did' : 'none';
  }

  /** Without room for a window above the others, the desktop itself shows a message with "Stop". */
  async show(name, stopped) {
    if (this.hands.notice) return super.show(name, stopped);
    this.hide();
    const { own } = this;
    own.onSignal = ({ 3: what }, [id, button]) => { if (what === 'ActionInvoked' && id === this.#toast && button !== 'x') stopped(); };
    await own.match("type='signal',interface='org.freedesktop.Notifications',member='ActionInvoked'");
    [this.#toast] = await own.call('org.freedesktop.Notifications', '/org/freedesktop/Notifications', 'org.freedesktop.Notifications', 'Notify', 'susssasa{sv}i',
      ['Beeko', 0, '', `Beeko is using ${name}.`, 'Moving the mouse stops it too.', ['stop', 'Stop'], [['urgency', ['y', 2]], ['resident', ['b', true]]], 0]);
  }
  hide() {
    super.hide();
    if (this.#toast) this.own.call('org.freedesktop.Notifications', '/org/freedesktop/Notifications', 'org.freedesktop.Notifications', 'CloseNotification', 'u', [this.#toast]).catch(() => {});
    this.#toast = 0;
  }
}
