// Everything the browser asks for goes through here. It looks each name up itself and connects only to the address that it checked, so neither a redirect,
// a frame, a picture nor a name that changes its address leads into the private network.
import { rmSync } from 'node:fs';
import { chmod } from 'node:fs/promises';
import { Agent, createServer, request } from 'node:http';
import { connect, isIP } from 'node:net';
import { guardedLookup, isHere, isPublic } from '../web.js';

const PRIVATE = 'That address is inside a private network.', HERE = 'That address is this server itself. It is only opened when the person writes it in the chat.', PORT = 'Only the ordinary ports of the web can be used, 80 and 443.';
const NAMED_MS = 10_000, CONNECT_MS = 20_000;
const bare = (host) => host.replace(/^\[|\]$/g, '').toLowerCase();

/** Why a site could not be reached, in words for the person. */
function reason(error, host) {
  if (/private network/.test(error.message)) return error.here ? HERE : PRIVATE;
  if (error.message === PORT) return PORT;
  if (['ENOTFOUND', 'EAI_AGAIN', 'ENODATA'].includes(error.code)) return `Could not find ${host}. The name may be wrong.`;
  if (error.code === 'ECONNREFUSED') return `${host} does not accept connections.`;
  return `${host} did not answer.`;
}

class Guard {
  #sockets = new Set(); #why = new Map(); #named = null; #waiting = new Map();
  /** own: 'host:port' in the private network that may be reached all the same, for tests. named: whether the person wrote this host, with this port when one is given. Without it nothing is asked about ports and about this server itself. */
  constructor({ allowed = isPublic, resolve, own = [], named, ports = Boolean(named), here = isHere }) {
    Object.assign(this, { allowed, resolve, own: new Set(own), named, ports, here });
    this.agent = new Agent({ keepAlive: true, maxFreeSockets: 32 });
    this.server = createServer((request, response) => this.#plain(request, response)).on('connect', (request, socket, head) => this.#secure(request, socket, head));
    this.server.on('connection', (socket) => this.#keep(socket));
  }
  #keep(socket) { this.#sockets.add(socket); return socket.on('error', () => {}).once('close', () => this.#sockets.delete(socket)); }

  // ---- Only hosts that were named ----
  // A page can ask the browser to look up or connect to "what-you-typed.evil.example" without sending a request. That would tell the owner of evil.example what was typed.
  // So once somebody has called name(), a connection to a host that no request has named waits, and nobody even looks it up.
  name(host) {
    host = bare(host);
    (this.#named ??= new Set()).add(host);
    for (const go of this.#waiting.get(host) ?? []) go(true);
    this.#waiting.delete(host);
  }
  /** Everything may be reached from now on, because the person has the browser and its pages have their own lines back. What waited before that was asked for by the page alone. */
  anywhere(on) { this.open = on; for (const all of this.#waiting.values()) for (const go of all) go(false); }
  #known(host, socket) {
    if (!this.#named || this.open || this.#named.has(host)) return true;
    return new Promise((done) => {
      const all = this.#waiting.get(host) ?? new Set(), end = (known) => { clearTimeout(timer); all.delete(end); if (!all.size) this.#waiting.delete(host); done(known); };
      const timer = setTimeout(() => end(false), NAMED_MS);
      this.#waiting.set(host, all.add(end));
      socket.once('close', () => end(false));
    });
  }

  /** Where to connect. Throws for a number that is not allowed: Node does not look up a number, so the lookup would never see it. */
  #to(host, port) {
    if (this.own.has(`${host}:${port}`)) return { host, port, lookup: guardedLookup(() => true, this.resolve) };
    let here = false;
    const own = Boolean(this.named) && !this.named(host), allowed = (ip) => this.allowed(ip) && !(own && this.here(ip) && (here = true)), no = (error) => Object.assign(error, { here });
    if (this.ports && ![80, 443].includes(port) && !this.named(host, port)) throw new Error(PORT);
    if (isIP(host) && !allowed(host)) throw no(new Error(PRIVATE));
    const find = guardedLookup(allowed, this.resolve);
    return { host, port, lookup: (name, options, done) => find(name, options, (error, ...found) => done(error && no(error), ...found)) };
  }
  #failed(host, port, error) { const why = reason(error, host); if (this.#why.size > 200) this.#why.clear(); this.#why.set(`${host}:${port}`, why); return why; }
  /** Why this address could not be reached the last time, or undefined. @param {string|URL} url */
  why(url) { const { hostname, port, protocol } = new URL(url); return this.#why.get(`${bare(hostname)}:${port || (protocol === 'https:' ? 443 : 80)}`); }
  forget() { this.#why.clear(); }

  /** http:// */
  #plain(incoming, response) {
    const url = URL.parse(incoming.url);
    if (url?.protocol !== 'http:') return response.writeHead(400).end();
    const host = bare(url.hostname), port = Number(url.port || 80);
    let to;
    const no = (error) => {
      const why = this.#failed(host, port, error);
      if (response.headersSent) return response.destroy();
      response.writeHead([PRIVATE, HERE, PORT].includes(why) ? 403 : 502, { 'content-type': 'text/plain' }).end(why);
    };
    try { to = this.#to(host, port); } catch (error) { return no(error); }
    // A plain GET that no request named is the browser itself, which fetches a missing certificate.
    if (incoming.method !== 'GET' && this.#named && !this.open && !this.#named.has(host)) return response.writeHead(403).end();
    const headers = { ...incoming.headers };
    delete headers['proxy-connection'];
    const outgoing = request({ ...to, agent: this.agent, method: incoming.method, path: url.pathname + url.search, headers }, (answer) => {
      this.#why.delete(`${host}:${port}`);
      response.writeHead(answer.statusCode, answer.headers);
      answer.on('error', () => response.destroy()).pipe(response);
    });
    outgoing.on('error', no);
    incoming.pipe(outgoing);
    response.on('close', () => outgoing.destroy());
  }
  /** https:// and everything else that is encrypted. Nobody here can read it. */
  async #secure({ url }, socket, head) {
    const at = url.lastIndexOf(':'), host = bare(url.slice(0, at)), port = Number(url.slice(at + 1));
    const no = (error) => { const why = this.#failed(host, port, error); socket.end(`HTTP/1.1 ${[PRIVATE, HERE, PORT].includes(why) ? '403 Forbidden' : '502 Bad Gateway'}\r\n\r\n`); };
    if (!await this.#known(host, socket)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    let to, refused = false;
    try { to = this.#to(host, port); } catch (error) { return no(error); }
    const out = this.#keep(connect(to, () => {
      out.setTimeout(0);
      this.#why.delete(`${host}:${port}`);
      socket.write('HTTP/1.1 200 OK\r\n\r\n');
      if (head.length) out.write(head);
      out.pipe(socket).pipe(out);
    }));
    out.setTimeout(CONNECT_MS, () => out.destroy(new Error('late')));
    out.on('error', (error) => { if (!out.bytesWritten && !out.bytesRead) { refused = true; no(error); } });
    out.on('close', () => { if (!refused) socket.destroy(); });
    socket.on('close', () => out.destroy());
  }
  close() { this.server.close(); this.agent.destroy(); for (const socket of this.#sockets) socket.destroy(); if (this.path) rmSync(this.path, { force: true }); }
}

/** @param {{ allowed?: (ip: string) => boolean, resolve?: any, path?: string, own?: Iterable<string>, named?: (host: string, port?: number) => boolean, ports?: boolean, here?: (ip: string) => boolean }} [options]  path: a unix socket for the service of the browser. Without it a port on 127.0.0.1 */
export async function startGuard({ path, ...options } = {}) {
  const guard = Object.assign(new Guard(options), { path });
  if (path) rmSync(path, { force: true });
  await new Promise((done, fail) => { guard.server.once('error', fail); guard.server.listen(path ?? { port: 0, host: '127.0.0.1' }, () => done()); });
  if (path) await chmod(path, 0o660);
  else guard.port = guard.server.address().port;
  return guard;
}
