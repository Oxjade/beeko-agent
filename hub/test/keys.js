// Keys as a phone and a browser make them, for the tests of a signed yes.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import nacl from 'tweetnacl';

const to64 = (value) => Buffer.from(value).toString('base64url');
const sha256 = (value) => createHash('sha256').update(value).digest();

/** The quiet key of a phone. key: its open half, which goes to the server. */
export function quietKey() {
  const { publicKey, secretKey } = nacl.sign.keyPair(), key = to64(publicKey);
  return { key, sign: (text) => ({ key, sig: to64(nacl.sign.detached(Buffer.from(text), secretKey)) }) };
}
/** A key as the Keystore or the Secure Enclave makes it: it signs the text itself. */
export function phoneKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), spki = publicKey.export({ type: 'spki', format: 'der' }), key = to64(sha256(spki));
  return { made: () => ({ spki: to64(spki) }), key, sign: (text) => ({ key, sig: to64(sign('sha256', Buffer.from(text), privateKey)) }) };
}
/** A passkey as a browser makes it. Every part can be made wrong on purpose. */
export function passkey(origin = 'https://beeko.example.com') {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = publicKey.export({ format: 'jwk' }), id = randomBytes(16);
  const key = to64(sha256(publicKey.export({ type: 'spki', format: 'der' })));
  let count = 0;
  const client = (type, challenge, more) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...more }));
  const auth = (flags, host = new URL(origin).hostname, number = ++count) => { const end = Buffer.alloc(5); end[0] = flags; end.writeUInt32BE(number, 1); return Buffer.concat([sha256(host), end]); };
  return {
    key,
    made(challenge, { flags = 0x45, ...more } = {}) {
      const size = Buffer.alloc(2); size.writeUInt16BE(id.length);
      const cose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), Buffer.from(jwk.x, 'base64url'), Buffer.from('225820', 'hex'), Buffer.from(jwk.y, 'base64url')]);
      return { clientData: to64(client('webauthn.create', challenge, more)), authData: to64(Buffer.concat([auth(flags), Buffer.alloc(16), size, id, cose])) };
    },
    sign(text, { flags = 5, host, number, type = 'webauthn.get', ...more } = {}) {
      const clientData = client(type, to64(sha256(text)), more), authData = auth(flags, host, number);
      return { key, clientData: to64(clientData), authData: to64(authData), sig: to64(sign('sha256', Buffer.concat([authData, sha256(clientData)]), privateKey)) };
    },
  };
}
