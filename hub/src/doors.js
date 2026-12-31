// Opens the ports: which addresses Beeko listens on, who may come in there, and what the link for a phone holds.
// Two rules count above all. A link that begins with http:// never holds a public address. And without HTTPS nobody from a public address gets a single byte.
import { createServer } from 'node:net';
import { isHomeHost } from '../../shared/address.js';
import { addressesOf, isNear, isOpen, vpnOf } from './network.js';
import { chosen, isLoopback, isPrivate, leadsTo, listensOn, trustedIn } from './way.js';

/** @typedef {{ mode: 'url'|'address'|'home'|'none',
 *   at: string|null,                             // where phones reach it: "https://beeko.example.com", "http://100.101.102.103:4747", or null when they cannot
 *   listens: string[],                           // "127.0.0.1:4747", or "*:4747" for every address
 *   waits: string|null,                          // the address or name in BEEKO_ADDRESS that is not there yet
 *   vpn: { name: string, address: string }[]     // only for none: what could be chosen
 * }} Way
 *  url: behind a proxy with HTTPS. address: in a VPN or another private network. home: in the network at home. none: this server is on the internet, and nothing was chosen. */

const HERE = '127.0.0.1';
const EVERYWHERE = undefined; // As Node.js calls it: every address of both kinds.

/** @returns {Promise<number>} the port, which is another one when 0 was asked for */
export const listen = (server, port, host) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen({ port, host }, () => { server.off('error', reject); resolve(server.address().port); });
});

export class Doors {
  #given; #more; #container; #network;
  #interfaces = {}; #out = null; #seen = '';
  /** Where the name in BEEKO_ADDRESS led when it was checked. It is not asked again, so it cannot lead somewhere else later. @type {string[]} */
  #checked = [];
  #server; #over = false;
  /** More listeners. Each hands its connections to the hub's own server. @type {Map<string, import('node:net').Server>} */
  #others = new Map();
  /** @type {Way['mode']} */ mode = 'none';
  /** @type {number} */ port;
  /** The proxy that speaks for others, or null. */ trusted = null;
  /** BEEKO_URL, or empty. */ url = '';
  /** What the hub is called apart from its own name. @type {string[]} */ names = [];

