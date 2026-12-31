// What Windows and the Mac have in common, and with Wayland too: the look at who is at the mouse, the small program on the other side that knows the system, and the word that a system was tried on this machine.
import { spawn } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import brand from '../../../brand.json' with { type: 'json' };
import { PlainError } from '../checks.js';
import { isSecret } from '../browser/words.js';
import { isKept } from './rules.js';
import { nameFor } from './linux.js';
import { tidy } from './tree.js';

/** @typedef {import('./linux.js').Eyes} Eyes */
/** @typedef {import('./linux.js').Program} Program */
/** @typedef {import('./linux.js').Part} Part */

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => performance.now();

// ---- Was it tried here ----

/** Systems on which somebody has seen all of it work, so that no machine has to try it for itself. Whoever adds one says where it was seen. */
export const SEEN = ['wayland gnome']; // GNOME's own window manager and portal, version 46, on a screen that nobody sees: hub/test/screen-others.test.js.
const TRIED = 'screen-tried.json';
/** Which system this machine has. Two desktops on Wayland have little in common. */
export function kindOf(system = process.platform, env = process.env) {
  if (system !== 'linux') return { darwin: 'mac', win32: 'windows' }[system] ?? system;
  if (!env.WAYLAND_DISPLAY) return 'x11';
  const [desktop] = (env.XDG_CURRENT_DESKTOP ?? '').toLowerCase().split(':').filter((word) => /^(?:gnome|kde|sway|hyprland|cosmic|niri|wlroots)$/.test(word));
  return `wayland ${desktop ?? 'other'}`;
}
/** @param {import('../store.js').Store} [store] */
export const isTried = (store, kind = kindOf()) => SEEN.includes(kind) || Boolean(store?.read(TRIED, {})[kind]);
/** hub/test/screen-hand.mjs says so, after a person has seen it work. */
export const setTried = (store, kind, system) => store.write(TRIED, { ...store.read(TRIED, {}), [kind]: { system, at: Date.now() } });
export const TRY_IT = 'node hub/test/screen-hand.mjs';
/** Why the programs on this screen cannot be used, for the AI, or null when it is not about the system. */
export function notTried(store, kind = kindOf()) {
  if (kind === 'x11' || isTried(store, kind)) return null;
  const machine = { mac: 'this Mac', windows: 'this Windows PC' }[kind] ?? 'this desktop (Wayland)';
  return `You cannot click or type in the programs on this screen yet. When it is asked for, say: "I can use programs on Linux. On ${machine} it is not tried yet." The person can try it in a minute: ${TRY_IT}, typed on that machine in the folder of ${brand.name}.`;
}

// ---- Who is at the mouse ----

