// The rounds: every five minutes plain code asks each source what is new. What is wrong is told at once and without AI, once. For the rest the AI is asked one question now and then, without any tool.
import { createHash } from 'node:crypto';
import { abilities } from '../abilities.js';
import { listed, outside as fence, PlainError } from '../checks.js';
import { stamp } from '../context.js';
import { askModel, isReady } from '../model.js';
import { seenIn, small } from './brief.js';
import { catchUp, keep, kept, speak } from './kept.js';

/** @typedef {import('./sources.js').Item} Item */
/** @typedef {import('./sources.js').Line} Line */
/** @typedef {import('./sources.js').Source} Source */
/** One thing that is wrong, as it is kept between two looks.
 *  @typedef {{ at: number, what?: string, keep?: any, once?: boolean, wakes?: boolean,
 *   told?: number,      // when the person heard of it for the first time
 *   still?: boolean,    // said once more after a day
 *   held?: boolean,     // found, but not said yet, because of the quiet hours
 *   gone?: number,      // not found any more since then
 *   over?: number,      // when the person heard that it is over
 *   cared?: 'tells'|'quiet',   // a standing order is at work on it. tells: it writes to the person itself
 *   tried?: true,              // it tried, and that did not help yet
 *   back?: number, again?: boolean }} Entry   back: found again after that. again: that was said too */
/** In the database under "rounds". seen: by source and id, such as "server:service:nginx.service". sent: moments of alarms, without those that only say that something is over. past: what came and went while nothing could be said.
 *  @typedef {{ seen: Record<string, Entry>, sent: number[], past: { text: string, from: string, outside?: false }[] }} State */
/** What a standing order says about a thing that it takes care of. tells: it writes to the person when it is done. told: it gave up and said so, so the person knows.
 *  @typedef {{ tells?: boolean, told?: boolean, tried?: boolean }} Care */
/** Something that only the AI can judge. thing: what "Nothing more about this" is about. The rest is as in an Item.
 *  @typedef {{ key: string, source: string, text: string, what?: string, thing: string, at: number, connection?: string, open?: any, who?: string, address?: string, seen?: string }} Queued */
/** Under "rounds:ask". known: what was looked at already, by id. queue: what the AI is asked about next. said: the sentences it wrote, by id. told: moments of messages that the AI picked.
 *  @typedef {{ known: Record<string, number>, queue: Queued[], said: Record<string, string>, asked: number, told: number[], spent: [number, number][] }} Asking */

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const RULES = {
  look: 5 * MINUTE, first: MINUTE, wait: 30_000, stuck: 10 * MINUTE,   // wait: longer than any source needs. stuck: one that hangs is asked again after this
  most: 3, apart: HOUR, talking: 10 * MINUTE,                          // messages that the AI picked, in a day
  alarms: 3, flood: 3 * HOUR,                                          // after so many alarms in that time the next ones are put together, one message an hour
  tokens: 4000,                                                        // the longest answer of the AI that is paid for, with what it thinks before
  back: 15 * MINUTE, order: HOUR,                                      // order: a standing order has this long before the alarm comes after all
  brief: 20_000,                                                       // the brief waits so long for the AI, and comes without it then
  soon: 2 * HOUR,                                                      // so long before the brief nothing is asked on its own
  items: 20, letters: 240, queue: 60, lines: 8, keep: 7 * DAY, known: 2000, muted: 100, offers: 200,
};
/** The timer does not come at the very same moment each time. */
const passed = (now, since, ms) => now - since >= ms - MINUTE;
const line = (text, most) => { const one = String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim(); return one.length > most ? `${one.slice(0, most).trim()}...` : one; };
/** What a standing order does about it. */
const careOf = (entry) => (!entry?.cared ? '' : entry.tried ? ' Your standing order tried, and that did not help yet. It tries again.' : ' Your standing order takes care of it.');
/** The first sentence says what it is, and what follows what is known or done about it. */
const inTwo = (text) => { const [, title = text, note] = /^(.+?[.!?]) (?=\p{Lu})(.+)$/su.exec(text) ?? []; return { text: title, ...(note && { note }) }; };
/** All that one message tells, as rows. The phone shows them like the lines of the morning brief. One thing alone is a sentence and needs no list. */
const listOf = (told, past, over) => {
  const from = ({ from: known, key }) => ({ from: known ?? key.split(':')[0] });
  const all = [...told.map((one) => ({ ...inTwo(one.text), ...from(one), warn: true })), ...over.map((one) => ({ ...inTwo(one.text), ...from(one) })), ...past.map((one) => ({ ...inTwo(one.text), ...from(one), past: true }))];
  return all.length > 1 ? { found: { lines: all.slice(0, RULES.lines), ...(all.length > RULES.lines && { rest: all.slice(RULES.lines, 5 * RULES.lines) }) } } : {};
};
const shortId = (value) => createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 16);

// ---- What is wrong. Costs nothing ----

