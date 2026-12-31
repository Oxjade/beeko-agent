// The keys of the phones, which phone is open right now, and what each of them changed. A phone may be in the wrong hands, and then nothing that its app says counts, only what is checked here.
import { needsFinger } from '../../shared/finger.js';
import { randomId } from '../../shared/protocol.js';
import { called } from './name.js';
import { checkProof, checkTap, passkeyFrom, phoneKeyFrom, tapKeyFrom } from './proof.js';

/** @typedef {import('./server.js').Parts} Parts */
/** @typedef {import('./server.js').ConnectedPhone} ConnectedPhone */
/** @typedef {import('./proof.js').Proof} Proof */

const MINUTE_MS = 60_000;
/** So long a phone stays open after its app was closed or left. */
const OPEN_MS = 5 * MINUTE_MS;
const CHALLENGE_MS = 10 * MINUTE_MS, MOST_CHALLENGES = 4, MOST_TOLD = 20;
export const UPDATE = 'Update the app to approve this.';
export const CLOSED = 'This phone is closed. Open it with your finger, face or PIN.';
/** What the others read when the ability has no better words of its own. @param {string} type @param {string} me the name of the agent */
const didOf = (type, me) => ({
  setConnection: `changed what ${me} is connected to`, setLine: 'changed the number for texts and calls', setBrowser: `let ${me} install a browser`, setSearch: `changed how ${me} searches the web`,
  addMachine: 'asked for the way to add a machine', setMachine: 'changed one of your machines', setJob: `let ${me} do something without asking`, setOrders: 'started standing orders again', setItself: `changed what ${me} does without being asked`,
  setModel: 'changed the AI service', setHome: 'connected the home', setVoice: `gave ${me} a key for a voice`, removePhone: 'removed a phone',
}[type]);

/** What the person reads when a signature does not count. The exact reason is for the log. @param {Error} error */
function said({ message }) {
  console.error(`A phone could not show its key. It was ${message}.`);
  if (/secure page|Invalid URL/.test(message)) return 'This page cannot ask for your finger. Use the phone app, or set up a domain with HTTPS.';
  if (/without fingerprint/.test(message)) return 'Your phone did not ask for your finger, face or PIN. Try again.';
  if (/another key|old copy/.test(message)) return 'This is not the key that this phone was set up with. Pair this phone again.';
  if (/too late/.test(message)) return 'That took too long. Try again.';
  return 'Your phone could not prove that it was you. Try again.';
}

export class Lock {
  /** What belongs to one connection. It ends with it, so a phone that comes back is closed. @type {WeakMap<ConnectedPhone, { challenges: { text: string, until: number }[], openUntil: number, told: number }>} */
  #phones = new WeakMap();

  /** @param {Parts} parts */
  constructor(parts) { this.parts = parts; }

  #of(phone) {
    if (!this.#phones.has(phone)) this.#phones.set(phone, { challenges: [], openUntil: 0, told: 0 });
    return this.#phones.get(phone);
  }
  #keys(phone) { return this.parts.store.device(phone.deviceId)?.keys ?? {}; }

  // ---- Keys ----

