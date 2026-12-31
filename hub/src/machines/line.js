// The line at home, measured all the time, so that "slow since yesterday" has an answer with times and numbers. What was measured and what is guessed from it never mix.
import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { longText } from '../health.js';
import { called } from '../name.js';
import { placeOf, providerOf } from '../network.js';
import { writePrivate } from '../store.js';
import { whole } from '../tools/define.js';

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const RULES = {
  look: 30 * SECOND, again: 5 * SECOND,      // again: while there is no answer, so that the end of a break is known to a few seconds
  box: 15 * MINUTE,                          // the looks of so long become one line in the file
  speed: 3 * HOUR, first: 10 * MINUTE,       // first: no test of the speed in the first minutes after a start
  off: 3 * MINUTE,                           // no look for so long: this machine was off
  keep: 30 * DAY, bytes: 5_000_000,
  usual: 14 * DAY, near: 3 * HOUR, few: 5,   // usual: the middle of the tests at about this time of the day. few: with less than that nobody can say what is usual
  low: 0.5, row: 3,                          // so many tests in a row below this share of it. One low test alone would give 250 false alarms a year, see line-sim.mjs
};
/** At most 25 MB for each test, and that ends after 8 seconds. */
const TEST = 'https://speed.cloudflare.com/__down?bytes=25000000', WORLD = ['1.1.1.1', '8.8.8.8'];
export const RENTED = 'I can only measure the line of the data centre. Add a machine at home.';

