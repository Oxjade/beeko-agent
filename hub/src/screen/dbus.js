// A small D-Bus client: signs in, calls a method, reads the answer. Enough for the names of buttons (AT-SPI) and for the portals, so no package is needed.
import { connect } from 'node:net';

const MOST = 32 * 1024 ** 2; // What a program answers is held in memory, and no list of buttons is that long.
const ALIGN = { y: 1, b: 4, n: 2, q: 2, i: 4, u: 4, x: 8, t: 8, d: 8, s: 4, o: 4, g: 1, a: 4, '(': 8, '{': 8, v: 1, h: 4 };
const SIZES = { b: 4, n: 2, q: 2, i: 4, u: 4, h: 4, x: 8, t: 8, d: 8 };
const BUS = 'org.freedesktop.DBus', PROPERTIES = `${BUS}.Properties`;

/** Splits a signature into whole types: "a(so)u" becomes ["a(so)", "u"]. */
export function types(signature) {
  const all = [];
  for (let at = 0; at < signature.length;) { const end = after(signature, at); all.push(signature.slice(at, end)); at = end; }
  return all;
}
function after(text, at) {
  if (text[at] === 'a') return after(text, at + 1);
  if (text[at] !== '(' && text[at] !== '{') return at + 1;
  for (let deep = 0; at < text.length; at++) { if ('({'.includes(text[at])) deep++; else if (')}'.includes(text[at]) && !--deep) return at + 1; }
  throw new Error('A type without an end');
}