  /** The settings as text, as they stand in the environment. Throws a WrongSetting. @param {{ url?: string, address?: string, listens?: string, proxy?: string, container?: boolean, network: import('./network.js').Network }} options */
  constructor({ url, address, listens, proxy, container = false, network }) {
    this.#given = chosen({ url, address });
    this.#more = listensOn(listens);
    const trusted = trustedIn(proxy, container);
    if (this.#given?.mode === 'url') Object.assign(this, { url: this.#given.origin, names: [this.#given.host], trusted });
    else if (this.#given) this.names = [this.#given.name];
    this.#container = container;
    this.#network = network;
  }

  /** Looks at this server and its network. Throws a WrongSetting when the name in BEEKO_ADDRESS leads to a public address. */
  async look() {
    try { this.#interfaces = this.#network.interfaces(); } catch { this.#interfaces = {}; }
    const now = JSON.stringify(this.#interfaces);
    if (now !== this.#seen) this.#out = await this.#network.wayOut();
    this.#seen = now;
    this.mode = this.#modeNow();
    if (this.mode === 'address' && !this.#checked.length) this.#checked = await leadsTo(this.#given.name, this.#network.lookup ?? (async () => []));
  }
  #modeNow() {
    const open = isOpen(this.#interfaces), { mode, name } = this.#given ?? {};
    if (mode) return mode === 'url' ? 'url' : isHomeHost(name) && !isPrivate(name) && !open ? 'home' : 'address'; // A name that only a network at home knows.
    return open || this.#container ? 'none' : 'home'; // A container cannot know the address of its server.
  }

  /** Opens the port on every address that is there. Call look() before. @param {import('node:http').Server} server */
  async open(server, port) {
    this.#server = server;
    server.on('connection', (socket) => { if (!this.#admits(socket.remoteAddress)) socket.destroy(); }); // Before a byte is read. It runs for every listener.
    this.port = await listen(server, port, this.#main());
    await this.#openOthers();
  }
  /** Again after a while: a network may have changed, or a VPN has come up. */
  async again() {
    const before = this.mode;
    await this.look();
    if (this.#over) return;
    if (this.mode !== before || !this.#server.listening) {
      this.#closeOthers();
      this.#server.close(); // Phones that are connected stay.
      await listen(this.#server, this.port, this.#main());
    }
    await this.#openOthers();
    if (this.#over) { this.#server.close(); this.#closeOthers(); } // It was stopped in the meantime.
  }
  /** For good. The first listener belongs to the hub, which closes it. */
  close() { this.#over = true; this.#closeOthers(); }
  #closeOthers() {
    for (const other of this.#others.values()) other.close();
    this.#others.clear();
  }

  #everywhere() { return this.mode === 'home' || (this.#more === 'all' && this.mode !== 'none'); }
  #main() { return this.#everywhere() ? EVERYWHERE : HERE; }
  /** The listeners besides the first one. An address that this server does not have yet is left out, and tried again later. */
  async #openOthers() {
    if (this.#everywhere() || this.mode === 'none') return;
    for (const address of new Set([...(this.mode === 'address' ? this.#checked : []), ...this.#more])) {
      if (address === HERE || this.#others.has(address)) continue;
      const other = createServer((socket) => this.#server.emit('connection', socket));
      try { await listen(other, this.port, address); } catch (error) { if (error.code === 'EADDRNOTAVAIL') continue; throw error; }
      other.on('error', () => {}); // Without a listener it would end the whole program.
      this.#others.set(address, other);
    }
  }

  /** @param {string|undefined} address missing when the connection ended before anybody could look */
  #admits(address) {
    if (this.mode === 'url') return this.trusted.has(address);
    return this.mode === 'home' ? isNear(address, this.#interfaces) : this.mode === 'address' ? isPrivate(address) : isLoopback(address);
  }

  /** Where phones reach this server, the best one first. In the mode url its name. */
  addresses() {
    if (this.mode === 'url') return this.names;
    if (this.mode === 'address') return this.#ready() ? this.names : [];
    return this.mode === 'none' ? [] : this.#given ? this.names : addressesOf(this.#now(), this.#out);
  }
  #now() { try { return this.#network.interfaces(); } catch { return {}; } }
  #ready() { return this.#checked.some((address) => this.#everywhere() || address === HERE || this.#others.has(address)); }

  /** For the check before the start: whether the address in BEEKO_ADDRESS is not there yet. */
  missing() {
    const here = Object.values(this.#interfaces).flatMap((list) => (list ?? []).map((item) => item.address));
    return this.mode === 'address' && !this.#container && !this.#checked.some((address) => here.includes(address));
  }

  /** The beginning of every link. host: one of addresses(). Without one it leads only to this server itself. */
  baseOf(host = this.addresses()[0] ?? HERE) {
    if (this.mode === 'url') return this.url;
    if (!isPrivate(host) && !this.addresses().includes(host)) throw new Error(`${host} is not a private address.`); // A name among them was looked up, or only a network at home knows it.
    return `http://${host.includes(':') ? `[${host}]` : host}:${this.port}`;
  }

  /** @returns {Way} */
  way() {
    const [best] = this.addresses(), listens = [this.#everywhere() ? '*' : HERE, ...this.#others.keys()];
    return {
      mode: this.mode, at: best ? this.baseOf(best) : null,
      listens: listens.map((address) => `${address.includes(':') ? `[${address}]` : address}:${this.port}`),
      waits: this.mode === 'address' && !best ? this.#given.name : null,
      vpn: this.mode === 'none' && !this.#container ? vpnOf(this.#interfaces) : [],
    };
  }
}
