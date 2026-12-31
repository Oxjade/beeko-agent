// A push service and phones of our own, on 127.0.0.1. A phone opens the message with its own code, written from the receiving side of RFC 8291.
// const service = await pushService(), one = service.phone(); the hub gets { type: 'pushOn', ...one.subscription }, and what it sent stands opened in one.got.
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { createServer } from 'node:http';

const bytes = (text) => Buffer.from(text, 'base64url'), hkdf = (salt, key, info, size) => Buffer.from(hkdfSync('sha256', key, salt, info, size));

export function newPhone(endpoint) {
  const ecdh = createECDH('prime256v1'), auth = randomBytes(16);
  ecdh.generateKeys();
  return { ecdh, auth, got: [], subscription: { endpoint, p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } };
}

/** What the browser does with the body of a push. */
export function decrypt({ ecdh, auth }, body) {
  const salt = body.subarray(0, 16), size = body.readUInt32BE(16), length = body[20], sender = body.subarray(21, 21 + length), sealed = body.subarray(21 + length);
  if (sealed.length > size) throw new Error('More than one record.');
  const start = hkdf(auth, ecdh.computeSecret(sender), Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), sender]), 32);
  const open = createDecipheriv('aes-128-gcm', hkdf(salt, start, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, start, 'Content-Encoding: nonce\0', 12));
  open.setAuthTag(sealed.subarray(-16));
  const text = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
  let end = text.length - 1;
  while (text[end] === 0) end--;
  if (text[end] !== 2) throw new Error('No end sign.');
  return text.subarray(0, end).toString();
}

/** Looks at the header "authorization" as a push service does (RFC 8292). */
export function readVapid(header, origin, now = Date.now()) {
  const [, token, k] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(header) ?? [];
  if (!token) return { ok: false, why: 'form' };
  const [head, claims, signature] = token.split('.'), point = bytes(k), said = JSON.parse(bytes(claims));
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
  if (!verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, bytes(signature))) return { ok: false, why: 'signature' };
  if (said.aud !== origin) return { ok: false, why: 'aud' };
  if (!(said.exp * 1000 > now && said.exp * 1000 <= now + 86_400_000)) return { ok: false, why: 'exp' };
  return { ok: true, said, k };
}

/** Starts the push service. The test net of helpers.js leads its name push.test to it.
 *  answers: what it says next instead of taking the message, as { status, headers, body, hang }. now: the time of the hub, when that is a pretend one.
 *  onpush(phone, message): called for each message it took */
export async function pushService({ now = Date.now, onpush } = {}) {
  const got = [], answers = [], phones = new Map(), waiting = new Set();
  let asked = 0;
  const server = createServer(async (request, response) => {
    try {
      const parts = []; for await (const part of request) parts.push(part);
      const body = Buffer.concat(parts), phone = phones.get(request.url), next = answers.shift();
      asked += 1;
      if (next?.hang) return;
      if (next) return void response.on('error', () => {}).writeHead(next.status, next.headers).end(next.body ?? 'A reason that nobody reads.');
      const vapid = readVapid(request.headers.authorization ?? '', origin, now());
      if (!vapid.ok || request.headers['content-encoding'] !== 'aes128gcm' || !request.headers.ttl || body.length > 4096) return void response.writeHead(403).end();
      if (!phone) return void response.writeHead(404).end();
      const message = JSON.parse(decrypt(phone, body)), item = { phone, message, headers: request.headers, body, vapid };
      got.push(item); phone.got.push(message);
      response.writeHead(201, { location: '/m/1' }).end();
      onpush?.(phone, message);
    } finally { for (const look of waiting) look(); }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://push.test:${server.address().port}`;
  const until = (test, what) => new Promise((resolve, reject) => {
    const look = () => { if (!test()) return; clearTimeout(timer); waiting.delete(look); resolve(); };
    const timer = setTimeout(() => { waiting.delete(look); reject(new Error(`${what} Asked ${asked} times, took ${got.length}.`)); }, 15_000);
    waiting.add(look); look();
  });
  return {
    origin, got, answers, asked: () => asked,
    /** A new phone that this service knows. */
    phone() { const path = `/p/${randomBytes(6).toString('hex')}`, one = newPhone(origin + path); phones.set(path, one); return one; },
    /** Waits until it took so many messages in all, or was asked so often. */
    took: (count) => until(() => got.length >= count, `The push service never took ${count}.`), wasAsked: (count) => until(() => asked >= count, `The push service was not asked ${count} times.`),
    close() { server.closeAllConnections(); server.close(); },
    /** After close(): it is there again, at the same address. */
    open: () => new Promise((done) => { server.listen(Number(new URL(origin).port), '127.0.0.1', () => done()); }),
  };
}
