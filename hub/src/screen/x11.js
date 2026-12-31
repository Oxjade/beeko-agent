// Mouse, keys and windows of an X11 screen, in plain JavaScript: it speaks to the X server itself, so no other program is needed.
import { readFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { PlainError } from '../checks.js';

const pad = (size) => (size + 3) & ~3;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The keys that have a name. The numbers are those of X11. */
export const KEYS = {
  Enter: 0xff0d, Tab: 0xff09, Escape: 0xff1b, Backspace: 0xff08, Delete: 0xffff, Insert: 0xff63, Space: 0x20, Home: 0xff50, End: 0xff57, PageUp: 0xff55, PageDown: 0xff56,
  Menu: 0xff67, Left: 0xff51, Up: 0xff52, Right: 0xff53, Down: 0xff54, ...Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`F${index + 1}`, 0xffbe + index])),
};
const HELD = { ctrl: 0xffe3, shift: 0xffe1, alt: 0xffe9 }, CAPS = 0xffe5;
const symbolOf = (sign) => { const code = sign.codePointAt(0); return code === 10 ? KEYS.Enter : code === 9 ? KEYS.Tab : code < 0x100 ? code : 0x01000000 + code; };

const PIECE = 8;         // Signs that are typed between two looks at the window in front.
const LEND_MS = 150;     // Programs need a moment to hear of a changed key.
const STILL = 3;         // Dots that a mouse on a shaking table may move by itself.
const RAW = { key: 13, button: 15, motion: 17, touch: 22 };
const BIG = 60_000;      // Bytes of a picture in one request.
const SMALL = { width: 640, height: 400 }; // No screen is smaller, so what is smaller is no lock.
const STRIP = 256;       // Rows of a picture in one answer.

/** The cookie of this screen from ~/.Xauthority, or an empty one when it needs none. */
async function cookie(number) {
  const file = await readFile(process.env.XAUTHORITY || join(homedir(), '.Xauthority')).catch(() => Buffer.alloc(0));
  try {
    for (let at = 0; at < file.length;) {
      const family = file.readUInt16BE(at), parts = [];
      at += 2;
      for (let i = 0; i < 4; i++) { const size = file.readUInt16BE(at); parts.push(file.subarray(at + 2, at + 2 + size)); at += 2 + size; }
      const [address, display, name, data] = parts;
      if ((family === 0xffff || String(address) === hostname()) && (!display.length || String(display) === number)) return { name, data };
    }
  } catch { /* A broken file is as good as none. */ }
  return { name: Buffer.alloc(0), data: Buffer.alloc(0) };
}
async function plug(number) {
  const failed = [];
  for (const path of [`/tmp/.X11-unix/X${number}`, `\0/tmp/.X11-unix/X${number}`]) {
    const socket = connect({ path });
    try { await new Promise((resolve, reject) => { socket.once('connect', resolve).once('error', reject); }); return socket; } catch (error) { failed.push(error); }
  }
  throw failed[0];
}
/** Numbers in a row: u32(1, 2) is eight bytes. */
const u32 = (...values) => { const bytes = Buffer.alloc(values.length * 4); values.forEach((value, index) => bytes.writeUInt32LE(value >>> 0, index * 4)); return bytes; };

