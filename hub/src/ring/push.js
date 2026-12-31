// Web Push, straight from the hub to the push service of a phone (RFC 8030, 8291 and 8292), and what stands on the locked screen. Only what Node.js has built in.
import { createCipheriv, createECDH, createHmac, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, timingSafeEqual } from 'node:crypto';
import { request as plainRequest } from 'node:http';
import { request as secureRequest } from 'node:https';
import { isIP } from 'node:net';
import { guardedLookup, isHere, isPublic, plainAddress } from '../web.js';

/** What a phone gives: subscription.toJSON() of a browser, or the same three from UnifiedPush.
 *  @typedef {{ endpoint: string, p256dh: string, auth: string }} Subscription */
/** @typedef {{ publicKey: string, privateKey: string }} Keys   base64url: 65 and 32 bytes */
/** @typedef {import('../server.js').Parts['net']} Net */

const HOUR_S = 3600;
const ANSWER_MS = 15_000;
const RECORD = 4096;                   // One record. No push service has to take a longer body.
const MOST = RECORD - 86 - 16 - 1;     // Head 86, seal 16, end sign 1.
const SIZES = [256, 1024, 2048, MOST]; // Filled up to one of these, so that the length says little about the text.

const bytes = (text) => Buffer.from(text, 'base64url');
const hkdf = (salt, key, info, size) => Buffer.from(hkdfSync('sha256', key, salt, info, size));

/** Made once. With other keys every subscription is void. @returns {Keys} */
export function newKeys() {
  const { x, y, d } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
  return { publicKey: Buffer.concat([Buffer.from([4]), bytes(x), bytes(y)]).toString('base64url'), privateKey: d };
}

/** No push service runs on this server. An address of its own would only let a phone knock where nobody outside gets in. */
const outside = (allowed = isPublic) => (ip) => allowed(ip) && !isHere(ip);
/** Why this subscription cannot be used, or nothing. The address comes from the phone, so it may lead only to the outside. @param {Subscription} phone @param {Net} net */
export function problemOf({ endpoint, p256dh, auth }, { allowed, plain } = {}) {
  const url = plainAddress(endpoint), host = url?.hostname.replace(/^\[|\]$/g, '');
  if (!url || (url.protocol !== 'https:' && !plain)) return 'This phone gave an address for ringing that cannot be used.';
  if (isIP(host) && !outside(allowed)(host)) return 'This phone gave an address for ringing that is inside a private network.'; // A name is checked when it is looked up.
  try { encrypt({ p256dh, auth }, ''); } catch { return 'This phone gave a key for ringing that cannot be used.'; }
}

/** RFC 8291: only this phone can open it. The options are for the example of the RFC.
 *  @param {Pick<Subscription, 'p256dh'|'auth'>} phone @param {string} text @returns {Buffer} the body, content-encoding aes128gcm */
export function encrypt({ p256dh, auth }, text, { salt = randomBytes(16), key, fill = true } = {}) {
  const theirs = bytes(p256dh), secret = bytes(auth), plain = Buffer.from(text), mine = createECDH('prime256v1');
  if (theirs.length !== 65 || secret.length !== 16) throw new Error('This is no subscription.');
  if (plain.length > MOST) throw new Error('Too long for a notification.');
  if (key) mine.setPrivateKey(key); else mine.generateKeys();
  const half = mine.getPublicKey();
  const start = hkdf(secret, mine.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, half]), 32);
  const cipher = createCipheriv('aes-128-gcm', hkdf(salt, start, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, start, 'Content-Encoding: nonce\0', 12));
  const size = fill ? SIZES.find((most) => plain.length <= most) : plain.length;
  const head = Buffer.alloc(21);
  salt.copy(head);
  head.writeUInt32BE(RECORD, 16);
  head[20] = half.length;
  return Buffer.concat([head, half, cipher.update(plain), cipher.update(Buffer.from([2])), cipher.update(Buffer.alloc(size - plain.length)), cipher.final(), cipher.getAuthTag()]);
}

