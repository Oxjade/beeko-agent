// The finger key of the phone app: what the page asks of the plugin "Keys", what the person reads when there is no signature, and that the server can check what comes out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './still.js';
import { keystore } from './keystore.js';
import { checkProof, phoneKeyFrom } from '../../hub/src/proof.js';
import { randomId } from '../../shared/protocol.js';
import { MAX_TITLE, writeYes } from '../../shared/yes.js';

// A phone around the page, before the app looks where it runs.
const phone = keystore(), memory = new Map(), asked = [];
const does = {
  Phone: { get: ({ key }) => ({ value: memory.get(key) ?? null }), set: ({ key, value }) => void memory.set(key, value), remove: ({ key }) => void memory.delete(key) },
  Keys: { make: (data) => phone.make(data), sign: (data) => phone.sign(data), remove: () => phone.remove() },
};
globalThis.androidBridge = {};
globalThis.Capacitor = {
  PluginHeaders: Object.entries(does).map(([name, methods]) => ({ name, methods: Object.keys(methods).map((method) => ({ name: method, rtype: 'promise' })) })),
  nativePromise: async (plugin, method, data) => { if (plugin === 'Keys') asked.push([method, data]); return does[plugin][method](data); },
};
const { able, answerChallenge, cannotSign, forgetKeys, keys, learn, setUpFinger, signFinger } = await import('../src/sign.js');

const text = writeYes({ id: 'c1', hub: 'atlas', machine: 'web', tool: 'run_command', nonce: 'n-1', until: Date.UTC(2026, 11, 24, 16, 30), title: 'Run "systemctl restart nginx"?', exact: 'systemctl restart nginx' });
/** A server that knows the key of this phone as the real one does. says: its answer to the next key. */
function server() {
  const it = { known: null, got: [], says: { ok: true }, challenge: randomId(32) };
  const hub = {
    state: { link: 'online', phones: [], last: {} },
    want: async () => { hub.state.last = { challenge: { challenge: it.challenge } }; return { ok: true }; },
    change: async (message) => { it.got.push(message); if (it.says.ok) it.known = phoneKeyFrom(message.spki); return it.says; },
  };
  it.app = { hub, brand: { name: 'Beeko' } };
  return it;
}
const it = server(), good = (proof, words = text) => checkProof(words, it.known, proof);
const says = (work, why, words) => assert.rejects(work, (error) => { assert.deepEqual([error.why, error.message], [why, words]); return true; });
const CANCELLED = 'That was not confirmed with your fingerprint, face or PIN.', PAIR = / Pair this phone again\.$/;

test('a phone without a lock hears what helps, and no key is made', async () => {
  memory.set('hub', JSON.stringify({ deviceId: 'phone-1' }));
  assert.equal(await cannotSign(), null, 'the app can sign, so it offers it');
  phone.lock = false;
  await says(setUpFinger(it.app), 'none', 'This phone has no lock. Set up a PIN in the settings of your phone, then try again.');
  assert.deepEqual([it.got.length, phone.keys.size, (await keys()).finger], [0, 0, undefined]);
  phone.lock = true;
});

test('a no while it is set up leaves nothing behind', async () => {
  phone.person = 'cancelled';
  await says(setUpFinger(it.app), 'cancelled', CANCELLED);
  assert.deepEqual([it.got.length, phone.keys.size, able.finger], [0, 0, false]);
  phone.person = 'yes';
});

test('the server knows the key of the phone, and the phone signs exactly the text of the card', async () => {
  await setUpFinger(it.app);
  assert.deepEqual([it.got.at(-1), phone.asked.at(-1)], [{ type: 'phoneKey', by: 'finger', spki: it.known.spki }, 'Set up this phone']);
  assert.deepEqual([able.finger, (await keys()).finger.key, it.known.kind], [true, it.known.id, 'phone']);
  const proof = await signFinger(text);
  assert.deepEqual([Object.keys(proof), good(proof)], [['key', 'sig'], { ok: true, count: 0 }]);
  assert.equal(good(proof, text.replaceAll('nginx', 'mysql')).ok, false);
  assert.equal(phone.asked.at(-1), 'Run "systemctl restart nginx"', 'the phone shows the title of the card once more');
  assert.deepEqual(asked.at(-1)[1].text, text);
  const challenge = randomId(32), opened = await answerChallenge(challenge);
  assert.deepEqual([good(opened, challenge).ok, phone.asked.at(-1)], [true, 'Open Beeko']);
});

test('the longest title arrives whole', async () => {
  const title = `${'x'.repeat(MAX_TITLE - 1)}?`;
  await signFinger(writeYes({ id: 'c1', hub: 'atlas', machine: 'web', tool: 't', nonce: 'n', until: 1, title, exact: '' }));
  assert.equal(phone.asked.at(-1), title.slice(0, -1));
});