/** Decides what is said about one thing that was found again, or nothing. Changes the entry.
 *  @param {Entry} entry @param {Item} item @param {{ now: number, hold: boolean, care?: Care }} at hold: nothing may be said now, and the same is found again the next time @returns {'new'|'still'|'again'|null} */
function found(entry, item, { now, hold, care }) {
  delete entry.gone;
  Object.assign(entry, { what: item.what, keep: item.keep, ...(item.once && { once: true }) });
  if (care?.told && (!entry.told || entry.over)) { entry.told = now; for (const field of ['over', 'back', 'still', 'held']) delete entry[field]; }
  if (care && !care.told) entry.cared = care.tells ? 'tells' : 'quiet'; else delete entry.cared;
  if (entry.cared && care.tried) entry.tried = true; else delete entry.tried;
  if (entry.over) entry.back ??= now;
  else if (item.slow && !entry.told && !passed(now, entry.at, item.slow)) return null;
  // After "it is over" the last word would be wrong when it fails again. So that is said too, once, when it is no short moment.
  const how = !entry.told ? 'new' : entry.over ? (!entry.again && passed(now, entry.back, RULES.back) ? 'again' : null) : !entry.still && !entry.once && now - entry.told >= DAY ? 'still' : null;
  if (!how) return null;
  // The order speaks for itself, and two messages about one thing are one too many. But an order that does not get on must not hide it.
  if (entry.cared && !item.wakes && !passed(now, how === 'again' ? entry.back : entry.at, RULES.order)) { delete entry.held; return null; }
  if (hold && !item.wakes) { entry.held = true; return null; }
  delete entry.held;
  if (how === 'new') entry.told = now;
  if (how === 'still') entry.still = true;
  if (how === 'again') { entry.again = true; delete entry.over; delete entry.back; }
  return how;
}
/** Whether it can be said that this is over. It must be gone for two looks in a row, and longer when it came back before. @param {Entry} entry @param {number} now @returns {'drop'|'over'|null} */
function lost(entry, now) {
  if (entry.once) return now - (entry.told ?? 0) >= DAY ? 'drop' : null;
  delete entry.back;
  if (entry.over) return now - entry.told >= DAY ? 'drop' : null;
  if (!entry.told && !entry.held) return 'drop';
  entry.gone ??= now;
  return passed(now, entry.gone, entry.again ? HOUR : RULES.look) ? 'over' : null;
}

/** One look. @param {Record<string, Item[]>} answers by source, only of those that answered: what is missing from one that did not answer is not over
 *  @param {State} state @param {{ now: number, quiet?: boolean, wake?: boolean, muted?: (key: string) => boolean, cared?: (key: string) => Care|undefined, over?: Record<string, string|null> }} at over: the sentences for what may be over, by key. wake: the quiet hours do not hold back what is wrong with the server
 *  @returns {{ tell: { key: string, item: Item, how: 'new'|'still'|'again' }[], over: { key: string, text: string, what?: string, outside?: false }[], hold: boolean, state: State }} */
export function look(answers, state, { now, quiet = false, wake = false, muted = () => false, cared = () => undefined, over = {} }) {
  const seen = structuredClone(state.seen), sent = state.sent.filter((at) => now - at < DAY), past = [...state.past], tell = [], done = [], here = new Set();
  const many = sent.filter((at) => now - at < RULES.flood).length >= RULES.alarms && now - Math.max(...sent) < HOUR, all = quiet || many;
  for (const [source, items] of Object.entries(answers)) {
    const hold = wake && source === 'server' ? many : all;
    for (const item of items) {
      const key = `${source}:${item.id}`;
      if (item.level !== 'now' || here.has(key)) continue;
      here.add(key);
      if (muted(key)) { delete seen[key]; continue; }
      const old = seen[key], entry = seen[key] = old && !(old.over && now - old.told >= DAY) && !(old.once && old.told && now - old.told >= DAY) ? old : { at: now };
      // What only happened is not found a second time, so it is kept for later in words.
      if (item.once && hold && !item.wakes && !entry.told) { entry.told = now; entry.once = true; past.push({ text: item.text, from: source, ...(item.outside === false && { outside: false }) }); continue; }
      const how = found(entry, item, { now, hold, care: cared(key) });
      if (item.outside === false) entry.outside = false; else delete entry.outside;
      if (how) tell.push({ key, item, how });
    }
  }
  for (const [key, entry] of Object.entries(seen)) {
    if (here.has(key) || !Object.hasOwn(answers, key.split(':')[0])) continue;
    const what = muted(key) ? 'drop' : lost(entry, now), text = over[key];
    if (what === 'drop') delete seen[key];
    if (what !== 'over' || !text) continue; // Nobody can tell yet.
    const one = { text, ...(entry.outside === false && { outside: false }) };
    if (entry.cared !== 'tells') { if (all) past.push({ ...one, from: key.split(':')[0] }); else done.push({ ...one, key, what: entry.what }); }
    if (entry.told) { entry.over = now; delete entry.gone; } else delete seen[key];
  }
  return { tell, over: done, hold: all, state: { seen, sent, past: past.slice(-RULES.lines) } };
}
/** What may be over in this look, so that its sentence is needed. */
const maybeOver = (answers, { seen }, now) => Object.entries(seen).filter(([key, entry]) => {
  const [source] = key.split(':');
  return Object.hasOwn(answers, source) && !answers[source].some(({ id, level }) => level === 'now' && `${source}:${id}` === key) && lost({ ...entry }, now) === 'over';
});