/** Tells the person from ourselves, on systems that only say when somebody last touched something. */
export class Person {
  #mine = null; #paused = false;
  /** @param {() => Promise<number>|number} last when mouse or keys were last touched, by whomever, on the clock of now() @param {number} quiet so many milliseconds nothing may come after something of our own. Who goes on after that is the person */
  constructor(last, quiet = 25) { this.last = last; this.pause = quiet; }
  settle() { this.#mine = now(); }
  forget() { this.#mine = null; }
  async moved() { return this.#mine !== null && !this.#paused && await this.last() > this.#mine + 4; }
  /** @returns {Promise<boolean>} false when it does not get quiet */
  async isQuiet(ms = this.pause, most = 500 + ms) {
    for (const end = now() + most; now() < end; await sleep(5)) if (now() - await this.last() >= ms) return true;
    return false;
  }
  /** Something of our own with mouse or keys. @template T @param {() => Promise<T>} work @returns {Promise<T|'moved'>} */
  async own(work) {
    if (this.#paused) return work();
    if (await this.moved()) return 'moved';
    this.#paused = true;
    try {
      let did, wrong = null;
      try { did = await work(); } catch (error) { wrong = error; }
      if (await this.isQuiet()) this.settle(); else { this.#mine = -Infinity; did = 'moved'; } // After that moved() says yes until somebody settles.
      if (wrong) throw wrong;
      return did;
    } finally { this.#paused = false; }
  }
  /** While the person has to do something at the screen themselves, the mouse stops nothing. */
  async let(work, calm, most) {
    const was = this.#mine;
    this.#paused = true;
    try { const did = await work(); await this.isQuiet(calm, most); return did; } finally { this.#paused = false; if (was !== null) this.settle(); }
  }
}

// ---- The small program on the other side ----

const START_MS = 30_000, ANSWER_MS = 10_000, ALIVE_MS = 30_000;
/** Everything beyond ASCII as \uXXXX, so that no language of a terminal can change it on the way. */
const line = (value) => `${JSON.stringify(value).replace(/[\u007f-\uffff]/g, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`;

/** A program that stays open. It gets one line of JSON for each question and gives one back. What is typed or looked for only ever goes in there as data, never into its command. */
export class Helper {
  #child; #waiting = new Map(); #ids = 0; #rest = ''; #closed = false; #talk = ''; #timer = null; #heard = now();
  onEvent = () => {}; onClose = () => {};
  get closed() { return this.#closed; }

  /** @param {[string, ...string[]]} command @param {any} [first] what it reads before everything else, such as its own code */
  constructor([program, ...args], first) {
    const child = this.#child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    child.on('error', (error) => { this.#talk = error.message; this.#gone(); }).on('close', () => this.#gone());
    child.stdin.on('error', () => {}); // "close" follows.
    child.stderr.setEncoding('utf8').on('data', (text) => { this.#talk = (this.#talk + text).slice(-2000); });
    child.stdout.setEncoding('utf8').on('data', (text) => this.#read(text));
    if (first) child.stdin.write(line(first));
  }
  get pid() { return this.#child.pid; }
  #read(text) {
    this.#heard = now();
    const lines = (this.#rest + text).split('\n');
    this.#rest = lines.pop();
    for (const one of lines) {
      let said;
      try { said = JSON.parse(one); } catch { continue; } // Something that the system printed on its own.
      if (said.event) { this.onEvent(said); continue; }
      const asked = this.#waiting.get(said.id);
      this.#waiting.delete(said.id);
      if (!asked) continue;
      clearTimeout(asked.timer);
      if (said.no) asked.reject(new PlainError(said.no));
      else if (said.wrong) { console.error(`The program for the screen: ${said.wrong}`); asked.reject(new PlainError('Not done. The system of this machine did not let me do this.')); }
      else asked.resolve(said.ok);
    }
  }
  /** @returns {Promise<any>} */
  ask(does, more = {}, ms = ANSWER_MS) {
    if (this.#closed) return Promise.reject(new PlainError('Not done. The line to the screen broke.'));
    const id = ++this.#ids;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.#waiting.delete(id); reject(new PlainError('Not done. The screen of this machine does not answer right now. Try it once more in a moment.')); }, ms);
      this.#waiting.set(id, { resolve, reject, timer });
      this.#child.stdin.write(line({ id, does, ...more }));
    });
  }
  /** Whoever asks first waits longer: it has to build itself. From then on it says every second that it lives, and one that is silent is ended. */
  async ready(more) {
    const said = await this.ask('hello', more, START_MS);
    this.#timer = setInterval(() => { if (now() - this.#heard > ALIVE_MS) this.close(); }, 1000).unref();
    return said;
  }
  #gone() {
    if (this.#closed) return;
    this.#closed = true;
    clearInterval(this.#timer);
    if (this.#talk.trim()) console.error(`The program for the screen said: ${this.#talk.trim().slice(-600)}`);
    for (const { reject, timer } of this.#waiting.values()) { clearTimeout(timer); reject(new PlainError('Not done. The line to the screen broke.')); }
    this.#waiting.clear();
    this.onClose();
  }
  close() { this.#child.stdin.end(); this.#child.kill(); this.#gone(); }
}

// ---- A picture that every system can show ----

/** The notice as a PNG with round ends, from what notice.js draws. */
export function png({ width, height, pixels, rows }) {
  const raw = Buffer.alloc((width * 4 + 1) * height), piece = (name, data) => { const head = Buffer.alloc(4), body = Buffer.concat([Buffer.from(name, 'latin1'), data]), tail = Buffer.alloc(4); head.writeUInt32BE(data.length); tail.writeUInt32BE(crc32(body)); return Buffer.concat([head, body, tail]); };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const from = (y * width + x) * 4, to = y * (width * 4 + 1) + 1 + x * 4, [start, wide] = rows[y];
    if (x >= start && x < start + wide) { raw[to] = pixels[from + 2]; raw[to + 1] = pixels[from + 1]; raw[to + 2] = pixels[from]; raw[to + 3] = 255; }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), piece('IHDR', head), piece('IDAT', deflateSync(raw)), piece('IEND', Buffer.alloc(0))]);
}

// ---- Eyes through such a program ----

const FIELDS = new Set(['field', 'password', 'number']), TURNS = new Set(['switch', 'checkbox', 'choice', 'checkbox in a menu', 'choice in a menu']), MOUSE = new Set(['row', 'icon']);
const RUNS_CODE = /^(?:pythonw?[\d.]*|node|bun|deno|javaw?|ruby|perl|php|electron)(?:\.exe)?$/i;
const isPrivate = (name) => isSecret(name) || isKept(name);
const middle = ({ x, y, width, height }) => ({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) });
const baseOf = (path) => path.split(/[/\\]/).at(-1);

/**
 * What the other side says about one thing in a window. The same for both systems, only the words in type are those of the system.
 * mark: a name for programs, the same in every language.
 * @typedef {{ id: string, deep: number, type: string, sub?: string, name?: string, mark?: string, about?: string, text?: string, length?: number, off?: boolean, focused?: boolean, selected?: boolean, on?: boolean, open?: boolean, secret?: boolean, filled?: boolean,
 *   lines?: boolean, writes?: boolean, now?: number, least?: number, most?: number, can?: string[], url?: string, x: number, y: number, width: number, height: number }} Node
 * @typedef {{ id: string, title: string, kind?: string, isActive: boolean, isModal: boolean, scrolls?: boolean, cut?: boolean, nodes: Node[] }} Window
 */

/** What stands in the windows, in the order of the screen, without what is said twice. @param {Window[]} seen @param {(node: Node) => { kind?: string, says?: boolean }} kindOfNode */
export function partsOf(seen, kindOfNode) {
  const windows = [], parts = [];
  for (const { nodes, title, isActive, isModal, scrolls, id } of seen) {
    const window = { id, path: id, name: tidy(title), role: isModal ? 'dialog' : title ? 'frame' : 'window', isActive: Boolean(isActive), isModal: Boolean(isModal), scrolls: Boolean(scrolls) };
    windows.push(window);
    let inside = []; // What the thing lies in: only its nearest neighbour above that can be used.
    for (const node of nodes) {
      inside = inside.filter(({ deep }) => deep < node.deep);
      if (node.url) (window.pages ??= []).push(node.url);
      const { kind, says } = kindOfNode(node), name = tidy(node.name || node.about), above = inside.at(-1)?.part;
      if (!kind && !says) continue;
      const secret = Boolean(node.secret) || (kind === 'field' && isPrivate(name)), text = secret ? '' : node.text ?? '';
      if (above && says) { if (!above.name) above.name = name || tidy(text); if (above.name.includes(name || tidy(text))) continue; } // The words on a button are its name already.
      const part = {
        id: node.id, kind: secret && kind ? 'password' : kind, says: Boolean(says), name, value: kind === 'number' || kind === 'slider' ? String(node.now ?? text) : tidy(text, 200), length: node.length ?? text.length, off: Boolean(node.off), secret,
        ...(secret && { filled: node.filled ?? (node.length === undefined ? undefined : node.length > 0) }), // Not every system says it.
        lines: Boolean(node.lines), focused: Boolean(node.focused), isDefault: Boolean(node.isDefault), selected: Boolean(node.selected), open: Boolean(node.open),
        ...(TURNS.has(kind) && { on: Boolean(node.on) }), least: node.least, most: node.most, role: node.type, can: node.can ?? [], place: node, window,
      };
      if (part.says && part.value === part.name) part.value = '';
      if (part.kind === 'password' && !part.secret) part.secret = true;
      const before = parts.at(-1), label = before?.says && before.window === window && !before.value ? before.name.replace(/\s*:$/, '') : '';
      if (label && !part.name && FIELDS.has(part.kind)) { // Many programs only write the name of a field in front of it.
        part.name = label;
        if (isPrivate(label)) Object.assign(part, { kind: 'password', secret: true, filled: node.length === undefined ? undefined : part.length > 0, value: '' });
      }
      if (label && part.kind && part.name.replace(/\s*:$/, '') === label) parts.pop();
      if (part.says && !part.name && !part.value) continue;
      parts.push(part);
      if (part.kind) inside.push({ deep: node.deep, part });
    }
  }
  return { windows, parts, cut: seen.some(({ cut }) => cut) };
}

/** @implements {Eyes} */
export class Far {
  onPerson = () => {}; onClose = () => {};
  left = 0; top = 0; width = 0; height = 0; scale = 1; #area; #notice = null; touched = -Infinity; #apart = Infinity;

  /** @param {Helper} helper @param {(node: Node) => { kind?: string, says?: boolean }} kindOfNode @param {() => Promise<number>|number} [last] when mouse or keys were touched last, for a system that is asked for it */
  constructor(helper, kindOfNode, last = () => this.touched) {
    Object.assign(this, { helper, kindOfNode, person: new Person(last, 80) });
    helper.onEvent = (said) => this.heard(said);
    helper.onClose = () => this.onClose();
  }
  /** What the other side said about the screen when it began. area: what the bars of the desktop leave free. */
  knows({ left = 0, top = 0, width = 0, height = 0, scale = 1, area = [left, top, width, height] }) { Object.assign(this, { left, top, width, height, scale }); this.#area = area; return this; }
  /** What comes without a question. at and was: its own clock when it said this, and when mouse or keys were touched. The quickest answer so far tells how far the two clocks are apart. */
  heard({ event, at, was }) {
    if (event === 'stop') this.#notice?.stopped();
    if (event !== 'input') return;
    this.#apart = Math.min(this.#apart, now() - at);
    this.touched = was + this.#apart;
  }

  // ---- Looking ----

  async programs() {
    const found = new Map();
    for (const one of await this.helper.ask('windows')) { const app = found.get(one.pid) ?? { ...one, windows: [] }; app.windows.push(one); app.about ||= one.about; found.set(one.pid, app); }
    return Promise.all([...found.values()].filter(({ windows, exe }) => windows.some(({ title }) => title) && !/^ApplicationFrameHost\.exe$/i.test(baseOf(exe ?? ''))).map(async ({ pid, started, exe = '', about, bundle, mine, own, windows }) => {
      const base = baseOf(exe).replace(/\.exe$/i, ''), names = [...new Set([about, base, bundle].filter(Boolean))], args = RUNS_CODE.test(base) ? await this.lineOf(pid).catch(() => []) : [exe]; // Such a program only runs the code of others, and only its line says whose.
      if (!args.length) return null;
      return { id: `${pid}.${started}`, pid, user: mine ? process.getuid?.() ?? 0 : -1, names, exe, args, boxed: false, mute: false, name: nameFor(names) || 'a program without a name', own: Boolean(own) || pid === process.pid || pid === process.ppid || exe === process.execPath, windows: windows.map(({ id, title }) => ({ id, title: tidy(title) })) };
    })).then((all) => all.filter(Boolean));
  }
  read(seen) { return partsOf(seen, this.kindOfNode); }
  async look(app) { return this.read(await this.helper.ask('look', { pid: app.pid }, 20_000)); }
  nodeOf(part) { return this.helper.ask('node', { it: part.id }); }
  async again(part) {
    const node = await this.nodeOf(part);
    if (!node) return null;
    const { parts: [now] } = partsOf([{ id: '', title: '', isActive: true, isModal: false, nodes: [{ ...node, deep: 1 }] }], this.kindOfNode);
    if (!now || now.role !== part.role || (now.name && now.name !== part.name)) return null;
    return Object.assign(now, { name: part.name, window: part.window, secret: now.secret || part.secret, ...((now.secret || part.secret) && { value: '' }) });
  }
  async textOf(part) { return part.secret ? null : (await this.helper.ask('text', { it: part.id }))?.replace(/\r\n?/g, '\n') ?? null; }
  front() { return this.helper.ask('front'); }
  async isInFront(app, window) {
    const front = await this.front();
    return front?.pid === app.pid && (front.id === window.id || (window.role === 'window' && !window.name));
  }
  async raise(app, window) {
    return await this.person.own(async () => {
      if (await this.helper.ask('raise', { pid: app.pid, window: window?.id ?? app.windows[0]?.id }) !== 'did') return false;
      for (let i = 0; i < 30; i++) { if (window ? await this.isInFront(app, window) : (await this.front())?.pid === app.pid) return true; await sleep(50); }
      return false;
    }) === true;
  }

  // ---- Doing ----

  /** What the other side does with mouse and keys says itself how it went: did, moved or lost. */
  hand(does, more, ms) { return this.person.own(() => this.helper.ask(does, more, ms)); }
  /** @returns {{ x: number, y: number }|null} */
  #placeOf({ place }) {
    const point = place?.width > 0 && place.height > 0 ? middle(place) : null;
    return point && point.x >= this.left && point.y >= this.top && point.x < this.left + this.width && point.y < this.top + this.height ? point : null;
  }
  /** The person sees the mouse go there before something happens. */
  async #goTo(app, part) {
    const now = await this.again(part), point = now && this.#placeOf(now);
    if (!point) return { now };
    await this.#dodge(point);
    return { now, point, went: await this.hand('glide', point) };
  }
  async click(app, part, { signal }) {
    const { now, point, went } = await this.#goTo(app, part);
    if (!now) return 'none';
    if (went === 'moved') return 'moved';
    signal.throwIfAborted();
    const byMouse = async () => (point && await this.helper.ask('isAt', { it: part.id, ...point }) ? this.hand('click', { ...point, pid: app.pid }) : null), can = (what) => now.can.includes(what);
    if (FIELDS.has(part.kind) || part.kind === 'slider') return await this.does(part, 'focus') ? 'did' : await byMouse() ?? 'none'; // The action of a field may be Enter, and that may send.
    if (MOUSE.has(part.kind)) return can('select') && await this.does(part, 'select') ? 'did' : await byMouse() ?? (can('press') && await this.does(part, 'press') ? 'did' : 'none');
    for (const what of ['press', 'turn', 'select', 'open']) if (can(what) && await this.does(part, what)) return 'did';
    return await byMouse() ?? 'none';
  }
  does(part, how, more) { return this.helper.ask('do', { it: part.id, how, ...more }); }
  async type(app, part, text, { signal }) {
    if (await this.moved()) return 'moved';
    if (part.kind === 'number' || part.kind === 'slider') return await this.does(part, 'number', { value: Number(text) }) ? 'did' : 'none';
    if (!part.focused) { const went = await this.click(app, part, { signal }); if (went === 'moved') return went; }
    signal.throwIfAborted();
    if (part.lines && part.length) return this.goOn(app, part, text, { signal }); // What stands there already stays, with its fonts and its colours.
    return await this.does(part, 'fill', { text }) ? 'did' : this.typeKeys(app, part, text, { signal });
  }
  key(app, combo) { return this.hand('keys', { ...this.keysOf(combo), pid: app.pid }); }
  async scroll(app, { window, part }, ticks) {
    if (await this.moved()) return 'moved';
    return await this.helper.ask('scroll', { it: part?.id, window: window.id, down: ticks > 0 }) ? 'did' : 'none';
  }

  async settle() { this.person.settle(); }
  moved() { return this.person.moved(); }
  forget() { this.person.forget(); }

  // ---- The notice ----

  async show(name, stopped) {
    const { draw } = await import('./notice.js'), sharp = this.scale >= 1.5 ? 2 : 1, picture = draw(name, sharp), size = this.dots ? 1 / sharp : 1, width = picture.width * size, height = picture.height * size, [left, top, wide] = this.#area;
    this.#notice = { stopped, x: Math.round(left + (wide - width) / 2), y: top + height / 4, home: top + height / 4, height };
    await this.helper.ask('show', { x: this.#notice.x, y: this.#notice.y, width, height, picture: png(picture).toString('base64') });
  }
  /** The notice makes room for what is pressed below it. */
  async #dodge({ y }) {
    const one = this.#notice, [, top, , high] = this.#area ?? [];
    if (!one) return;
    const to = y < one.home + one.height + 20 ? top + high - one.height * 1.25 : one.home;
    if (to !== one.y) await this.helper.ask('move', { x: one.x, y: one.y = Math.round(to) }).catch(() => {});
  }
  hide() { if (this.#notice) this.helper.ask('hide').catch(() => {}); this.#notice = null; }
  close() { this.hide(); this.helper.close(); }
}
