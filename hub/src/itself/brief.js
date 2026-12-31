// The morning brief: one card with the day, at the hour the person chose. Code writes every line of it, so it costs nothing and comes when the AI service is down too.
import { dateWords } from '../../../shared/dates.js';
import { listed } from '../checks.js';
import { called } from '../name.js';
import { localToMoment, nextLocal, zoneOffset } from '../schedule.js';
import { keep, kept, speak } from './kept.js';

/** @typedef {import('./sources.js').Line} Line */
const MOST = 8, MOST_REST = 100; // Lines on the card, the last one included. The rest is behind "2 more".
const HOUR = 3_600_000, DAY = 24 * HOUR;
/** A brief that is late is still worth something until this hour. After it, the day has begun without it. */
const UNTIL = 11;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ORDER = ['server', 'internet', 'home', 'weather', 'calendar', 'mail', 'texts', 'page'];
/** What a card waits for, for "Waiting for your yes: 2 mails and 1 command." */
const WAITS = { mail: 'mail', message: 'text', call: 'call', command: 'command', file: 'file', calendar: 'appointment', contacts: 'contact', order: 'standing order', web: 'page', browser: 'page', skill: 'skill', home: 'device', connection: 'service request', screen: 'step on the screen', memory: 'note', schedule: 'setting' };

const plural = (number, word) => `${number} ${number === 1 ? word : word.replace(/^\w+(?= on )|$/, '$&s')}`;
/** The same words inside a sentence. */
export const small = (text) => text.replace(/^(The|A|Your)(?= )/, (word) => word.toLowerCase());
const sentence = (text) => text.split(/(?<=[.!?])\s/)[0].replace(/[.!?]+$/, '');
/** What stands in a line that came from outside, for the cards that come later. */
export const seenIn = ({ seen, from }) => seen ?? { mail: 'the list of your mail', calendar: 'your calendar', server: 'the state of your server', home: 'the state of your devices', reminders: 'your reminders' }[from] ?? 'other things';
/** The names of the sources as the app writes them. */
const many = (name) => (name === 'page' ? 'pages' : name), titled = (name) => `${name[0].toUpperCase()}${many(name).slice(1)}`;

// ---- The hour ----

const dayOf = (zone, at) => new Date(at + zoneOffset(zone, at) * 60_000).toISOString().slice(0, 10);
const today = (zone, now, time) => localToMoment(zone, ...dayOf(zone, now).split('-').map(Number), ...time.split(':').map(Number));

/** Whether the brief of today has to be shown now. since: when the person turned it on or moved it. shown: the day of the last one, such as "2026-12-24".
 *  @param {{ time: string|null, since?: number, shown?: string, zone: string }} set @param {number} now */
export function isDue({ time, since = 0, shown = '', zone }, now) {
  if (!time) return false;
  const at = today(zone, now, time);
  return now >= at && at > since && dayOf(zone, now) > shown && now < Math.max(today(zone, now, `${UNTIL}:00`), at + HOUR);
}

// ---- The words ----

/** Puts the lines in order: what is wrong, what somebody has to do, the day, then the rest. @param {(Line & { from?: string })[]} lines */
export function arrange(lines) {
  const rank = ({ warn, needs, from }) => (warn ? 0 : needs ? 1 : 2 + (ORDER.indexOf(from === 'reminders' ? 'calendar' : from) + 1 || ORDER.length + 1)); // One day, whoever keeps it.
  return lines.map((one, index) => ({ one, index })).sort((a, b) => rank(a.one) - rank(b.one) || (a.one.at ?? 0) - (b.one.at ?? 0) || a.index - b.index).map(({ one }) => one);
}

/** What stands at the end. What could not be looked at is always said: silence would look like "all is well".
 *  @param {{ lines: Line[], missing: string[], cards: any[], name: string }} found @returns {(Line & { from: string })[]} */
export function closing({ lines, missing, cards, name }) {
  const last = [];
  if (cards.length) {
    const counts = new Map();
    for (const { kind, about } of cards) { const word = kind === 'question' ? 'question' : WAITS[about] ?? 'thing'; counts.set(word, (counts.get(word) ?? 0) + 1); }
    const what = listed([...counts].map(([word, number]) => plural(number, word)), 9);
    // One card says what it is. Its title can hold words from outside, so the AI only gets the number.
    const [{ kind, title }] = cards, short = title?.replace(/\s+/g, ' ').trim(), one = cards.length === 1 && short && `Waiting for your ${kind === 'question' ? 'answer' : 'yes'}: ${short.length > 120 ? `${short.slice(0, 117)}...` : short}`;
    last.push({ from: 'wait', text: `Waiting for your yes: ${what}.`, ...(one && { shown: one }), spoken: `${what} ${cards.length === 1 ? 'waits' : 'wait'} for your yes`, ...(cards.length === 1 && { open: { card: cards[0].id } }) });
  }
  if (missing.length) last.push({ from: 'done', warn: true, text: `Could not look at: ${missing.map(titled).join(', ')}.`, spoken: `I could not look at ${listed(missing.map((one) => `the ${many(one)}`), 9)}` });
  if (!last.length && !lines.some(({ warn, needs }) => warn || needs)) last.push({ from: 'done', text: `Nothing needs you. ${called(name, true)} is running.`, spoken: `nothing needs you, and ${called(name)} is running` });
  return last;
}