export class Screen {
  #socket; #rest = Buffer.alloc(0); #more = []; #left = 0; #turn = 0; #waiting = new Map(); #held = new Set(); #atoms = new Map(); #spares = []; #lent = []; #group = 0; #ids = 0; #last = null; #shown = null; #own = new Set(); #mine = { 2: 0, 4: 0 }; #input = 0; #resources = 0; #closed = false; #line = Promise.resolve();
  /** The person did something: 'mouse', 'key', 'click'. What this program does is never among it. */
  onPerson = () => {};
  /** (window) => {}: a click on a window of our own, or (window) for one that lies under another now. */
  onClick = () => {}; onCovered = () => {}; onClose = () => {};
  get closed() { return this.#closed; }

  /** @param {string} display such as ":0" @returns {Promise<Screen>} */
  static async open(display = process.env.DISPLAY) {
    const number = /^(?:unix)?:(\d+)/.exec(display ?? '')?.[1];
    if (number === undefined) throw new Error('There is no X11 screen here.');
    const screen = new Screen(), { name, data } = await cookie(number), socket = screen.#socket = await plug(number);
    socket.on('error', () => {}); // "close" follows.
    const hello = Buffer.alloc(12 + pad(name.length) + pad(data.length));
    hello.write('l'); hello.writeUInt16LE(11, 2); hello.writeUInt16LE(name.length, 6); hello.writeUInt16LE(data.length, 8);
    name.copy(hello, 12); data.copy(hello, 12 + pad(name.length));
    socket.write(hello);
    const setup = await new Promise((resolve, reject) => {
      let all = Buffer.alloc(0);
      const read = (part) => {
        all = Buffer.concat([all, part]);
        if (all.length < 8 || all.length < 8 + all.readUInt16LE(6) * 4) return;
        socket.off('data', read);
        if (all[0] === 1) resolve(all); else reject(new Error('The screen did not let Beeko in.'));
      };
      socket.on('data', read).once('close', () => reject(new Error('The screen did not let Beeko in.')));
    });
    const at = 40 + pad(setup.readUInt16LE(24)) + setup[29] * 8;
    const forms = 40 + pad(setup.readUInt16LE(24)), dots = Array.from({ length: setup[29] }, (_, index) => setup.subarray(forms + index * 8)).find(([depth]) => depth === setup[at + 38])?.[1] ?? 0; // Bits of one dot in a picture.
    Object.assign(screen, { number, dots, base: setup.readUInt32LE(12), root: setup.readUInt32LE(at), width: setup.readUInt16LE(at + 20), height: setup.readUInt16LE(at + 22), wide: setup.readUInt16LE(at + 24), depth: setup[at + 38], low: setup[34], high: setup[35] });
    socket.on('data', (part) => screen.#read(part)).on('close', () => screen.#gone());
    [screen.xtest] = await screen.#extension('XTEST');
    if (!screen.xtest) { screen.close(); throw new Error('This screen takes no mouse and no keys from a program.'); }
    [screen.#resources] = await screen.#extension('X-Resource');
    if (screen.#resources) await screen.#ask(screen.#resources, 0, Buffer.from([1, 2, 0, 0])).catch(() => { screen.#resources = 0; });
    await screen.#keys();
    return screen;
  }
  #gone() {
    if (this.#closed) return;
    this.#closed = true;
    for (const { reject } of this.#waiting.values()) reject(new Error('The screen is gone.'));
    this.#waiting.clear();
    this.onClose();
  }

  // ---- Requests and answers ----

  #read(part) {
    if ((this.#left -= part.length) > 0) { this.#more.push(part); return; } // A picture comes in hundreds of pieces. They are put together once.
    this.#rest = Buffer.concat([this.#rest, ...this.#more, part]);
    this.#more = []; this.#left = 0;
    while (this.#rest.length >= 32) {
      const kind = this.#rest[0] & 0x7f, size = kind === 1 || kind === 35 ? 32 + this.#rest.readUInt32LE(4) * 4 : 32;
      if (this.#rest.length < size) { this.#left = size - this.#rest.length; return; }
      const message = this.#rest.subarray(0, size);
      this.#rest = this.#rest.subarray(size);
      if (kind > 1) { this.#event(kind, message); continue; }
      const turn = message.readUInt16LE(2), one = this.#waiting.get(turn);
      this.#waiting.delete(turn);
      if (kind === 1) one?.resolve(message); else one?.reject(new Error(`X error ${message[1]}`)); // An error without anybody who waits is about a window that has just closed.
    }
  }
  #event(kind, message) {
    if (kind === 35 && message[1] === this.#input) {
      const type = message.readUInt16LE(8), what = type === RAW.key ? 2 : type === RAW.button ? 4 : 0, made = this.#own.has(message.readUInt16LE(20));
      if (made && (!what || this.#mine[what]-- > 0)) return; // moved() sees where the mouse went. What a program made that is not ours is a person too: one who sits at this screen over the network.
      if (made) this.#mine[what] = 0;
      this.onPerson(what === 2 ? 'key' : what ? 'click' : 'mouse');
    } else if (kind === 4) this.onClick(message.readUInt32LE(12), message.readInt16LE(24), message.readInt16LE(26));
    else if (kind === 15 && message[8] !== 0) this.onCovered(message.readUInt32LE(4));
  }
  #send(op, detail, body = Buffer.alloc(0)) {
    if (this.#closed) throw new Error('The screen is gone.');
    const message = Buffer.alloc(4 + pad(body.length));
    message[0] = op; message[1] = detail; message.writeUInt16LE(message.length / 4, 2); body.copy(message, 4);
    this.#turn = (this.#turn + 1) & 0xffff;
    this.#socket.write(message);
    return this.#turn;
  }
  async #ask(op, detail, body) { const turn = this.#send(op, detail, body); return new Promise((resolve, reject) => { this.#waiting.set(turn, { resolve, reject }); }); }
  #named(name) { const body = Buffer.alloc(4 + name.length); body.writeUInt16LE(name.length); body.write(name, 4); return body; }
  /** @returns {Promise<[number, number]>} the number of its requests, or 0 when it is missing */
  async #extension(name) { const answer = await this.#ask(98, 0, this.#named(name)); return answer[8] ? [answer[9], answer[10]] : [0, 0]; }
  async #atom(name) {
    if (!this.#atoms.has(name)) this.#atoms.set(name, (await this.#ask(16, 0, this.#named(name))).readUInt32LE(8));
    return this.#atoms.get(name);
  }
  /** Everything sent before this has been done. */
  async sync() { await this.#ask(43, 0); }
  /** What happens in here happens in one piece: no window can come in between a look and a click. Only for requests to the screen, because everything on it stands still meanwhile. */
  async alone(work) {
    const before = this.#line;
    let next;
    this.#line = new Promise((done) => { next = done; });
    await before;
    this.#send(36, 0);
    try { return await work(); } finally { if (!this.#closed) { this.#send(37, 0); await this.sync().catch(() => {}); } next(); }
  }

  // ---- What the person does ----

  /** From now on onPerson hears of every real key, click and move. Without the extension for it (very old) only moved() is left. */
  async listen() {
    [this.#input] = await this.#extension('XInputExtension');
    if (!this.#input) return false;
    const op = this.#input;
    try {
      await this.#ask(op, 47, Buffer.from([2, 0, 2, 0]));
      const answer = await this.#ask(op, 48, u32(0));
      for (let left = answer.readUInt16LE(8), at = 32; left > 0; left--) {
        const size = answer.readUInt16LE(at + 8);
        if (/\bXTEST\b/.test(answer.toString('latin1', at + 12, at + 12 + size))) this.#own.add(answer.readUInt16LE(at)); // What a program does comes from these.
        const classes = answer.readUInt16LE(at + 6);
        at += 12 + pad(size);
        for (let i = 0; i < classes; i++) at += answer.readUInt16LE(at + 2) * 4;
      }
      const mask = Object.values(RAW).reduce((sum, bit) => sum | (1 << bit), 0), select = Buffer.concat([u32(this.root), Buffer.from([1, 0, 0, 0, 1, 0, 1, 0]), u32(mask)]);
      this.#send(op, 46, select);
      await this.sync();
      return true;
    } catch (error) { if (this.#closed) throw error; this.#input = 0; return false; }
  }
  async pointer() { const answer = await this.#ask(38, 0, u32(this.root)); return { x: answer.readInt16LE(16), y: answer.readInt16LE(18), mask: answer.readUInt16LE(24) }; }
  /** The mouse is where it is now. What comes after this and was not made here is the person. */
  async settle() { const { x, y } = await this.pointer(); this.#last = { x, y }; }
  forget() { this.#last = null; }
  /** Whether the person moved the mouse since our last move. */
  async moved() {
    if (!this.#last) return false;
    const mine = this.#last, { x, y } = await this.pointer();
    return mine === this.#last && Math.abs(x - mine.x) + Math.abs(y - mine.y) > STILL;
  }

  // ---- Mouse ----

  #fake(type, detail, x = 0, y = 0) {
    const body = Buffer.alloc(32);
    body[0] = type; body[1] = detail; body.writeUInt32LE(this.root, 8); body.writeInt16LE(x, 20); body.writeInt16LE(y, 22);
    if (type === 2 || type === 4) { this.#held.add(`${type} ${detail}`); if (this.#input) this.#mine[type]++; } else this.#held.delete(`${type - 1} ${detail}`);
    this.#send(this.xtest, 2, body);
  }
  /** Moves in one piece with a look at where the mouse is. @returns {Promise<boolean>} false when the person moved it */
  #step(x, y) {
    return this.alone(async () => {
      if (await this.moved()) return false;
      this.#fake(6, 0, Math.round(x), Math.round(y));
      await this.settle();
      return true;
    });
  }
  /** Goes there like a hand, so that the person sees what comes. */
  async glide(x, y, { ms = 300, signal } = {}) {
    const from = await this.pointer(), steps = Math.max(1, Math.round(Math.min(ms, Math.hypot(x - from.x, y - from.y)) / 16));
    for (let n = 1; n <= steps; n++) {
      signal?.throwIfAborted();
      const part = 1 - (1 - n / steps) ** 3;
      if (!await this.#step(from.x + (x - from.x) * part, from.y + (y - from.y) * part)) return false;
      if (n < steps) await sleep(16);
    }
    return true;
  }
  /** Presses at this place when sure() says yes in the same moment. @param {() => Promise<boolean>} sure */
  click(x, y, sure, button = 1) {
    return this.alone(async () => {
      if (await this.moved() || !await sure()) return false;
      this.#fake(6, 0, Math.round(x), Math.round(y));
      this.#fake(4, button); this.#fake(5, button);
      await this.settle();
      return true;
    });
  }
  async scroll(x, y, ticks, sure) { for (let i = 0; i < Math.abs(ticks); i++) { if (!await this.click(x, y, sure, ticks > 0 ? 5 : 4)) return false; await sleep(20); } return true; }

  // ---- Keys ----

  /** Which key gives which sign, in the language that the keyboard has right now. */
  async #keys() {
    const answer = await this.#ask(101, 0, Buffer.from([this.low, this.high - this.low + 1, 0, 0])), each = this.each = answer[1];
    this.#group = ((await this.pointer()).mask >> 13) & 3;
    this.keys = new Map();
    this.#spares = [];
    for (let code = this.low; code <= this.high; code++) {
      const row = Array.from({ length: each }, (_, column) => answer.readUInt32LE(32 + ((code - this.low) * each + column) * 4)), two = row[2] || row[3];
      if (row.every((sign) => !sign)) { this.#spares.push(code); continue; }
      const from = !two ? 0 : this.#group < 2 ? this.#group * 2 : null; // From the third language on this list does not say it, and then a free key is lent.
      if (from !== null) [row[from], row[from + 1]].forEach((sign, shift) => { if (sign && !this.keys.has(sign)) this.keys.set(sign, { code, shift: shift === 1 && sign !== row[from] }); });
    }
  }
  #tap(sign, extra = []) {
    const key = this.keys.get(sign), codes = [...extra, ...(key.shift ? ['shift'] : [])].map((name) => this.keys.get(HELD[name]).code);
    for (const code of codes) this.#fake(2, code);
    this.#fake(2, key.code); this.#fake(3, key.code);
    for (const code of codes.reverse()) this.#fake(3, code);
  }
  #give(code, sign) { const body = Buffer.alloc(4 + this.each * 4); body[0] = code; body[1] = this.each; for (let i = 0; sign && i < Math.min(2, this.each); i++) body.writeUInt32LE(sign, 4 + i * 4); this.#send(100, 1, body); }
  /** Gives free keys to signs that this keyboard does not have. */
  async #lend(signs) {
    signs.forEach((sign, index) => { this.#give(this.#spares[index], sign); this.keys.set(sign, { code: this.#spares[index], shift: false }); });
    this.#lent = signs;
    if (signs.length) { await this.sync(); await sleep(LEND_MS); }
  }
  async #takeBack() {
    if (!this.#lent.length || this.#closed) return;
    await sleep(LEND_MS); // Else a program that is slow reads the key as empty.
    this.#lent.forEach((sign, index) => { this.#give(this.#spares[index], 0); this.keys.delete(sign); });
    this.#lent = [];
    await this.sync();
  }
  /** With the big letters locked, every letter would come out wrong. */
  async #plain(work) {
    const locked = (await this.pointer()).mask & 2 && this.keys.has(CAPS);
    if (locked) this.#tap(CAPS);
    try { return await work(); } finally { if (locked && !this.#closed) this.#tap(CAPS); this.release(); }
  }
  /** Types in small pieces. Each goes only when sure() says yes in the same moment. A line break is Shift with Enter, because Enter alone sends in many programs.
   *  @param {string} text @param {{ sure: () => Promise<boolean>, arrived?: () => Promise<boolean>, signal?: AbortSignal }} how arrived: whether the first sign came where it belongs
   *  @returns {Promise<number>} how many signs were typed */
  async type(text, { sure, arrived, signal }) {
    const all = [...text.replace(/\r\n?/g, '\n')];
    let done = 0;
    await this.#keys();
    try {
      return await this.#plain(async () => {
        while (done < all.length) {
          const odd = new Set();
          let end = done;
          for (; end < all.length; end++) { // As far as the free keys reach.
            const sign = symbolOf(all[end]);
            if (this.keys.has(sign) || odd.has(sign)) continue;
            if (odd.size === this.#spares.length) break;
            odd.add(sign);
          }
          if (end === done) throw new PlainError('This keyboard has no key for that sign.');
          await this.#lend([...odd]);
          while (done < end) {
            signal?.throwIfAborted();
            const piece = all.slice(done, Math.min(end, done ? done + PIECE : 1)); // The first sign alone, so that a wrong place gets only one.
            const went = await this.alone(async () => { if (await this.moved() || !await sure()) return false; for (const sign of piece) this.#tap(symbolOf(sign), sign === '\n' ? ['shift'] : []); return true; });
            if (!went) return done;
            done += piece.length;
            if (done === 1 && arrived && !await arrived()) return done;
            await sleep(4);
          }
          await this.#takeBack();
        }
        return done;
      });
    } finally { await this.#takeBack().catch(() => {}); }
  }
  /** @param {{ held: ('ctrl'|'shift'|'alt')[], key: string }} combo key: a name from KEYS or one sign @param {() => Promise<boolean>} sure */
  async key({ held, key }, sure) {
    await this.#keys();
    const sign = KEYS[key] ?? symbolOf(key);
    try {
      if (!this.keys.has(sign)) await this.#lend([sign]);
      return await this.#plain(() => this.alone(async () => { if (await this.moved() || !await sure()) return false; this.#tap(sign, held); return true; }));
    } finally { await this.#takeBack().catch(() => {}); }
  }
  /** Lets go of everything that is still held down. */
  release() { if (!this.#closed) for (const one of [...this.#held]) { const [type, detail] = one.split(' ').map(Number); this.#fake(type + 1, detail); } }

  // ---- Windows ----

  /** @returns {Promise<Buffer|null>} */
  async property(window, name) {
    const answer = await this.#ask(20, 0, u32(window, await this.#atom(name), 0, 0, 4096)).catch(() => null);
    return answer?.[1] ? answer.subarray(32, 32 + (answer.readUInt32LE(16) * answer[1]) / 8) : null;
  }
  async #tree(window) { const answer = await this.#ask(15, 0, u32(window)).catch(() => null); return answer && { parent: answer.readUInt32LE(12), children: Array.from({ length: answer.readUInt16LE(16) }, (_, index) => answer.readUInt32LE(32 + index * 4)) }; }
  /** Whose window this is. The X server says it itself where it can, because a program may write any number on its window. */
  async pidOf(window) {
    if (this.#resources) {
      const answer = await this.#ask(this.#resources, 4, u32(1, window, 2)).catch(() => null);
      if (answer?.readUInt32LE(8) && answer.length >= 48) return answer.readUInt32LE(44);
    }
    return (await this.property(window, '_NET_WM_PID'))?.readUInt32LE(0) ?? 0;
  }
  /** The window that a program made, for one that lies in it or around it. */
  async #clientOf(window) {
    let last = 0;
    for (let at = window, deep = 0; at && at !== this.root && deep < 30; deep++) {
      if (await this.property(at, 'WM_STATE')) return at;
      last = at;
      at = (await this.#tree(at))?.parent ?? 0;
    }
    for (let row = last ? [last] : [], deep = 0; row.length && deep < 3; deep++) { // Some desktops lay two frames around a window.
      row = (await Promise.all(row.slice(0, 20).map((one) => this.#tree(one)))).flatMap((one) => one?.children ?? []);
      for (const one of row) if (await this.property(one, 'WM_STATE')) return one;
    }
    return last;
  }
  /** The window in front: the one that the desktop names and that gets the keys. @returns {Promise<{ id: number, pid: number }|null>} null when the two are not the same, as in the middle of a change, and behind a lock, which takes every key for itself */
  async front() {
    if (await this.covered()) return null;
    const focus = (await this.#ask(43, 0)).readUInt32LE(8), active = (await this.property(this.root, '_NET_ACTIVE_WINDOW'))?.readUInt32LE(0) ?? null;
    if (focus < 2) return null;
    const id = await this.#clientOf(focus);
    if (!id || (active !== null && active !== id && !await this.#isIn(focus, active))) return null;
    return { id: active || id, pid: await this.pidOf(active || id) };
  }
  async #isIn(window, parent) { for (let at = window, deep = 0; at && at !== this.root && deep < 30; deep++) { if (at === parent) return true; at = (await this.#tree(at))?.parent ?? 0; } return false; }
  /** All windows of programs, with what the person can read on them. @returns {Promise<{ id: number, pid: number, title: string, kind: string }[]>} */
  async windows() {
    const list = await this.property(this.root, '_NET_CLIENT_LIST');
    let ids = list && Array.from({ length: list.length / 4 }, (_, index) => list.readUInt32LE(index * 4));
    if (!ids) { // No desktop, only an X server.
      const top = (await this.#tree(this.root))?.children ?? [], shown = await Promise.all(top.map((id) => this.#ask(3, 0, u32(id)).then((answer) => answer[26] === 2 && !answer[27], () => false)));
      ids = top.filter((_, index) => shown[index]);
    }
    return Promise.all(ids.map(async (id) => {
      const [pid, long, short, kind] = await Promise.all([this.pidOf(id), this.property(id, '_NET_WM_NAME'), this.property(id, 'WM_NAME'), this.property(id, 'WM_CLASS')]);
      return { id, pid, title: long ? long.toString() : short?.toString('latin1') ?? '', kind: kind?.toString('latin1').split('\0')[1] ?? '' };
    }));
  }
  /** What lies on top at this place. @returns {Promise<{ id: number, pid: number }|null>} null: the desktop itself */
  async at(x, y) {
    const answer = await this.#ask(40, 0, Buffer.concat([u32(this.root, this.root), Buffer.from(new Int16Array([Math.round(x), Math.round(y)]).buffer)])), child = answer.readUInt32LE(8);
    if (!child) return null;
    const id = await this.#clientOf(child);
    return { id, top: child, pid: await this.pidOf(id) };
  }
  /** @returns {Promise<{ x: number, y: number, width: number, height: number }|null>} */
  async placeOf(window) {
    const [size, place] = await Promise.all([this.#ask(14, 0, u32(window)), this.#ask(40, 0, u32(window, this.root, 0))]).catch(() => []);
    return size && { x: place.readInt16LE(12), y: place.readInt16LE(14), width: size.readUInt16LE(16), height: size.readUInt16LE(18) };
  }
  /** Asks the desktop to bring this window to the front. */
  async raise(window) {
    if (await this.property(this.root, '_NET_SUPPORTING_WM_CHECK')) {
      const event = Buffer.concat([Buffer.from([33, 32, 0, 0]), u32(window, await this.#atom('_NET_ACTIVE_WINDOW'), 2, 0, 0, 0, 0)]); // 2: a tool of the person asks, so it is not held back as a program that pushes itself to the front.
      this.#send(25, 0, Buffer.concat([u32(this.root, 0x180000), event]));
    } else { this.#send(12, 0, Buffer.concat([u32(window), Buffer.from([64, 0, 0, 0]), u32(0)])); this.#send(42, 1, u32(window, 0)); }
    await this.sync();
  }

  // ---- What it looks like ----

  /** The screens that make up the whole one, as the desktop has them. @returns {Promise<{ x: number, y: number, width: number, height: number }[]>} */
  async monitors() {
    const whole = [{ x: 0, y: 0, width: this.width, height: this.height }], [op] = await this.#extension('RANDR');
    if (!op) return whole;
    try {
      const version = await this.#ask(op, 0, u32(1, 5));
      if (version.readUInt32LE(8) < 1 || version.readUInt32LE(12) < 5) return whole;
      const answer = await this.#ask(op, 42, Buffer.concat([u32(this.root), Buffer.from([1, 0, 0, 0])])), found = [];
      for (let left = answer.readUInt32LE(12), at = 32; left > 0; left--) { found.push({ x: answer.readInt16LE(at + 8), y: answer.readInt16LE(at + 10), width: answer.readUInt16LE(at + 12), height: answer.readUInt16LE(at + 14) }); at += 24 + answer.readUInt16LE(at + 6) * 4; }
      return found.filter(({ width, height }) => width && height).length ? found : whole;
    } catch (error) { if (this.#closed) throw error; return whole; }
  }
  /** Where a window takes the mouse. Some lie over everything and let it through, such as one that makes the screen darker. */
  async #hears(window, place) {
    const [shape] = await this.#extension('SHAPE'), answer = shape && await this.#ask(shape, 8, u32(window, 2)).catch(() => null);
    if (!answer) return [place];
    return Array.from({ length: answer.readUInt32LE(8) }, (_, index) => { const at = 32 + index * 8; return { x: place.x + answer.readInt16LE(at), y: place.y + answer.readInt16LE(at + 2), width: answer.readUInt16LE(at + 4), height: answer.readUInt16LE(at + 6) }; });
  }
  /** Whether a window that no desktop has put there lies over all of a screen and over every program, as a lock does. */
  async covered() {
    const top = (await this.#tree(this.root))?.children ?? [];
    for (const id of top.reverse()) {
      const state = await this.#ask(3, 0, u32(id)).catch(() => null);
      if (state?.[26] !== 2 || state.readUInt16LE(12) !== 1) continue; // Not seen, or only there for the mouse.
      if (state[27] !== 1) return false;
      const place = await this.placeOf(id);
      if (!place || place.width < SMALL.width || place.height < SMALL.height) continue; // A menu, or the notice of Beeko.
      if (await this.#clientOf(id) !== id || await this.property(id, 'WM_STATE')) return false; // Some desktops lay a frame of this kind around the windows of programs.
      const [all, hears] = await Promise.all([this.monitors(), this.#hears(id, place)]), over = (it, one) => it.x <= one.x && it.y <= one.y && it.x + it.width >= one.x + one.width && it.y + it.height >= one.y + one.height;
      if (all.some((one) => over(place, one) && hears.some((it) => over(it, one)))) return true;
    }
    return false;
  }

  /** Everything of one program that can be seen, as the person sees it: the window in front, what hangs over it, and the window that it belongs to. Of other programs there is nothing in it, only a grey place where they lie on top.
   *  @param {number} pid @returns {Promise<{ x: number, y: number, width: number, height: number, pixels: Buffer }|null>} x and y on the screen. pixels: blue, green, red and one more byte for each dot */
  async picture(pid) {
    if (this.dots !== 32 || (this.depth !== 24 && this.depth !== 32)) return null;
    const front = await this.front(), merged = (await this.#ask(23, 0, u32(await this.#atom(`_NET_WM_CM_S${this.number}`)))).readUInt32LE(8) > 0; // Whether each window has a picture of its own, also where another one covers it.
    const top = (await this.#tree(this.root))?.children ?? [], all = (await Promise.all(top.map(async (id) => {
      const state = await this.#ask(3, 0, u32(id)).catch(() => null);
      if (state?.[26] !== 2) return null;
      const window = await this.#clientOf(id), owner = await this.pidOf(window), [place, free] = await Promise.all([this.placeOf(owner === pid ? window : id), this.property(window, '_GTK_FRAME_EXTENTS')]); // Of another program also its frame, because its title stands there.
      const [left, right, above, below] = free?.length === 16 ? [0, 4, 8, 12].map((at) => free.readUInt32LE(at)) : [0, 0, 0, 0]; // Its shadow is a part of its window.
      return place && { window, pid: owner, hangs: state[27] === 1, shadow: { x: left, y: above }, x: place.x + left, y: place.y + above, width: place.width - left - right, height: place.height - above - below };
    }))).filter((one) => one && one.width > 0 && one.height > 0), own = all.filter((one) => one.pid === pid);
    const main = own.find(({ window }) => window === front?.id) ?? own.findLast(({ hangs }) => !hangs) ?? own.at(-1);
    if (!main) return null;
    const over = (await this.property(main.window, 'WM_TRANSIENT_FOR'))?.readUInt32LE(0), shown = own.filter((one) => one === main || one.hangs || one.window === over);
    const x = Math.max(0, Math.min(...shown.map((one) => one.x))), y = Math.max(0, Math.min(...shown.map((one) => one.y)));
    const width = Math.min(this.width, Math.max(...shown.map((one) => one.x + one.width))) - x, height = Math.min(this.height, Math.max(...shown.map((one) => one.y + one.height))) - y;
    if (width < 1 || height < 1) return null;
    const pixels = Buffer.alloc(width * height * 4, 0x20);
    for (const one of all.slice(all.indexOf(shown[0]))) {
      const isShown = one.pid === pid, left = Math.max(x, one.x), above = Math.max(y, one.y), right = Math.min(x + width, one.x + one.width), below = Math.min(y + height, one.y + one.height);
      if (right <= left || below <= above || (!isShown && merged)) continue;
      const ends = one.window === this.#shown?.window ? this.#shown.rows : null; // The notice of Beeko is shown as it lies there, with its round ends.
      if (!isShown && !ends) { for (let row = above; row < below; row++) pixels.fill(0x80, ((row - y) * width + left - x) * 4, ((row - y) * width + right - x) * 4); continue; }
      for (let from = above; from < below; from += STRIP) {
        const lines = Math.min(STRIP, below - from), wide = right - left;
        const answer = await this.#ask(73, 2, Buffer.concat([u32(one.window), Buffer.from(new Int16Array([left - one.x + one.shadow.x, from - one.y + one.shadow.y, wide, lines]).buffer), u32(0xffffffff)])).catch(() => null); // It may have just closed.
        if (!answer || answer.length < 32 + wide * lines * 4) break;
        for (let row = 0; row < lines; row++) {
          const [begins, long] = ends?.[from - one.y + row] ?? [0, one.width], first = Math.max(0, one.x + begins - left), last = Math.min(wide, one.x + begins + long - left);
          if (last > first) answer.copy(pixels, ((from - y + row) * width + left - x + first) * 4, 32 + (row * wide + first) * 4, 32 + (row * wide + last) * 4);
        }
      }
    }
    return { x, y, width, height, pixels };
  }

  // ---- A window of our own ----

  /** A plain picture that lies on top of everything and hears clicks. pixels: blue, green, red and an empty byte for each dot. rows: what is seen of each row, for round ends. @returns {Promise<number>} its id */
  async show({ x, y, width, height, pixels, rows, name }) {
    const [window, picture, pen] = [++this.#ids, ++this.#ids, ++this.#ids].map((id) => this.base + id), place = Buffer.from(new Int16Array([x, y, width, height, 0, 1]).buffer);
    this.#send(53, this.depth, Buffer.concat([u32(picture, this.root), place.subarray(4, 8)]));
    this.#send(55, 0, u32(pen, picture, 0));
    for (let from = 0, rows = Math.floor(BIG / (width * 4)); from < height; from += rows) {
      const lines = Math.min(rows, height - from);
      this.#send(72, 2, Buffer.concat([u32(picture, pen), Buffer.from(new Int16Array([width, lines, 0, from]).buffer), Buffer.from([0, this.depth, 0, 0]), pixels.subarray(from * width * 4, (from + lines) * width * 4)]));
    }
    this.#send(1, this.depth, Buffer.concat([u32(window, this.root), place, u32(0, 0x1 | 0x200 | 0x800, picture, 1, 0x4 | 0x10000)])); // Its picture, no frame of the desktop, and it hears clicks and whether something covers it.
    const title = Buffer.from(name);
    this.#send(18, 0, Buffer.concat([u32(window, await this.#atom('_NET_WM_NAME'), await this.#atom('UTF8_STRING')), Buffer.from([8, 0, 0, 0]), u32(title.length), title]));
    this.#send(18, 0, Buffer.concat([u32(window, await this.#atom('_NET_WM_PID'), 6), Buffer.from([32, 0, 0, 0]), u32(1, process.pid)]));
    const [shape] = rows ? await this.#extension('SHAPE') : [0];
    if (shape) this.#send(shape, 1, Buffer.concat([Buffer.from([0, 0, 3, 0]), u32(window, 0), Buffer.from(new Int16Array(rows.flatMap(([from, wide], row) => [from, row, wide, 1])).buffer)]));
    this.#send(8, 0, u32(window)); this.#shown = { window, rows };
    this.#send(54, 0, u32(picture));
    this.#send(60, 0, u32(pen));
    await this.sync();
    return window;
  }
  /** Moves a window of our own, or only lifts it above the others. */
  lift(window, place) { this.#send(12, 0, Buffer.concat([u32(window), Buffer.from([(place ? 3 : 0) | 64, 0, 0, 0]), ...(place ? [u32(place.x, place.y)] : []), u32(0)])); }
  hide(window) { if (!this.#closed) this.#send(4, 0, u32(window)); }

  close() { try { this.release(); } catch { /* It is gone already. */ } this.#socket?.end(); this.#gone(); }
}
