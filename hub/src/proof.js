// Checks that a yes was made by the key of a phone, over exactly this text. Each phone has two keys.
// The quiet key (Ed25519) signs by itself after a tap. It works everywhere, also in a page without HTTPS.
// The finger key (ES256: P-256 and SHA-256) signs only after finger, face or PIN. The iPhone and Android app signs the text itself. A browser signs with a
// passkey (WebAuthn), and there the hash of the text is the challenge.
import { createHash, createPublicKey, timingSafeEqual, verify } from 'node:crypto';
import nacl from 'tweetnacl';

/** @typedef {{ id: string, kind: 'phone'|'passkey', spki: string, credential?: string, origin?: string, count: number }} Key   id: the hash of the key */
/** @typedef {{ key: string, sig: string, clientData?: string, authData?: string }} Proof   all of it base64url */

const sha256 = (value) => createHash('sha256').update(value).digest();
const bytes = (text, max = 4096) => {
  if (typeof text !== 'string' || text.length > max || !/^[\w-]+$/.test(text)) throw new Error('not base64url');
  return Buffer.from(text, 'base64url');
};
const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);
export const keyId = (spki) => sha256(bytes(spki)).toString('base64url');
export const challengeOf = (text) => sha256(text).toString('base64url');

const PRESENT = 1, VERIFIED = 4, MAY_COPY = 8, COPIED = 16, HAS_KEY = 64; // Bits of the flags byte.

/** The two texts that come with every answer of a passkey. Throws when they are not from this page, for this challenge, with the person there. */
function readPasskey({ clientData, authData }, { type, challenge, origin }) {
  const client = JSON.parse(bytes(clientData).toString('utf8')), auth = bytes(authData);
  if (client.type !== type) throw new Error('made for something else');
  if (client.challenge !== challenge) throw new Error('made for another text');
  if (client.origin !== origin || client.crossOrigin === true || client.topOrigin !== undefined) throw new Error('made on another page');
  if (auth.length < 37 || !same(auth.subarray(0, 32), sha256(new URL(origin).hostname))) throw new Error('made for another address');
  const flags = auth[32];
  if (!(flags & PRESENT) || !(flags & VERIFIED)) throw new Error('made without fingerprint, face or PIN');
  if ((flags & COPIED) && !(flags & MAY_COPY)) throw new Error('not written correctly');
  return { auth, flags, count: auth.readUInt32BE(33) };
}

// An ES256 key as WebAuthn writes it (COSE, in the one short form that CTAP2 allows): 77 bytes that differ only in x and y.
const COSE = [Buffer.from('a5010203262001215820', 'hex'), Buffer.from('225820', 'hex')];

/** The key in the answer to "make a new passkey". challenge: the random one from the hub. @returns {Key} Throws when it does not fit. */
export function passkeyFrom(made, { challenge, origin }) {
  const { protocol, hostname } = new URL(origin);
  if (protocol !== 'https:' && hostname !== 'localhost') throw new Error('not a secure page');
  const { auth, flags, count } = readPasskey(made, { type: 'webauthn.create', challenge, origin });
  if (!(flags & HAS_KEY)) throw new Error('there is no key in it');
  const size = auth.readUInt16BE(53), credential = auth.subarray(55, 55 + size), cose = auth.subarray(55 + size, 55 + size + 77);
  if (!size || size > 1023 || cose.length !== 77 || !same(cose.subarray(0, 10), COSE[0]) || !same(cose.subarray(42, 45), COSE[1])) throw new Error('not an ES256 key');
  const [x, y] = [cose.subarray(10, 42), cose.subarray(45)].map((part) => part.toString('base64url'));
  const spki = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' }).export({ type: 'spki', format: 'der' }).toString('base64url'); // Throws for a point that is not on the curve.
  return { id: keyId(spki), kind: 'passkey', spki, credential: credential.toString('base64url'), origin, count };
}
/** The open half of a key that the phone made in its Keystore or Secure Enclave. @returns {Key} */
export function phoneKeyFrom(spki) {
  const key = createPublicKey({ key: bytes(spki), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('not an ES256 key');
  const whole = key.export({ type: 'spki', format: 'der' }).toString('base64url'); // One spelling for the same key.
  return { id: keyId(whole), kind: 'phone', spki: whole, count: 0 };
}

/** Whether this key signed exactly this text. Never throws. @param {string} text @param {Key} key @param {Proof} proof
 *  @returns {{ ok: true, count: number } | { ok: false, why: string }} */
export function checkProof(text, key, proof) {
  try {
    if (proof.key !== key.id) throw new Error('made with another key');
    let signed = Buffer.from(text), count = 0;
    if (key.kind === 'passkey') {
      const read = readPasskey(proof, { type: 'webauthn.get', challenge: challengeOf(text), origin: key.origin });
      ({ count } = read);
      // Many passkeys always say 0. Any other number has to grow, or there are two copies of the key.
      if ((count || key.count) && count <= key.count) throw new Error('made with an old copy of the key');
      signed = Buffer.concat([read.auth, sha256(bytes(proof.clientData))]);
    }
    const open = createPublicKey({ key: bytes(key.spki), format: 'der', type: 'spki' });
    if (!verify('sha256', signed, { key: open, dsaEncoding: 'der' }, bytes(proof.sig))) throw new Error('not signed by this phone, or something in it was changed');
    return { ok: true, count };
  } catch (error) { return { ok: false, why: error instanceof SyntaxError ? 'not written correctly' : error.message }; }
}

/** The open half of a quiet key, as the phone sends it: 32 bytes. @param {unknown} key @returns {string} Throws when it is none. */
export function tapKeyFrom(key) {
  const read = bytes(key, 43);
  if (read.length !== nacl.sign.publicKeyLength || read.toString('base64url') !== key || !read.some(Boolean)) throw new Error('not a quiet key');
  return key;
}
/** Whether this quiet key signed exactly this text. Never throws. @param {string} text @param {string} key @param {string} sig @returns {{ ok: true } | { ok: false, why: string }} */
export function checkTap(text, key, sig) {
  try {
    const mark = bytes(sig, 86);
    if (mark.length !== nacl.sign.signatureLength || !nacl.sign.detached.verify(Buffer.from(text), mark, Buffer.from(tapKeyFrom(key), 'base64url'))) throw new Error('not signed by this phone, or something in it was changed');
    return { ok: true };
  } catch (error) { return { ok: false, why: error.message }; }
}