test('a no and a finger that is not recognised sign nothing, and the key goes on', async () => {
  phone.person = 'cancelled';
  await says(signFinger(text), 'cancelled', CANCELLED);
  phone.person = 'refused';
  await says(signFinger(text), 'refused', 'Your phone did not recognize you. Unlock it with your PIN once, then try again.');
  phone.person = 'yes';
  assert.equal(good(await signFinger(text)).ok, true);
  // A word that nobody knows, or none: an old app, or a fault in the shell.
  const { sign } = phone;
  for (const code of ['constructor', 'odd', undefined]) {
    phone.sign = () => { throw Object.assign(new Error('java.lang.NullPointerException'), { code }); };
    await says(signFinger(text), 'failed', 'Your phone could not ask for your fingerprint, face or PIN. Try again.');
  }
  phone.sign = sign;
});

test('a new key takes the place of the old one only when everybody has agreed', async () => {
  const old = it.known.id, now = async () => (await keys()).finger.key;
  phone.person = 'cancelled';
  await says(setUpFinger(it.app), 'cancelled', CANCELLED); // Already the proof of the old one is refused.
  phone.person = 'yes';
  const { make } = phone;
  phone.make = () => { throw Object.assign(new Error('No'), { code: 'cancelled' }); };
  await says(setUpFinger(it.app), 'cancelled', CANCELLED);
  phone.make = make;
  assert.deepEqual([await now(), good(await signFinger(text)).ok], [old, true]);
  // The phone made one, and the server did not take it.
  it.says = { ok: false, error: 'That took too long. Try again.' };
  await assert.rejects(setUpFinger(it.app), /took too long/);
  assert.deepEqual([phone.keys.size, await now(), good(await signFinger(text)).ok, phone.keys.size], [2, old, true, 1], 'the phone still has both, signs with the one that counts and forgets the other');
  it.says = { ok: true };
  await setUpFinger(it.app);
  const { proof } = it.got.at(-1);
  assert.equal(checkProof(it.challenge, { ...it.known, id: old, spki: it.got[0].spki }, proof).ok, true, 'the finger of before has agreed');
  assert.notEqual(await now(), old);
  assert.deepEqual([good(await signFinger(text)).ok, phone.keys.size], [true, 1]);
});

test('other fingers on the phone make the key void, each time', async () => {
  const before = phone.asked.length;
  phone.fingers = 'Ada and somebody else';
  for (let n = 0; n < 2; n++) await says(signFinger(text), 'changed', 'Your fingerprints changed. Pair this phone again.');
  await assert.rejects(answerChallenge(randomId(32)), PAIR);
  assert.equal(phone.asked.length, before, 'the phone does not even ask');
  phone.fingers = 'Ada';
});

test('a key that is gone says why, and pairing again begins with a new one', async () => {
  phone.unlocked();
  await says(signFinger(text), 'gone', 'This phone lost its key. That happens when its lock was switched off. Pair this phone again.');
  phone.lock = true;
  await assert.rejects(signFinger(text), PAIR);
  await forgetKeys();
  memory.set('hub', JSON.stringify({ deviceId: 'phone-2' }));
  assert.equal((await learn()).finger, false);
  await setUpFinger(it.app);
  assert.equal(it.got.at(-1).proof, undefined);
  assert.equal(good(await signFinger(text)).ok, true);
});

test('what the phone writes is what the server reads: DER, however long it comes out', async () => {
  const sizes = new Set();
  for (let n = 0; n < 300; n++) {
    const proof = await signFinger(text), sig = Buffer.from(proof.sig, 'base64url');
    sizes.add(sig.length);
    assert.equal(sig[0], 0x30);
    if (!good(proof).ok) assert.fail(proof.sig);
  }
  assert.ok(sizes.size > 1, 'the numbers in it are not always equally long');
  // The other form, 64 bytes without anything around them, as a browser's own crypto.subtle writes it. The server does not take it.
  assert.equal(good({ key: it.known.id, sig: Buffer.alloc(64, 7).toString('base64url') }).ok, false);
});

test('a text that is no yes and no challenge never reaches the phone', async () => {
  const before = asked.length;
  for (const wrong of ['rm -rf /', text.replace('beeko-yes-1', 'beeko-yes-2'), '', null]) await assert.rejects(signFinger(wrong));
  for (const wrong of [text, 'Restart nginx', 'x']) await assert.rejects(answerChallenge(wrong));
  assert.equal(asked.length, before);
});

test('an app that leaves its server takes the key away, and one without the plugin offers none', async () => {
  await forgetKeys();
  assert.deepEqual([phone.keys.size, memory.has('keys'), able.finger], [0, false, false]);
  globalThis.Capacitor.PluginHeaders = globalThis.Capacitor.PluginHeaders.filter(({ name }) => name !== 'Keys');
  assert.equal(await cannotSign(), 'phone');
  const before = asked.length;
  await forgetKeys();
  assert.equal(asked.length, before);
});
