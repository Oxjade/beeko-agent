// The plugin "Keys" as the Keystore of Android and the Secure Enclave of the iPhone stand behind it, with a pretend person in front. For keys.test.js, and for the flow
// hub/test/flows/keys.mjs. It keeps to what stands at the top of Keys.java, and it knows nothing of the app and nothing of the server.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

export function keystore() {
  const keys = new Map(), no = (code) => { throw Object.assign(new Error('No signature'), { code }); };
  const phone = {
    lock: true, fingers: 'Ada', /** What the person does when the phone asks: 'yes', 'cancelled' or 'refused'. */ person: 'yes', /** What stood below each question. */ asked: [], keys,
    /** Without a lock no key is left that needs one. */
    unlocked() { phone.lock = false; keys.clear(); },
    make({ challenge, reason }) {
      if (!phone.lock) no('none');
      const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), spki = publicKey.export({ type: 'spki', format: 'der' });
      write(privateKey, challenge, reason);
      keys.set(createHash('sha256').update(spki).digest('base64url'), { privateKey, fingers: phone.fingers });
      return { spki: spki.toString('base64url') };
    },
    sign({ key, text, reason }) {
      const mine = keys.get(key) ?? no('gone');
      if (mine.fingers !== phone.fingers) no('changed');
      const sig = write(mine.privateKey, text, reason);
      for (const other of keys.keys()) if (other !== key) keys.delete(other);
      return { sig };
    },
    remove() { keys.clear(); },
  };
  function write(privateKey, text, reason) {
    phone.asked.push(reason);
    if (phone.person !== 'yes') no(phone.person);
    return sign('sha256', Buffer.from(text), privateKey).toString('base64url'); // DER, as both phones write it.
  }
  return phone;
}