// ---- What only the AI can judge ----

const REASONS = { answer: 'somebody waits for an answer', today: 'it is about today or tomorrow', money: 'it is about money or a deadline', plan: 'it changes a plan', safety: 'an account or a door may be open to others' };

/** The one question. No tools go with it, so a mail that gives orders can at most be mentioned or left out.
 *  @param {{ source: string, text: string }[]} items @param {{ now: string, wishes?: string[], plans?: string[], fence: (source: string, text: string) => string, brief?: boolean }} more wishes: lines of about-you.md that start with Never, Always or Prefer. brief: for the brief of the morning */
export function question(items, { now, wishes = [], plans = [], fence, brief = false }) {
  return {
    system: `You decide whether a person is told about something ${brief ? 'in the brief that they read in the morning' : 'right now'}. ${brief ? 'It is short. Only what they have to answer, to decide or to know today stands in it.' : 'They are busy. Most things can wait until the morning, and the answer is usually none.'}
Tell them only ${brief ? 'what is one of these' : 'when they would be annoyed to hear it a few hours later'}:
${Object.entries(REASONS).map(([name, why]) => `${name}: ${why}`).join('\n')}
Never: advertising, newsletters, receipts, delivery news, social networks, automatic reports, anything you are not sure of.
Answer with one line for each thing to tell, ${brief ? 'six' : 'three'} at most, like this:
2 | answer | Ada asks whether 15:00 suits you.
The number, one of the words above, one sentence under 120 characters with only what stands there. If there is nothing, answer: none`,
    user: [`It is ${now}.`, plans.length && `Their next 24 hours: ${plans.map((plan) => line(plan, 100)).slice(0, 8).join('; ')}`, wishes.length && `Their wishes: ${wishes.map((wish) => line(wish, 120)).slice(0, 8).join(' ')}`,
      fence('mails, invitations and pages', items.map((item, index) => `${index + 1}. ${item.source}: ${line(item.text, RULES.letters)}`).join('\n'))].filter(Boolean).join('\n'),
  };
}
/** Reads the answer strictly. What does not fit is left out. @template T @param {string} text @param {T[]} items @returns {{ item: T, why: string, words: string }[]} */
export function readAnswer(text, items, most = 3) {
  const all = new Map();
  for (const row of text.split('\n')) {
    const [, n, why, words] = /^\W{0,3}(\d{1,2})\W{0,2}\s{0,5}\|\s{0,5}(\w{1,20})\s{0,5}\|\s{0,5}(.{3,300})$/.exec(row.trim()) ?? [];
    const item = items[Number(n) - 1];
    // An address could lead somewhere, and one tap opens it.
    if (item && Object.hasOwn(REASONS, why.toLowerCase()) && !all.has(item)) all.set(item, { item, why: why.toLowerCase(), words: line(words, 160).replace(/\b(?:[a-z][a-z\d+.-]{1,20}:\/\/|www\.)\S+/gi, '[address]') });
  }
  return [...all.values()].slice(0, most);
}
/** Anybody can call themselves Mum. So the address stands there too, when the person never wrote to it. */
const signed = (words, { address }) => (!address || words.includes(address) ? words : /[?!]$/.test(words) ? `${words} (${address})` : `${words.replace(/[.\s]+$/, '')} (${address}).`);
const wishesOf = (text) => text.split('\n').map((row) => row.replace(/^[-*]\s*/, '').trim()).filter((row) => /^(never|always|prefer)/i.test(row));

/** What is kept of a thing until the AI is asked about it. @param {string} source @param {Item|Line} item @param {number} at @returns {Queued} */
const queued = (source, { id, about, text, what, connection, open, who, address, seen }, at) => ({ key: `${source}:${id}`, source, thing: `${source}:${about ?? id}`, text: line(text, RULES.letters), what, at, ...(connection && { connection }), ...(open && { open }), ...(who && { who }), ...(address && { address }), ...(seen && { seen }) });

// ---- The part that runs in the hub ----

const FILE = 'itself.json';
const CHOSEN = { every: 2, brief: null, since: 0, off: [], quietNews: false, wake: false, muted: [], weather: null };

export class Rounds {
  closed = false;
  #timer; #busy = false; #asking = false;
  /** A source that did not come back yet, by what it was asked. */
  #hangs = new Map();
  /** Why a source could not be looked at the last time. */
  #problems = new Map();
  #stop = new AbortController();
  /** The question that is open now, and what it is about. @type {{ stop: AbortController, items: Queued[] }|null} */
  #open = null;
  /** @param {import('../server.js').Parts} parts @param {{ sources?: Source[] }} [stand] for tests: more sources, or others in the place of those with the same name */
  constructor(parts, { sources = [] } = {}) { this.parts = parts; this.more = sources; }

