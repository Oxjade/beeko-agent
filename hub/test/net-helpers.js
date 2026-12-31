// For the tests about addresses, proxies and the command: the program itself, the command, a small reverse proxy and a network that a test can change.
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
export const CLI = [...NODE, file('../src/cli.js')], MAIN = [...NODE, file('../src/main.js')];
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits until look() gives something true. Long, because the machine may be busy; only a test that fails waits for it. */
export async function until(look, what = String(look)) {
  for (const end = Date.now() + 30_000; Date.now() < end; await pause(20)) { const found = await look(); if (found) return found; }
  throw new Error(`Never happened: ${what}`);
}

const homes = [], programs = new Set(), proxies = new Set();
after(() => { for (const program of programs) program.kill('SIGKILL'); for (const close of proxies) close(); for (const home of homes) rmSync(home, { recursive: true, force: true }); });
export function newHome() { homes.push(mkdtempSync(join(tmpdir(), 'beeko-net-'))); return homes.at(-1); }

/** Runs a program until it ends. @param {string[]} what @returns {Promise<{ code: number, out: string, problem: string }>} */
export const runs = ([program, ...args], env = {}) => new Promise((resolve) => execFile(program, args, { env: { ...process.env, BEEKO_ALLOW_ROOT: '1', ...env }, timeout: 25_000 },
  (error, out, problem) => resolve({ code: error ? error.code ?? error.signal : 0, out, problem })));
/** Starts a program and collects what it says. @param {string[]} what */
export function starts([program, ...args], env = {}) {
  const one = spawn(program, args, { env: { ...process.env, BEEKO_ALLOW_ROOT: '1', ...env } });
  programs.add(one);
  const it = { program: one, said: '', ended: new Promise((resolve) => one.on('exit', (code, signal) => { programs.delete(one); resolve(code ?? signal); })) };
  for (const stream of [one.stdout, one.stderr]) stream.on('data', (text) => { it.said += text; });
  return { ...it, says: (what) => until(() => what.exec(it.said), String(what)), all: () => it.said, end: (signal = 'SIGTERM') => { one.kill(signal); return it.ended; } };
}

export const at = (address, more) => [{ address, family: address.includes(':') ? 'IPv6' : 'IPv4', internal: false, ...more }];
export const LOOP = { lo: at('127.0.0.1', { internal: true }) };
/** A network that a test can change. names: where names lead. */
export const fakeNetwork = (now, out = null, names = {}) => {
  const net = { now, out, names, asked: 0, interfaces: () => net.now, wayOut: async () => { net.asked++; return net.out; }, lookup: async (name) => { if (!net.names[name]) throw new Error('ENOTFOUND'); return net.names[name]; } };
  return net;
};

/** A reverse proxy as nginx and Caddy are one, in front of this port. Only the TLS is missing, so it says what the visitor would see.
 *  host: whether it passes the name on or writes 127.0.0.1 in its place. from: where its visitors seem to come from, or null when it does not say that.
 *  @returns {Promise<{ port: number, origin: string, close: () => void }>} */
export async function reverseProxy(port, { host = true, from = '198.51.100.7' } = {}) {
  const headersFor = ({ headers }) => Object.entries({
    ...headers, ...(!host && { host: `127.0.0.1:${port}` }), ...(from && { 'x-forwarded-for': [headers['x-forwarded-for'], from].filter(Boolean).join(', ') }),
  }).map(([name, value]) => `${name}: ${value}`).join('\r\n');
  const sockets = new Set();
  const server = createServer((request, response) => {
    const back = connect(port, '127.0.0.1', () => back.write(`${request.method} ${request.url} HTTP/1.0\r\n${headersFor(request)}\r\n\r\n`));
    back.on('error', () => response.destroy()).pipe(response.socket);
  });
  server.on('upgrade', (request, socket, head) => {
    const back = connect(port, '127.0.0.1', () => { back.write(`GET ${request.url} HTTP/1.1\r\n${headersFor(request)}\r\n\r\n`); back.write(head); });
    for (const [one, other] of [[socket, back], [back, socket]]) { sockets.add(one); one.on('error', () => other.destroy()).on('close', () => { sockets.delete(one); other.destroy(); }).pipe(other); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const close = () => { proxies.delete(close); for (const one of sockets) one.destroy(); server.closeAllConnections(); server.close(); };
  proxies.add(close);
  return { port: server.address().port, origin: `http://127.0.0.1:${server.address().port}`, close };
}
