// One request to a service in the home. A certificate that a service made for itself counts after the person has compared it once, and then only that one does.
import { request as plainRequest } from 'node:http';
import { isIP } from 'node:net';
import { connect } from 'node:tls';
import { PlainError } from '../checks.js';
import { guardedLookup, isPublic } from '../web.js';

const HANDSHAKE_MS = 10_000;
export const hostOf = (url) => url.hostname.replace(/^\[|\]$/g, '');

/** It showed a certificate that nobody has agreed to. Nothing was sent to it. print: its fingerprint */
export class Unknown extends Error { constructor(print) { super('unknown certificate'); this.print = print; } }
/** It gave no answer. sent: the request was on its way, so it may have been carried out all the same. */
export class Silent extends PlainError { constructor(text, { sent, code } = {}) { super(text); this.sent = Boolean(sent); this.code = code; } }

/** Who the name leads to. near: only addresses that are not on the internet, because the key goes there without HTTPS. */
const lookupFor = (near, net) => {
  const guarded = guardedLookup(near ? (ip) => !isPublic(ip) : () => true, net?.resolve);
  return (host, options, done) => guarded(host, options, (error, ...found) => done(error && !error.code ? Object.assign(error, { code: 'EPUBLIC' }) : error, ...found));
};

/** An open line on which nothing has been sent yet. The certificate is compared here and not by the system, because one that is pinned may be out of date or signed by nobody. */
function secured(url, { print, net, signal }) {
  return new Promise((resolve, reject) => {
    const host = hostOf(url);
    const socket = connect({ host, port: Number(url.port || 443), ...(!isIP(host) && { servername: host }), lookup: lookupFor(false, net), rejectUnauthorized: false, ALPNProtocols: ['http/1.1'] });
    const stop = () => socket.destroy(signal.reason);
    const timer = setTimeout(() => socket.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), HANDSHAKE_MS);
    const done = (deed) => { clearTimeout(timer); signal.removeEventListener('abort', stop); socket.off('error', fail); deed(); };
    const fail = (error) => done(() => { socket.on('error', () => {}); reject(error); });
    socket.once('error', fail);
    socket.once('secureConnect', () => {
      const shown = socket.getPeerCertificate().fingerprint256;
      if (shown && (print ? shown === print : socket.authorized)) return done(() => resolve({ socket, print: shown, known: socket.authorized }));
      done(() => { socket.on('error', () => {}); socket.destroy(); reject(new Unknown(shown)); });
    });
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop);
  });
}

/** Whether everybody can trust its certificate, and its fingerprint for the person. Nothing is sent, least of all the key.
 *  @param {URL} url @returns {Promise<{ known: boolean, print: string|null }>} */
export async function lookAt(url, { net, signal }) {
  try {
    const { socket, print } = await secured(url, { net, signal });
    socket.on('error', () => {}); socket.destroy();
    return { known: true, print };
  } catch (error) {
    if (error instanceof Unknown) return { known: false, print: error.print };
    signal.throwIfAborted();
    throw new Silent('', { code: error.code });
  }
}

/** Sends one request and reads the answer. It never goes anywhere else: a redirect is an answer like any other.
 *  @param {URL} url @param {{ method?: string, headers?: Record<string, string>, body?: string, print?: string, near?: boolean, most?: number, net?: any, signal: AbortSignal }} options
 *    print: the only certificate that counts. Without it, one that everybody can trust
 *  @returns {Promise<{ status: number, reason: string, headers: any, text: string, bytes: number, cut: boolean }>} */
export async function ask(url, { method = 'GET', headers = {}, body, print, near = false, most = 2_000_000, net, signal }) {
  const host = hostOf(url);
  if (near && isIP(host) && isPublic(host)) throw new Silent('', { code: 'EPUBLIC' });
  let socket, sent = false;
  try {
    if (url.protocol === 'https:') ({ socket } = await secured(url, { print, net, signal }));
    return await new Promise((resolve, reject) => {
      const going = plainRequest({
        host, port: Number(url.port || (socket ? 443 : 80)), path: url.pathname + url.search, method, signal,
        ...(socket ? { createConnection: () => socket } : { agent: false, lookup: lookupFor(near, net) }), // With an agent beside it, Node would open a line of its own.
        headers: { host: url.host, 'user-agent': 'Beeko', accept: 'application/json, text/plain;q=0.9, */*;q=0.5', connection: 'close', ...headers, ...(body !== undefined ? { 'content-length': Buffer.byteLength(body) } : method !== 'GET' && { 'content-length': 0 }) },
      }, async (response) => {
        const parts = []; let bytes = 0, cut = false;
        try {
          for await (const part of response) { parts.push(part); bytes += part.length; if (bytes > most) { cut = true; break; } } // Some answers never end.
          resolve({ status: response.statusCode, reason: response.statusMessage, headers: response.headers, text: Buffer.concat(parts).subarray(0, most).toString(), bytes, cut });
        } catch (error) { reject(error); }
      });
      const line = (one) => (socket || one.readyState === 'open' ? (sent = true) : one.destroyed ? undefined : one.once('connect', () => { sent = true; }));
      going.once('socket', line);
      going.on('error', reject);
      going.end(body);
    });
  } catch (error) {
    socket?.destroy();
    if (error instanceof Unknown) throw error;
    throw new Silent('', { sent, code: signal.aborted ? 'ETIMEDOUT' : error.code });
  }
}
