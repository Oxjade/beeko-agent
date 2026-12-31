// Other people: the number Beeko writes and calls from, whose number is whose, what may happen in a day and what it may cost, who never wants to hear from it again,
// texts that come in, and the call that is open now.
import { answerCall } from './answer-call.js';
import { Door } from './door.js';
import { decentHour, figuresInText, near, numbersInText, phoneNumber, timeIn } from './numbers.js';
import { placeCall } from './place-call.js';
import { stops } from './texts.js';
import { ServiceError, twilio } from './twilio.js';
import { outside, PlainError } from '../checks.js';
import { stamp } from '../context.js';
import { askModel } from '../model.js';
import { randomId } from '../../../shared/protocol.js';

/** What may happen in a day, by code. The person can make the cost smaller or larger on the page, the rest only here.
 *  calls: answered ones. tries: with those nobody answered. month: calls with a computer voice to one landline in the United States within 30 days (47 CFR 64.1200(a)(3), for homes). coming: calls that come in and are answered. */
export const MOST = { calls: 5, callsToOne: 2, triesToOne: 4, tries: 12, texts: 20, seconds: 300, hold: 300, from: '08:00', to: '21:00', month: 3, coming: 10, comingFromOne: 2, cost: 1 };
const LINE = 'line.json', NEVER = 'never.json';
const LOOK_MS = 60_000, SOON_MS = 15_000, SOON_FOR = 30 * 60_000, HOUR = 3_600_000, DAY = 86_400_000;
const DEAF_MS = 10 * 60_000;        // So long the service may be silent before the page says that no texts come in.
const LINES = 120, NAMES = 200, KNOWN_MS = 10 * 60_000, SLOW_MS = 6000, PART_MS = 400; // PART_MS: what is only half heard goes to the phones at most this often.
const FROM_ONE = 3, FROM_ALL = 10;  // So many texts of unknown numbers in an hour come one by one. The rest comes as one line.
/** What the sound line and the second opinion cost at Twilio, in USD. The service does not tell these two (search extracts, December 2026). */
const SOUND = 0.004, DETECT = 0.0075;
/** Where the consumer law of the United States holds. */
const UNITED = new Set(['US', 'PR', 'VI', 'GU', 'AS', 'MP']);
const DEMO = /^https:\/\/demo\.twilio\.com\//, ADDRESS = /^https:\/\/[^/\s:]+\.[^/\s:]+(?::\d{2,5})?\/?$/, PAGE = 'under Connections, Calls and texts';
const LOST = 'I do not know if it went out. Look in your account before you send it again.';
const ANSWERED = 'The person answered: '; // As ask_person begins its result.
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const wordsOf = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1);
const refused = (text) => { throw new PlainError(text); };

/** @typedef {{ service: 'twilio', account: string, key?: string, secret: string, token?: string, number: string, numbers?: { number: string, calls: boolean, texts: boolean }[], sender?: 'own'|'number', address?: string, way?: 'here'|'unknown',
 *   owner: string, own?: string, voicemail?: boolean, incoming?: 'off'|'forward'|'message', detect?: boolean, cost?: number, trial?: boolean }} Line   what stands in line.json (0600) */

export class People {
  #timer; #closed = false; #deaf = null; #seen = null; #types = new Map(); #prices = new Map(); #contacts = new Map(); #flood = null;
  /** The open call: { id, name, number, state, since, lines, own, question? }. */
  call = null;
  /** The phones that were there when it began. One of them said yes to it. */
  #with = new Set();
  /** @param {import('../server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }
  /** Only tests change these: other addresses and another fetch, the port of the door, no answers ahead, how long it looks for a lost text. */
  places; port = 4748; ready = true; lookUp = [1500, 3000, 5000];
  /** Gives the ear and the voice of a call. Without it every call is made by the person. @type {((about: { names: string[], machine?: string }) => any)|null} */
  talker = null;
  /** The file for it on this server, see call-voice.js. It sets talker and quick. @type {import('./call-voice.js').CallVoice|undefined} */
  callVoice;
  /** Whether it mostly answers within 1.5 seconds on this server. Whoever measures it sets it, and until then the page says that it is slow. */
  quick = false;

