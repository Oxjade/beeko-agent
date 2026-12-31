// The keys of this phone, and what they sign: a yes that nobody else can make up, not even the server that asks for it.
// The quiet key is made by itself and works everywhere. In a browser the server sends the page that holds it, so whoever takes the server over gets at it too. That is why
// another machine takes no yes from a browser unless the person allowed it there. The installed app brings its own page. The finger key opens only with fingerprint, face or PIN:
// a passkey in the browser, a key in the Keystore or Secure Enclave in the phone app. A text that readYes() cannot read is never signed.
import nacl from 'tweetnacl';
import { fromBase64, toBase64 } from '../../shared/protocol.js';
import { readYes } from '../../shared/yes.js';
import * as device from './device.js';

/** @typedef {{ key: string, sig: string, clientData?: string, authData?: string }} Proof   key: the open half of the quiet key itself, or the hash of the finger key */
/** @typedef {{ phone: string, tap: { key: string, secret: string }, told?: boolean, finger?: { key: string, spki: string, credential?: string, told: boolean } }} Keys   phone: which pairing they belong to. told: the server has it */

const encoder = new TextEncoder(), LIMIT = 120_000; // Milliseconds in which the phone waits for the finger.
const UNREADABLE = 'Your server sent something that cannot be read. Update Beeko there.', NOT_SIGNED = 'This cannot be read, so it was not signed.';
const isNumber = (host) => /^[\d.]+$|^\[/.test(host);
/** Words for the person, and why: 'cancelled' when they only changed their mind. */
const problem = (text, why = 'failed') => Object.assign(new Error(text), { why });
/** What a server may ask to be signed as a challenge. No sentence and no yes looks like this, so none can hide in it. */
const isChallenge = (text) => typeof text === 'string' && /^[\w-]{16,256}$/.test(text);
const hash = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

// ---- Where they are kept ----

let now = null; // What is saved, so that two who ask at the same time never make two keys.
/** The keys belong to one pairing. With a new one, or on another server, there are new ones. @returns {Promise<Keys | null>} null when this phone is not connected */
export async function keys() {
  const phone = (await device.saved.get('hub'))?.deviceId;
  if (!phone) return null;
  if (!now) { const read = await device.saved.get('keys'); now ??= read; }
  return now?.phone === phone ? now : makeQuietKey(phone);
}
const keep = async (next) => { now = next; able.finger = Boolean(next.finger); await device.saved.set('keys', next); return next; };
/** Made by itself, the first time somebody asks for the keys of a new pairing. */
export function makeQuietKey(phone) {
  const { publicKey, secretKey } = nacl.sign.keyPair();
  return keep({ phone, tap: { key: toBase64(publicKey), secret: toBase64(secretKey) } });
}
/** What this phone can do, for whoever cannot wait. finger: it has a finger key. cannot: why it cannot get one, see cannotSign(). */
export const able = { finger: false, cannot: 'phone' };
export async function learn() { able.finger = Boolean((await keys())?.finger); able.cannot = await cannotSign(); return able; }

// ---- The quiet key ----

/** @returns {Promise<Proof>} */
export async function signQuiet(text) {
  if (!readYes(text)) throw problem(NOT_SIGNED);
  const { tap } = await keys();
  return { key: tap.key, sig: toBase64(nacl.sign.detached(encoder.encode(text), fromBase64(tap.secret))) };
}

// ---- The finger key ----

/** Why this phone or this page cannot ask for finger, face or PIN with a signature: 'page' (no HTTPS, or no name), 'phone', or null when it can. */
export async function cannotSign({ location = globalThis.location, secure = globalThis.isSecureContext } = {}) {
  if (device.kind !== 'web') return device.has('Keys') ? null : 'phone';
  if (!secure || isNumber(location.hostname)) return 'page';
  return await globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false) ? null : 'phone';
}
/** Why there is no signature. Keys.java and Keys.swift give only the word, so that what a person reads stands in one place. */
const UNSIGNED = {
  cancelled: 'That was not confirmed with your fingerprint, face or PIN.',
  refused: 'Your phone did not recognize you. Unlock it with your PIN once, then try again.',
  changed: 'Your fingerprints changed. Pair this phone again.',
  gone: 'This phone lost its key. That happens when its lock was switched off. Pair this phone again.',
  none: 'This phone has no lock. Set up a PIN in the settings of your phone, then try again.',
  failed: 'Your phone could not ask for your fingerprint, face or PIN. Try again.',
};
/** Makes a passkey for this address. challenge comes from the server, which gets `made`. This browser keeps `finger`. */
export async function makePasskey(challenge, { agent = 'Beeko', phone = device.phoneName() } = {}) {
  if (!isChallenge(challenge)) throw problem(UNREADABLE);
  let made;
  try {
    made = await navigator.credentials.create({ publicKey: {
      challenge: fromBase64(challenge), rp: { name: agent, id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `${agent}, ${phone}`, displayName: `${agent}, ${phone}` },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }], attestation: 'none', timeout: LIMIT,
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
    } });
  } catch (error) { throw why(error); }
  const { response, rawId } = made, spki = toBase64(new Uint8Array(response.getPublicKey()));
  return {
    made: { clientData: toBase64(new Uint8Array(response.clientDataJSON)), authData: toBase64(new Uint8Array(response.getAuthenticatorData())) },
    finger: { key: toBase64(await hash(fromBase64(spki))), spki, credential: toBase64(new Uint8Array(rawId)) },
  };
}
const why = (error) => { const word = error?.name === 'NotAllowedError' || error?.name === 'AbortError' ? 'cancelled' : 'failed'; return problem(UNSIGNED[word], word); };
const onPhone = async (method, data) => {
  try { return await device.native('Keys', method, data); } catch ({ code }) { const word = Object.hasOwn(UNSIGNED, code) ? code : 'failed'; throw problem(UNSIGNED[word], word); }
};
async function withFinger(text, reason) {
  const { finger } = await keys();
  if (!finger) throw problem('This phone is not set up for your fingerprint yet.', 'none');
  if (device.kind !== 'web') return { key: finger.key, sig: (await onPhone('sign', { key: finger.key, text, reason })).sig };
  try {
    const { response } = await navigator.credentials.get({ publicKey: { challenge: await hash(encoder.encode(text)), rpId: location.hostname, userVerification: 'required', timeout: LIMIT, allowCredentials: [{ type: 'public-key', id: fromBase64(finger.credential) }] } });
    return { key: finger.key, sig: toBase64(new Uint8Array(response.signature)), clientData: toBase64(new Uint8Array(response.clientDataJSON)), authData: toBase64(new Uint8Array(response.authenticatorData)) };
  } catch (error) { throw why(error); }
}
/** Signs exactly this text after finger, face or PIN. @returns {Promise<Proof>} Throws a sentence for the person. */
export async function signFinger(text) {
  const yes = readYes(text);
  if (!yes) throw problem(NOT_SIGNED);
  return withFinger(text, yes.title.replace(/\?$/, ''));
}
/** The answer to a challenge of the server: the finger was here. */
export async function answerChallenge(challenge, reason = 'Open Beeko') {
  if (!isChallenge(challenge)) throw problem(UNREADABLE);
  return withFinger(challenge, reason);
}

