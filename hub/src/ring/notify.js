// Rings on the phones whose app is closed. It listens to what the hub sends to all phones, so no other part has to know about it.
import brand from '../../../brand.json' with { type: 'json' };
import { called } from '../name.js';
import { isNo, newKeys, notice, problemOf, push } from './push.js';

/** What a phone gave, and how it wants to ring. words: also what it is about. app: the phone app, which rings for reminders by itself.
 *  @typedef {import('./push.js').Subscription & { words?: boolean, app?: boolean }} Phone */
/** push.json (0600). @typedef {{ keys: import('./push.js').Keys, phones: Record<string, Phone> }} Saved */
/** Something that rings when nobody looks. @typedef {{ id: string, kind: import('./push.js').Kind, text: string, at?: number, say?: string, until?: number, no?: boolean, job?: string, night?: boolean, except?: string, rang?: Set<string>, timer?: any }} Item
 *   say: this sentence and no other, for everybody to see. job: a schedule says it. night: it may come in the quiet hours. except: this phone knows it already. rang: the phones where it stands on the locked screen */

const FILE = 'push.json';
const WAIT_MS = 3000;      // Somebody who has the app open answers there.
const AWAY_MS = 60_000;    // Somebody who saw the card and put the phone away may be back in a moment.
const NIGHT_MS = 5 * 60_000;
const TRY_MS = 5000;
const LONG_MS = 20_000;    // Nobody puts the phone away for less.
const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS;
const BACK_MS = 20_000;    // After a start of the server: an app that is open needs a moment until it is connected again.
const HOUR_S = 3600;
const LIVES = { ask: 4 * HOUR_S, result: 12 * HOUR_S, stopped: 12 * HOUR_S, alarm: 24 * HOUR_S, brief: 4 * HOUR_S, news: 12 * HOUR_S, many: 12 * HOUR_S, over: HOUR_S, test: 60 }; // Seconds. So long the push service keeps it for a phone that is off.
const TRIES = 3, WITHOUT_NET = 10, LONGEST_S = 900; // When nobody answers at all, mostly the server itself has no internet for a while. Then it tries for about an hour and a half.
const TOLD = 'told';       // One notification for everything that other phones changed. worker.js and Push.java lead from it to the list of phones.
const MANY = 'many', MOST = { alarm: 10 }, USUAL = 5; // So often a phone rings within an hour while nobody opens the app. Then one notification stands for all the others and only its number changes, without a sound.

export class Notify {
  #looking = new Map(); // By connection: whether its app is in front. An app that never said so counts as in front.
  /** @type {Map<string, Item>} */ #items = new Map();
  /** @type {Map<string, Map<string, number>>} */ #reminders = new Map(); // By phone: the reminders that its app knows, and their next time.
  #tries = new Map();     // By phone: the timer of "Test ringing".
  /** @type {Map<string, { at: number, kind: string }[]>} */ #rung = new Map(); // By phone: when it rang since somebody looked at it.
  #seen = -Infinity;      // When somebody had the app in front last.
  /** @type {Saved|null} */ #spare = null; // While the disk is full.
  #refuser = '';          // The phone that says no on its locked screen in this moment.