  start() {
    this.#look(LOOK_MS);
    this.#broken();
    if (this.#open) void this.#openDoor().catch((error) => console.error('Could not open the door for calls:', error.message));
  }
  close() { this.#closed = true; this.parts.clock.cancel(this.#timer); this.callVoice?.close(); this.handle?.stop(); void this.door?.close(); }

  // ---- The number ----

  /** @returns {Line|null} */
  line() { return this.parts.store.read(LINE, null); }
  get service() { return this.#serviceOf(this.line()); }
  #serviceOf(line) { return line?.secret && line.number ? twilio({ ...line, sender: line.sender === 'own' ? line.own : undefined }, this.places) : null; }
  /** Whether the door stays open between calls, because somebody can call in. */
  get #open() { const line = this.line(); return Boolean(line?.secret && line.address && ['forward', 'message'].includes(line.incoming)); }
  /** Everything that must not turn up in a result or in the log. */
  secrets() { const { secret, token, key } = this.line() ?? {}; return [secret, token, key].filter(Boolean); }
  /** The country a number without a country code belongs to. */
  get country() { const { own, number } = this.line() ?? {}, found = phoneNumber(own ?? number ?? ''); return found.ok ? found.country : undefined; }
  /** Without anything secret, for the page. */
  view() {
    const line = this.line(), day = this.#day();
    return {
      ...(line && this.trouble && { trouble: this.trouble }), ready: Boolean(line?.secret && line.number), calls: Boolean(line?.secret && line.number && line.address),
      ...(line && {
        service: line.service, account: line.account, number: line.number, numbers: line.numbers ?? [], address: line.address, way: line.way, own: line.own, owner: line.owner,
        sender: line.sender ?? 'number', voicemail: Boolean(line.voicemail), incoming: line.incoming ?? 'off', detect: Boolean(line.detect), trial: Boolean(line.trial),
      }),
      cost: line?.cost ?? MOST.cost, today: { calls: day.calls, texts: day.texts, mostCalls: MOST.calls, mostTexts: MOST.texts }, never: this.never(),
      voice: !this.talker ? 'none' : this.quick ? 'ready' : 'slow', ...(this.callVoice && { callVoice: this.callVoice.view() }),
    };
  }
  /** Saves the settings after the service has said that they are right: the key, the number, the person's own number as sender, and the way in for calls. @returns {Promise<string>} what the phone did, for the others */
  async setLine({ remove, replace, ...given }) {
    const { store } = this.parts, old = this.line() ?? {}, me = store.agentName();
    if (remove) {
      if (old.number && (old.incoming ?? 'off') !== 'off') await this.#lead(old, '').catch(() => {}); // Gone or not, the settings leave this server.
      store.write(LINE, null);
      this.callVoice?.forget();
      if (!this.call) await this.#shut();
      return 'removed the number for texts and calls';
    }
    if (given.service && given.service !== 'twilio') refused(`${me} works with Twilio only so far. Telnyx is not there yet.`);
    /** @type {Line} */
    const line = { service: 'twilio', ...old, ...Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined && value !== '')) };
    for (const [name, what] of [['number', 'The number at Twilio'], ['own', 'Your own number']]) {
      if (!line[name]) continue;
      const found = phoneNumber(line[name]);
      line[name] = found.ok ? found.number : refused(`${what}: ${found.why}`);
    }
    if (!line.owner?.trim()) refused('Write the name that people should hear, such as Alex Moreno.');
    if (line.address && !ADDRESS.test(line.address)) refused('The address has to start with https:// and may only have a port behind the name, such as https://atlas.example.ts.net:8443.');
    if (line.cost !== undefined) line.cost = Math.min(50, Math.max(0.01, Number(line.cost) || MOST.cost));
    if (line.secret) await this.#ask(line, old, replace);
    store.write(LINE, line);
    this.#hears(null);
    this.#prices.clear();
    if (!this.call) { // A call that is open goes on as it began. The door follows when it is over.
      await this.#shut();
      if (this.#open) await this.#openDoor();
    }
    return old.number ? 'changed the number for texts and calls' : 'connected a number for texts and calls';
  }
  /** Fills in what the service knows about these settings, and says what is wrong with them. Nothing is sent and nobody is called. @param {Line} line */
  async #ask(line, old, replace) {
    const service = twilio(line, this.places), me = this.parts.store.agentName(), shown = (number) => phoneNumber(number).shown ?? number;
    const plain = (error) => refused(error.message.replace(/ Set it again .*$/, ''));
    const account = await service.check().catch(plain);
    if (!account.ok) refused('This Twilio account is not active.');
    const numbers = await service.numbers().catch(plain);
    line.trial = account.trial;
    line.numbers = numbers.map(({ number, calls, texts }) => ({ number, calls, texts }));
    if (!numbers.length) refused('This Twilio account has no number yet. Get one there first, under Phone Numbers.');
    if (!line.number && numbers.length === 1) line.number = numbers[0].number; // With several the page shows them, and the person taps one.
    const mine = numbers.find(({ number }) => number === line.number);
    if (line.number && !mine) refused(`${shown(line.number)} does not belong to this Twilio account. It has ${numbers.map(({ number }) => shown(number)).join(', ')}.`);
    if (line.sender === 'own') {
      if (!line.own) refused('Write your own number first.');
      if (!(await service.confirmed().catch(plain)).includes(line.own)) refused(`Twilio has not confirmed ${shown(line.own)} yet. Do that there first, under Phone Numbers, Verified caller IDs.`);
    }
    if (!line.address || !mine) return;
    if (line.address !== old.address || line.way !== 'here') line.way = await this.#tryAddress(line);
    line.incoming ??= line.own ? 'forward' : 'off';
    if (line.incoming === 'forward' && !line.own) refused('Write your own number first. Calls to the number are led there.');
    const wants = line.incoming === 'off' ? '' : `${line.address.replace(/\/+$/, '')}/calls/in`, foreign = mine.leadsTo && !DEMO.test(mine.leadsTo) && !/\/calls\/in$/.test(mine.leadsTo);
    if (wants && foreign && !replace) refused(`Calls to ${shown(line.number)} lead to ${mine.leadsTo.replace(/^https?:\/\//, '').split('/')[0]} now. Confirm that ${me} takes them over.`);
    if (wants !== mine.leadsTo && !(foreign && !wants)) await service.lead(mine.id, wants).catch(plain);
  }
  async #lead(line, address) {
    const service = twilio(line, this.places), mine = (await service.numbers()).find(({ number }) => number === line.number);
    return mine && service.lead(mine.id, address);
  }
  /** Whether the address leads to the door, and not to the app. */
  async #tryAddress(line) {
    if (this.call) return 'unknown';
    await this.#shut();
    const door = await this.#openDoor(line);
    try {
      const found = await door.reached();
      return found === 'app' ? refused('This address leads to the app of Beeko itself, so everybody could reach it. Lead only /calls/ to port 4748.') : found;
    } finally { await this.#shut(); }
  }