/** RFC 8292: shows the push service that it is always the same hub. @param {string} endpoint @param {Keys} keys @param {string} contact an https page */
export function authorization(endpoint, { publicKey, privateKey }, contact, now = Date.now()) {
  const point = bytes(publicKey), part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url'), d: privateKey } });
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * HOUR_S, sub: contact })}`;
  return `vapid t=${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${publicKey}`;
}

/** Sends one. topic: a newer one with the same topic takes the place of one that has not arrived yet.
 *  @param {Subscription} phone @param {object} message @param {{ keys: Keys, contact: string, seconds: number, topic?: string, now?: number, net?: Net, most?: number }} options   most: so many milliseconds for all of it
 *  @returns {Promise<{ ok: boolean, status: number, gone?: boolean, again?: number, near?: boolean }>} gone: forget this subscription. again: seconds to wait. near: the address leads into a private network */
export function push(phone, message, { keys, contact, seconds, topic, now, net = {}, most = ANSWER_MS }) {
  const body = encrypt(phone, JSON.stringify(message)), url = new URL(phone.endpoint);
  const number = url.hostname.replace(/^\[|\]$/g, ''), may = outside(net.allowed);
  if (isIP(number) && !may(number)) return Promise.resolve({ ok: false, status: 0, near: true }); // Node never looks up a number. The server may have got this address since the phone gave it.
  return new Promise((resolve) => {
    const call = (url.protocol === 'https:' ? secureRequest : plainRequest)(url, {
      method: 'POST', agent: false, signal: AbortSignal.timeout(most), lookup: guardedLookup(may, net.resolve),
      headers: {
        authorization: authorization(phone.endpoint, keys, contact, now), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', 'content-length': body.length,
        ttl: String(seconds), urgency: 'high', // Otherwise a phone that lies still gets it when somebody picks it up.
        ...(topic && { topic: createHmac('sha256', keys.privateKey).update(topic).digest('base64url').slice(0, 32) }),
      },
    }, ({ statusCode: status = 0, headers }) => {
      const wait = Number(headers['retry-after']);
      resolve({ ok: status >= 200 && status < 300, status, ...([404, 410].includes(status) && { gone: true }), ...((status === 429 || status >= 500) && { again: Math.min(HOUR_S, wait > 0 ? wait : 60) }) });
      call.destroy(); // What else it says is for nobody, however long it is.
    });
    call.on('error', (error) => resolve(/private network/.test(error.message) ? { ok: false, status: 0, near: true } : { ok: false, status: 0, again: 60 }));
    call.end(body);
  });
}

// ---- What stands on the locked screen ----

/** Sentences for everybody to see. stopped: it did not reach its end, so nobody says "done". */
const WORDS = {
  ask: 'Needs your answer.', result: 'A task is done.', stopped: 'A task has stopped.', alarm: 'Needs attention.', brief: 'The morning brief is ready.', news: 'There is something new.', many: 'More things wait for you.', over: 'This question is over already.', test: 'This is a test.',
};
/** @typedef {keyof typeof WORDS} Kind */
const LONG = 180; // Letters. A phone shows no more of them.
const short = (text) => { const said = text.replace(/[\s\p{C}]+/gu, ' ').trim(); return said.length > LONG ? `${said.slice(0, LONG - 3).replace(/\s+\S*$/, '')}...` : said; };

/** @param {{ id: string, kind: Kind, server: string, device: string, text?: string, say?: string, words?: boolean, until?: number, no?: boolean }} what   say: another sentence for everybody to see. words: say also what it is about. no: the person may say no without opening the app @param {string} secret */
export function notice({ id, kind, server, device, text = '', say = '', words = false, until, no }, secret) {
  return { v: 1, id, kind, title: server, body: say || (words && short(text)) || WORDS[kind], ...(until && { until }), ...(no && { no: noToken({ id, device }, secret) }) };
}

/** The locked screen can say no and nothing else. The token fits one card and one phone, and travels only inside the encrypted notification. */
export const noToken = ({ id, device }, secret) => createHmac('sha256', secret).update(`no\0${id}\0${device}`).digest('base64url');
export function isNo({ id, device, token }, secret) {
  const [right, given] = [noToken({ id, device }, secret), String(token)].map((value) => Buffer.from(value));
  return right.length === given.length && timingSafeEqual(right, given);
}
