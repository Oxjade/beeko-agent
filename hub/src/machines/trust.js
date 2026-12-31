// Which phones the other machines believe. A machine takes a new phone only from one that it knows already, because this server may be the one that somebody took over.
// What it takes from which phone is decided there, see #wrong() in arm.js. Here it is only said in time, on the card and on the page of the machine, so that nobody taps for nothing.
import brand from '../../../brand.json' with { type: 'json' };
import { MOST_THERE as MOST } from '../../../shared/phone-card.js';
import { randomId } from '../../../shared/protocol.js';
import { MAX_TITLE, writeYes } from '../../../shared/yes.js';
import { listed } from '../checks.js';
import { labelOf, nameOf, phoneCard } from './joined.js';

const YES_MS = 10 * 60_000;
const isNonce = (text) => typeof text === 'string' && /^[\w-]{16,40}$/.test(text);

/** The two names of the keys of a phone, out of store.device(id).keys, and whether it uses the app. Only a browser makes a passkey. */
export const keysOf = ({ tap, finger, app } = {}) => ({ tap, ...(finger && { finger: finger.id }), ...(app && finger?.kind !== 'passkey' && { app: true }) });
/** Whether this machine takes a yes of these keys. @param {import('./machines.js').Machine} machine @param {{ tap?: string, finger?: string }} keys @param {'tap'|'finger'} [by] */
export const knows = ({ phones }, keys, by = 'tap') => Boolean(keys[by]) && phones.some((one) => one[by] === keys[by]);
/** Whether this phone counts there as one with a browser. One that it does not know yet is what it says here. An older machine makes no difference between them, and says nothing about a browser. */
const asBrowser = ({ browser, phones }, keys) => browser !== undefined && !(phones.find(({ tap }) => tap === keys.tap) ?? keys).app;
/** Whether this page can ask for a finger: only over HTTPS and not at a number, see cannotSign() in app/src/sign.js. */
const canAsk = ({ page = 'https://home' }) => /^https:\/\/(?![\d.]+(:|$)|\[)|^http:\/\/localhost(:|$)/.test(page);
/** What the person types on that machine, as the Beeko there was started. */
const typed = ({ service }, job, more) => (service === false ? `npm run ${job}${more ? ` -- ${more}` : ''}` : `sudo ${brand.slug} ${job}${more ? ` ${more}` : ''}`);

export class Trust {
  /** What the open card is about, and what got a no. */
  #open = null; #declined = new Set(); #end = new AbortController();
  /** @param {import('./machines.js').Machines} machines */
  constructor(machines) { this.machines = machines; this.parts = machines.parts; }
  close() { this.#end.abort(); }
  /** Closes the open card when nobody needs it any more: that phone was made known with beeko trust, or the phone or the machine is gone. */
  settle() {
    const open = this.#open;
    if (!open || open.signed) return;
    const there = this.parts.store.devices().some(({ keys }) => keys?.tap === open.tap);
    if (there !== (open.step === 'trust') || !this.machines.all().some((one) => open.ids.includes(one.id) && open.missing(one))) open.stop.abort();
  }

  #keys(phone) { return keysOf(this.parts.store.device(phone.deviceId)?.keys); }
  /** Why nothing that this phone signs counts on this machine, as long as nobody types something there: one word, or nothing. The page of the machine gets only this and has its own sentence for it, see noYes() in app/src/pages/machine.js. A sentence of the server would stand there beside the code of the phone, and could name another code.
   *  @param {import('./machines.js').Machine} one @param {import('../server.js').ConnectedPhone} phone @param {boolean} [strict] for what no browser may do: a phone, a service, "Always allow" and the screen
   *  @returns {'app'|'strict'|'https'|'new'|'finger'|'browser'|'both'|undefined} app: it does not know that this phone uses the app. new: it does not know this phone. browser: it takes nothing from a browser. both: that, and this browser has no finger key */
  why(one, phone, strict = false) {
    const keys = this.#keys(phone);
    if (!asBrowser(one, keys) || (one.browser && knows(one, keys, 'finger') && !strict)) return undefined;
    if (keys.app || strict) return keys.app ? 'app' : 'strict';
    if (!canAsk(phone)) return 'https';
    return one.browser ? (keys.finger ? 'new' : 'finger') : keys.finger ? 'browser' : 'both';
  }
  /** The same as a sentence, for a card and for an answer. The app shows it as the words of the server. */
  no(one, phone, strict = false) {
    const why = this.why(one, phone, strict), keys = this.#keys(phone), name = nameOf(one), app = `the ${brand.name} app`;
    if (!why) return undefined;
    const join = typed(one, 'join', '--browser yes'), trust = typed(one, 'trust'), believe = `${this.#open?.tap === keys.tap ? 'Say yes to the card on a phone that it knows, or type' : 'Type'} ${trust} on ${name}.`;
    if (why === 'app') return `${name} does not know yet that this phone uses ${app}. ${believe}`;
    const only = `${name} takes ${one.browser ? 'this' : 'a yes'} only from ${app}, because this page comes from your server. Open this in the app`, finger = `${name} takes a yes from a browser only with your fingerprint, face or PIN.`;
    if (why === 'strict') return `${only}.`;
    if (why === 'https') return `${one.browser ? `${finger} Open this in the app` : only}. In a browser this needs HTTPS and a domain.`;
    if (why === 'new') return `${name} does not know this phone yet. ${believe}`;
    if (why === 'finger') return `${finger} Set that up in Settings first, then type ${trust} on ${name}.`;
    if (why === 'browser') return `${only}, or type ${join}${knows(one, keys, 'finger') ? '' : ` and then ${trust}`} on ${name}.`;
    return `${only}. To allow this browser, set up your fingerprint in Settings first. Then type ${join} and then ${trust} on ${name}.`;
  }
  /** The card as this phone gets it. From a browser the finger is needed for each single thing, also where a tap does for the app. When its yes counts for nothing there, the card says so. @template {{ sign: object }} C @param {C} card @returns {C} */
  fit(one, phone, card, strict) {
    const no = this.no(one, phone, strict);
    if (no) return { ...card, serious: undefined, always: undefined, sign: { ...card.sign, always: undefined, no } };
    return asBrowser(one, this.#keys(phone)) ? { ...card, serious: true, always: undefined, sign: { ...card.sign, by: 'finger', always: undefined } } : card;
  }
  /** Checks a yes of this phone for this machine, as well as this server can. @param {{ text: string, by: 'tap'|'finger', strict?: boolean }} asked @param {import('../proof.js').Proof} proof @returns {string|undefined} why it does not count */
  approves(one, phone, { text, by, strict }, proof) {
    const least = asBrowser(one, this.#keys(phone)) ? 'finger' : by;
    return this.no(one, phone, strict) ?? this.#unknown(one, phone, least) ?? this.parts.lock.approves(phone, { text, by: least, must: true }, proof);
  }
  #unknown(one, phone, by) {
    const keys = this.#keys(phone), name = nameOf(one);
    if (!keys[by] || knows(one, keys, by)) return undefined; // Without a key lock.js says what is missing.
    return `${name} does not know this phone yet. ${this.look(phone, true) ? 'Say yes to the card on a phone that it knows, or type' : 'Type'} ${typed(one, 'trust')} on ${name}.`;
  }
  /** Makes this phone known where it is not known yet, or only as one with a browser, with a card for another one. A browser is made known only where it could approve something then: where it is allowed, and with a finger key. A machine with an older Beeko cannot read this card, so there it is beeko trust. wanted: the phone was just used for it, so a no from before does not count. @returns {boolean} whether there is a card for it */
  look(phone, wanted = false) {
    const device = this.parts.store.device(phone.deviceId), keys = keysOf(device?.keys);
    const missing = (one) => one.browser !== undefined && (keys.app || Boolean(one.browser && keys.finger)) && (!knows(one, keys) || Boolean(keys.finger && !knows(one, keys, 'finger')) || Boolean(keys.app && asBrowser(one, keys)));
    return Boolean(keys.tap && this.#raise('trust', { name: device.name, keys, finger: device.keys.finger }, missing, wanted)) || (this.forget(), false);
  }
  /** A phone that was removed still counts on the machines, until another one that they know has signed that it is gone. */
  forget() {
    const { store } = this.parts, now = new Set(store.devices().map(({ keys }) => keys?.tap));
    store.read('removed.json', []).filter(({ keys }) => keys?.tap && !now.has(keys.tap)).some(({ name = 'A phone', keys }) => this.#raise('forget', { name, keys: keysOf(keys) }, (one) => knows(one, keysOf(keys))));
  }

  /** Finds the phone that can speak for the most machines, and opens one card that names them all. Only one card at a time. */
  #raise(step, who, missing, wanted = false) {
    const whose = `${step} ${who.keys.tap}`, about = `${whose} ${who.keys.finger} ${who.keys.app}`, by = step === 'trust' ? 'finger' : 'tap', { store } = this.parts;
    if (wanted) this.#declined.delete(about);
    if (this.#open && this.#open.whose !== whose || this.#open?.about === about) return this.#open.about === about;
    this.#open?.stop.abort(); // It has another finger key now, and so another code, or uses the app and no browser any more. The card from before is good for nothing.
    if (this.#declined.has(about)) return false;
    const there = this.machines.all().filter((one) => one.key && this.machines.isHere(one.id) && missing(one));
    const [best] = store.devices().map(({ keys }) => keysOf(keys)).filter(({ tap }) => tap !== who.keys.tap).map((keys) => there.filter((one) => knows(one, keys, by) && !asBrowser(one, keys))).sort((a, b) => b.length - a.length);
    if (!best?.length) return false;
    const asked = best.slice(0, MOST), open = this.#open = { about, whose, step, tap: who.keys.tap, missing, ids: asked.map(({ id }) => id), signed: false, stop: new AbortController() }, signal = AbortSignal.any([this.#end.signal, open.stop.signal]);
    this.#ask(step, who, by, asked, signal, () => { open.signed = true; }).then((said) => { if (said === 'no') this.#declined.add(about); }, (error) => { if (!signal.aborted) console.error('Could not ask about a phone:', error); }).finally(() => { if (this.#open === open) this.#open = null; });
    return true;
  }
  async #ask(step, { name, keys, finger }, by, machines, signal, onsigned) {
    const { parts, machines: all } = this, { store, clock, allow, lock } = parts;
    const got = await Promise.all(machines.map((one) => all.ask(one.id, { step: 'nonce' }, { signal }).then(({ nonce }) => ({ one, nonce }), () => ({}))));
    const asked = got.filter(({ nonce }) => isNonce(nonce)), there = asked.map(({ one }) => one), labels = there.map(labelOf);
    if (!there.length) return '';
    const card = phoneCard(step, { name, keys, machines: labels });
    const text = writeYes({ id: randomId(9), hub: store.id(), machine: card.machine, tool: step, nonce: asked.map(({ nonce }) => nonce).join(' '), until: clock.now() + YES_MS, title: card.title.slice(0, MAX_TITLE), exact: card.exact, far: true });
    let signed, signer;
    const prove = (phone, proof) => {
      const own = this.#keys(phone), names = listed(there.map(nameOf), MOST);
      if (own.tap === keys.tap) return `This needs a phone that ${names} already ${there.length > 1 ? 'know' : 'knows'}.`;
      const no = there.map((one) => this.no(one, phone, true)).find(Boolean), other = own[by] && there.find((one) => !knows(one, own, by));
      if (no) return no;
      if (other) return `${nameOf(other)} does not know this phone either. Use the one that added ${nameOf(other)}.`;
      const error = lock.approves(phone, { text, by, must: true }, proof);
      if (!error) { [signed, signer] = [proof, phone]; onsigned(); }
      return error;
    };
    const run = { id: 'machines', own: true, message: { id: randomId() }, seen: new Set(), seenBefore: new Set(), outside: false, roomOutside: false, said: [], request: [] };
    const rule = { level: 'signed', sign: { id: randomId(9), text, by }, prove, fit: (card, phone) => { const one = there.find((other) => this.no(other, phone, true)); return one ? this.fit(one, phone, card, true) : card; }, without: store.devices().find((device) => device.keys?.tap === keys.tap)?.id, card: { about: 'connection', title: card.title, exact: card.exact, machine: card.machine } };
    const { ok, why } = await allow.check({ name: step, rule: () => rule }, {}, { ...parts, run, signal, waiting() {} });
    if (!ok) return why === 'You said no' ? 'no' : '';
    // The hash of the finger key is what was signed. The whole key goes with it, because the machine needs that to check a yes.
    const phone = { name, tap: keys.tap, ...(keys.app && { app: true }), ...(keys.finger && { finger: finger ? { id: finger.id, kind: finger.kind, spki: finger.spki, origin: finger.origin } : { id: keys.finger } }) };
    const took = await Promise.all(asked.map(({ one, nonce }) => all.ask(one.id, { step, nonce, text, proof: signed, machines: labels, phone }).then((answer) => answer.ok === true, () => false)));
    const [done, not] = [true, false].map((wanted) => there.filter((one, at) => took[at] === wanted).map(nameOf));
    if (done.length) parts.told(step === 'trust' ? `let ${name} approve things on ${listed(done, MOST)}` : `took ${name} off ${listed(done, MOST)}`, signer);
    if (not.length) parts.say({ text: `${listed(not, MOST)} did not take that, so ${name} ${step === 'trust' ? 'cannot approve things there yet' : 'may still approve things there'}. Type ${typed(there.find((one) => nameOf(one) === not[0]), 'trust')} on ${not[0]}.` });
    return '';
  }
}
