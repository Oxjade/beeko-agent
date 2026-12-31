// Reminders, tasks and watches: when they run, what they send, and quiet hours.
import { createHash, randomInt } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { randomId } from '../../shared/protocol.js';
import { closedPlace, realPath } from './allow.js';
import { outside as fence, PlainError, quoted } from './checks.js';
import { within } from './commands.js';
import { stamp } from './context.js';
import { problemsOf, shortText } from './health.js';
import { called } from './name.js';
import { fileText } from './tools/files.js';
import { plainAddress } from './web.js';

/** @typedef {import('../../shared/protocol.js').Job} Job */
/** @typedef {import('../../shared/protocol.js').Upcoming} Upcoming */
/** @typedef {{ kind: 'reminder'|'task'|'watch', name?: string, what?: string, at?: string, days?: string[], every_minutes?: number, target?: string, outside?: boolean }} NewJob
 *  As the schedule tool sends it. what may be missing when target is server. outside: the run that adds it, or its room, holds outside text. */

/** An entry of schedules.json, apart from the fields in section 8.1. A job without time and every runs once.
 *  @typedef {{ due?: number, from?: number,   // its turn has come: the planned moment, and the earliest start
 *   started?: boolean, tries?: number,
 *   asked?: 'trial'|'now',                    // the person waits for the result, so quiet hours do not count
 *   failedOn?: string, misses?: number, path?: string, outside?: boolean, checkIn?: boolean,
 *   order?: import('./itself/orders.js').Order }} Work   order: a standing order. What starts it and what it may do stands in there, and only orders.js reads it */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const LATE_MS = 2 * MINUTE_MS;
const RETRY_MS = [1, 5, 15].map((minutes) => minutes * MINUTE_MS);
const MOST_JOBS = 50;
const PAGE_MINUTES = 60; // So often the page of a standing order is looked at.
const KEPT = 20_000; // Characters of a watched page or file that are kept to show what changed.
const SERVER = 'server'; // The target of a watch that looks at this server itself.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const ALL = [0, 1, 2, 3, 4, 5, 6];
const CHECK_IN = 'Look at the open requests in your notes from the last 3 days, and at today\'s and tomorrow\'s reminders. If there is one thing the person would thank you for mentioning now, say it in one or two sentences. Otherwise call report with outcome nothing_new. Never mention the same thing twice.';

const CHECK_IN_WORDS = 'Tells you if something needs your attention.';
const SERVER_WORDS = 'Tells you when something is wrong.';

const clocks = new Map(); // Making one is slow, and the coming week of many jobs needs hundreds of looks.
/** Minutes that a zone is ahead of UTC at a given moment. */
export function zoneOffset(zone, at) {
  if (!clocks.has(zone)) clocks.set(zone, new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }));
  const parts = Object.fromEntries(clocks.get(zone).formatToParts(at).map((part) => [part.type, Number(part.value)]));
  return Math.round((Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(at / 1000) * 1000) / 60_000);
}
/** The moment a wall clock in that zone shows this time. A time skipped by a clock change moves forward by the gap. */
export function localToMoment(zone, year, month, day, hour, minute) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const before = zoneOffset(zone, wall - 86_400_000);
  const after = zoneOffset(zone, wall + 86_400_000);
  for (const offset of [before, after]) {
    const at = wall - offset * 60_000;
    if (zoneOffset(zone, at) === offset) return at;
  }
  return wall - before * 60_000;
}
/** The next time after `from` that the clock shows hh:mm on one of these weekdays (0 is Sunday). */
export function nextLocal(zone, time, days, from) {
  const [hour, minute] = time.split(':').map(Number);
  const local = new Date(from + zoneOffset(zone, from) * 60_000);
  for (let add = 0; add < 9; add++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + add));
    if (!days.includes(day.getUTCDay())) continue;
    const at = localToMoment(zone, day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, minute);
    if (at > from) return at;
  }
  return null;
}