/** Writes values one after the other, each at a place that its type asks for. */
export class Writer {
  #parts = []; length = 0;
  #add(bytes) { this.#parts.push(bytes); this.length += bytes.length; return bytes; }
  pad(to) { const missing = (to - (this.length % to)) % to; if (missing) this.#add(Buffer.alloc(missing)); }
  put(type, value) {
    const kind = type[0];
    this.pad(ALIGN[kind]);
    if (kind === 's' || kind === 'o') { const text = Buffer.from(value); this.put('u', text.length); this.#add(text); this.#add(Buffer.alloc(1)); }
    else if (kind === 'g') this.#add(Buffer.concat([Buffer.from([value.length]), Buffer.from(value), Buffer.alloc(1)]));
    else if (kind === 'v') { this.put('g', value[0]); this.put(value[0], value[1]); }
    else if (kind === '(' || kind === '{') types(type.slice(1, -1)).forEach((part, index) => this.put(part, value[index]));
    else if (kind === 'a') {
      const size = this.#add(Buffer.alloc(4));
      this.pad(ALIGN[type[1]]);
      const from = this.length;
      for (const one of value) this.put(type.slice(1), one);
      size.writeUInt32LE(this.length - from);
    } else if (kind === 'y') this.#add(Buffer.from([value]));
    else {
      const bytes = this.#add(Buffer.alloc(SIZES[kind]));
      if (kind === 'n') bytes.writeInt16LE(value); else if (kind === 'q') bytes.writeUInt16LE(value);
      else if (kind === 'i') bytes.writeInt32LE(value); else if (kind === 'd') bytes.writeDoubleLE(value);
      else if (kind === 'x') bytes.writeBigInt64LE(BigInt(value)); else if (kind === 't') bytes.writeBigUInt64LE(BigInt(value));
      else bytes.writeUInt32LE(Number(value));
    }
  }
  bytes() { return Buffer.concat(this.#parts); }
}

export class Reader {
  constructor(buffer, at = 0) { this.buffer = buffer; this.at = at; }
  pad(to) { this.at += (to - (this.at % to)) % to; }
  #move(size) { const { at } = this; this.at += size; return at; }
  #text(size) { const at = this.#move(size + 1); return this.buffer.toString('utf8', at, at + size); }
  get(type) {
    const kind = type[0], { buffer } = this;
    this.pad(ALIGN[kind]);
    switch (kind) {
      case 'y': return buffer.readUInt8(this.#move(1));
      case 'b': return buffer.readUInt32LE(this.#move(4)) === 1;
      case 'n': return buffer.readInt16LE(this.#move(2));
      case 'q': return buffer.readUInt16LE(this.#move(2));
      case 'i': return buffer.readInt32LE(this.#move(4));
      case 'u': case 'h': return buffer.readUInt32LE(this.#move(4));
      case 'x': return Number(buffer.readBigInt64LE(this.#move(8)));
      case 't': return Number(buffer.readBigUInt64LE(this.#move(8)));
      case 'd': return buffer.readDoubleLE(this.#move(8));
      case 's': case 'o': return this.#text(buffer.readUInt32LE(this.#move(4)));
      case 'g': return this.#text(buffer.readUInt8(this.#move(1)));
      case 'v': return this.get(this.get('g'));
      case '(': case '{': return types(type.slice(1, -1)).map((part) => this.get(part));
      case 'a': {
        const size = buffer.readUInt32LE(this.#move(4)), list = [];
        this.pad(ALIGN[type[1]]);
        const end = this.at + size;
        if (end > buffer.length) throw new Error('A list that is longer than its message');
        while (this.at < end) list.push(this.get(type.slice(1)));
        return list;
      }
      default: throw new Error(`Type ${type}`);
    }
  }
}

/** The address of the person's own bus. */
export const ownBus = () => process.env.DBUS_SESSION_BUS_ADDRESS || `unix:path=${process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.()}`}/bus`;

export class Bus {
  #socket; #serial = 0; #waiting = new Map(); #rest = Buffer.alloc(0); #closed = false;
  /** (head, body) => {}. head: 1 the path, 2 the interface, 3 the name, 7 who sent it. Ask for signals with match(). */
  onSignal = () => {};
  /** The bus is gone, whoever closed it. */
  onClose = () => {};
  get closed() { return this.#closed; }

  /** @param {string} address such as unix:path=/run/user/1000/bus @returns {Promise<Bus>} */
  static async open(address = ownBus()) {
    const own = address.split(';').find((one) => one.startsWith('unix:')) ?? '';
    const { path, abstract } = Object.fromEntries(own.replace(/^unix:/, '').split(',').map((part) => part.split('=')).map(([key, value = '']) => [key, decodeURIComponent(value)]));
    if (!path && !abstract) throw new Error('There is no bus here that Beeko can use.');
    const bus = new Bus(), socket = bus.#socket = connect({ path: path || `\0${abstract}` });
    await new Promise((resolve, reject) => { socket.once('connect', resolve).once('error', reject); });
    socket.on('error', () => {}); // "close" follows.
    const heard = (wanted) => new Promise((resolve, reject) => {
      socket.once('close', () => reject(new Error('The bus did not let Beeko in.')));
      socket.once('data', (data) => (String(data).startsWith(wanted) ? resolve() : reject(new Error('The bus did not let Beeko in.'))));
    });
    socket.write(`\0AUTH EXTERNAL ${Buffer.from(String(process.getuid())).toString('hex')}\r\n`);
    try { await heard('OK '); } catch (error) { socket.destroy(); throw error; }
    socket.write('BEGIN\r\n');
    socket.on('data', (data) => bus.#read(data)).on('close', () => bus.#gone());
    [bus.name] = await bus.call(BUS, '/org/freedesktop/DBus', BUS, 'Hello');
    return bus;
  }
  #gone() {
    if (this.#closed) return;
    this.#closed = true;
    for (const { reject } of this.#waiting.values()) reject(new Error('The bus is gone.'));
    this.#waiting.clear();
    this.onClose();
  }

  /** @returns {Promise<any[]>} the values of the answer */
  call(to, path, face, method, signature = '', args = [], ms = 2000) {
    if (this.#closed) return Promise.reject(new Error('The bus is gone.'));
    const serial = ++this.#serial, body = new Writer(), head = new Writer();
    types(signature).forEach((type, index) => body.put(type, args[index]));
    for (const byte of [0x6c, 1, 0, 1]) head.put('y', byte); // From the lower byte up, a call, no flags, version 1.
    head.put('u', body.length);
    head.put('u', serial);
    head.put('a(yv)', [[1, ['o', path]], [2, ['s', face]], [3, ['s', method]], [6, ['s', to]], ...(signature ? [[8, ['g', signature]]] : [])]);
    head.pad(8);
    this.#socket.write(Buffer.concat([head.bytes(), body.bytes()]));
    return new Promise((resolve, reject) => {
      const late = () => { this.#waiting.delete(serial); reject(new Error(`No answer to ${method}.`)); };
      let timer = setTimeout(() => { timer = setTimeout(late, 100); }, ms); // When this computer stood still, the answer may lie here already, unread.
      const end = (give) => (value) => { clearTimeout(timer); give(value); };
      this.#waiting.set(serial, { resolve: end(resolve), reject: end(reject) });
    });
  }
  async get(to, path, face, name) { return (await this.call(to, path, PROPERTIES, 'Get', 'ss', [face, name]))[0]; }
  /** @param {string} type of the value, such as "b" */
  async set(to, path, face, name, type, value) { await this.call(to, path, PROPERTIES, 'Set', 'ssv', [face, name, [type, value]]); }
  async #ask(method, name) { return (await this.call(BUS, '/org/freedesktop/DBus', BUS, method, 's', [name]))[0]; }
  /** Whether somebody answers to this name. Asking does not start a program. */
  has(name) { return this.#ask('NameHasOwner', name); }
  /** The program behind a name, by its number, and whose it is. */
  pidOf(name) { return this.#ask('GetConnectionUnixProcessID', name); }
  userOf(name) { return this.#ask('GetConnectionUnixUser', name); }
  match(rule) { return this.#ask('AddMatch', rule); }

  #read(data) {
    this.#rest = this.#rest.length ? Buffer.concat([this.#rest, data]) : data;
    while (this.#rest.length >= 16) {
      const size = this.#rest.readUInt32LE(4), fields = this.#rest.readUInt32LE(12), start = (16 + fields + 7) & ~7, whole = start + size;
      if (whole > MOST || whole < 16 || this.#rest[0] !== 0x6c) return void this.#socket.destroy();
      if (this.#rest.length < whole) return;
      const message = this.#rest.subarray(0, whole);
      this.#rest = this.#rest.subarray(whole);
      this.#take(message, start);
    }
  }
  /** One message. What a program sends may be broken, and then only the call that waits for it fails. */
  #take(message, start) {
    let one;
    try {
      const kind = message[1], head = Object.fromEntries(new Reader(message, 12).get('a(yv)'));
      one = this.#waiting.get(head[5]);
      if (kind !== 4 && !one) return;
      this.#waiting.delete(head[5]);
      const reader = new Reader(message.subarray(start)), values = types(head[8] ?? '').map((type) => reader.get(type));
      if (kind === 4) return void this.onSignal(head, values);
      if (kind === 2) one.resolve(values); else one.reject(new Error(`${head[4]}: ${values[0] ?? ''}`));
    } catch (error) { one?.reject(error); }
  }
  close() { this.#socket?.destroy(); this.#gone(); }
}