  start() { this.#later(RULES.first); }
  close() { this.closed = true; this.#stop.abort(); this.#open?.stop.abort(); this.parts.clock.cancel(this.#timer); }
  #later(ms) {
    this.parts.clock.cancel(this.#timer);
    this.#timer = this.parts.clock.later(() => { this.#plan(); this.round().catch((error) => { if (!this.closed) console.error('A round failed:', error); }); }, ms);
  }
  /** The next look, or earlier when the brief is due. */
  #plan() { this.#later(Math.min(RULES.look, Math.max(1000, (this.parts.brief.next() ?? Infinity) - this.parts.clock.now()))); }

  // ---- What the person chose ----

  /** every: hours between two questions to the AI, 0 is never. brief: its time or null. since: when that was chosen. off: names of sources. muted: "Nothing more about this". wake: what is wrong with the server is told in the quiet hours too.
   *  @returns {{ every: number, brief: string|null, since: number, off: string[], quietNews: boolean, wake: boolean, muted: { id: string, text: string, things: string[] }[] }} */
  options() { return { ...CHOSEN, ...this.parts.store.read(FILE, {}) }; }
  #save(changes) { this.parts.store.write(FILE, { ...this.options(), ...changes }); }

  /** For the page "By itself". */
  view() {
    const { every, brief, off, quietNews, wake, muted } = this.options(), now = this.parts.clock.now();
    const sources = this.#all().map(({ name, asks }) => ({ name, on: this.#isOn(name, off), ...(asks && { asks }), ...(this.#problems.has(name) && { problem: this.#problems.get(name) }) }));
    return { type: 'itself', every, brief, sources, quietNews, wake, ...(every && this.#trouble(sources)), muted: muted.map(({ id, text }) => ({ id, text })), spent: this.#asked().spent.filter(([at]) => now - at < 7 * DAY).reduce((sum, [, tokens]) => sum + tokens, 0) };
  }
  /** What the page has to say when nobody can judge the mails: without an AI, or when it does not answer. */
  #trouble(sources) {
    if (!sources.some(({ on, asks }) => on && asks)) return {};
    if (!isReady(this.parts.store.model())) return { trouble: `${this.parts.store.agentName()} has no AI service yet, so it cannot tell which mail matters. Alarms and the morning brief come without one.` };
    const { text, of } = kept(this.parts, 'rounds:trouble') ?? {};
    return of === this.#model() ? { trouble: text } : {};
  }
  /** Which AI it is, as a print. What was wrong with another key says nothing about this one. */
  #model() { const { baseUrl, model, key = '' } = this.parts.store.model(); return shortId([baseUrl, model, key]); }
  /** @returns {string|undefined} why not */
  change({ every, brief, sources, quietNews, wake, weather }) {
    const known = this.#all().map(({ name }) => name), { schedule, clock } = this.parts;
    const strange = sources?.find((name) => !known.includes(name));
    if (strange !== undefined) return `Beeko cannot look at "${line(strange, 20)}" right now. Connect it first.`;
    if (sources) for (const { id, on } of this.#watches()) if (on !== sources.includes('server')) { const { ok, text } = schedule.change({ id, on: !on }); if (!ok) return text; }
    this.#save({
      ...(every !== undefined && { every }), ...(quietNews !== undefined && { quietNews }), ...(wake !== undefined && { wake }), ...(sources && { off: known.filter((name) => !sources.includes(name)) }),
      ...(brief !== undefined && brief !== this.options().brief && { brief, since: clock.now() }),
      ...(weather !== undefined && { weather, off: this.options().off.filter((name) => name !== 'weather') }), // The town of the brief. Naming one turns it on again.
    });
    if (sources) this.#drop(({ source }) => !sources.includes(source));
    this.#plan();
  }
  /** Takes out of the queue what the AI must not hear any more, also when the question is on its way. @param {(one: Queued) => boolean} gone */
  #drop(gone) {
    const state = this.#asked();
    if (state.queue.some(gone)) keep(this.parts, 'rounds:ask', { ...state, queue: state.queue.filter((one) => !gone(one)) });
    if (this.#open?.items.some(gone)) this.#open.stop.abort();
  }
  /** A connection is not there any more. Nothing of it stays here. @param {string} id */
  forget(id) {
    const isIts = (key) => key.split(':')[1]?.startsWith(`${id}/`), rest = (all) => Object.fromEntries(Object.entries(all).filter(([key]) => !isIts(key)));
    this.#drop(({ connection }) => connection === id);
    const state = this.#asked(); keep(this.parts, 'rounds:ask', { ...state, known: rest(state.known), said: rest(state.said) });
  }
  /** "Nothing more about this", and taking it back with off. @returns {string|undefined} why not */
  mute({ id, off }) {
    const { muted } = this.options(), rest = muted.filter((one) => one.id !== id);
    if (off) return void this.#save({ muted: rest });
    if (rest.length < muted.length) return;
    const offered = kept(this.parts, 'rounds:offers', {})[id];
    if (!offered) return 'Beeko no longer knows what that message was about. Tell it in the chat what it should leave out.';
    if (muted.length >= RULES.muted) return `Beeko already leaves out ${RULES.muted} things. Take one of them back first.`;
    this.#save({ muted: [...muted, { id, text: offered.text, things: offered.things }] });
  }
  #muted(key) { return this.options().muted.some(({ things }) => things.includes(key)); }
  /** What "Nothing more about this" under a message is about. @param {{ key: string, what?: string }[]} things */
  #offer(things) {
    const keys = [...new Set(things.map(({ key }) => key))].sort(), id = shortId(keys);
    const names = [...new Set(things.map(({ key, what }) => line(what || key.split(':').at(-1), 80)))];
    const { [id]: old, ...others } = kept(this.parts, 'rounds:offers', {});
    keep(this.parts, 'rounds:offers', { ...Object.fromEntries(Object.entries(others).slice(1 - RULES.offers)), [id]: { things: keys, text: listed(names.map((name, index) => (index ? small(name) : name)), 4) } });
    return id;
  }

  // ---- The sources ----

  /** @returns {Source[]} */
  #all() { return [...abilities.flatMap((one) => one.sources?.(this.parts) ?? []).filter(({ name }) => !this.more.some((one) => one.name === name)), ...this.more]; }
  #watches() { return this.parts.schedule.list().filter(({ kind, target }) => kind === 'watch' && target === 'server'); }
  /** A watch of this server is the switch for it, "Report at once" on its page. Without one, the page "By itself" decides. */
  #isOn(name, off) { const watches = name === 'server' ? this.#watches() : []; return watches.length ? watches.some(({ on }) => on) : !off.includes(name); }

  /** Asks the sources at the same time. One that hangs or fails holds nobody up. @param {'news'|'brief'} deed @param {Source[]} sources @returns {Promise<Record<string, any[]>>} only of those that answered */
  async #ask(deed, sources) {
    const { clock, store, orders } = this.parts, now = clock.now(), { zone } = store.options(), { seen } = this.#state(), wants = orders.wants(), answers = {};
    await Promise.all(sources.filter((source) => source[deed]).map(async (source) => {
      const { name } = source, place = `${deed} ${name}`, stop = new AbortController();
      const open = Object.entries(seen).filter(([key, { told, held, over }]) => key.startsWith(`${name}:`) && (told || held) && !over).map(([key]) => key.slice(name.length + 1));
      let timer;
      try {
        if (now - (this.#hangs.get(place) ?? -Infinity) < RULES.stuck) throw new PlainError('It did not answer for a while.');
        const work = Promise.resolve(source[deed]({ now, zone, open, wants, signal: AbortSignal.any([stop.signal, this.#stop.signal]) })).finally(() => this.#hangs.delete(place));
        this.#hangs.set(place, now);
        const answer = await Promise.race([work, new Promise((_, no) => { timer = clock.later(() => { stop.abort(); no(new PlainError('It did not answer in time.')); }, RULES.wait); })]);
        if (!Array.isArray(answer)) throw new Error('A source gave no list.');
        answers[name] = answer;
        this.#problems.delete(name);
      } catch (error) {
        if (!(error instanceof PlainError) && !this.closed && !this.#problems.has(name)) console.error(`Could not look at "${name}":`, error);
        this.#problems.set(name, error instanceof PlainError ? line(error.message, 200) : 'It did not answer.');
      } finally { clock.cancel(timer); }
    }));
    return answers;
  }

  // ---- The rounds ----

  /** @returns {State} */
  #state() { return { seen: {}, sent: [], past: [], ...kept(this.parts, 'rounds', {}) }; }
  /** @returns {Asking} */
  #asked() { return { known: {}, queue: [], said: {}, asked: 0, told: [], spent: [], ...kept(this.parts, 'rounds:ask', {}) }; }

  async round() {
    if (this.#busy || this.closed) return;
    this.#busy = true;
    try {
      catchUp(this.parts);
      if (this.parts.brief.isDue()) await this.parts.brief.show();
      await this.#look();
    } finally { this.#busy = false; }
    this.#question().catch((error) => { if (!this.closed) console.error('Could not ask about the news:', error); }); // Nobody waits for the AI.
  }

  /** What the standing orders take care of. When they fail or hang, the alarms still come. */
  async #cared(events) {
    const { clock, orders } = this.parts;
    let timer;
    try { return await Promise.race([orders.happened(events), new Promise((_, no) => { timer = clock.later(() => no(new Error('They took too long.')), RULES.wait); })]) ?? []; }
    catch (error) { if (!this.closed) console.error('The standing orders failed:', error); return []; }
    finally { clock.cancel(timer); }
  }
  /** The person knows this from somewhere else, such as the brief, so no alarm comes for it. @param {State} state @param {string} key @param {{ what?: string, keep?: any, outside?: false }} thing */
  #know(state, key, { what, keep, outside }) {
    const now = this.parts.clock.now(), old = state.seen[key];
    if (!old?.told || old.over) state.seen[key] = { at: old?.at ?? now, what, keep, told: now, ...(old?.cared && { cared: old.cared }), ...(outside === false && { outside }) };
  }
  /** For who has just told the person what is wrong, such as a look that they asked for. @param {string} source @param {{ id: string, what?: string }[]} things */
  heard(source, things) {
    const state = this.#state();
    for (const thing of things) this.#know(state, `${source}:${thing.id}`, thing);
    keep(this.parts, 'rounds', state);
  }

  async #look() {
    const { clock, orders, schedule } = this.parts, { off } = this.options(), wants = orders.wants();
    const all = this.#all(), on = all.filter(({ name }) => this.#isOn(name, off));
    // What an order waits for is looked at even when the person wants to hear nothing of it.
    const answers = await this.#ask('news', all.filter((source) => on.includes(source) || wants.length));
    if (this.closed) return;
    const events = Object.entries(answers).flatMap(([source, items]) => items.filter(({ event }) => event).map((item) => ({ ...item.event, source, id: item.id, text: item.text })));
    const cared = new Map((await this.#cared(events)).map(({ source, id, tells, told, tried }) => [`${source}:${id}`, { tells, told, tried }])), now = clock.now();
    if (this.closed) return;

    const heard = Object.fromEntries(Object.entries(answers).filter(([name]) => on.some((source) => source.name === name))), over = {};
    for (const [key, { keep, what, at, gone }] of maybeOver(heard, this.#state(), now)) {
      const source = on.find(({ name }) => name === key.split(':')[0]);
      over[key] = source.over && keep !== undefined ? await source.over(keep, { at, gone }).catch(() => null) : `${what ?? key} is fine again.`;
    }
    if (this.closed) return;
    // From here to the message nothing waits, so nothing can come in between.
    const state = this.#state(), names = new Set(on.map(({ name }) => name));
    for (const key of Object.keys(state.seen)) if (!names.has(key.split(':')[0])) delete state.seen[key];
    const result = look(heard, state, { now, quiet: schedule.isQuiet(), wake: this.options().wake, muted: (key) => this.#muted(key), cared: (key) => cared.get(key), over }), past = result.hold ? [] : result.state.past;
    const told = result.tell.map(({ key, item, how }) => ({ key, what: item.what, outside: item.outside, text: `${{ new: '', still: 'Still: ', again: 'Again: ' }[how]}${line(item.text, 300)}${careOf(result.state.seen[key])}` }));
    const rows = [...told, ...result.over], speaks = rows.length > 0 || past.length > 0;
    keep(this.parts, 'rounds', { ...result.state, ...(told.length > 0 && { sent: [...result.state.sent, now] }), ...(speaks && { past: result.hold ? result.state.past : [] }) }); // First, so that a crash cannot say it twice.
    this.#collect(heard, now);
    if (!speaks) return;
    const seen = [...rows.map((row) => ({ ...row, from: row.key.split(':')[0] })), ...past].filter((one) => one.outside !== false).map((one) => ({ name: seenIn(one), text: one.text }));
    const texts = [...told.map(({ text }) => text), ...(past.length ? ['While I was quiet:', ...past.map(({ text }) => text)] : []), ...result.over.map(({ text }) => text)];
    this.#say(told.length ? 'alarm' : 'news', {
      text: [...texts.slice(0, 2 * RULES.lines), ...(texts.length > 2 * RULES.lines ? [`And ${texts.length - 2 * RULES.lines} more. Ask me what is wrong.`] : [])].join('\n\n'), // For the AI, the voice and an older app. Each stands alone, or four of them read like one.
      ...listOf(told, past, result.over),
      why: told.length ? 'I look around every 5 minutes, and this could not wait.' : result.over.length ? 'I told you about this before, and now it is over.' : 'I look around every 5 minutes, and kept this for you while I was quiet.',
      ...(rows.length && { mute: this.#offer(rows) }), ...(told.length && isReady(this.parts.store.model()) && { problem: true }), ...(seen.length && { outside: true, seen }),
    });
  }
  #say(kind, message) {
    const said = speak(this.parts, { ...message, from: { job: 'rounds', name: 'Look around' } });
    if (kind !== 'news' || !this.options().quietNews) this.parts.ring?.tell?.(kind, said.id, { text: said.text });
  }

  // ---- The question to the AI ----

  /** Keeps what only the AI can judge until the next question. */
  #collect(answers, now) {
    const state = this.#asked(), fresh = [];
    for (const [source, items] of Object.entries(answers)) {
      for (const item of items) {
        const key = `${source}:${item.id}`, thing = `${source}:${item.about ?? item.id}`;
        if (item.level !== 'ask' || Object.hasOwn(state.known, key)) continue;
        state.known[key] = now;
        if (!this.#muted(thing)) fresh.push(queued(source, item, now));
      }
    }
    if (!fresh.length) return;
    const known = Object.entries(state.known).filter(([, at]) => now - at < RULES.keep).sort((a, b) => b[1] - a[1]).slice(0, RULES.known);
    keep(this.parts, 'rounds:ask', { ...state, known: Object.fromEntries(known), queue: [...state.queue, ...fresh].slice(-RULES.queue) });
  }
  /** What the AI may hear of now: the source is on, and what it came from is still connected. @template {Queued} T @param {T[]} all @returns {T[]} */
  #allowed(all) {
    const now = this.parts.clock.now(), { off } = this.options(), names = new Set(this.#all().filter(({ name }) => this.#isOn(name, off)).map(({ name }) => name));
    return all.filter(({ at, thing, source, connection }) => now - at < DAY && names.has(source) && !this.#muted(thing) && (!connection || Boolean(this.parts.connections?.one(connection))));
  }
  /** Whether the person is talking with the agent. Nothing comes in between then. */
  #isTalking(now) {
    const { log, runs } = this.parts, last = log.chat({ limit: 10 }).messages.findLast(({ role }) => role === 'user');
    return runs.view().busy || (last !== undefined && now - last.at < RULES.talking);
  }
  #mayAsk(now) { return !this.closed && !this.parts.schedule.isQuiet() && !this.#isTalking(now); }

  /** Asks the AI about these. ms: how long somebody waits for it. @param {Queued[]} items @returns {Promise<{ item: Queued, why: string, words: string }[]|null>} null when no answer came, so nobody has judged them */
  async #judge(items, { ms = 0, brief = false } = {}) {
    const { clock, store, schedule } = this.parts, now = clock.now(), { zone } = store.options(), end = now + DAY, stop = new AbortController(), timer = ms ? clock.later(() => stop.abort(), ms) : null;
    const { system, user } = question(items, { now: stamp(now, zone).slice(1, -1), wishes: wishesOf(store.text('about-you.md') ?? ''), plans: schedule.upcoming().filter(({ at }) => at < end).map(({ at, text }) => `${stamp(at, zone).slice(1, -1)} ${text}`), fence, brief });
    this.#open = { stop, items };
    const reply = await askModel(this.parts, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], thinking: false, maxTokens: RULES.tokens, signal: stop.signal }).catch((error) => {
      if (this.closed || stop.signal.aborted) return;
      console.error('Could not ask about the news:', error.message); // They stay in the queue, and the next question holds them again.
      keep(this.parts, 'rounds:trouble', { of: this.#model(), text: error.setting ? error.message : 'The AI service did not answer the last time. It is asked again later.' });
    }).finally(() => { this.#open = null; clock.cancel(timer); });
    if (this.closed || !reply?.text.trim()) return null;
    if (kept(this.parts, 'rounds:trouble')) keep(this.parts, 'rounds:trouble', null);
    const after = clock.now(), next = this.#asked(), still = new Set(this.#allowed(items).map(({ key }) => key)); // Something may have been disconnected in the meantime.
    keep(this.parts, 'rounds:ask', { ...next, spent: [...next.spent.filter(([at]) => after - at < 7 * DAY), [after, reply.usage.input + reply.usage.output]] });
    return readAnswer(reply.text, items, brief ? 6 : 3).filter(({ item }) => still.has(item.key)).map(({ words, ...one }) => ({ ...one, words: signed(words, one.item) }));
  }
  /** They were judged. They are not asked about again, and the sentences are kept for the brief. @param {Queued[]} items @param {{ item: Queued, words: string }[]} tells */
  #judged(items, tells, more) {
    const state = this.#asked(), keys = new Set(items.map(({ key }) => key)), said = Object.entries({ ...state.said, ...Object.fromEntries(tells.map(({ item, words }) => [item.key, words])) });
    keep(this.parts, 'rounds:ask', { ...state, queue: state.queue.filter(({ key }) => !keys.has(key)), said: Object.fromEntries(said.slice(-RULES.offers)), ...more });
  }

  /** Asks the AI whether something is worth a message. At most once in the hours that the person chose, and not at all when nothing is new. */
  async #question() {
    const { clock, store, brief } = this.parts, now = clock.now(), { every } = this.options(), state = this.#asked();
    const told = state.told.filter((at) => now - at < DAY), queue = this.#allowed(state.queue);
    if (this.#asking || !every || !queue.length || !passed(now, state.asked, every * HOUR) || !isReady(store.model()) || !this.#mayAsk(now)) return;
    if (told.length >= RULES.most || (told.length && now - Math.max(...told) < RULES.apart)) return;
    if ((brief.next() ?? Infinity) - now < Math.min(every * HOUR, RULES.soon)) return; // It stands there in a moment, and nobody wants to read it twice.
    this.#asking = true;
    try {
      const items = queue.slice(-RULES.items);
      keep(this.parts, 'rounds:ask', { ...state, queue, told, asked: now });
      const tells = await this.#judge(items), after = clock.now();
      if (!tells || (tells.length && !this.#mayAsk(after))) return; // They began to talk in the meantime. It is asked once more later.
      this.#judged(items, tells, tells.length ? { told: [...told, after] } : {});
      if (!tells.length) return;
      const whys = [...new Set(tells.map(({ why }) => REASONS[why]))], opens = tells.flatMap(({ item: { open, who } }) => (open ? [{ ...open, ...(who && { who: line(who, 60) }) }] : []));
      this.#say('news', {
        text: tells.map(({ words }) => words).join('\n\n'), outside: true, seen: tells.map(({ item, words }) => ({ name: seenIn({ ...item, from: item.source }), text: words })), why: `I look around every ${every === 1 ? 'hour' : `${every} hours`}, and it seems that ${listed(whys, 3)}.`,
        mute: this.#offer(tells.map(({ item }) => ({ key: item.thing, what: item.what }))), ...(opens.length && { opens }),
      });
    } finally { this.#asking = false; }
  }

  // ---- For the brief ----

  /** What came in since the last question, and what waits for an answer: one sentence each, by the AI. What it wrote no sentence about is counted, so the brief never says that nothing is there while nobody has looked.
   *  @param {Record<string, Queued[]>} waits by source @param {Source[]} sources */
  async #night(waits, sources) {
    const { store } = this.parts, state = this.#asked(), { every } = this.options(), waiting = Object.values(waits).flat(), isWaiting = new Set(waiting.map(({ key }) => key));
    const fresh = this.#allowed(state.queue).filter(({ key }) => !isWaiting.has(key)), items = [...fresh, ...waiting.filter(({ key }) => !state.said[key])].slice(-RULES.items);
    let tells = null;
    if (items.length && every && isReady(store.model()) && !this.#asking) {
      this.#asking = true;
      try { tells = await this.#judge(items, { ms: RULES.brief, brief: true }); } finally { this.#asking = false; }
    }
    const words = { ...state.said, ...Object.fromEntries((tells ?? []).map(({ item, words: one }) => [item.key, one])) }, still = new Set(this.#allowed([...fresh, ...waiting]).map(({ key }) => key));
    const lines = [...fresh, ...waiting].filter(({ key }) => still.has(key) && words[key]).map(({ key, source, open, seen }) => ({ from: source, needs: true, text: words[key], ...(open && { open }), ...(seen && { seen }) }));
    for (const { name, sum } of sources) for (const [rest, wait] of [[waiting, true], [tells ? [] : fresh, false]]) {
      const some = rest.filter(({ key, source }) => source === name && still.has(key) && !words[key]);
      if (some.length) lines.push(...sum ? [{ from: name, ...sum(some, wait), ...(some.length === 1 && some[0].open && { open: some[0].open }) }] : some.map(({ text, open, seen }) => ({ from: name, needs: true, text, ...(open && { open }), ...(seen && { seen }) })));
    }
    return {
      lines, seen: () => {
        const at = this.parts.clock.now();
        if (tells || !every) return this.#judged([...items, ...every ? [] : fresh], tells ?? [], tells ? { asked: at } : {});
        if (items.length) keep(this.parts, 'rounds:ask', { ...this.#asked(), asked: at - (every - 1) * HOUR }); // The AI did not answer. It is asked once more in an hour, not right behind the brief.
      },
    };
  }

  /** Everything that stands in the brief. seen: call it when it was shown, so that nothing in it comes once more as an alarm.
   *  @returns {Promise<{ lines: (Line & { from: string })[], missing: string[], seen: () => void }>} */
  async collect() {
    const { off } = this.options(), all = this.#all().filter(({ name }) => this.#isOn(name, off)), on = all.filter(({ brief }) => brief), now = this.parts.clock.now();
    const [news, answers] = await Promise.all([this.#ask('news', all.filter(({ asks }) => asks)), this.#ask('brief', on)]);
    this.#collect(news, now); // What came in the last minutes too. The next look gets it once more, for the standing orders.
    const { seen } = this.#state(), care = (from, { id, warn }) => (warn && id ? careOf(seen[`${from}:${id}`]) : ''), waits = {};
    const lines = Object.entries(answers).flatMap(([from, some]) => some.filter(({ id, about }) => !id || !(this.#muted(`${from}:${id}`) || (about && this.#muted(`${from}:${about}`)))).flatMap((one) => {
      if (one.waits) { (waits[from] ??= []).push(queued(from, one, now)); return []; }
      return [{ ...one, from, text: `${line(one.text, 200)}${care(from, one)}` }];
    }));
    const night = await this.#night(waits, on);
    return {
      lines: [...lines, ...night.lines, ...this.#state().past], missing: on.map(({ name }) => name).filter((name) => !Object.hasOwn(answers, name)),
      seen: () => {
        const state = this.#state();
        for (const one of lines) if (one.warn && one.id) this.#know(state, `${one.from}:${one.id}`, one);
        keep(this.parts, 'rounds', { ...state, past: [] });
        night.seen();
      },
    };
  }
}
