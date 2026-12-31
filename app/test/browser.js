// The parts of a browser that keep the keys of a phone: its memory, the address of the page, and a chip that asks for finger, face or PIN.
// Import this before anything from the app, because device.js looks at once where it runs.
import { passkey } from '../../hub/test/keys.js';
import { passkeyFrom } from '../../hub/src/proof.js';

const memory = new Map(), bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64url')), to64 = (value) => Buffer.from(value).toString('base64url');
/** yes: what the person does when the finger is asked for. asked: what the chip was asked, the newest last. */
export const chip = { there: true, yes: true, asked: [] };
const made = new Map(); // The keys in the chip, by their number. A new one does not take the place of an old one.

export const ORIGIN = 'https://beeko.example.com';
export const saved = { get: (key) => JSON.parse(memory.get(`beeko:${key}`) ?? 'null'), set: (key, value) => memory.set(`beeko:${key}`, JSON.stringify(value)) };
globalThis.localStorage = { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)), removeItem: (key) => memory.delete(key) };
globalThis.location = new URL(ORIGIN);
globalThis.isSecureContext = true;
globalThis.PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => chip.there };

const no = () => Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' });
const credentials = {
  async create({ publicKey }) {
    chip.asked.push(publicKey);
    if (!chip.yes) throw no();
    const challenge = to64(publicKey.challenge), key = passkey(ORIGIN), first = key.made(challenge), { spki, credential } = passkeyFrom(first, { challenge, origin: ORIGIN });
    made.set(credential, key);
    return { rawId: bytes(credential), response: { clientDataJSON: bytes(first.clientData), getAuthenticatorData: () => bytes(first.authData), getPublicKey: () => bytes(spki) } };
  },
  async get({ publicKey }) {
    chip.asked.push(publicKey);
    const key = publicKey.allowCredentials.map(({ id }) => made.get(to64(id))).find(Boolean);
    if (!chip.yes || !key) throw no();
    // The one of the server's tests hashes the text itself. Here the app has already done it.
    const { clientData, authData, sig } = key.sign('', { challenge: to64(publicKey.challenge) });
    return { response: { clientDataJSON: bytes(clientData), authenticatorData: bytes(authData), signature: bytes(sig) } };
  },
};
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/140', language: 'en', credentials } });
