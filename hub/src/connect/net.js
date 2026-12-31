// One web request for the connections: no redirects, no cookies, a limit in bytes, and no way into the home network unless the person typed an address there.
import { request as plainRequest } from 'node:http';
import { request as secureRequest } from 'node:https';
import { isIP } from 'node:net';
import { StringDecoder } from 'node:string_decoder';
import { isHomeHost } from '../../../shared/address.js';
import { PlainError } from '../checks.js';
import { guardedLookup, isPublic } from '../web.js';

/** Whether a name leads into a home network, also a name of the person's own. It is decided once: a name that turns there later is refused. @param {string} host @param {{ resolve?: any, allowed?: (ip: string) => boolean }} net */
export const isNear = async (host, { resolve, allowed = isPublic } = {}) => isHomeHost(host) || await new Promise((done) => guardedLookup(() => true, resolve)(host, { all: true }, (error, list = []) => done(!error && list.length > 0 && list.every(({ address }) => !allowed(address)))));

/** Waits no longer than the signal says. What was begun goes on for the next one who asks. @template T @param {Promise<T>} work @param {AbortSignal} [signal] @returns {Promise<T>} */
export const stoppable = (work, signal) => new Promise((resolve, reject) => { const stop = () => reject(signal.reason); if (signal?.aborted) stop(); signal?.addEventListener('abort', stop, { once: true }); work.then(resolve, reject).finally(() => signal?.removeEventListener('abort', stop)); });

/** near: this address is in the home network because the person typed it, so the guard is off for it.
 *  @param {string} address @param {{ method?: string, headers?: object, body?: string|Buffer, signal: AbortSignal, most?: number, until?: (text: string) => boolean, near?: boolean, raw?: boolean, net?: { allowed?: (ip: string) => boolean, resolve?: any, plain?: boolean } }} options
 *  @returns {Promise<{ status: number, headers: Record<string, string>, text: string, bytes: Buffer }>} */
export function ask(address, { method = 'GET', headers = {}, body, signal, most = 2_000_000, until, near = false, net = {} }) {
  const url = new URL(address), allowed = near ? () => true : net.allowed ?? isPublic, host = url.hostname.replace(/^\[|\]$/g, '');
  const no = (text, why) => Promise.reject(Object.assign(new PlainError(text), { why }));
  if (url.username || url.password) return no('Do not put a password in the address.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && (near || net.plain))) return no('Only addresses that start with https:// are used here.');
  if (isIP(host) && !allowed(host)) return no('That address is inside a private network.');
  return new Promise((resolve, reject) => {
    const send = url.protocol === 'https:' ? secureRequest : plainRequest;
    const data = body === undefined ? undefined : Buffer.from(body);
    const going = send(url, { method, signal, agent: false, lookup: guardedLookup(allowed, net.resolve), headers: { 'user-agent': 'Beeko', ...headers, ...(data && { 'content-length': data.length }) } }, async (response) => {
      const parts = [], letters = new StringDecoder(); let size = 0, seen = '';
      try {
        for await (const part of response) {
          parts.push(part); size += part.length;
          if (size > most) throw new PlainError('The answer was too long.');
          if (until) { seen += letters.write(part); if (/\n\r?\n/.test(seen.slice(-part.length - 4)) && until(seen)) break; } // The stream may stay open after the answer.
        }
        const bytes = Buffer.concat(parts);
        resolve({ status: response.statusCode, headers: response.headers, bytes, text: bytes.toString() });
      } catch (error) { reject(error); }
    });
    going.on('error', (error) => reject(signal.aborted ? signal.reason : error instanceof PlainError ? error : Object.assign(new PlainError(`${host} did not answer.`), { why: error.code, cause: error })));
    going.end(data);
  });
}