  /** @param {import('../server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }

  // ---- What each phone gave ----

  /** @returns {Saved} */
  #saved() {
    const { store } = this.parts;
    let saved = null;
    try { saved = store.read(FILE, null); } catch (error) { console.error(`${error.message} All phones have to turn ringing on again.`); } // Without this no phone could connect any more.
    if (saved?.keys?.privateKey && saved.phones) return saved;
    const first = !this.#spare;
    this.#spare ??= { keys: newKeys(), phones: {} };
    try { this.#save(this.#spare); } catch (error) { if (first) console.error('The key for ringing could not be saved:', error.message); } // A full disk is a reason to open the app, so it must not keep a phone out.
    return this.#spare;
  }
  #save(saved) { this.parts.store.write(FILE, saved); return saved; }
  /** The app needs it to ask the browser for a subscription. */
  key() { return this.#saved().keys.publicKey; }

  /** What only this server and one phone may know. */
  secrets() { const { keys, phones } = this.#saved(); return [keys.privateKey, ...Object.values(phones).map(({ auth }) => auth)]; }

  /** @param {string} id of the phone @param {Phone} given @returns {string|undefined} why not */
  add(id, { endpoint, p256dh, auth, words = false, app = false }) {
    const problem = problemOf({ endpoint, p256dh, auth }, this.parts.net);
    if (problem) return problem;
    const { keys, phones } = this.#saved(), { store } = this.parts;
    // One subscription belongs to one phone. A phone that is connected once more takes its old one along.
    const others = Object.entries(phones).filter(([other, phone]) => other !== id && phone.endpoint !== endpoint && store.device(other));
    const next = { ...Object.fromEntries(others), [id]: { endpoint, p256dh, auth, words, app } };
    try { if (JSON.stringify(next) !== JSON.stringify(phones)) this.#save({ keys, phones: next }); } catch (error) {
      if (error.code !== 'ENOSPC') throw error;
      return `The disk of ${called(this.parts.name)} is full, so nothing was changed. Make some room and try again.`;
    }
  }
  remove(id) {
    const { keys, phones: { [id]: gone, ...phones } } = this.#saved();
    if (gone) this.#save({ keys, phones });
  }
  /** What a phone hears about itself. @param {string} id @returns {import('../../../shared/protocol.js').FromHub} */
  view(id) {
    const { phones } = this.#saved(), mine = phones[id];
    return { type: 'ring', phone: mine ? 'here' : Object.keys(phones).some((other) => this.parts.store.device(other)) ? 'other' : 'none', ...(mine && { words: mine.words === true }) };
  }
  /** To every phone that is connected, because "other" may have changed for it. */
  tellAll() { for (const phone of this.parts.connected()) this.parts.send(phone, this.view(phone.deviceId)); }

  /** Rings once on this phone, also while somebody looks. */
  test(phone) {
    const { clock, send } = this.parts, id = phone.deviceId;
    clock.cancel(this.#tries.get(id));
    this.#tries.set(id, clock.later(async () => {
      this.#tries.delete(id);
      const { ok, why } = await this.#send(id, { id: 'test', kind: 'test', text: '' }, WITHOUT_NET);
      if (!ok && why) send(phone, { type: 'settingsError', about: 'push', error: why });
    }, TRY_MS));
  }

  // ---- Who looks ----