const FILE = 'line.jsonl', SET = 'line-speed.json'; // line.json belongs to the phone line.
const middle = (list) => { const all = list.filter((one) => one !== null && one !== undefined).sort((a, b) => a - b); return all.length ? (all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2 : null; };
const worst = (list) => { const all = [...list].sort((a, b) => a - b); return all[Math.max(0, Math.ceil(all.length * 0.95) - 1)] ?? null; };
const round = (value) => (value === null ? null : Math.round(value * 10) / 10);

/** What stands in the file. k: b a quarter of an hour, x a break, s a test of the speed, g no looks because the machine was off. Times in milliseconds.
 *  @typedef {{ k: 'b', at: number, n: number, miss: number, r?: [number, number], rm?: number, p?: [number, number], pm?: number, w?: [number, number] }} Box   r, p, w: router, provider, world as [middle, worst]. rm, pm: how often they gave no answer although they usually do
 *  @typedef {{ k: 'x', from: number, last: number, to: number, r: 'yes'|'no'|'partly'|null, p: 'yes'|'no'|'partly'|null, cut?: true }} Break   last: the last answer before it. to: the first one after it. r, p: whether router and provider answered in it. null: they never do. cut: this machine went off during it
 *  @typedef {{ k: 's', at: number, v: number, wifi?: number }} Speed
 *  @typedef {{ k: 'g', from: number, to: number }} Gap */

export class Line {
  /** @type {(Box|Break|Speed|Gap)[]} */
  rows = [];
  /** @type {{ place: 'home'|'rented'|null, metered: boolean }|null} */
  where = null;
  #timer; #stop = new AbortController(); #box = null; #open = null; #good = null; #last = null; #started = 0; #nextSpeed = 0; #day = 0; #router = null; #asked = 0;
  /** How the router and the provider answer: by ping, by a port, or not at all. */
  #ways = { r: {}, p: {} };
  /** @param {{ store: any, clock: any, platform: any, name: string, net?: any, log?: any }} parts   only these, so that another machine can use it too
   *  @param {{ place?: () => Promise<any>, provider?: () => Promise<string|null>, chance?: () => number }} [stand] */
  constructor(parts, stand) { this.parts = parts; this.stand = stand; }

  /** Nothing happens before the first half minute is over, and nothing at all where the network is only a stand-in. */
  start() { if (this.stand || !this.parts.net?.resolve) this.#again(RULES.look); }
  close() { this.parts.clock.cancel(this.#timer); this.#stop.abort(); if (this.#box) this.#save(this.#boxed()); this.#box = null; }

  // ---- What the person decides ----

  /** Whether it tests the speed. That costs up to 6 GB a month and goes to Cloudflare, so it is off until the person turns it on. undefined: it does not measure here at all. */
  get speed() { return !this.where || this.where.place === 'rented' ? undefined : this.parts.store.read(SET, {}).speed === true; }
  set speed(on) { this.parts.store.write(SET, { ...this.parts.store.read(SET, {}), speed: Boolean(on) }); }

  // ---- Measuring ----

  #again(ms) { this.#timer = this.parts.clock.later(() => this.#round(), ms); }
  async #round() {
    const { clock } = this.parts, began = clock.now();
    try {
      if (!this.where) await this.#begin();
      if (this.where.place === 'rented') return;
      const good = await this.look();
      if (!good) return this.#again(RULES.again);
      if (clock.now() >= this.#nextSpeed && this.speed) await this.#test();
      if (clock.now() - this.#day > DAY) this.#tidy();
    } catch (error) { if (this.#stop.signal.aborted) return; console.error('Could not measure the line:', error); }
    if (!this.#stop.signal.aborted) this.#again(Math.max(SECOND, RULES.look - (clock.now() - began)));
  }
  async #begin() {
    const { store, clock, platform } = this.parts, signal = this.#stop.signal;
    const found = this.stand?.place ? await this.stand.place() : await placeOf({ container: platform.container, signal });
    this.rows = readRows(store.path(FILE), clock.now()); // Only now, because on a rented server there is nothing to read.
    this.#started = clock.now(); // #day stays empty, so that the file is put in order after every start. A half line in it would spoil the next one.
    this.#last = Math.max(0, ...this.rows.map((row) => row.to ?? (row.k === 'b' ? row.at + RULES.box : row.at))) || null;
    this.#nextSpeed = Math.max(this.#started + RULES.first, (this.rows.findLast(({ k }) => k === 's')?.at ?? 0) + RULES.speed);
    this.where = found;
  }

  /** One look at the router, the provider and the world. @returns {Promise<boolean>} whether the world answered */
  async look() {
    const { clock } = this.parts, now = clock.now();
    if (this.#last !== null && now - this.#last > RULES.off) this.#gone(now);
    this.#last = now;
    const [r, p, w] = await Promise.all([this.#one('r', now), this.#one('p', now), this.#world()]);
    this.#stop.signal.throwIfAborted();
    if (this.#box && this.#box.at !== boxOf(now)) { this.#save(this.#boxed()); this.#box = null; }
    const box = this.#box ??= { k: 'b', at: boxOf(now), n: 0, miss: 0, r: [], p: [], w: [], rm: 0, pm: 0 };
    box.n++;
    for (const [key, ms] of [['r', r], ['p', p], ['w', w]]) if (typeof ms === 'number') box[key].push(ms);
    if (r === null) box.rm++; if (p === null) box.pm++;
    if (w !== null) { this.#end(clock.now()); this.#good = now; return true; }
    box.miss++;
    if (this.#good === null && !this.rows.some((row) => row.k === 'b' && row.w)) return true; // Never an answer: a strict firewall is no break.
    const open = this.#open ??= { from: now, last: this.#good ?? now, n: 0, r: [], p: [] };
    open.n++; open.till = now; open.r.push(r); open.p.push(p);
    return false;
  }
  /** The world answers again. One look without an answer is a moment and stays a number in the box. */
  #end(to, cut) {
    const open = this.#open;
    this.#open = null;
    if (!open || open.n < 2) return;
    const said = (list) => { const known = list.filter((ms) => ms !== undefined), yes = known.filter((ms) => ms !== null).length; return !known.length ? null : yes === known.length ? 'yes' : yes ? 'partly' : 'no'; };
    this.#save({ k: 'x', from: open.from, last: open.last, to, r: said(open.r), p: said(open.p), ...(cut && { cut }) });
  }
  /** This machine was off or asleep. That is no break of the line. */
  #gone(now) {
    if (this.#open) this.#end(this.#open.till, true);
    if (this.#box) this.#save(this.#boxed());
    this.#box = null; this.#good = null;
    this.#save({ k: 'g', from: this.#last, to: now });
  }
  /** Milliseconds, null when it usually answers and now does not, undefined when it never answers. */
  async #one(key, now) {
    const { platform, clock } = this.parts, way = this.#ways[key], signal = AbortSignal.any([this.#stop.signal, AbortSignal.timeout(10 * SECOND)]);
    if (key === 'r' && !(now - this.#asked < 5 * MINUTE)) { this.#asked = now; const found = await platform.router(); if (found && found !== this.#router) { this.#router = found; this.#ways = { r: {}, p: {} }; return this.#one(key, now); } }
    if (key === 'p' && !(now - way.looked < DAY)) { way.looked = now; const found = await (this.stand?.provider ? this.stand.provider() : providerOf({ signal })); if (found !== null && found !== way.at) Object.assign(way, { at: found, by: undefined, tried: 0 }); }
    const at = key === 'r' ? this.#router : way.at;
    if (!at) return undefined;
    const time = async (by) => (by === 'ping' ? (await platform.ping(at, 1, signal))[0] ?? null : platform.connectTime(at, by, signal));
    if (way.by) return time(way.by);
    if (now - way.tried < HOUR) return undefined;
    // Many routers do not answer pings. Then their own page or their list of names does.
    for (const by of key === 'r' ? ['ping', 80, 443, 53] : ['ping']) { const ms = await time(by); if (ms !== null) { way.by = by; return ms; } }
    way.tried = clock.now();
    return undefined;
  }
  async #world() {
    const signal = AbortSignal.any([this.#stop.signal, AbortSignal.timeout(10 * SECOND)]);
    for (const host of WORLD) { const ms = await this.parts.platform.connectTime(host, 443, signal); if (ms !== null) return ms; }
    return null;
  }
  async #test() {
    const { platform, clock } = this.parts, chance = this.stand?.chance ?? Math.random;
    this.#nextSpeed = clock.now() + RULES.speed + Math.round(chance() * 10 * MINUTE); // Not all servers of the world at the same minute.
    const at = clock.now(), v = await platform.download(this.#stop.signal, TEST), wifi = await platform.wifi().catch(() => null);
    if (v !== null) this.#save({ k: 's', at, v: round(v), ...(typeof wifi === 'number' && { wifi }) });
  }
  #boxed() {
    const { r, p, w, rm, pm, ...box } = this.#box, of = (list) => (list.length ? [round(middle(list)), round(worst(list))] : undefined);
    return JSON.parse(JSON.stringify({ ...box, r: of(r), rm: rm || undefined, p: of(p), pm: pm || undefined, w: of(w) }));
  }

  // ---- The file ----

  #save(row) {
    this.rows.push(row);
    try { appendFileSync(this.parts.store.path(FILE), `${JSON.stringify(row)}\n`, { mode: 0o600 }); } catch (error) { console.error('Could not write down what the line did:', error.message); }
  }
  /** Once a day. What is older than 30 days goes, and more when it is still too much. */
  #tidy() {
    this.#day = this.parts.clock.now();
    this.rows = this.rows.filter((row) => timeOf(row) > this.#day - RULES.keep);
    const path = this.parts.store.path(FILE);
    let size = 0; const lines = this.rows.map((row) => `${JSON.stringify(row)}\n`), kept = [];
    for (const line of lines.toReversed()) { if ((size += line.length) > RULES.bytes) break; kept.push(line); }
    this.rows = this.rows.slice(-kept.length || this.rows.length);
    if (kept.length !== lines.length || statSync(path, { throwIfNoEntry: false })?.size !== size) writePrivate(path, kept.reverse().join(''));
  }

  // ---- What it means ----

  /** Everything up to now, also what is not in the file yet. */
  all() { return this.#box ? [...this.rows, this.#boxed()] : this.rows; }
  /** What another machine or the rounds want to know, in a few numbers. */
  state() {
    if (this.where?.place === 'rented') return { rented: true };
    const now = this.parts.clock.now(), rows = this.all(), tests = rows.filter(({ k }) => k === 's');
    return { slow: slowNow(tests), last: tests.at(-1) ?? null, breaks: rows.filter((row) => row.k === 'x' && row.to > now - DAY).map(({ from, to }) => ({ from, to })) };
  }
}
const boxOf = (at) => at - (at % RULES.box);
const timeOf = (row) => row.at ?? row.from;
/** A line that was only written in half, because the power went, is left out. */
export function readRows(path, now = Date.now()) {
  let text = '';
  try { text = readFileSync(path, 'utf8'); } catch { return []; }
  return text.split('\n').flatMap((line) => {
    try { const row = JSON.parse(line); return ['b', 'x', 's', 'g'].includes(row?.k) && timeOf(row) > now - RULES.keep && timeOf(row) <= now && (row.k !== 's' || row.v > 0) ? [row] : []; } catch { return []; }
  });
}

/** What is usual at this time of the day: the middle of the tests of the last two weeks at about the same hour. null: there are too few of them. */
export function usualAt(tests, at) {
  const near = tests.filter((one) => { const apart = Math.abs(one.at - at) % DAY; return one.at < at && one.at >= at - RULES.usual && Math.min(apart, DAY - apart) <= RULES.near; });
  return near.length < RULES.few ? null : middle(near.map(({ v }) => v));
}
/** Every test with what was usual then. */
const judged = (tests) => tests.map((one) => { const usual = usualAt(tests, one.at); return { ...one, usual, low: usual !== null && one.v < usual * RULES.low }; });
/** The line is slow now: so many tests in a row. since: the first of them. */
export function slowNow(tests) {
  const all = judged(tests.slice(-150)), row = all.slice(all.findLastIndex(({ low }) => !low) + 1);
  return row.length < RULES.row ? null : { since: row[0].at, last: row.slice(-RULES.row).map(({ v }) => v), usual: row[0].usual };
}

// ---- The answer ----

const speeds = (value) => (value < 10 ? String(Math.round(value * 10) / 10) : String(Math.round(value))), ms = (value) => `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
/** "Wed 23 Dec 20:01" */
const at = (time, zone, more) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...more }).format(time).replaceAll(',', '');
const clock = (time, zone, more) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...more }).format(time);
const hourOf = (time, zone) => Number(clock(time, zone).slice(0, 2));
const short = (time) => (time < 90 * SECOND ? `${Math.max(1, Math.round(time / SECOND))} seconds` : longText(time));
/** A break is only known between two looks. */
const length = ({ from, last, to, cut }, till) => { const least = Math.max(0, till - from), most = to - last; return cut ? `at least ${short(least)}, then this machine went off` : most - least < 5 * SECOND || most > 90 * SECOND ? `about ${short((least + most) / 2)}` : `${Math.round(least / SECOND)} to ${Math.round(most / SECOND)} seconds`; };
const some = (list, most, make) => [...list.slice(0, most).map(make), ...(list.length > most ? [`and ${list.length - most} more`] : [])];
const parted = (list, joins) => list.reduce((groups, one) => { const last = groups.at(-1); if (last && joins(last.at(-1), one)) last.push(one); else groups.push([one]); return groups; }, []);

/** What the line did in the last days: what was measured, what is guessed from it, and what nobody knows.
 *  @param {(Box|Break|Speed|Gap)[]} rows @param {{ days: number, now: number, zone: string, me: string, speed?: boolean }} options @returns {string} */
export function history(rows, { days, now, zone, me, speed = true }) {
  const since = now - days * DAY, inside = (row) => (row.to ?? row.at) > since, boxes = rows.filter((row) => row.k === 'b' && row.n), mine = boxes.filter(inside);
  if (!mine.length) return `Nothing was measured in this time yet. ${me} looks at the line every 30 seconds from now on. For a test right now call check_internet without days.`;
  const breaks = rows.filter((row) => row.k === 'x' && inside(row)), gaps = rows.filter((row) => row.k === 'g' && inside(row) && row.to - row.from > 5 * MINUTE), tests = judged(rows.filter(({ k }) => k === 's')), own = tests.filter(inside);
  const first = Math.min(...mine.map((box) => box.at)), looks = mine.reduce((sum, box) => sum + box.n, 0), missed = mine.reduce((sum, box) => sum + box.miss, 0);
  const measured = [], guess = [], unknown = [], day = (time) => at(time, zone), time = (key, list) => middle(list.map((box) => box[key]?.[0]));

  // What was measured.
  measured.push(`${looks.toLocaleString('en-GB')} looks since ${day(Math.max(first, since))}, one every 30 seconds. ${missed ? `${missed} of them without an answer from the internet.` : 'Every one had an answer from the internet.'}`);
  const till = (one) => Math.max(one.from, one.cut ? one.to : one.to - RULES.again), who = { yes: 'answered', no: 'did not answer', partly: 'answered now and then' };
  measured.push(breaks.length ? `The line broke off ${breaks.length === 1 ? 'once' : `${breaks.length} times`}, for ${short(breaks.reduce((sum, one) => sum + one.to - one.from, 0))} in all:\n${some(breaks.toReversed(), 8, (one) => `  ${at(one.from, zone, { second: '2-digit' })}, ${length(one, till(one))}. ${[one.r && `The router ${who[one.r]}`, one.p && `the provider ${who[one.p]}`].filter(Boolean).join(', ').replace(/^t/, 'T') || 'The router never answers this machine'}.`).join('\n')}` : 'The line never broke off.');
  const spells = parted(own, (a, b) => a.low && b.low).filter(([one]) => one.low), usual = middle(own.map((one) => one.usual)) ?? middle(own.filter((one) => !one.low).map(({ v }) => v));
  if (own.length) {
    measured.push(`Speed, ${plural(own.length, 'test')} in Mbit/s, ${tests.some((one) => one.usual !== null) ? `${speeds(usual)} is usual` : `the middle is ${speeds(usual)}`}:\n${parted(own, (a, b) => clock(a.at, zone, DATE) === clock(b.at, zone, DATE)).slice(-10).map((group) => `  ${at(group[0].at, zone, { hour: undefined, minute: undefined })}: ${group.map((one) => `${clock(one.at, zone)} ${speeds(one.v)}${one.low ? ' slow' : ''}`).join(', ')}`).join('\n')}`);
    for (const spell of spells.slice(-3)) measured.push(`Less than half of what is usual from ${day(spell[0].at)} ${spell.at(-1) === own.at(-1) ? 'until now' : `to ${day(spell.at(-1).at)}`}: ${spell.map(({ v }) => speeds(v)).join(', ')} instead of ${speeds(spell[0].usual)} Mbit/s.`);
  }
  const calm = boxes.filter((box) => !spells.some((spell) => box.at + RULES.box > spell[0].at && box.at <= spell.at(-1).at)), normal = { r: time('r', calm), p: time('p', calm), w: time('w', calm) };
  measured.push(`Answers usually take ${[normal.r !== null && `${ms(normal.r)} from the router`, normal.p !== null && `${ms(normal.p)} from the provider`, normal.w !== null && `${ms(normal.w)} from the internet`].filter(Boolean).join(', ')}.`);
  const late = normal.w === null ? [] : parted(mine.filter((box) => box.w && box.w[0] > Math.max(normal.w * 2, normal.w + 30)), (a, b) => b.at - a.at <= 2 * RULES.box).filter((group) => group.length > 1);
  for (const group of late.toSorted((a, b) => b.length - a.length).slice(0, 3).sort((a, b) => a[0].at - b[0].at)) measured.push(`Slow answers from ${day(group[0].at)} to ${dayOf(group.at(-1).at + RULES.box, group[0].at, zone)}: ${[time('r', group) !== null && `router ${ms(time('r', group))}`, `internet ${ms(time('w', group))}`].filter(Boolean).join(', ')}.`);
  if (gaps.length) measured.push(`Not measured, because ${me} was off or asleep: ${some(gaps.toReversed(), 4, (one) => `${day(Math.max(one.from, since))} to ${day(one.to)}`).join('; ')}.`);

  // What it probably means. Every sentence says what it is built on.
  const slow = spells.at(-1), spans = slow ? mine.filter((box) => box.at + RULES.box > slow[0].at && box.at <= slow.at(-1).at + RULES.box) : late.flat(), times = { r: time('r', spans), w: time('w', spans) };
  const knowsRouter = normal.r !== null, inHouse = knowsRouter && times.r !== null && times.r > Math.max(3 * normal.r, normal.r + 15), weak = slow && middle(slow.map(({ wifi }) => wifi)) < 40 && middle(slow.map(({ wifi }) => wifi)) !== null;
  if (slow || late.length) {
    if (inHouse || weak) guess.push(`What was slow lies between ${me} and the router: ${weak ? `the Wi-Fi signal was only ${Math.round(middle(slow.map(({ wifi }) => wifi)))} percent` : 'its cable or the local network'}.${inHouse ? ` The router itself needed ${ms(times.r)} instead of ${ms(normal.r)}.` : ''}`);
    else if (knowsRouter) guess.push(`What was slow lies behind the router: the provider, or something at home that used the whole line. The router answered as quickly as always.${times.w !== null && times.w > Math.max(normal.w * 2, normal.w + 30) ? ` But the internet needed ${ms(times.w)} instead of ${ms(normal.w)}, as when a line is full.` : ''}`);
    else guess.push('Whether it lies before or behind the router cannot be said, because the router never answers.');
    const starts = [...spells.map(([one]) => one.at), ...late.map(([one]) => one.at)], evenings = new Set(starts.filter((one) => hourOf(one, zone) >= 17 && hourOf(one, zone) < 23).map((one) => clock(one, zone, DATE)));
    if (evenings.size > 1 && evenings.size >= new Set(starts.map((one) => clock(one, zone, DATE))).size * 0.8) guess.push(`It was slow in the evening on ${evenings.size} days. That is typical when many homes share a line.`);
  }
  const nights = breaks.filter((one) => one.to - one.from < 5 * MINUTE), same = nights.filter((one) => nights.some((other) => { const apart = Math.abs(one.from - other.from); return apart > DAY / 2 && Math.min(apart % DAY, DAY - (apart % DAY)) < 20 * MINUTE; }));
  if (same.length > 1) guess.push(`${same.length} of the breaks came at about ${clock(same.at(-1).from, zone)}. Some providers end and renew the line once a day.`);
  const others = breaks.filter((one) => !same.includes(one)), away = others.filter(({ r }) => r === 'yes'), dead = others.filter(({ r }) => r === 'no' || r === 'partly'), blind = others.filter(({ r }) => r === null);
  if (away.length) guess.push(`The ${away.length === 1 ? 'break' : `${away.length} breaks`} of ${some(away.toReversed(), 3, ({ from }) => day(from)).join(', ')} ${away.length === 1 ? 'lies' : 'lie'} behind the router, at the provider or in its cable, because the router went on answering.`);
  if (dead.length) guess.push(`In the ${dead.length === 1 ? 'break' : `${dead.length} breaks`} of ${some(dead.toReversed(), 3, ({ from }) => day(from)).join(', ')} the router was gone too. It restarted, had no power, or ${me} lost its way to it.`);
  if (blind.length) guess.push(`Where the ${blind.length === 1 ? 'break lies' : 'breaks lie'} cannot be said, because the router never answers.`);
  if (!guess.length) guess.push('Nothing that was measured is out of the ordinary. If it still feels slow, it is more likely the device, or its way to the router, than the line.');

  // What nobody knows.
  unknown.push(`What other devices at home did, and how good their way to the router is. This was measured by ${me} alone.`);
  if (!speed) unknown.push(`The speed. Its tests are off, because they cost volume. The person can turn them on in the menu, under Connections, ${me}.`);
  else if (!own.length) unknown.push('The speed. The first test has not run yet.');
  else if (!tests.some((one) => one.usual !== null)) unknown.push('Which speed is usual at which time. That needs about two days of tests.');
  if (first > since + HOUR) unknown.push(`What was before ${day(first)}. There are no looks from then.`);
  const list = (lines) => lines.map((line) => `- ${line}`).join('\n');
  return `The line at home, ${plural(days, 'day')} up to ${day(now)}, measured by ${me}.\n\nMeasured:\n${list(measured)}\n\nGuess, not measured:\n${list(guess)}\n\nNot known:\n${list(unknown)}`;
}
const DATE = { year: 'numeric', month: 'numeric', day: 'numeric', hour: undefined, minute: undefined };

// ---- What the rounds and the tool get ----

/** The machines at home whose line is known: this one, and those that belong to it. */
const linesOf = async (parts, signal) => [{ name: '', state: parts.line.state() }, ...(await parts.machines?.lines?.(signal).catch(() => []) ?? [])].filter(({ state }) => state && !state.rented);
const lineAt = (name) => (name ? `The line at home, as ${name} measures it,` : 'The line at home');

/** @param {import('../server.js').Parts} parts @returns {import('../itself/sources.js').Source} */
export const source = (parts) => ({
  name: 'line',
  async news({ now, zone, signal }) {
    return (await linesOf(parts, signal)).filter(({ state }) => state.slow).map(({ name, state: { slow } }) => ({
      id: name ? `slow:${name}` : 'slow', level: 'now', outside: false, what: 'The speed of the line at home', keep: { name },
      text: `${lineAt(name)} has been slow since ${dayOf(slow.since, now, zone)}. The last ${RULES.row} tests gave ${slow.last.map(speeds).join(', ')} Mbit/s, and ${speeds(slow.usual)} are usual at this time.`,
    }));
  },
  async over({ name }) {
    const one = (await linesOf(parts)).find((other) => other.name === name)?.state;
    return !one || one.slow || !one.last ? null : `${lineAt(name)} is fast again. The last test gave ${speeds(one.last.v)} Mbit/s.`;
  },
  async brief({ now, signal }) {
    return (await linesOf(parts, signal)).flatMap(({ name, state }) => {
      const all = state.breaks.filter(({ from, to }) => to - from < 6 * MINUTE && to > now - DAY); // Longer ones are told by the source "internet".
      return all.length < 3 ? [] : [{ id: name ? `breaks:${name}` : 'breaks', outside: false, text: `${lineAt(name)} broke off ${all.length} times in the last day, for ${short(all.reduce((sum, { from, to }) => sum + to - from, 0))} in all.` }];
    });
  },
});
/** What the page "Look around" lists. A rented server without a machine at home has no line to look at. @param {import('../server.js').Parts} parts */
export const sources = (parts) => (parts.line.state().rented && !parts.machines?.all().length ? [] : [source(parts)]);
/** Only the time when it is the same day. */
const dayOf = (time, now, zone) => (clock(time, zone, DATE) === clock(now, zone, DATE) ? clock(time, zone) : at(time, zone));

/** Gives check_internet the past. Without days it stays the test it was. @param {any} tool @param {any} parts */
export function withPast(tool, parts) {
  if (tool.name !== 'check_internet') return undefined;
  const { line, clock: time, store, name } = parts, mostDays = 30;
  return {
    ...tool, description: `${tool.description} With days: what the line at home did since then, measured every 30 seconds.`,
    parameters: { ...tool.parameters, properties: { ...tool.parameters.properties, days: whole('Leave out to test now. 1 to 30: how the line was in the last days, for "since when" and "how often".') } },
    title: (args) => (args.days ? `Looking at the line of the last ${args.days > 1 ? `${Math.min(mostDays, args.days)} days` : 'day'}` : tool.title(args)),
    async run(args, here) {
      if (!args.days) {
        const result = await tool.run(args, here);
        return line?.where?.place === 'rented' && result.ok ? { ...result, text: `${result.text}\nThis is the line of the data centre, not the one at home.` } : result;
      }
      if (!line?.where) return { ok: true, text: `Nothing was measured yet. ${called(name, true)} was started only a moment ago, and looks at the line every 30 seconds from now on.` };
      if (line.where.place === 'rented') return { ok: false, text: RENTED };
      const days = Math.min(mostDays, Math.max(1, Math.round(args.days)));
      return { ok: true, done: 'Looked at what the line did', text: history(line.all(), { days, now: time.now(), zone: store.options().zone || 'UTC', me: called(name), speed: line.speed }) };
    },
  };
}