  // ---- Whose number is this ----

  #names() { return this.parts.log.state('people-names', {}); }
  nameOf(number) { return this.#names()[number]; }
  #keep(name, number, value) {
    const { log } = this.parts, all = log.state(name, {});
    delete all[number]; // So that the newest stands last.
    log.setState(name, { ...Object.fromEntries(Object.entries(all).slice(1 - NAMES)), [number]: value });
  }
  /** Numbers that the person chose or typed when they were asked. @param {string} [name] whom they were asked about @returns {string[]} */
  given(text, name) {
    const found = numbersInText(text, this.country);
    for (const { number, wrote } of found) this.#keep('people-given', number, [text.replace(wrote, '').replace(/^[\s,:]+|[\s,:]+$/g, '').slice(0, 60), name].filter(Boolean).join(', '));
    return found.map(({ number }) => number);
  }
  /** Who is in the connected contacts. When they do not answer, it is as if nobody was found: then the person is asked, or the card says that the number was only read. */
  async #known(words) {
    const { connections, clock } = this.parts, kept = this.#contacts.get(words);
    if (!words || !connections?.has?.('calendar')) return [];
    if (kept?.until > clock.now()) return kept.found;
    let found = [];
    try {
      const looks = async () => { const { line } = await connections.first('calendar'); return line.contacts(words, AbortSignal.timeout(SLOW_MS)); };
      found = await Promise.race([looks(), wait(SLOW_MS).then(() => [])]);
    } catch { return []; }
    if (this.#contacts.size > NAMES) this.#contacts.clear();
    this.#contacts.set(words, { found, until: clock.now() + KNOWN_MS });
    return found;
  }
  /** The numbers known for this name: from texts and calls the person allowed, from an answer, from memory, from the contacts. @returns {Promise<{ number: string, from: string }[]>} */
  async look(name) {
    const wanted = wordsOf(name), out = new Map(), { log, memory } = this.parts;
    if (!wanted.length) return [];
    const fits = (text) => { const has = wordsOf(text); return wanted.every((word) => has.includes(word)); }, add = (number, from) => out.has(number) || out.set(number, { number, from });
    for (const [number, known] of [...Object.entries(this.#names()), ...Object.entries(log.state('people-given', {}))]) if (known && fits(known)) add(number, 'known');
    for (const { text } of memory.facts()) if (fits(text)) for (const { number } of numbersInText(text, this.country)) add(number, 'memory');
    if (!out.size) for (const one of await this.#known(name)) if (fits(one.name)) for (const number of one.phones) { const to = phoneNumber(number, this.country); if (to.ok) add(to.number, 'contacts'); }
    return [...out.values()];
  }
  /** Where this number comes from, whole and not only its end. from: 'you' (written or chosen), 'known' (allowed before), 'memory', 'contacts', 'plan' (in the schedule that runs, outside: made after something from outside was read), 'wrote' (only wrote to us), 'read'.
   *  A number that occurs nowhere was made up by the AI, and then near is what the person really wrote.
   *  @returns {Promise<{ from: string|null, wrote?: string, added?: boolean, line?: string, at?: number, near?: string }>} */
  async origin(number, run) {
    const { log, memory, store } = this.parts, home = this.country, rows = log.rows(run.room);
    const wrote = log.chat({ limit: 200 }).messages.filter(({ role }) => role === 'user').map(({ text }) => text), plan = run.job && store.schedules().find(({ id }) => id === run.job.id);
    // An answer that the AI had offered is no number of the person: a tap on it is quick, and a mail can bring the AI to offer it.
    const offered = new Set(rows.filter(({ kind }) => kind === 'beeko').flatMap(({ json }) => json.calls ?? []).flatMap(({ id, args }) => (args?.options ?? []).map((option) => `${id} ${String(option).trim()}`)));
    const answers = rows.filter(({ kind, json }) => kind === 'result' && json.name === 'ask_person' && json.text?.startsWith(ANSWERED))
      .map(({ json }) => [json.callId, json.text.slice(ANSWERED.length)]).filter(([callId, text]) => !offered.has(`${callId} ${text.trim()}`)).map(([, text]) => text);
    /** Without a home country a number may lack its country code. Then the rest has to be the same, to the last figure. */
    const inText = (text) => {
      const [whole] = numbersInText(text, home, number);
      if (whole || home) return whole ?? null;
      for (const { wrote: found, digits } of figuresInText(text)) {
        const bare = digits.replace(/^0/, ''), full = number.slice(1);
        if (bare.length >= 9 && !/^\+|^00/.test(found) && full.endsWith(bare) && full.length - bare.length <= 3) return { number, wrote: found, added: true };
      }
      return null;
    };
    let close;
    for (const text of [...wrote, ...answers].toReversed()) {
      const found = inText(text);
      if (found) return { from: 'you', wrote: found.wrote, added: found.added };
      close ??= figuresInText(text).find(({ digits }) => near(digits, number))?.wrote;
    }
    const also = close && { near: close };
    if (number in log.state('people-given', {})) return { from: 'you' };
    if (number in this.#names()) return { from: 'known', ...also };
    for (const { text } of memory.facts()) if (inText(text)) return { from: 'memory', line: text, ...also };
    const one = (await this.#known(number.slice(-8))).find(({ phones }) => phones.some((tel) => phoneNumber(tel, home).number === number)); // Its end, because contacts often lack the country code.
    if (one) return { from: 'contacts', line: one.name, ...also };
    if (inText(String(plan?.what ?? ''))) return { from: 'plan', line: plan.name, outside: Boolean(plan.outside), ...also }; // The AI wrote it there. The person may never have seen the number.
    const at = log.state('people-wrote', {})[number];
    if (at) return { from: 'wrote', at, ...also };
    if (rows.some(({ kind, json }) => kind !== 'beeko' && inText(JSON.stringify(json).replace(/\\[nrt]/g, ' ')))) return { from: 'read', ...also };
    return { from: null, ...also };
  }
  /** What is not right between this name and this number: the name is known under another one, or the number under another name. */
  async mixUp(name, number) {
    const known = this.#names()[number], found = await this.look(name), [a, b] = [known, name].map((text) => text?.toLowerCase());
    if (known && !a.includes(b) && !b.includes(a)) return `So far this number belonged to ${known}.`;
    return !known && found.length && !found.some((item) => item.number === number) ? `You know ${name} under ${phoneNumber(found[0].number).shown}. This is another number.` : null;
  }

  // ---- What a day may hold ----

  #date() { return new Intl.DateTimeFormat('en-CA', { timeZone: this.parts.store.options().zone }).format(this.parts.clock.now()); }
  #day() {
    const day = this.parts.log.state('people', null), date = this.#date(), empty = { date, calls: 0, tries: 0, texts: 0, to: {}, tried: {}, came: {} };
    return day?.date === date ? { ...empty, ...day } : empty;
  }
  /** On the disk before anything leaves, so that a restart does not begin a new day. what: 'texts', 'tries' (it rings), 'calls' (somebody answered), 'came' (a call came in). */
  count(what, number) {
    const day = this.#day(), list = { calls: day.to, tries: day.tried, came: day.came }[what];
    if (what !== 'came') day[what]++;
    if (list) list[number] = (list[number] ?? 0) + 1;
    this.parts.log.setState('people', day);
  }
  never() { return this.parts.store.read(NEVER, []); }
  stopped(number) { return this.never().find((item) => item.number === number); }
  addNever(number, why, name) {
    if (this.stopped(number)) return;
    this.parts.store.write(NEVER, [...this.never(), { number, why, at: this.parts.clock.now() }]);
    this.sendView({ number, text: `I will not contact ${name || phoneNumber(number).shown || number} again.` });
  }
  removeNever(number) { this.parts.store.write(NEVER, this.never().filter((item) => item.number !== number)); this.sendView(); }
  /** changed: the app shows it with "Undo", which is removeNever. */
  sendView(changed) { this.parts.sendAll({ type: 'line', line: this.view(), ...(changed && { changed }) }); }
  /** Why this may not happen now, or null. */
  problem(what, to) {
    const day = this.#day(), stop = this.stopped(to.number);
    if (stop) return `Not allowed. This number is on the list "Never call or write to". ${stop.why} Only the person can change that, ${PAGE}.`;
    if (what === 'texts') return day.texts >= MOST.texts ? `Not today. ${MOST.texts} texts were sent, and that is the most for one day.` : null;
    if (this.call) return 'Not now. A call is going on, and there is only one at a time.';
    if (day.calls >= MOST.calls) return `Not today. ${MOST.calls} calls were answered, and that is the most for one day.`;
    if (day.tries >= MOST.tries) return `Not today. ${MOST.tries} calls were tried, and that is the most for one day.`;
    if ((day.to[to.number] ?? 0) >= MOST.callsToOne) return `Not today. I already spoke with this number ${MOST.callsToOne} times today.`;
    if ((day.tried[to.number] ?? 0) >= MOST.triesToOne) return `Not today. I tried this number ${MOST.triesToOne} times today.`;
    const there = decentHour(to, this.parts.clock.now(), { from: MOST.from, to: MOST.to, near: this.parts.store.options().zone });
    return there.ok ? null : `Not now. It is ${there.time} there, and I only call between ${MOST.from} and ${MOST.to} of their time. Offer to do it then, with schedule.`;
  }
  /** Why a computer voice may not call this number, as the card says it, or null. Then the person calls from their own phone. */
  async noVoice(to) {
    const me = this.parts.store.agentName();
    if (to.country === 'CA' && to.kind !== 'free') return `The Canadian rules for calls with a computer voice are not checked yet, so ${me} does not call there.`;
    if (!UNITED.has(to.country) || to.kind === 'free') return null;
    const type = await this.lineType(to), now = this.parts.clock.now();
    if (['mobile', 'personal', 'pager', 'nonFixedVoip'].includes(type)) {
      return `This is ${type === 'nonFixedVoip' ? 'an internet number that can be a mobile phone' : 'a mobile number'} in the United States. The law there wants the consent of the person before a computer voice calls it, so ${me} does not.`;
    }
    if (!['landline', 'tollFree', 'fixedVoip'].includes(type)) return `Nobody could say whether this is a mobile number. In the United States a computer voice may not call those without consent, so ${me} does not.`;
    const lately = this.#out().filter(({ what, number, at, answered }) => what === 'call' && number === to.number && answered && now - at < 30 * DAY).length;
    return lately >= MOST.month ? `${me} called this number ${lately} times in the last 30 days. In the United States that is the most for calls with a computer voice to a home.` : null;
  }
  async lineType(to) {
    if (this.#types.has(to.number)) return this.#types.get(to.number);
    const type = await this.service?.lineType(to.number) ?? null;
    if (type) this.#types.set(to.number, type);
    return type;
  }

  // ---- What it costs ----

  async #price(to, what) {
    const now = this.parts.clock.now(), key = `${what} ${what === 'texts' ? to.country : to.number}`, kept = this.#prices.get(key);
    if (kept?.until > now) return kept.price;
    const price = await this.service?.price(to.number, what === 'calls' ? 'call' : to.country) ?? null;
    if (price) this.#prices.set(key, { price, until: now + DAY });
    return price;
  }
  /** The most that this can cost, and why it may not be done for the money, as the card says it. Then the person does it from their own phone. Without an amount nobody knows. @returns {Promise<{ amount?: number, unit?: string, no?: string }>} */
  async cost(to, what, parts = 1) {
    const price = await this.#price(to, what), line = this.line(), limit = line.cost ?? MOST.cost, abroad = to.country !== this.country && to.kind !== 'free', me = this.parts.store.agentName();
    if (!price) return abroad ? { no: `${this.service.name} does not say what this costs, and the number is abroad, so ${me} does not do it.` } : {};
    const minutes = Math.ceil((MOST.seconds + 30) / 60), amount = what === 'texts' ? price.amount * parts : (price.amount + SOUND) * minutes + (line.detect ? DETECT : 0);
    return { amount, unit: price.unit, ...(amount > limit && { no: `With ${me}'s number this could cost ${amount.toFixed(2)} ${price.unit}, and you set ${limit} as the most for one text or call.` }) };
  }

  // ---- What went out ----

  /** Every text and call that was allowed, before it leaves. So a restart or a lost answer never makes a second one.
   *  @returns {{ key: string, what: 'text'|'call', number: string, words: string, at: number, state: 'open'|'sent'|'not', id?: string, answered?: boolean, end?: string }[]} */
  #out() { return this.parts.log.state('people-out', []); }
  #note(entry) {
    const now = this.parts.clock.now(), rest = this.#out().filter((item) => item.key !== entry.key && now - item.at < 31 * DAY);
    this.parts.log.setState('people-out', [...rest, entry].slice(-120));
    return entry;
  }
  /** The person deleted the chat, so the words of their texts and calls go as well. Whom it was, when and how often stays, because the law and the limits count that. */
  cleared() { this.parts.log.setState('people-out', this.#out().map((entry) => ({ ...entry, words: '' }))); }
  #start(what, number, words) { return this.#note({ key: randomId(9), what, number, words, at: this.parts.clock.now(), state: 'open' }); }
  /** What became of it when nobody knows: the service has a list. 'sent' with its id, 'not', or 'open' when the list cannot be read. */
  async #settle(entry) {
    const { service } = this, known = this.#out().map(({ id }) => id).filter(Boolean);
    const list = await (entry.what === 'text' ? service?.sent(entry.number, entry.at - 120_000) : service?.placed(entry.number, entry.at - 120_000))?.catch(() => null);
    if (!list) return entry;
    const found = list.find((item) => !known.includes(item.id) && (entry.what === 'call' || item.text === entry.words));
    return this.#note({ ...entry, state: found ? 'sent' : 'not', ...(found && { id: found.id }), ...(found?.state && { last: found.state }) });
  }
  /** For the card: this very text or call went out in the last day, or may have. */
  async twice(what, number, words) {
    const { clock, store } = this.parts, now = clock.now(), clean = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), me = store.agentName();
    let found = this.#out().findLast((item) => item.what === what && item.number === number && now - item.at < DAY && item.state !== 'not' && clean(item.words) === clean(words));
    if (found?.state === 'open') found = await this.#settle(found);
    if (!found || found.state === 'not') return null;
    const at = timeIn(store.options().zone, found.at);
    if (found.state === 'open') return what === 'text' ? `This text may already have been sent at ${at}.` : `${me} may already have called there about this at ${at}.`;
    return what === 'text' ? `You sent this same text to this number at ${at}.` : `${me} already called there about this at ${at}.${found.end ? ` ${found.end}` : ''}`;
  }

  // ---- Texts ----

  /** Sends one and waits a little for what became of it. Never sends it a second time. */
  async text({ to, name, body, signal }) {
    const { service } = this;
    this.count('texts', to.number);
    let entry = this.#start('text', to.number, body), sent, why;
    try { sent = await service.text({ to: to.number, body }, signal); } catch (error) {
      if (!(error instanceof ServiceError) || !['late', 'gone'].includes(error.code)) { this.#note({ ...entry, state: 'not' }); throw error; }
      ({ entry, sent } = await this.#find(entry));
    }
    entry = this.#note({ ...entry, id: sent.id, state: 'sent' });
    this.#keep('people-names', to.number, name);
    this.sendView(); // "Today: 4 of 20 texts" on an open page.
    this.soonUntil = this.parts.clock.now() + SOON_FOR;
    this.#look(SOON_MS);
    let { id, state } = sent;
    for (let i = 0; i < 6 && !/^(?:delivered|undelivered|failed|read)$/.test(state) && !signal.aborted; i++) {
      await wait(i ? 1500 : 300);
      ({ state, why } = await service.textState(id).catch(() => ({ state })));
    }
    if (/^(?:undelivered|failed)$/.test(state)) this.#note({ ...entry, state: 'not' });
    return { id, state, why };
  }
  /** The answer of the service got lost. Its own list says whether the text is there, sometimes only after a moment. */
  async #find(entry) {
    for (const [i, ms] of this.lookUp.entries()) {
      await wait(ms);
      const now = await this.#settle(entry), last = i === this.lookUp.length - 1;
      if (now.state === 'sent') return { entry: now, sent: { id: now.id, state: now.last ?? 'queued' } };
      if (now.state === 'not' && last) throw new ServiceError('Twilio did not answer, and the text is not in its list. It was not sent.', 'not');
      if (now.state === 'not') this.#note(entry); // It may still turn up there.
    }
    throw new ServiceError(`Twilio does not answer. ${LOST}`, 'open');
  }
  #look(ms) {
    const { clock } = this.parts;
    clock.cancel(this.#timer);
    this.#timer = clock.later(() => this.fetch().then(() => this.#hears(null), (error) => this.#hears(error)).catch((error) => console.error('Could not say why no texts come in:', error.message))
      .finally(() => this.#look(clock.now() < (this.soonUntil ?? 0) ? SOON_MS : LOOK_MS)), ms);
  }
  /** Why no texts come in now, in one sentence for the page, or null. A service that says no is told in the chat once. One that only is silent mostly comes back by itself. */
  trouble = null;
  #hears(error) {
    const { clock, log } = this.parts, before = this.trouble;
    if (!error) {
      this.#deaf = this.trouble = null;
      if (log.state('people-deaf', null)) log.setState('people-deaf', null);
      if (before) this.sendView();
      return;
    }
    console.error('Could not fetch texts:', error.message);
    if (!(error instanceof ServiceError)) return; // Something of this server, such as a full disk, which is told elsewhere.
    const silent = ['late', 'gone'].includes(error.code) || error.code === 429 || (error.code >= 500 && error.code < 600);
    this.#deaf ??= { since: clock.now(), times: 0 };
    if (silent ? clock.now() - this.#deaf.since < DEAF_MS : ++this.#deaf.times < 2) return; // One no can be a mistake there.
    this.trouble = silent ? `No texts come in now. Twilio has not answered since ${timeIn(this.parts.store.options().zone, this.#deaf.since)}.` : `No texts come in now. ${error.message}`;
    if (this.trouble !== before) this.sendView();
    if (silent || log.state('people-deaf', null)) return;
    log.setState('people-deaf', clock.now());
    this.parts.say({ text: `Texts to my number do not reach me any more. ${error.message}` });
  }
  /** Fetches the texts that came in. So nothing has to be open from outside for them. */
  async fetch() {
    const { log, clock } = this.parts, { service } = this;
    if (!service) return;
    const state = log.state('people-texts', null) ?? { since: clock.now() - 60_000, ids: [] };
    this.#seen ??= new Set(state.ids);
    const fresh = (await service.texts(state.since - 120_000)).filter(({ id }) => !this.#seen.has(id)), rest = [];
    for (const item of fresh) {
      this.#seen.add(item.id);
      try { if (!this.#came(item)) rest.push(item); } catch (error) { this.#seen.delete(item.id); throw error; } // The disk is full. It comes with the next look.
    }
    if (rest.length) {
      const { from, text } = rest.at(-1), shown = phoneNumber(from).shown ?? from, words = text.slice(0, 200), many = new Set(rest.map((item) => item.from)).size, who = many === 1 ? shown : `${many} unknown numbers`;
      this.#say(`${rest.length} more ${rest.length === 1 ? 'text' : 'texts'} from ${who}. The last one${many === 1 ? '' : `, from ${shown}`}:\n${quote(words)}`, who, words);
    }
    if (this.#seen.size > 1000) this.#seen = new Set([...this.#seen].slice(-600));
    if (fresh.length || !state.ids.length) log.setState('people-texts', { since: Math.max(state.since, ...fresh.map(({ at }) => at)), ids: [...this.#seen].slice(-600) });
  }
  /** One text. Gives false when it only counts, because unknown numbers write too much at once. */
  #came({ from, text }) {
    const name = this.#names()[from], shown = phoneNumber(from).shown ?? from, who = name ? `${name}, ${shown}` : shown, now = this.parts.clock.now();
    if (!name) this.#keep('people-wrote', from, now); // So that an answer can go there, with a warning.
    if (stops(text)) {
      this.addNever(from, 'They answered that they do not want any more texts.', who);
      this.#say(`${who} answered "${text.trim().slice(0, 90)}". I will not write to this number again.`, who, text);
      return true;
    }
    if (!name) {
      if (!(this.#flood?.until > now)) this.#flood = { until: now + HOUR, all: 0, one: {} };
      const flood = this.#flood;
      flood.all++;
      flood.one[from] = (flood.one[from] ?? 0) + 1;
      if (flood.all > FROM_ALL || flood.one[from] > FROM_ONE) return false;
    }
    this.#say(`Text from ${who}:\n${quote(text)}`, who, text);
    return true;
  }
  /** In the chat for the person, and a phone in a pocket rings, but not at night. For the AI inside a fence, because somebody else wrote it. */
  #say(shown, who, text) {
    const message = this.parts.say({ text: shown, outside: true }, false);
    // later: whoever says "tell him yes" hours afterwards means this one, so it stays longer than what was read in a page.
    this.parts.runs.told({ ...message, text: `${stamp(message.at, this.parts.store.options().zone)} (Not from the person. This came in.)\n${outside(`a message from ${who}`, text)}`, outside: true, later: true }, [{ name: `a message from ${who}`, text }]);
    this.parts.ring?.tell?.('news', message.id, { night: false });
  }

  // ---- Calls ----

  async #openDoor(line = this.line()) {
    if (this.door) return this.door;
    this.door = await new Door({ address: line.address, service: this.#serviceOf(line), port: this.port, incoming: (fields) => this.#incoming(fields), fetch: this.places?.fetch }).open();
    return this.door;
  }
  async #shut() { const { door } = this; this.door = null; await door?.close(); }
  /** The open call as the phones get it. */
  callNow() { const { from } = this.call; return { ...this.call, ...(from && { seconds: Math.max(0, Math.round((this.parts.clock.now() - from) / 1000)) }) }; }
  /** null takes a field away. line: one more line of the talk. */
  #show(changes, line) {
    if (!this.call) return;
    Object.assign(this.call, changes);
    for (const [name, value] of Object.entries(changes)) if (value === null) delete this.call[name];
    if (line) { this.call.lines = [...this.call.lines, line].slice(-LINES); this.#keepTalk(); }
    this.parts.sendAll({ type: 'call', call: this.callNow() });
  }
  /** The talk so far, on the disk, because it lives only here until the call is over. */
  #keepTalk() {
    const { name, number, state, from, lines, came } = this.call, now = this.parts.clock.now();
    if (state !== 'taken') this.#talk({ name, number, lines, at: now, seconds: from ? Math.round((now - from) / 1000) : 0, ...(came && { came }) });
  }
  /** A full disk must not end a call. Then the talk only stands on the phones until it is over. */
  #talk(value) { if (!this.#closed) try { this.parts.log.setState('people-talk', value); } catch (error) { console.error('Could not save the talk:', error.message); } }
  /** After a start: a call that was going on when this server stopped. The service ended it, and nobody has told the person. */
  #broken() {
    const { log, store } = this.parts, cut = log.state('people-talk', null);
    if (!cut) return;
    log.setState('people-talk', null);
    const { name, number, lines, seconds, came } = cut, said = lines.length > 0;
    const text = `${came ? `${name} called me` : `I was calling ${name}`} at ${timeIn(store.options().zone, cut.at - seconds * 1000)}, and then I was restarted. That ended the call. ${said ? 'What was said until then stands below. Nothing counts as agreed.' : 'Nobody had said anything yet.'}`;
    const message = this.parts.say({ text, ...(said && { outside: true, talk: { name, number, seconds, outcome: 'lost', text: '', lines } }) }, false);
    const talk = lines.map(({ who, text: words }) => `${{ us: 'You', them: name }[who] ?? '(note)'}: ${words}`).join('\n');
    this.parts.runs.told({ ...message, text: said ? `${text}\n${outside(`a phone call with ${name}`, talk)}` : text });
  }
  /** What is being said at this moment. It is only seen, never kept: what counts is the line that follows. whole: these are all of the words. */
  #part(who, text, whole = who === 'us') {
    const now = this.parts.clock.now(), { part } = this.call ?? {};
    if (text ? part?.who === who && (part.text === text || (!whole && now - this.#partAt < PART_MS)) : part?.who !== who) return;
    this.#partAt = now;
    this.#show({ part: text ? { who, text } : null });
  }
  #partAt = 0;
  /** Nobody is on the line any more. Now the new settings count. */
  async #finish(id) {
    if (this.call?.id !== id) return;
    this.#show({ state: 'over', question: null, part: null });
    this.call = null; this.handle = null; this.#with.clear();
    this.#talk(null);
    if (!this.#open || this.door?.address !== this.line()?.address.replace(/\/+$/, '')) await this.#shut();
    if (this.#open) await this.#openDoor();
  }
  /** The buttons on the phone during a call. */
  do({ id, do: what, text }) {
    if (this.call?.id !== id) return 'This call is over.';
    if (what === 'stop') this.handle?.stop(); else if (what === 'tell' && text?.trim()) this.handle?.note(text.trim().slice(0, 500));
    else if (what === 'take' && !this.handle?.take()) return `Add your own number ${PAGE}. Then you can take over.`;
    return undefined;
  }
  /** This phone was taken off the list. It may have allowed the call, and it may be in the wrong hands. */
  gone(phoneId) { if (this.#with.has(phoneId)) this.handle?.stop(); }
  /** One call. @returns what place-call.js gives */
  async place({ to, name, aim, first, tell, agree, signal, ask }) {
    const { clock, store, name: machine, connected } = this.parts, line = this.line(), id = randomId(), stop = () => this.handle?.stop();
    if (this.call) return { outcome: 'failed', text: 'A call is going on already. Nobody was called.', said: [], unsure: [], money: [], read: null, seconds: 0 };
    let taken = false, entry = null;
    this.#with = new Set(connected().map(({ deviceId }) => deviceId));
    this.call = { id, name, number: to.shown, state: 'preparing', since: clock.now(), lines: [], own: Boolean(line.own) };
    this.#show({}); // Before anything takes time, so that there is never a second one.
    const think = async ({ system, messages, onText, signal: over }) => (await askModel(this.parts, {
      messages: [{ role: 'system', content: system }, ...joinedRoles(messages)], onText, signal: AbortSignal.any([over, AbortSignal.timeout(20_000)]), thinking: false, maxTokens: 220, retries: 0,
    })).text;
    const on = {
      state: (state, more) => {
        if (state === 'greeting') { this.count('calls', to.number); entry = this.#note({ ...entry, answered: true }); }
        if (state !== 'over') this.#show({ state, ...(['greeting', 'talking'].includes(state) && !this.call?.from && { from: clock.now() }), ...(more?.joined && { joined: true }) });
      },
      said: (who, text) => this.#show(this.call?.part?.who === who ? { part: null } : {}, lineOf(line.owner, { who, text })),
      part: (...now) => this.#part(...now),
      ask: (question, { options, signal: closed }) => {
        this.#show({ question: { question, options } });
        return ask({ question: `${name} is on the phone. ${question}`, options, signal: closed }).finally(() => this.#show({ question: null }));
      },
    };
    try {
      const door = await this.#openDoor();
      this.count('tries', to.number);
      this.#keepTalk();
      entry = this.#start('call', to.number, aim);
      const today = new Intl.DateTimeFormat('en-US', { timeZone: store.options().zone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(clock.now());
      this.handle = placeCall({
        service: this.service, door, talker: () => this.talker({ names: [line.owner, name], machine }), own: line.own, now: () => clock.now(), known: this.#out().map((item) => item.id).filter(Boolean), think, on,
        order: {
          to: to.number, name, owner: line.owner, agent: store.agentName(), aim, first, tell, agree, callback: line.own && phoneNumber(line.own).shown, voicemail: line.voicemail, detect: line.detect,
          ready: this.ready, seconds: MOST.seconds, hold: MOST.hold, today,
        },
      });
      signal.addEventListener('abort', stop);
      if (signal.aborted) stop();
      const { handle } = this, result = await handle.result;
      taken = result.outcome === 'taken';
      this.#note({ ...entry, state: result.id ? 'sent' : 'not', id: result.id, end: ENDED[result.outcome] ?? '' });
      if (entry.answered && result.outcome !== 'never') this.#keep('people-names', to.number, name);
      if (result.outcome === 'never') this.addNever(to.number, 'They asked not to be called again.', name);
      if (taken) void handle.over.then(() => this.#finish(id)); // "Hang up" works until the two have finished.
      return result;
    } finally {
      signal.removeEventListener('abort', stop);
      if (!taken) await this.#finish(id);
      this.sendView();
    }
  }
  /** Somebody calls the number. Standard: it is led on to the person's own phone. When they switched "Take messages" on, Beeko answers. */
  #incoming({ From: from, CallSid: callId }) {
    const line = this.line(), service = this.#serviceOf(line);
    if (!service || !this.#open) return service?.hang() ?? '<Response><Reject/></Response>';
    if (line.incoming === 'forward') return service.forward(line.own);
    const { came } = this.#day(), all = Object.values(came).reduce((sum, n) => sum + n, 0);
    if (this.call || !this.talker || all >= MOST.coming || (came[from] ?? 0) >= MOST.comingFromOne) return service.busy();
    const found = phoneNumber(from ?? ''), name = this.#names()[from], who = name ? `${name}, ${found.shown ?? from}` : found.shown || 'Unknown number', id = randomId();
    this.count('came', from ?? 'unknown');
    if (!name && found.ok) this.#keep('people-wrote', from, this.parts.clock.now());
    this.call = { id, name: name || who, number: found.shown ?? '', state: 'answering', since: this.parts.clock.now(), from: this.parts.clock.now(), lines: [], own: false, came: true };
    this.#show({});
    return answerCall({
      service, door: this.door, talker: () => this.talker({ names: [line.owner] }), order: { owner: line.owner, seconds: 120 }, callId,
      on: {
        said: (side, text) => this.#show(this.call?.part?.who === side ? { part: null } : {}, { who: side, text }), part: (...now) => this.#part(...now), handle: (handle) => { this.handle = handle; },
        over: (text) => { void this.#finish(id); this.#say(text ? `${who} called and said:\n${quote(text)}` : `${who} called and left no message.`, who, text ?? ''); },
      },
    });
  }
}

/** Words of somebody else in a message of Beeko, line by line, so that none of them looks like Beeko's own. What would make them bold, a heading or a link with another name is shown as it was typed. An address stays whole. */
const quote = (text) => text.split(/\r\n?|[\n\u2028\u2029]/).map((line) => `> ${line.split(/(https?:\/\/\S+|www\.\S+)/).map((part, i) => (i % 2 ? part : part.replace(/[\\*_`~[\]<|]|(?<=^\s*)[#>=-]/g, '\\$&'))).join('')}`).join('\n');
/** What the phone shows of a line. The talk keeps "Asked Alex Moreno: ..." and "Alex Moreno: ..." as notes for the AI. */
export function lineOf(owner, { who, text }) {
  if (who !== 'note') return { who, text };
  if (/^Pressed [\d*#]+$/.test(text)) return { who: 'us', text: `(${text})` };
  const asked = `Asked ${owner}: `, wrote = `${owner}: `;
  return text.startsWith(asked) ? { who: 'ask', text: text.slice(asked.length) } : { who: 'you', text: text.startsWith(wrote) ? text.slice(wrote.length) : text };
}
const ENDED = {
  done: 'It was settled.', perhaps: 'It may be settled. Ask them first.', busy: 'The line was busy.', 'no answer': 'Nobody answered.', machine: 'A machine answered.', message: 'Name and number were left.',
  failed: 'It was not settled.', taken: 'You took over.', stopped: 'You ended the call.', lost: 'They hung up.', silent: 'Nobody spoke.',
};
/** Some services refuse two messages of the same side in a row. */
const joinedRoles = (messages) => messages.reduce((all, { role, content }) => {
  if (all.at(-1)?.role === role) all.at(-1).content += `\n${content}`; else all.push({ role, content });
  return all;
}, []);