  /** The app went to the front or to the back. A phone in a pocket stays connected for a while. @param {import('../server.js').ConnectedPhone} phone */
  looks(phone, on) {
    this.#looking.set(phone, on);
    this.#seen = this.parts.clock.now();
    this.#rung.delete(phone.deviceId);
    if (on) this.#knows(phone.deviceId); else this.#nobody(AWAY_MS);
  }
  left(phone) {
    if (!this.parts.store.device(phone.deviceId)) {
      for (const { id, rang } of this.#items.values()) if (rang?.delete(phone.deviceId)) this.#take(phone.deviceId, id, 'removed'); // Its locked screen may not go on showing what was asked.
      this.remove(phone.deviceId); this.#rung.delete(phone.deviceId);
    }
    const looked = this.#looking.get(phone) !== false;
    this.#looking.delete(phone);
    if (looked) this.#seen = this.parts.clock.now();
    this.#nobody(looked ? WAIT_MS : AWAY_MS); // Cut off in the middle: maybe it never saw the card.
  }
  /** Whether somebody has this app in front right now. */
  isLooking(phone) { return this.#looking.get(phone) !== false; }
  /** @param {string} [except] */
  #watched(except) { return this.parts.connected().some((phone) => phone.deviceId !== except && this.#looking.get(phone) !== false); }
  /** Whether the app is in front on this phone. It takes its own notifications away. */
  #looksAt(device) { return this.parts.connected().some((phone) => phone.deviceId === device && this.#looking.get(phone) !== false); }
  /** The last one looked away. The cards that were seen and are still open ring after a while, once. */
  #nobody(ms) { for (const item of this.#items.values()) if (!item.rang && !item.timer && !this.#watched(item.except)) this.#later(item, ms); }

  // ---- What rings ----

  /** Everything the hub sends to all phones passes here, and what one phone changed. @param {import('../../../shared/protocol.js').FromHub} message @param {import('../server.js').ConnectedPhone} [from] */
  sent(message, from) {
    if (message.type === 'ask') { const { card } = message; this.#ring('ask', card.id, { text: card.title, until: card.expires, no: card.kind === 'allow', night: !card.job }); }
    else if (message.type === 'asked') this.#answered(message);
    else if (message.type === 'jobs') for (const phone of this.parts.connected()) this.#knows(phone.deviceId);
    else if (message.type === 'done') this.#over(message.message ?? {});
    else if (message.type === 'told') this.#ring('alarm', TOLD, { text: message.text, except: from?.deviceId }); // Maybe that phone is in the wrong hands.
  }
  #over({ id, role, at, text, status, from, why, phone }) {
    if (role !== 'assistant' || why) return; // With "why" it was written unasked, and whoever wrote it says whether it rings.
    if (phone) this.#ring('alarm', TOLD, { text, except: this.parts.store.devices().findLast(({ name }) => name === phone)?.id }); // A new phone was let in. Whoever holds it looks at it, and the others have to hear of it all the same.
    else if (from) this.#ring('news', id, { text, job: from.job }); // A reminder, or what a schedule found. The schedule itself keeps to the quiet hours.
    else if (status !== 'stopped' && this.parts.clock.now() - at >= LONG_MS) this.#ring(status === 'error' ? 'stopped' : 'result', id, { text });
  }
  /** For the other parts, such as tell('brief', message.id): it takes the place of what the same message would have said.
   *  @param {Item['kind']} kind @param {string} id of the message @param {Partial<Item>} [more] text: for phones that show what it is about */
  tell(kind, id, more) { this.#ring(kind, id, more); }
  /** The server was off in the middle of a job, and with it went the question that may still stand on a locked screen. @param {string} id of the message @param {string} text */
  cut(id, text) { this.#ring('stopped', id, { text, wait: BACK_MS }); }
  /** Rings in a moment when nobody has the app in front. */
  #ring(kind, id, { text, night = true, wait = WAIT_MS, ...more } = {}) {
    this.#drop(id);
    if (kind !== 'ask' && this.#watched(more.except)) return; // Whoever sees it now needs no ringing.
    const said = this.parts.log.message(id);
    const item = { id, kind, text: text ?? said?.brief?.spoken ?? said?.text ?? '', night, at: this.parts.clock.now(), ...more };
    this.#items.set(id, item);
    this.#later(item, wait);
  }
  /** A card is over. Where it still stands on a locked screen, it says so, or somebody goes and looks for a question that is not there any more. */
  #answered({ id, outcome }) {
    const item = this.#items.get(id);
    this.#drop(id);
    for (const device of item?.rang ?? []) if (device !== this.#refuser) this.#take(device, id, outcome);
  }
  #take(device, id, outcome) {
    if (!this.#looksAt(device)) this.#send(device, { id, kind: 'over', text: '', at: this.parts.clock.now(), say: outcome === 'expired' ? 'A question has ended without an answer.' : outcome === 'closed' ? 'This question is over already.' : outcome === 'removed' ? 'This phone was removed.' : 'This question is answered already.' });
  }
  #later(item, ms) { item.timer = this.parts.clock.later(() => { item.timer = null; this.#look(item); }, ms); }
  #drop(id) { this.parts.clock.cancel(this.#items.get(id)?.timer); this.#items.delete(id); }
  close() {
    for (const id of [...this.#items.keys()]) this.#drop(id);
    for (const timer of this.#tries.values()) this.parts.clock.cancel(timer);
  }
  #knows(device) {
    const now = this.parts.clock.now(), past = [...this.#reminders.get(device) ?? []].filter(([, at]) => at <= now && at > now - DAY_MS); // The list has no reminder that is due right now.
    this.#reminders.set(device, new Map([...past, ...this.parts.schedule.upcoming().toReversed().map(({ id, at }) => [id, at])]));
  }

  /** @param {Item} item */
  #look(item) {
    const card = item.kind === 'ask';
    if (this.#watched(item.except)) return void (card || this.#items.delete(item.id)); // A card is looked at again when nobody looks any more.
    if (this.#sleeps(item)) return this.#later(item, NIGHT_MS);
    item.rang = new Set();
    if (!card) this.#items.delete(item.id);
    for (const [device, { app }] of Object.entries(this.#saved().phones)) if (device !== item.except && !(app && this.#reminders.get(device)?.has(item.job))) this.#send(device, this.#few(device, item));
  }
  /** In the quiet hours a phone rings for what the person has started only as long as they are still up. What a schedule says keeps to these hours by itself. */
  #sleeps({ kind, night }) { return this.parts.schedule.isQuiet() && (!night || (['ask', 'result', 'stopped'].includes(kind) && this.parts.clock.now() - this.#seen > HOUR_MS)); }
  /** The same item, or the one that stands for many. @param {string} device @param {Item} item @returns {Item} */
  #few(device, item) {
    const now = this.parts.clock.now(), kind = item.kind === 'alarm' ? 'alarm' : '', all = [...(this.#rung.get(device) ?? []).filter(({ at }) => now - at < HOUR_MS), { at: now, kind }];
    this.#rung.set(device, all);
    const over = (one) => Math.max(0, all.filter((each) => each.kind === one).length - (MOST[one] ?? USUAL)), more = over('') + over('alarm');
    return over(kind) ? { id: MANY, kind: MANY, text: '', at: item.at, say: more === 1 ? 'One more thing waits for you.' : `${more} more things wait for you.` } : item;
  }

  /** @param {string} device @param {Item} item @param {number} [tried] @returns {Promise<{ ok: boolean, why?: string }>} */
  async #send(device, item, tried = 1) {
    const { store, clock, net, name } = this.parts, { keys, phones: { [device]: phone } } = this.#saved(), known = store.device(device);
    if (!phone || (!known && item.kind !== 'over')) { if (!known) this.remove(device); return { ok: false }; } // A phone that was removed hears only that a question is over.
    const seconds = Math.floor(item.until ? (item.until - clock.now()) / 1000 : LIVES[item.kind]);
    if (seconds < 1) return { ok: false };
    const message = notice({ ...item, server: name || brand.name, device, words: phone.words }, keys.privateKey);
    const { ok, status, gone, again, near } = await push(phone, message, { keys, contact: brand.site ?? brand.repo, seconds, topic: item.id, now: clock.now(), net });
    if (ok) {
      if (item.kind === 'ask' && this.#items.get(item.id) === item) item.rang?.add(device); else if (item.kind === 'ask') this.#take(device, item.id); // It was answered while this was on its way.
      return { ok };
    }
    if (gone) { this.remove(device); this.tellAll(); return { ok, why: 'This phone has given up the address for ringing. Turn ringing off and on again.' }; } // The app is gone, or the permission was taken back.
    if (again && tried < (status ? TRIES : WITHOUT_NET)) { clock.later(() => { if (this.#wanted(item)) this.#send(device, item, tried + 1); }, (status ? again : Math.min(LONGEST_S, again * 2 ** (tried - 1))) * 1000); return { ok }; }
    console.error(`${known?.name ?? 'A phone that was removed'} did not ring: ${near ? 'its push service leads into a private network' : status ? `its push service answered with ${status}` : 'its push service did not answer'}.`);
    return { ok, why: status ? `The push service of this phone did not take the message (${status}). Turn ringing off and on again.` : 'The push service of this phone did not answer. Check that your server has internet.' };
  }
  /** Before another try: not when the card was answered, or somebody looks, or has looked since. */
  #wanted(item) { return (item.kind === 'ask' ? this.#items.get(item.id) === item : item.kind === 'over' || item.except || this.#seen <= item.at) && !this.#watched(item.except); }

  /** A no from the locked screen. A yes needs the app. @param {{ id: string, token: string }} given @returns {'done'|'over'|'wrong'} */
  no({ id, token }) {
    const { keys, phones } = this.#saved();
    const from = Object.keys(phones).find((device) => this.parts.store.device(device) && isNo({ id, device, token }, keys.privateKey));
    if (!from) return 'wrong';
    this.#refuser = from; // Its own notification is gone already.
    try { return this.parts.allow.refuse(id) ? 'done' : 'over'; } finally { this.#refuser = ''; }
  }
}