/** One sentence for the voice, with the first things and how many more there are. hour: on the clock of the person, because "Preview" may come at any time. */
export function spokenOf(lines, person, hour) {
  const said = lines.slice(0, 3).map(({ spoken, text }) => small(sentence(spoken ?? text))), more = lines.length - said.length;
  return `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${person ? `, ${person}` : ''}: ${listed([...said, ...(more ? [`${plural(more, 'more thing')} in the app`] : [])], 9)}.`;
}

/** The whole card, and the text for the chat. The text holds every line, also those that are behind "2 more", so that the AI knows them when the person asks.
 *  @param {{ lines: any[], missing: string[], cards: any[], name: string, person: string, zone: string, now: number }} found */
export function compose({ lines: found, missing, cards, name, person, zone, now }) {
  const lines = arrange(found), last = closing({ lines, missing, cards, name }), shown = lines.slice(0, MOST - last.length), rest = lines.slice(shown.length, shown.length + MOST_REST);
  const day = dateWords(now, { zone });
  const show = ({ text, shown: words = text, from, warn, open }) => ({ text: words, ...(from && { from }), ...(warn && { warn }), ...(open && { open }) });
  return {
    text: [`Morning brief for ${day}`, ...lines, ...last].map((one) => one.text ?? one).join('\n'),
    brief: { day, lines: [...shown, ...last].map(show), ...(rest.length && { rest: rest.map(show) }), spoken: spokenOf([...lines, ...last], person, new Date(now + zoneOffset(zone, now) * 60_000).getUTCHours()) },
    seen: lines.filter((one) => one.outside !== false).map((one) => ({ name: seenIn(one), text: one.text })),
  };
}

/** In how many days a disk is full, from one number a day, or null when that cannot be said. @param {{ at: number, free: number }[]} days the last two weeks */
export function daysLeft(days) {
  if (days.length < 4) return null;
  const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const x = days.map(({ at }) => at / DAY), y = days.map(({ free }) => free), [mx, my] = [mean(x), mean(y)];
  const falls = -x.reduce((sum, value, i) => sum + (value - mx) * (y[i] - my), 0) / x.reduce((sum, value) => sum + (value - mx) ** 2, 0);
  const steady = y.filter((value, i) => i && value < y[i - 1]).length >= (y.length - 1) * 0.6; // Not one single big file.
  return falls > 0 && steady ? Math.floor(days.at(-1).free / falls) : null;
}

// ---- The part that runs in the hub ----

export class Brief {
  /** Only one at a time: "Preview" may come while the one of the morning is on its way. @type {Promise<any>|null} */
  #open = null;
  /** When the last one of a morning came. */
  #at = -Infinity;
  /** @param {import('../server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }

  #set() {
    const { brief: time, since } = this.parts.rounds.options();
    return { time, since, zone: this.parts.store.options().zone, shown: kept(this.parts, 'itself:brief') ?? '' };
  }
  isDue() { return isDue(this.#set(), this.parts.clock.now()); }
  /** When the next one comes, or null when it is off. */
  next() { const { time, zone } = this.#set(); return time && nextLocal(zone, time, EVERY_DAY, this.parts.clock.now()); }

  /** Whether it has just come, or comes in a moment. What waited for the end of the quiet hours needs no ringing of its own then. */
  isNear() {
    const now = this.parts.clock.now(), near = 10 * 60_000;
    return this.isDue() || (this.next() ?? Infinity) - now <= near || now - this.#at <= near;
  }
  /** Shows it in the chat. asked: the person tapped "Preview", so the one of the morning still comes. */
  show({ asked = false } = {}) { return this.#open ??= this.#show(asked).finally(() => { this.#open = null; }); }
  async #show(asked) {
    const { rounds, store, clock, allow, schedule } = this.parts, { lines, missing, seen } = await rounds.collect();
    if (rounds.closed) return;
    const now = clock.now(), { zone, names } = store.options(), day = dayOf(zone, now), { time } = this.#set();
    const mine = new Map(store.schedules().map((job) => [job.id, job]));
    const reminders = schedule.upcoming().filter(({ at }) => dayOf(zone, at) === day).map(({ at, text, id }) => ({ from: 'reminders', at, open: { job: id }, text: `${new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)} ${text}`, ...(!mine.get(id)?.outside && { outside: false }) }));
    const whole = compose({ lines: [...lines, ...reminders], missing, cards: allow.cards(), name: this.parts.name, person: names.person, zone, now });
    if (!asked) { keep(this.parts, 'itself:brief', day); this.#at = now; } // First, so that a crash cannot show it twice.
    seen(); // What stands in it needs no alarm of its own any more.
    const message = speak(this.parts, { ...whole, from: { job: 'brief', name: 'Morning brief' }, why: asked ? 'You asked me to show it.' : `The morning brief is on for ${time}.`, ...(whole.seen.length && { outside: true }) });
    if (!asked) this.parts.ring?.tell?.('brief', message.id, { text: message.brief.spoken });
  }
}