const isoDay = (zone, at) => new Date(at + zoneOffset(zone, at) * MINUTE_MS).toISOString().slice(0, 10);
const format = (zone, at, options) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', ...options }).format(at).replace(',', '');
const clockTime = (zone, at) => format(zone, at, { hour: '2-digit', minute: '2-digit' });
const shortDay = (zone, at) => format(zone, at, { weekday: 'short', day: 'numeric', month: 'short' });
/** "Friday 25 December, 09:00 (tomorrow)" */
function inWords(zone, at, now) {
  const near = { [isoDay(zone, now)]: ' (today)', [isoDay(zone, now + 24 * HOUR_MS)]: ' (tomorrow)' }[isoDay(zone, at)] ?? '';
  const year = isoDay(zone, at).slice(0, 4) === isoDay(zone, now).slice(0, 4) ? {} : { year: 'numeric' };
  return `${format(zone, at, { weekday: 'long', day: 'numeric', month: 'long', ...year })}, ${clockTime(zone, at)}${near}`;
}
/** When a job runs, such as "Weekdays at 07:30". */
function timeWords({ every, time, days, at, zone }) {
  if (every) return every % 60 ? `Every ${every} minutes` : every === 60 ? 'Every hour' : `Every ${every / 60} hours`;
  if (!time) return `Once, ${shortDay(zone, at)} at ${clockTime(zone, at)}`;
  const names = { '0,1,2,3,4,5,6': 'Every day', '1,2,3,4,5': 'Weekdays', '0,6': 'Weekends' };
  return `${names[days] ?? [...days].sort((a, b) => (a || 7) - (b || 7)).map((day) => DAYS[day][0].toUpperCase() + DAYS[day].slice(1)).join(', ')} at ${time}`;
}
/** Whether quiet hours, such as 22:00 to 08:00, cover this moment. */
function quietAt({ quiet, zone }, at) {
  if (!quiet) return false;
  const [{ from, to }, now] = [quiet, clockTime(zone, at)];
  return from <= to ? now >= from && now < to : now >= from || now < to;
}
/** Weekday numbers, or null when a word is not a day. */
function dayNumbers(words) {
  const numbers = words.flatMap((word) => {
    const day = word.trim().toLowerCase();
    if (/^(every ?day|daily)$/.test(day)) return ALL;
    if (/^weekdays?$/.test(day)) return [1, 2, 3, 4, 5];
    if (/^weekends?$/.test(day)) return [0, 6];
    return [/^(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/.test(day) ? DAYS.indexOf(day.slice(0, 3)) : null];
  });
  return numbers.includes(null) ? null : [...new Set(numbers)].sort();
}
/** Reads the clock time the model gave. @returns {{ at: number, next: number } | { time: string, days: number[], next: number } | string} a string says what is wrong */
function readTime(text, words, zone, now) {
  const [, year, month, day, hour, minute] = /^(?:(\d{4})-(\d\d)-(\d\d)[ T]+)?(\d{1,2}):(\d\d)(?::00)?$/.exec(text?.trim() ?? '')?.map((part, index) => (index && part ? Number(part) : undefined)) ?? [];
  if (hour === undefined || hour > 23 || minute > 59) return 'at: must be the local time, such as 2026-12-25 09:00, or 09:00 together with days.';
  if (year) {
    if (words?.length) return 'Give either a date or days, not both.';
    if (!new Date(Date.UTC(year, month - 1, day)).toISOString().startsWith(text.trim().slice(0, 10))) return 'at: that date does not exist.';
    const at = localToMoment(zone, year, month, day, hour, minute);
    return at > now ? { at, next: at } : `That time has passed. It is now ${stamp(now, zone).slice(1, -1)}.`;
  }
  if (!words?.length) return 'days: missing. Say on which days, or put the date in at, such as 2026-12-25 09:00.';
  const days = dayNumbers(words);
  if (!days) return 'days: use mon, tue, wed, thu, fri, sat, sun, or every day.';
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { time, days, next: nextLocal(zone, time, days, now) };
}

const report = (error) => console.error('A schedule could not run:', error);
const line = (text, max) => text.replace(/[\s\p{C}"]+/gu, ' ').trim().slice(0, max);
const repeats = (job) => Boolean(job.time || job.every || job.order);
const following = (job, from) => (job.every ? from + job.every * MINUTE_MS : job.time ? nextLocal(job.zone, job.time, job.days, from) : null);
/** Looks at a page or a file again and again. */
/** The page or file of a watch, as a card names it. */
const targetOf = ({ path, target }) => (path ? quoted(basename(path)) : plainAddress(target)?.hostname ?? target);
const looks = ({ kind, order }) => kind === 'watch' || order?.on === 'page';
/** What makes two jobs the same. */
const core = ({ kind, what, at, time, days, every, target }) => JSON.stringify([kind, what, at, time, days, every, target]);
/** The lines that are only in the old text, and those only in the new one. */
function changed(before, after) {
  const only = (text, other) => { const known = new Set(other.split('\n')); return text.split('\n').filter((item) => !known.has(item)).join('\n').slice(0, 2000); };
  return `Before:\n${only(before, after) || '(nothing that is gone now)'}\n\nNow:\n${only(after.slice(0, KEPT), before) || '(nothing new in the part that is kept; read it again to see more)'}`;
}

const MOST_LINES = 10; // Of what is wrong on this server. The rest is counted.
/** Whether a watch is about this server itself. A file of that name needs its path, such as ~/server. */
export const isServer = (target) => target?.trim().toLowerCase() === SERVER;

export class Schedule {
  #jobs;
  #timer;
  #closed = false;
  /** Ids of scheduled runs that work, without those that wait at a card. */
  #working = new Set();
  #looking = new Set();
  /** What a watch found, until a run has dealt with it. */
  #changes = new Map();
  #undos = new Map();
  #stop = new AbortController();

  /** @param {import('./server.js').Parts} parts */
  constructor(parts) {
    this.parts = parts;
    this.#jobs = parts.store.schedules();
  }

  /** Aborted when the hub stops. */
  get ending() { return this.#stop.signal; }
  #server(start) { return called(this.parts.name, start); }

  /** Looks for jobs missed while the hub was off, and sets the timer. Called once by the hub, after runs.start(). */
  start() {
    const now = this.parts.clock.now();
    for (const job of this.#jobs) {
      const cutOff = job.started;
      delete job.started;
      if (job.due === undefined) continue;
      if (job.kind === 'watch') this.#clean(job); // It looks again, and finds the same change.
      else if (cutOff) this.#failed(job, 'Beeko restarted while I was working on it.');
      else if (job.order?.on) job.from = now + 2 * MINUTE_MS; // What an event asked for is still to do, however late it is.
      else if (now - job.due > 6 * HOUR_MS) this.#skip(job, job.due);
    }
    this.#checkIns();
    this.#note();
    this.#tick();
  }
  close() {
    this.#closed = true;
    this.#stop.abort();
    this.parts.clock.cancel(this.#timer);
  }

  // ---- What the phone and the model see ----

  /** Every job for the app. @returns {Job[]} */
  list() {
    return this.#jobs.map((job) => {
      const { id, kind, name, what, on, started, next, target, last, checkIn } = job, order = this.#linesOf(job);
      return { id, kind, name, what: checkIn ? CHECK_IN_WORDS : what, words: order?.when ?? timeWords(job), on, running: Boolean(started), next: on && job.order?.on !== 'page' ? next : null, ...(target && { target }), ...(last && { last: { at: last.at, outcome: last.outcome, message: last.message } }), ...(order && { order }) };
    });
  }
  #linesOf(job) { return job.order && this.parts.orders.lines(job, job.time && timeWords(job)); }
  /** Reminders of the next 7 days, at most 40, for the phone's own notifications. @returns {Upcoming[]} */
  upcoming() {
    const end = this.parts.clock.now() + 7 * 24 * HOUR_MS;
    const found = [];
    for (const job of this.#jobs) {
      if (job.kind !== 'reminder' || !job.on) continue;
      for (let at = job.next; at !== null && at <= end; at = following(job, at)) found.push({ id: job.id, at, text: job.what });
    }
    return found.sort((a, b) => a.at - b.at).slice(0, 40);
  }
  /** For the tool: the jobs as text for the model, with ids. @returns {string} */
  describe() {
    const now = this.parts.clock.now();
    return this.#jobs.map((job) => {
      const order = this.#linesOf(job);
      return [job.id, order ? 'standing order' : job.kind, job.name, order?.when ?? timeWords(job), !job.on ? (order?.over ? 'ended' : order ? 'paused' : 'switched off') : job.next && !looks(job) && `next ${inWords(job.zone, job.next, now)}`, !order && job.target, line(job.what, 200), order?.may.length && `may do without asking: ${order.may.join(', ')}`, order && job.order.until && !order.over && order.ends].filter(Boolean).join(' | ');
    }).join('\n') || 'There are no reminders, tasks, watches or standing orders.';
  }

  // ---- Changes ----

  /** When a new job would run: { words, ... }, or { problem } when that cannot be. The card says it before the job is made. @param {Partial<NewJob>} job */
  timeOf({ kind, at, days, every_minutes: every = 60 }) {
    const now = this.parts.clock.now(), { zone } = this.parts.store.options();
    const time = kind === 'watch' && !at ? { every, next: now + every * MINUTE_MS } : readTime(at, days, zone, now);
    return typeof time === 'string' ? { problem: time } : { time, words: timeWords({ ...time, zone }) };
  }
  /** For the tool: checks, saves, sends "jobs", and says the time in words. @param {NewJob} job @returns {{ ok: boolean, text: string, undo?: string, id?: string, first?: Promise<string> }} first: what the first look at this server found */
  add({ kind, name, what = '', at, days, every_minutes: every, target, outside }) {
    const { store, clock } = this.parts;
    const [now, options] = [clock.now(), store.options()];
    const { zone } = options;
    const no = (text) => ({ ok: false, text });
    if (!['reminder', 'task', 'watch'].includes(kind)) return no('kind: must be reminder, task or watch.');
    if (kind === 'watch' && isServer(target)) [target, what] = [SERVER, what.trim() || SERVER_WORDS];
    if (!what.trim()) return no('what: missing.');
    if (what.length > 4000) return no('what: too long. Keep it under 4,000 characters.');
    if (kind === 'watch' && !target?.trim()) return no('target: missing. Give the web address, the file path, or server.');
    if (target?.length > 2000) return no('target: too long.');
    if (every !== undefined && (kind !== 'watch' || at)) return no('every_minutes: only for a watch, and not together with at.');
    if (every !== undefined && !(every >= 15 && every <= 10_080)) return no('every_minutes: must be at least 15, and at most 10080 (a week).');
    if (this.#jobs.length >= MOST_JOBS) return no(`There are already ${MOST_JOBS} schedules. Remove one first.`);
    const { time, problem } = this.timeOf({ kind, at, days, every_minutes: every });
    if (problem) return no(problem);

    let id;
    do id = randomInt(36 ** 4).toString(36).padStart(4, '0'); while (this.#find(id));
    const job = {
      id, kind, name: line(name || (target === SERVER ? 'Server check' : what), 40), what: what.trim(), ...time, zone, on: true, fails: 0,
      ...(kind === 'watch' && { target: target.trim() }), ...(outside && { outside: true }),
    };
    const twin = this.#jobs.find((other) => core(other) === core(job));
    if (twin) return no(`This is already set (${twin.id}).`);
    const trial = kind === 'task' && repeats(job);
    if (trial) Object.assign(job, { due: now, from: now, tries: 0, asked: 'trial' });
    const undo = randomId();
    this.#jobs.push(job);
    try { this.#publish({ id, undo }); } catch (error) { this.#drop(job); throw error; }
    this.#undos.set(undo, id);
    if (this.#undos.size > 20) this.#undos.delete(this.#undos.keys().next().value);
    const first = target === SERVER ? this.#lookAfter(job, 'first') : null;
    if (kind === 'watch' && !first) this.#look(job);
    this.#tick();

    const words = timeWords(job);
    return { ok: true, undo, id, ...(first && { first }), text: [
      job.at ? `Set for ${inWords(zone, job.at, now)}.` : `Set: ${words}.${job.time ? ` The first time is ${inWords(zone, job.next, now)}.` : ''}`,
      trial && 'A trial run starts now. Its result comes as a separate message.',
      kind !== 'reminder' && job.time && quietAt(options, job.next) && `That is in the quiet hours, so the result arrives when they end, at ${options.quiet.to}.`,
      `The id is ${id}.`,
    ].filter(Boolean).join(' ') };
  }

  // ---- Standing orders ----

  /** Those that are kept here, as they are saved. orders.js alone changes what stands in order. */
  orders() { return this.#jobs.filter((job) => job.order); }
  /** Saves one that the person has agreed to. old: the one it takes the place of. It gets an id of its own, so that a run of the old one has none of the new rights.
   *  @param {{ name: string, what: string, time?: string, days?: number[], order: import('./itself/orders.js').Order }} wanted @param {object} [old] @returns {{ ok: boolean, text: string, id?: string }} */
  addOrder({ name, what, time, days, order }, old) {
    const { store, clock } = this.parts, now = clock.now(), { zone } = store.options(), replaced = old && this.#find(old.id);
    if (this.#jobs.length - (replaced ? 1 : 0) >= MOST_JOBS) return { ok: false, text: `There are already ${MOST_JOBS} schedules. Remove one first.` };
    let id;
    do id = randomInt(36 ** 4).toString(36).padStart(4, '0'); while (this.#find(id));
    const job = { id, kind: 'task', name, what, ...(time && { time, days }), ...(order.on === 'page' && { target: order.target, every: PAGE_MINUTES }), zone, next: null, on: true, fails: 0, order };
    job.next = following(job, now);
    const undo = replaced ? undefined : randomId(); // Undo would not bring the old one back.
    if (replaced) this.#drop(replaced);
    this.#jobs.push(job);
    try { this.#publish(undo && { id, undo }); } catch (error) { this.#drop(job); if (replaced) this.#jobs.push(replaced); throw error; }
    if (undo) this.#undos.set(undo, id);
    if (looks(job)) this.#look(job);
    this.#tick();
    return { ok: true, text: '', id };
  }
  /** Such as "Friday 25 December, 16:00 (tomorrow)". */
  nextOf(id) { const job = this.#find(id); return inWords(job.zone, job.next, this.parts.clock.now()); }
  /** Something happened that an order waits for. */
  begin(job) {
    if (job.due !== undefined || !this.#jobs.includes(job)) return;
    const now = this.parts.clock.now();
    Object.assign(job, { due: now, from: now, tries: 0 });
    this.#note();
    this.#tick();
  }
  /** What an order has to say, now or after the quiet hours. ring and why: see #say. */
  tell(job, message, asked) { this.#tell(job, message, asked); }
  keep() { this.#note(); }

  /** For the tool. @param {string} id @returns {{ ok: boolean, text: string }} */
  remove(id) {
    const job = this.#find(id);
    if (!job) return { ok: false, text: `There is no schedule with the id ${line(String(id), 40)}. Use action list to see them.` };
    if (job.checkIn) return { ok: false, text: 'Check-ins are set in the app, under Schedules.' };
    this.#drop(job);
    this.#publish();
    return { ok: true, text: `Removed "${job.name}".` };
  }
  #find(id) { return this.#jobs.find((job) => job.id === id); }
  #drop(job) {
    this.#jobs = this.#jobs.filter((other) => other !== job);
    if (job.started) this.parts.runs.stop({ job: job.id });
  }

  /** The app switched a job on or off, removed it, or runs it now. @param {{ id: string, on?: boolean, remove?: boolean, runNow?: boolean }} change @returns {{ ok: boolean, text: string }} */
  change({ id, on, remove, runNow }) {
    const job = this.#find(id);
    if (!job) return { ok: false, text: 'That schedule is already gone.' };
    if (remove) return this.remove(id);
    const now = this.parts.clock.now();
    if (on === true && !job.on) {
      if (job.order && this.parts.orders.isOver(job.order, now)) return { ok: false, text: 'This order has ended. Say in the chat until when it should run from now on.' };
      const next = repeats(job) ? following(job, now) : job.at;
      if (next !== null && next <= now) return { ok: false, text: 'That time has passed. Ask for a new one in the chat.' };
      Object.assign(job, { on, next, fails: 0, misses: 0 });
      if (job.order) this.parts.orders.switched(job, on);
    } else if (on === false && job.order) {
      const { problem } = this.pauseOrders([id]);
      return { ok: !problem, text: problem ?? '' };
    } else if (on === false) this.#pause(job);
    if (runNow) {
      if (job.order && !job.on) return { ok: false, text: 'This order is paused. Start it again first.' };
      if (job.due !== undefined || this.#looking.has(id)) return { ok: false, text: 'It is already running, or about to.' };
      if (job.kind === 'reminder') this.#ring(job, now, now);
      else if (job.kind === 'watch') this.#look(job, 'now');
      else Object.assign(job, { due: now, from: now, tries: 0, asked: 'now' });
    }
    this.#publish();
    this.#tick();
    return { ok: true, text: '' };
  }
  #pause(job) {
    job.on = false;
    if (job.order) this.parts.orders.switched(job, false);
    if (!job.started) this.#clean(job);
    else if (job.order) this.parts.runs.stop({ job: job.id }); // Paused means that it does nothing more, also not what it has begun.
  }
  /** Every standing order at once, or those with these ids, with what they are doing. They stop first and are saved then, so a full disk stops nobody from stopping them. @returns {{ ids: string[], problem?: string }} ids: those that were on */
  pauseOrders(which) {
    const on = this.orders().filter((job) => job.on && (which?.includes(job.id) ?? true)), ids = on.map(({ id }) => id);
    for (const job of on) this.#pause(job);
    try { this.#publish(); } catch (error) {
      console.error('Could not save the schedules:', error.message);
      this.#show();
      return { ids, problem: `${!which ? 'All standing orders are' : ids.length === 1 ? 'It is' : 'They are'} paused now, but ${called(this.parts.name)} could not save that. After a restart of Beeko ${which && ids.length === 1 ? 'it' : 'they'} would be on again. Make room on its disk, and try once more.` };
    }
    this.#tick();
    return { ids };
  }
  /** After an Undo: these are on again. @param {string[]} ids @returns {string|undefined} why one of them is not */
  startOrders(ids) {
    const said = this.orders().filter((job) => ids.includes(job.id) && !job.on).map(({ id }) => this.change({ id, on: true }));
    if (!said.length) this.#show(); // Another phone was quicker. This one waits for the list all the same.
    return said.find(({ ok }) => !ok)?.text;
  }
  /** Undoes an add, one of the last 20. @param {string} id the `undo` value @returns {boolean} false when it does not know this id */
  undo(id) {
    const job = this.#undos.get(id);
    this.#undos.delete(id);
    return Boolean(job && this.remove(job).ok);
  }
  /** Reminders that already rang on a phone, so they are not sent again. @param {{ id: string, at: number }[]} jobs */
  shown(jobs) {
    const now = this.parts.clock.now();
    for (const { id, at } of [...jobs].sort((a, b) => a.at - b.at)) {
      const job = this.#find(id);
      // Only the one that comes next, and only when its time has come: a phone cannot silence later ones.
      if (job?.kind !== 'reminder' || job.next !== at || at > now + MINUTE_MS) continue;
      job.next = following(job, at);
      if (job.next === null) this.#drop(job);
      this.#publish();
    }
  }

  /** The person writes from another time zone. The new one is in store.options(). Repeating jobs move, one-time ones stay (8.2). @param {string} old */
  zoneChanged(old) {
    const [now, { zone }] = [this.parts.clock.now(), this.parts.store.options()];
    for (const job of this.#jobs) {
      job.zone = zone;
      if (job.time) job.next = nextLocal(zone, job.time, job.days, now);
    }
    this.#publish();
    this.#tick();
  }
  /** Quiet hours or check-in times changed in store.options(). */
  optionsChanged() {
    this.#checkIns();
    this.#publish();
    this.#tick();
  }
  /** Keeps one task for each check-in time (8.5). */
  #checkIns() {
    const { checkIn, zone } = this.parts.store.options();
    for (const job of this.#jobs) if (job.checkIn && !checkIn.includes(job.time)) this.#drop(job);
    for (const time of checkIn) {
      const id = `checkin-${time.replace(':', '')}`;
      if (!this.#find(id)) this.#jobs.push({ id, kind: 'task', name: 'Check-in', what: CHECK_IN, time, days: ALL, zone, next: nextLocal(zone, time, ALL, this.parts.clock.now()), on: true, fails: 0, checkIn: true });
    }
  }
  /** Whether it is quiet now, for the daily tidy-up. @returns {boolean} */
  isQuiet() { return quietAt(this.parts.store.options(), this.parts.clock.now()); }

  /** Saves the jobs and shows them on the phones. */
  #publish(change) {
    this.parts.store.setSchedules(this.#jobs);
    this.#show(change);
  }
  #show(change) {
    this.parts.sendAll({ type: 'jobs', jobs: this.list(), upcoming: this.upcoming(), ...(change && { changed: change }) });
  }

  /** The same, for work in the background: a full disk must not stop a reminder. */
  #note() {
    try { this.#publish(); } catch (error) { console.error('Could not save the schedules:', error.message); }
  }

  // ---- Running ----

  /** Starts everything whose time has come. The only place that sets the timer. */
  #tick() {
    const { clock } = this.parts;
    if (this.#closed) return;
    clock.cancel(this.#timer);
    const now = clock.now();
    try {
      const over = this.orders().filter(({ on, order }) => on && this.parts.orders.isOver(order, now));
      for (const job of over) { job.on = false; if (!job.started) this.#clean(job); this.parts.orders.over(job); }
      if (over.length) this.#note();
      const ready = this.#jobs.filter((job) => job.on && job.next !== null && job.next <= now).map((job) => ({ job, planned: job.next }));
      for (const { job, planned } of ready) {
        job.next = following(job, now);
        if (job.kind !== 'task' || job.due !== undefined || looks(job)) continue;
        if (now - planned > 6 * HOUR_MS) this.#skip(job, planned);
        else Object.assign(job, { due: planned, from: now - planned > LATE_MS ? now + 2 * MINUTE_MS : now, tries: 0 });
      }
      // One-time reminders end here. All of this is saved first, so a crash cannot repeat anything.
      this.#jobs = this.#jobs.filter((job) => job.kind !== 'reminder' || job.next !== null || !job.on);
      if (ready.length) this.#note();
      for (const { job, planned } of ready) {
        if (job.kind === 'reminder') this.#ring(job, planned, now);
        else if (looks(job)) this.#look(job);
      }
      this.#sendHeld();
      this.#next(now);
    } catch (error) {
      report(error);
    }
    const times = this.#jobs.flatMap((job) => [job.on ? job.next : null, job.started ? null : job.from ?? null]).filter((at) => at > now);
    this.#timer = clock.later(() => this.#tick(), Math.min(MINUTE_MS, ...times.map((at) => at - now)));
  }

  #ring(job, planned, now) {
    const { zone } = this.parts.store.options();
    const from = `${isoDay(zone, planned) === isoDay(zone, now) ? '' : `${shortDay(zone, planned)}, `}${clockTime(zone, planned)}`;
    this.#say(job, { text: now - planned > LATE_MS ? `Reminder from ${from}, late because Beeko was not running: ${job.what}` : job.what, outside: job.outside, seen: ['a reminder'] });
  }

  /** Starts the scheduled run whose turn it is. One works at a time. */
  #next(now) {
    if (this.#working.size) return;
    const [job] = this.#jobs.filter((item) => item.due !== undefined && !item.started && item.from <= now).sort((a, b) => a.due - b.due);
    if (job) this.#work(job, now).catch(report);
  }
  async #work(job, now) {
    const { runs, clock } = this.parts;
    job.started = true;
    this.#working.add(job.id);
    const first = this.#firstMessage(job, now);
    this.#note(); // With what an order starts for, so that a crash cannot make it start for that again.
    const task = {
      job: { id: job.id, name: job.name }, ...first,
      onWaiting: (open) => {
        if (open) this.#working.delete(job.id); else this.#working.add(job.id);
        if (open) this.#next(clock.now());
      },
    };
    const result = await runs.runJob(task).catch((error) => {
      console.error(`"${job.name}" failed:`, error);
      return { outcome: 'failed', message: `Something went wrong on ${this.#server()}.`, outside: false };
    });
    if (job.order && !this.#closed) result.after = await this.parts.orders.after(job, result).catch(report);
    if (this.#closed) return; // Left as started, so the next start knows that it was cut off.
    this.#working.delete(job.id);
    delete job.started;
    if (this.#jobs.includes(job)) this.#ended(job, result);
    this.#note();
    this.#tick();
  }

  /** What a run starts with (8.3, 8.4). @returns {{ text: string, outside: boolean, seen: string[] }} */
  #firstMessage(job, now) {
    if (job.order) return this.parts.orders.message(job, now);
    const { name, what, zone, last, kind } = job;
    if (kind === 'watch') {
      const task = `The person asked to be told about: ${what}. Something changed. If the change matters for that, tell them in one or two sentences. If not, call report with outcome nothing_new.`;
      return { outside: true, seen: [targetOf(job)], text: `${stamp(now, zone)} Watch "${name}":\n${task}\n\n${fence(job.target, this.#changes.get(job.id).parts)}` };
    }
    const before = last?.message && `Last time, ${shortDay(zone, last.at)} ${clockTime(zone, last.at)}, outcome ${last.outcome}:`;
    return {
      outside: Boolean(job.outside || (before && last.outside)), seen: before && last.outside ? ['its last result'] : [],
      text: `${stamp(now, zone)} Scheduled task "${name}":\n${what}${!before ? '' : last.outside ? `\n\n${before}\n${fence('the last result of this task', last.message)}` : `\n\n(${before} "${last.message}")`}`,
    };
  }

  #ended(job, { outcome, message = '', outside, seen, again, files, steps, cost, used, check, sources, after }) {
    const now = this.parts.clock.now();
    if (outcome === 'failed' && again && job.tries < RETRY_MS.length) {
      job.from = now + RETRY_MS[job.tries++];
      return;
    }
    const { asked, name } = job;
    if (job.order) { this.#clean(job); return this.parts.orders.ended(job, { outcome, message, outside, seen, again, files, steps, cost, used, check, sources, after }, asked); }
    if (outcome === 'failed') return this.#failed(job, message, outside, seen);
    const change = this.#changes.get(job.id);
    if (change) Object.assign(job, { seen: change.seen, text: change.text });
    this.#clean(job);
    const stopped = outcome === 'stopped';
    Object.assign(job, { last: { at: now, outcome: stopped ? 'failed' : outcome, message: stopped ? 'Stopped.' : message.slice(0, 600), outside }, fails: 0 });
    if (!repeats(job)) this.#drop(job);
    if (stopped) return;
    const news = outcome !== 'nothing_new' && message.trim();
    if (!news && !asked) return;
    const text = !news ? `I ran "${name}". There is nothing to tell you right now.` : outcome === 'blocked' ? `I could not finish "${name}". ${message}` : message;
    this.#tell(job, { text: asked === 'trial' ? `${text}\n\n${news && outcome === 'done' ? 'This is what you will get' : 'It runs again'} at ${job.time}.` : text, outside, seen, files, steps, cost, used, check, sources }, asked);
  }
  #clean(job) {
    for (const field of ['due', 'from', 'tries', 'asked']) delete job[field];
    this.#changes.delete(job.id);
  }

  /** Notes a failure and tells the person, at most once a day for each job. After 5 failed days it is switched off. */
  #failed(job, message, outside = false, seen = job.target ? [targetOf(job)] : []) {
    const now = this.parts.clock.now();
    const today = isoDay(job.zone, now);
    const { asked, name } = job;
    this.#clean(job);
    if (job.order) return this.parts.orders.ended(job, { outcome: 'failed', message, outside, seen }, asked);
    job.last = { at: now, outcome: 'failed', message: message.slice(0, 600), outside };
    if (!repeats(job)) job.on = false;
    if (asked) return this.#tell(job, { text: `I could not do "${name}". ${message}`, outside, seen }, asked);
    if (job.failedOn === today) return;
    Object.assign(job, { failedOn: today, fails: job.fails + 1 });
    if (job.fails >= 5) job.on = false;
    this.#tell(job, { text: job.fails >= 5 ? `"${name}" failed 5 days in a row, so I switched it off. ${message}` : `I could not do "${name}" today. ${message}`, outside, seen });
  }
  /** Too late to be of use. A repeating task only notes it; a single one would be lost without a word. */
  #skip(job, planned) {
    this.#clean(job);
    job.last = { at: planned, outcome: 'failed', message: 'Skipped, because Beeko was not running.' };
    if (repeats(job)) return;
    job.on = false;
    this.#tell(job, { text: `I skipped "${job.name}", because Beeko was not running at that time. Ask me if you still want it.` });
  }

  // ---- Speaking ----

  /** why: for "Why this?" on the phone. A message with it rings only when somebody asks for that, so ring goes with it. */
  #say({ id, name }, { text, outside, seen = [], files, steps, cost, used, check, sources, why, ring }) {
    const said = this.parts.say({ text, from: { job: id, name }, ...(outside && { outside: true, seen: seen.map((one) => ({ name: one })) }), ...(files?.length && { files }), ...(steps?.length && { steps }), ...(cost && { cost }), ...(used && { used }), ...(check && { check }), ...(sources?.length && { sources }), ...(why && { why }) });
    if (ring) this.parts.ring?.tell?.(ring, said.id);
  }
  /** Says it now, or after the quiet hours. */
  #tell(job, message, asked) {
    if (asked || !this.isQuiet()) return this.#say(job, message);
    const { log } = this.parts;
    log.setState('held', [...log.state('held', []), { job: { id: job.id, name: job.name }, message }]);
  }
  /** Everything kept during the quiet hours, as one message. */
  #sendHeld() {
    const { log, say } = this.parts;
    const held = log.state('held', []);
    if (!held.length || this.isQuiet()) return;
    log.setState('held', null);
    const near = this.parts.brief?.isNear() && !held.some(({ message }) => message.ring === 'alarm'); // The phone rings for the brief in the same minute, and once is enough. An alarm has its own sound.
    if (held.length === 1) return this.#say(held[0].job, { ...held[0].message, ...(near && { ring: undefined }) });
    const files = held.flatMap(({ message }) => message.files ?? []), rings = held.map(({ message }) => message.ring).filter(Boolean), why = held.map(({ message }) => message.why).filter(Boolean).join(' ');
    const said = say({ text: held.map(({ job, message }) => `${job.name}:\n${message.text}`).join('\n\n'), ...(held.some(({ message }) => message.outside) && { outside: true, seen: held.flatMap(({ message: { outside, seen = [], text } }) => (outside ? seen.map((name) => ({ name, text })) : [])) }), ...(files.length && { files }), ...(why && { why }) });
    if (rings.length && !near) this.parts.ring?.tell?.(rings.includes('alarm') ? 'alarm' : 'news', said.id);
  }

  // ---- Watches ----

  /** Looks at the page or file. No AI is asked unless something changed. */
  #look(job, asked) { (job.target === SERVER ? this.#lookAfter(job, asked) : this.#compare(job, asked)).catch(report); }
  async #compare(job, asked) {
    if (this.#looking.has(job.id) || job.due !== undefined) return;
    this.#looking.add(job.id);
    const found = await this.#read(job).catch((error) => {
      if (!(error instanceof PlainError)) console.error(`Could not look at ${job.target}:`, error);
      return { ok: false, text: error instanceof PlainError ? error.message : 'It did not answer.' };
    });
    this.#looking.delete(job.id);
    if (this.#closed || !this.#jobs.includes(job) || !(job.on || asked)) return;
    if (!found.ok) {
      job.misses = (job.misses ?? 0) + 1;
      if (asked) job.asked = asked;
      // A silent watch looks healthy while it is broken.
      if (job.order) { if (job.misses === 3) this.parts.orders.blind(job, line(found.text, 200)); }
      else if (asked || job.misses >= 3) this.#failed(job, `I could not look at ${job.target}. ${line(found.text, 200)}`, true);
    } else {
      job.misses = 0;
      const [now, seen, text] = [this.parts.clock.now(), createHash('sha256').update(found.text).digest('hex'), found.text.slice(0, KEPT)];
      if (job.seen === undefined) Object.assign(job, { seen, text });
      else if (job.seen !== seen && job.order) {
        const parts = changed(job.text, found.text);
        Object.assign(job, { seen, text });
        if (job.on) this.parts.orders.changed(job, parts);
      } else if (job.seen !== seen) {
        this.#changes.set(job.id, { seen, text, parts: changed(job.text, found.text) });
        Object.assign(job, { due: now, from: now, tries: 0, ...(asked && { asked }) });
      }
      if (asked && job.due === undefined) this.#say(job, { text: `I looked at ${job.target}. Nothing has changed.` });
    }
    this.#note();
    this.#tick();
  }

  /** Looks at this server and notes what is wrong. The rounds tell it, and a watch is their switch, so nobody hears a thing twice. No AI is asked, so it costs nothing and works when the AI does not.
   *  asked: first when it was just set, and the answer goes to the tool. now: the person waits for it. @returns {Promise<string>} what is wrong, or empty */
  async #lookAfter(job, asked) {
    if (this.#looking.has(job.id)) return '';
    this.#looking.add(job.id);
    const { platform, clock, url } = this.parts;
    const health = await within(MINUTE_MS, platform.health({ url, now: clock.now(), quick: true, ending: this.ending })).catch((error) => { console.error('Could not look at this server:', error); });
    this.#looking.delete(job.id);
    if (this.#closed || !this.#jobs.includes(job) || !(job.on || asked)) return '';
    if (!health?.disks.length && !health?.memory) {
      job.misses = (job.misses ?? 0) + 1;
      if (asked === 'now') job.asked = asked;
      if (asked === 'now' || job.misses >= 3) this.#failed(job, `I could not look at ${this.#server()}.`);
      this.#note();
      return `I could not look at ${this.#server()} yet. I try again at the next time.`;
    }
    const text = this.#noteHealth(job, health, asked);
    this.#note();
    this.#tick();
    return text;
  }
  /** @returns {string} what is wrong */
  #noteHealth(job, health, asked) {
    const now = this.parts.clock.now(), found = problemsOf(health, now, { zone: job.zone }).filter(({ level }) => level === 'bad'), wrong = found.map(({ text }) => text).join('\n');
    Object.assign(job, { fails: 0, misses: 0, last: { at: now, outcome: wrong ? 'done' : 'nothing_new', message: wrong.slice(0, 600), outside: true } });
    if (!asked) return wrong;
    this.parts.rounds?.heard('server', found.map(({ id, name }) => ({ id, what: name }))); // They read it now, so no alarm says it once more.
    const more = found.length - MOST_LINES, lines = found.length ? [`${this.#server(true)} needs attention.`, ...found.slice(0, MOST_LINES).map(({ text }) => text), ...(more > 0 ? [`And ${more} more.`] : [])] : [`Nothing is wrong on ${this.#server()}.`, shortText(health)];
    // Names of services and containers come from others, so the text counts as outside text.
    if (asked !== 'first') this.#tell(job, { text: lines.join('\n'), outside: true }, asked);
    return wrong;
  }
  async #read(job) {
    const { web, home, store, platform } = this.parts;
    const signal = AbortSignal.any([this.#stop.signal, AbortSignal.timeout(MINUTE_MS)]);
    const url = plainAddress(job.target);
    if (url) return web.read(url, { signal, fresh: true });
    const path = await realPath(job.target, home);
    // The person agreed to one file. It must not turn into a link to another one later.
    if (closedPlace(path, { home, folder: store.folder }) || (job.path && job.path !== path)) throw new PlainError('That path now leads to another place.');
    if (!(await stat(path).catch(() => null))?.isFile()) throw new PlainError('The file is not there.');
    job.path = path;
    return fileText(path, { platform, signal });
  }
}