// ---- Telling the server ----

const challengeOf = async (hub) => { const got = await hub.want({ type: 'getChallenge' }, 'challenge'); if (!got.ok) throw problem(got.error); return hub.state.last.challenge.challenge; };
/** For the next tap: some browsers ask for the finger only right after one, and then there is no time left to ask the server. */
export const prepare = (hub) => { const coming = challengeOf(hub); coming.catch(() => {}); return coming; };
const give = (hub, key) => hub.change({ type: 'phoneKey', ...key }, 'phones', 'key');

/** After each start: the server gets the quiet key once, and both sides agree whether there is a finger key. The line may have been cut while it was told. */
export async function settleKeys({ hub }) {
  const mine = await keys(), next = { ...mine };
  if (!mine || (mine.told && mine.finger?.told !== false)) return;
  if (!mine.told && (await give(hub, { by: 'tap', key: mine.tap.key })).ok) next.told = true;
  if (mine.finger?.told === false && (await hub.loadPhones()).ok) next.finger = hub.state.phones.find(({ thisOne }) => thisOne)?.keys?.includes('finger') ? { ...mine.finger, told: true } : undefined;
  if (now === mine) await keep(next);
}
/** Makes the finger key and gives the server its open half. coming: a challenge from prepare(). Throws a sentence for the person. */
export async function setUpFinger(app, coming) {
  const { hub } = app, challenge = await (coming ?? challengeOf(hub)), before = await keys();
  // Whoever holds the phone cannot put a new key in the place of the old one without the finger that made it.
  const proof = before.finger && await answerChallenge(challenge, 'Set up this phone again');
  const { made, finger } = device.kind === 'web' ? await makePasskey(challenge, { agent: app.brand.name }) : await makeOnPhone(challenge);
  await keep({ ...before, finger: { ...finger, told: false } });
  const { ok, error } = await give(hub, { by: 'finger', ...made, ...(proof && { proof }) });
  if (ok) await keep({ ...before, finger: { ...finger, told: true } });
  else if (hub.state.link === 'online') { await keep(before); throw problem(error); } else throw problem(error);
}
async function makeOnPhone(challenge) {
  if (!isChallenge(challenge)) throw problem(UNREADABLE);
  const { spki } = await onPhone('make', { challenge, reason: 'Set up this phone' });
  return { made: { spki }, finger: { spki, key: toBase64(await hash(fromBase64(spki))) } };
}
/** Nothing of this pairing stays on the phone. */
export async function forgetKeys() { now = null; able.finger = false; await device.saved.remove('keys'); if (device.has('Keys')) await device.native('Keys', 'remove').catch(() => {}); }