  /** A random text, good for one new key or for opening once. @param {ConnectedPhone} phone */
  challenge(phone) {
    const mine = this.#of(phone), text = randomId(32);
    mine.challenges = [...mine.challenges, { text, until: this.parts.clock.now() + CHALLENGE_MS }].slice(-MOST_CHALLENGES);
    return text;
  }
  /** Tries this with each challenge that is still good. The one that fits is used up. @template T @param {ConnectedPhone} phone @param {(text: string) => T} look throws when it does not fit @returns {T} */
  #with(phone, look) {
    const mine = this.#of(phone);
    let problem;
    for (const one of mine.challenges.filter(({ until }) => until > this.parts.clock.now()).reverse()) {
      try { const found = look(one.text); mine.challenges = mine.challenges.filter((other) => other !== one); return found; } catch (error) { problem ??= error; }
    }
    throw problem ?? new Error('made too late');
  }
  /** Checks a signature of the finger key and keeps its counter, so that a copy of the key is noticed. */
  #finger(phone, text, proof) {
    const key = this.#keys(phone).finger, checked = checkProof(text, key, proof);
    if (!checked.ok) throw new Error(checked.why);
    if (checked.count !== key.count) this.parts.store.setKeys(phone.deviceId, { finger: { ...key, count: checked.count } });
  }

  /** A new key of this phone. A quiet key that is there stays for good, and a finger key goes only with a proof of the old one. Otherwise whoever holds the open phone could put their own finger in its place.
   *  @param {ConnectedPhone} phone @param {{ by: 'tap'|'finger', key?: string, spki?: string, clientData?: string, authData?: string, proof?: Proof }} given @returns {string|undefined} why not */
  setKey(phone, { by, key, spki, clientData, authData, proof }) {
    const { store } = this.parts, { tap, finger } = this.#keys(phone);
    if (by === 'tap') {
      if (tap && tap !== key) return 'This phone already has a key. Pair it again to make a new one.';
      try { if (!tap) store.setKeys(phone.deviceId, { tap: tapKeyFrom(key) }); } catch { return 'That is not a key.'; }
      return undefined;
    }
    if (!spki && !clientData) return 'That is not a key.';
    if (finger && !proof) return 'This phone is already set up. Confirm with the finger, face or PIN of before, or pair it again.';
    try {
      const made = this.#with(phone, (challenge) => {
        const next = spki ? phoneKeyFrom(spki) : passkeyFrom({ clientData, authData }, { challenge, origin: phone.page ?? '' });
        if (finger) this.#finger(phone, challenge, proof);
        return next;
      });
      store.setKeys(phone.deviceId, { finger: made });
    } catch (error) { return said(error); }
    this.#of(phone).openUntil = Infinity; // The finger was here a moment ago.
    this.parts.told('now says yes with finger, face or PIN', phone);
    return undefined;
  }

  /** Why this phone cannot say yes to a card with `sign`, or nothing. Without a key it answers as before there were keys, unless nothing else than a signature is a yes. The finger key also counts where the quiet one is enough.
   *  @param {ConnectedPhone} phone @param {{ text: string, by: 'tap'|'finger', must?: boolean }} sign @param {Proof} [proof] @returns {string|undefined} */
  approves(phone, { text, by: least, must = false }, proof) {
    const keys = this.#keys(phone), canSign = Boolean(phone.can?.includes('sign') || keys.tap), by = proof && proof.key === keys.finger?.id ? 'finger' : least;
    if (!keys[by]) {
      if (!must) return undefined;
      return !canSign ? UPDATE : by === 'finger' ? 'Set up your fingerprint first.' : `This phone has not given ${called(this.parts.name)} its key yet. Close the app and open it again.`;
    }
    if (!proof) return by === 'finger' ? 'This needs your finger, face or PIN.' : UPDATE;
    try {
      if (by === 'finger') this.#finger(phone, text, proof);
      else { const { ok, why } = checkTap(text, keys.tap, proof.sig); if (!ok) throw new Error(why); }
    } catch (error) { return said(error); }
    return undefined;
  }

  // ---- Open and closed ----

  /** The person showed finger, face or PIN. @param {ConnectedPhone} phone @param {Proof} proof @returns {string|undefined} why not */
  open(phone, proof) {
    if (!this.#keys(phone).finger) return 'Set up your fingerprint first.';
    try { this.#with(phone, (challenge) => this.#finger(phone, challenge, proof)); } catch (error) { return said(error); }
    this.#of(phone).openUntil = Infinity;
    return undefined;
  }
  /** The app is in front, or not any more. @param {ConnectedPhone} phone @param {boolean} on */
  looks(phone, on) {
    const mine = this.#of(phone), now = this.parts.clock.now();
    if (!this.isOpen(phone)) mine.openUntil = 0; else mine.openUntil = on ? Infinity : Math.min(mine.openUntil, now + OPEN_MS);
  }
  /** @param {ConnectedPhone} phone */
  isOpen(phone) { return this.#of(phone).openUntil > this.parts.clock.now(); }

  /** Whether this message needs the finger again, which only a phone with a finger key can show. @param {ConnectedPhone} phone @param {any} message */
  isLocked(phone, message) { return Boolean(this.#keys(phone).finger) && this.#matters(phone, message) && !this.isOpen(phone); }
  #matters(phone, message) {
    if (message.type === 'removePhone' && message.id === phone.deviceId) return false; // It only shuts itself out.
    return needsFinger(message, message.type === 'setJob' ? this.parts.schedule.list().find(({ id }) => id === message.id) : undefined);
  }

  // ---- What the other phones hear ----

  /** @returns {{ text: string, by: string, at: number }[]} the newest first */
  list() { try { return this.parts.store.read('told.json', []); } catch { return []; } } // A damaged list of what was must not stop what is.
  /** Tells all other phones what this one changed. parts.told() is the one to call, because the abilities hear it there too. @param {string} text   what it did, without its name: "connected a mailbox" @param {ConnectedPhone} phone */
  told(text, phone) {
    const { store, clock, connected, send } = this.parts, by = store.device(phone.deviceId)?.name ?? 'A phone';
    const whole = text.startsWith(by) ? text : `${by} ${text}`, one = { text: `${whole.replace(/[.\s]+$/, '')}.`, by, at: clock.now() }, message = { type: 'told', ...one };
    this.#of(phone).told++;
    store.write('told.json', [one, ...this.list()].slice(0, MOST_TOLD));
    for (const other of connected()) if (other.deviceId !== phone.deviceId) send(other, message);
    return message;
  }
  /** Runs what an important message does, and tells the others when the ability did not do that itself, so that none can forget it. @param {ConnectedPhone} phone @param {any} message @param {() => any} work @returns {Promise<string|undefined>} */
  async watch(phone, message, work) {
    const matters = this.#matters(phone, message), mine = this.#of(phone), before = mine.told; // Before the work, because an order is on afterwards.
    const error = await work();
    if (matters && !error && mine.told === before) this.parts.told(didOf(message.type, this.parts.store.agentName()), phone);
    return error;
  }
}
