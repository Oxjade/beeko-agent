// Calendar and contacts. Others can write invitations into them, so everything that comes from there is outside text.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dateWords } from '../../../shared/dates.js';
import { brief, listed, PlainError, quoted } from '../checks.js';
import { writePrivate } from '../store.js';
import { hash, knows, no, works, zoneOf } from './common.js';
import { freeHead, freeLines, isBusy, MOST_FREE, remindWords, zoneNote } from './day.js';
import { borrowed, sendRule } from './rules.js';

/** @typedef {import('../tools/index.js').ToolBody} ToolBody */
/** @typedef {import('./dav.js').Found} Found */
const DAY = 86_400_000, MOST_SHOWN = 100, MOST_PEOPLE = 20, AHEAD = 60 * DAY, PATIENCE = 40_000, AMONG = 15_000, SHORT = 8000, MOST_REMIND = 40_320;
const lib = async () => ({ ...await import('./dav.js'), ...await import('./ics.js') }); // ical.js is loaded only when somebody has a calendar.
const tidy = (text) => text.replace(/[\s\p{C}]+/gu, ' ').trim();
const refuse = (text) => ({ level: 'refuse', text });

// ---- The calendars of the person ----

/** @returns {import('./index.js').Connection[]} without those that wait for a new password */
const connected = (connections, may) => connections.all('calendar').filter((one) => !one.problem && (!may || one.may === may || one.may === 'send'));
/** Works with one connection. When the password is not accepted any more, the page asks for a new one. Also for files. */
export async function using(connections, one, work) {
  const line = await connections.line(one);
  try { return await work(line); } catch (error) { if (error.auth) connections.trouble(one.id, `${line.host} does not accept the password any more.`); throw error; }
}
/** Its answer, or that it did not answer. A server that takes the line and then says nothing would keep the others away. */
const inTime = (work, name, ms, silent) => { let timer; return Promise.race([work, new Promise((_, late) => { timer = setTimeout(() => { silent?.(); late(new PlainError(`${name} did not answer.`)); }, ms); })]).finally(() => clearTimeout(timer)); };
/** Asks one of these connections. When there are others beside it, it gets less time, and after that time was over once, the next questions do not wait for it. */
const askOne = (connections, all, one, work, ms = all.length > 1 ? AMONG : PATIENCE) => (connections.awake(all).includes(one) ? inTime(using(connections, one, work), one.name, ms, () => { if (ms >= AMONG) connections.rest(one.id); }) : Promise.reject(new PlainError(`${one.name} did not answer.`)));
/** Asks all of them. One that does not answer never hides the others. @returns {Promise<{ found: any[], missing: string[] }>} */
export async function everywhere(connections, work, ms) {
  const all = connected(connections), missing = [], problems = [], ask = (one) => askOne(connections, all, one, (line) => work(line, one), ms);
  const lists = await Promise.all(all.map((one) => ask(one).catch((error) => { if (!(error instanceof PlainError)) throw error; problems.push(error); missing.push(one.name); return []; })));
  if (problems.length && problems.length === all.length) throw problems[0];
  return { found: lists.flat(), missing };
}
/** The addresses under which this person takes part in events. */
const mineOf = ({ config }, me = []) => new Set([...me, config.user, config.address].filter(Boolean).map((one) => one.toLowerCase()));

/** The ids that the AI gets, with what they stand for. The real addresses are long, and a phone and a chat are read by many. */
const ids = new Map();
/** @param {{ one: string, address: string, etag?: string, day?: string, title?: string }} event */
/** @param {string} [kind] what stands in front of it: who, for somebody in the contacts */
export function idFor({ one, address, etag, day, title }, kind = 'cal') {
  const id = `${kind}-${createHash('sha256').update([one, address, etag, day].join('\0')).digest('hex').slice(0, 10)}`;
  ids.delete(id); ids.set(id, { one, address, etag, day, title });
  if (ids.size > 5000) ids.delete(ids.keys().next().value);
  return id;
}
/** What an id stands for, or nothing after a restart. */
export const seenAs = (id) => ids.get(id);
const forget = (address) => { for (const [id, event] of ids) if (event.address === address) ids.delete(id); };

// ---- Words ----

const part = (date, zone, options) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...options }).format(date);
const clockOf = (date, zone) => part(date, zone, { hour: '2-digit', minute: '2-digit', hour12: false });
/** "Friday, 25 December", with the year when it is another one than now. */
const dateOf = (date, zone, now) => dateWords(date, { zone, now });
/** "Friday, 25 December, 19:00 to 21:00" */
export function timeWords({ start, end, whole }, zone, now) {
  const first = dateOf(start, zone, now), last = dateOf(whole ? new Date(end.getTime() - DAY / 2) : end, zone, now); // A whole day ends when the next one begins.
  if (whole) return first === last ? `${first}, the whole day` : `${first} to ${last}, whole days`;
  return `${first}, ${clockOf(start, zone)}${end.getTime() === start.getTime() ? '' : ` to ${first === last ? '' : `${last}, `}${clockOf(end, zone)}`}`;
}
const DAYS = { MO: 'Monday', TU: 'Tuesday', WE: 'Wednesday', TH: 'Thursday', FR: 'Friday', SA: 'Saturday', SU: 'Sunday' }, PLACES = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', '-1': 'last' };
/** "every 2 weeks on Monday, 8 times". A rule that these words do not cover stands there as it is. */
export function repeatWords(rule) {
  if (!rule) return '';
  const { FREQ, INTERVAL = '1', BYDAY, BYMONTHDAY, BYMONTH, COUNT, UNTIL, WKST, ...more } = Object.fromEntries(rule.split(';').map((one) => one.split('='))), unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[FREQ];
  const days = BYDAY?.split(',').map((one) => { const [, place, day] = /^([+-]?\d+)?(\w\w)$/.exec(one) ?? []; return place ? PLACES[Number(place)] && FREQ === 'MONTHLY' && `the ${PLACES[Number(place)]} ${DAYS[day]}` : FREQ === 'WEEKLY' && DAYS[day]; }), last = UNTIL && /^(\d{4})-?(\d\d)-?(\d\d)/.exec(UNTIL);
  if (!unit || Object.keys(more).length || BYMONTH || days?.some((one) => !one) || (BYMONTHDAY && !(FREQ === 'MONTHLY' && /^\d+$/.test(BYMONTHDAY)))) return rule;
  const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
  return [`every ${INTERVAL === '1' ? unit : `${INTERVAL} ${unit}s`}`, days && ` on ${and(days)}`, BYMONTHDAY && ` on day ${BYMONTHDAY}`, COUNT && `, ${COUNT} times`, last && `, until ${part(new Date(Date.UTC(last[1], last[2] - 1, last[3])), 'UTC', { day: 'numeric', month: 'long', year: 'numeric' })}`].filter(Boolean).join('');
}
/** One line of the list stays one line, whatever somebody wrote into an invitation. */
const cell = (text, most = 200) => String(text).replace(/[\s\p{C}|]+/gu, ' ').trim().slice(0, most);
const hostOf = ({ host, organizer }) => (host ? `${cell(host, 60)} (${cell(organizer, 100)})` : cell(organizer, 100));
/** An event as the AI reads it. The id is always the last word. */
function lineOf(event, zone, { calendar, notes } = {}) {
  const day = (date) => `${part(date, zone, { weekday: 'short' })} ${date.toLocaleDateString('sv-SE', { timeZone: zone })}`, last = event.whole ? new Date(event.end.getTime() - DAY / 2) : event.end, same = day(event.start) === day(last);
  return [
    event.whole ? `${day(event.start)}${same ? '' : ` to ${day(last)}`}, whole day${same ? '' : 's'}` : `${day(event.start)} ${clockOf(event.start, zone)} to ${same ? '' : `${day(last)} `}${clockOf(event.end, zone)}`,
    `${cell(event.title)}${event.cancelled ? ' (cancelled)' : ''}`, cell(event.where), event.organizer && `organised by ${hostOf(event)}`, event.people.length && `with ${event.people.slice(0, 20).map(({ address, says }) => `${cell(address, 100)} (${cell(says, 20)})`).join(', ')}${event.people.length > 20 ? ` and ${event.people.length - 20} more` : ''}`,
    event.remind !== undefined && `reminder ${remindWords(event.remind)}`, notes && event.notes.trim() && `notes: ${cell(event.notes, 400)}`, calendar && `calendar ${cell(calendar, 60)}`, event.day && `repeats${event.rule ? ` ${cell(repeatWords(event.rule), 80)}` : ''}, day ${event.day}`, `id ${idFor(event)}`,
  ].filter(Boolean).join(' | ');
}

// ---- Looking ----

const startOf = (text, zone, wall, next = 0) => { const [, y, m, d] = /^(\d{4})-(\d\d)-(\d\d)/.exec(text) ?? no('Write the day like 2026-12-24.'); return wall(Number(y), Number(m), Number(d) + next, 0, 0, zone); };
/** @type {ToolBody} */
export const calendarList = {
  name: 'calendar_list', verb: 'reading', changes: false, seconds: 60, where: 'web', works: works('calendar'),
  title: ({ from, to }) => `Looking at the calendar, ${from}${to && to !== from ? ` to ${to}` : ''}`, rule: () => ({ level: 'free' }),
  async run({ from, to = from, words }, here) {
    const { wall } = await lib(), zone = zoneOf(here), first = startOf(from, zone, wall), last = startOf(to, zone, wall, 1), missing = [];
    if (last <= first) no('The last day has to be the first one or later.');
    const days = Math.round((last - first) / DAY), counts = !words && days <= MOST_FREE, busy = [];
    let broken = 0;
    const { found, missing: silent } = await everywhere(here.connections, async (line, one) => {
      const events = await line.events({ from: first, to: last, words, zone, signal: here.signal }), mine = counts && mineOf(one, (await line.places(here.signal)).me);
      missing.push(...events.missing ?? []); broken += events.broken ?? 0;
      if (counts) busy.push(...events.filter((event) => isBusy(event, mine)));
      return events.map((event) => ({ ...event, one: one.id }));
    });
    const events = found.sort((a, b) => a.start - b.start), some = events.slice(0, MOST_SHOWN), many = new Set(events.map(({ calendar }) => calendar)).size > 1, gaps = [...silent, ...missing];
    const text = [
      events.length > some.length && `There are ${events.length}. These are the first ${some.length}. Look at fewer days, or use words.`,
      gaps.length && `Could not look in: ${gaps.map((name) => cell(name, 60)).join(', ')}. So this may not be everything.`, broken && `${broken} ${broken === 1 ? 'entry' : 'entries'} could not be read.`,
      ...some.map((event) => lineOf(event, zone, { calendar: many && event.calendar, notes: events.length <= 10 })),
      some.some(({ day }) => day) && 'For calendar_change of a repeating event: with day only that one changes, with "and after" behind the day that one and all after it, without day all of them.',
      ...(counts && events.length ? ((lines) => (lines.length ? [freeHead, ...lines] : []))(freeLines(busy, { first: from.slice(0, 10).split('-').map(Number), days, zone, now: here.clock.now(), wall })) : []),
    ].filter(Boolean).join('\n');
    if (!events.length && !text) return { ok: true, text: 'Nothing is in the calendar then.', done: 'Looked at the calendar' };
    return { ok: true, text: events.length ? text : `${text}\nNothing else is in the calendar then.`, done: `Found ${events.length} in the calendar`, outside: 'the calendar, where others can write invitations', seen: 'your calendar' };
  },
};
/** @type {ToolBody} */
export const contactsFind = {
  name: 'contacts_find', verb: 'reading', changes: false, seconds: 40, where: 'web', works: works('calendar'),
  title: ({ words }) => `Looking for ${words.slice(0, 60)} in the contacts`, rule: () => ({ level: 'free' }),
  async run({ words }, here) {
    const { found, missing } = await everywhere(here.connections, async (line, one) => (await line.contacts(words, here.signal)).map((person) => ({ ...person, one: one.id }))), some = found.slice(0, 20);
    const text = [found.length > some.length && `There are ${found.length}. These are the first 20.`, missing.length && `Could not look in: ${missing.map((name) => cell(name, 60)).join(', ')}.`, found.length > 1 && `${found.length} people fit. When only one can be meant, ask the person which one.`,
      ...some.map((one) => [one.name, ...one.mails, ...one.phones, one.work, one.birthday && `born ${one.birthday}`, one.address].filter(Boolean).map((item) => cell(item)).concat(`id ${idFor({ one: one.one, address: one.at, title: one.name }, 'who')}`).join(' | '))].filter(Boolean).join('\n');
    if (!found.length) return { ok: true, text: [text, 'Nobody in the contacts fits.'].filter(Boolean).join('\n'), done: 'Looked in the contacts' };
    return { ok: true, text, done: `Found ${found.length} ${found.length === 1 ? 'contact' : 'contacts'}`, outside: 'the contacts of the person', seen: 'your contacts' };
  },
};

// ---- Changing ----

const shown = new WeakSet(); // The inputs for which a card was on the phone. The rule runs again after a yes.
/** What stands on the card is letter for letter what is written, so nothing is too long for it and nothing in it cannot be seen. */
function clean({ title, where, notes, says, ...event }) {
  if (event.remind !== undefined && !(event.remind >= -1 && event.remind <= MOST_REMIND)) no('Not done. A reminder comes 0 to 40320 minutes before the event, or -1 for none.');
  for (const [name, value, most] of [['title', title, 200], ['where', where, 200], ['notes', notes, 2000]]) if (value?.length > most) no(`Not done. The field "${name}" is too long. ${most.toLocaleString('en-US')} characters is the most.`);
  return { ...event, ...(title !== undefined && { title: tidy(title) }), ...(where !== undefined && { where: tidy(where) }), ...(notes !== undefined && { notes: notes.replace(/[^\P{C}\n]/gu, '').trim() }) };
}
const NOTHING = 'Nothing to change. Say what should be different: title, start, end, where, notes, repeat, remind or people.';
const row = (name, value) => `${name}: ${String(value).replace(/\s+/g, ' ').trim()}`;
const textOf = ({ title = '', where = '', notes = '' }) => [title, where, notes].join('\n');
const whenRow = (event, zone, here) => row('When', `${timeWords(event, zone, here.clock.now())}${event.whole ? '' : zoneNote(here.connected?.() ?? [], zone, event.start)}`);
const rowsOf = (event, zone, here) => [event.title.length > 60 && row('Name', event.title), whenRow(event, zone, here), event.where && row('Where', event.where), event.rule && row('Again', repeatWords(event.rule)), event.remind !== undefined && row('Reminder', remindWords(event.remind)), event.notes.trim() && row('Notes', event.notes)].filter(Boolean);
/** Only what is different. */
const changesOf = (old, next, zone, here) => [
  old.title !== next.title && row('Name', next.title), timeWords(old, zone, here.clock.now()) !== timeWords(next, zone, here.clock.now()) && whenRow(next, zone, here), old.where !== next.where && row('Where', next.where || 'no place any more'),
  old.rule !== next.rule && row('Again', repeatWords(next.rule) || 'only once'), old.remind !== next.remind && row('Reminder', remindWords(next.remind) || 'none any more'), old.notes !== next.notes && row('Notes', next.notes.trim() || 'none any more'),
].filter(Boolean);
const WHICH = { one: 'Only this one', after: 'This one and all after it', all: 'All of them, also the ones before' };
const SEEN = 'Other people can see this calendar.';
const INVITE = 'The person can allow that with "Invite" under Connections in the app.';

const looked = new WeakMap(); // What the calendars said for a call. The rule runs again after a yes, and that does not have to ask them twice.
/** What is odd about the time of an event, for the card: something else is there, or it is over. next: how it will be. uid: of the event itself */
async function atThatTime(args, next, here, zone, uid) {
  if (!looked.has(args)) looked.set(args, await (async () => {
    const now = here.clock.now(), { signal } = here;
    if (next.end.getTime() <= now && !next.rule) return next.whole ? 'That day is already over.' : 'That time is already over.';
    if (next.whole || next.end <= next.start) return '';
    const { found } = await everywhere(here.connections, async (line, one) => { const mine = mineOf(one, (await line.places(signal)).me); return (await line.events({ from: next.start, to: next.end, zone, signal })).filter((event) => event.uid !== uid && isBusy(event, mine)); }, SHORT).catch((error) => { signal.throwIfAborted(); if (!(error instanceof PlainError)) throw error; return { found: [] }; });
    const [first] = found.sort((a, b) => a.start - b.start), others = found.length - 1;
    return first ? `You have ${quoted(cell(first.title))} at that time, ${timeWords(first, zone, now).replace(/^.*?, .*?, /, dateOf(first.start, zone, now) === dateOf(next.start, zone, now) ? '' : '$&')}${others ? `, and ${others} more` : ''}.` : '';
  })());
  return looked.get(args);
}

// ---- The people of an event ----

/** Everybody to invite, with the address that their name has in the contacts. When a name fits two addresses, only the person can say which one is meant. @param {string[]} people @returns {Promise<string[]>} */
async function guests(people, here) {
  const out = [];
  for (const one of people.map((text) => text.trim())) {
    if (/@|^$/.test(one)) { out.push(one); continue; }
    const { found } = await everywhere(here.connections, (line) => line.contacts(one, here.signal)), all = [...new Map(found.flatMap(({ name, mails }) => mails.map((mail) => [mail, name]))).entries()];
    if (!found.length) no(`Not done. Nobody called ${quoted(cell(one))} is in the contacts. Ask the person for the mail address.`);
    if (!all.length) no(`Not done. ${quoted(cell(one))} is in the contacts, but without a mail address. Ask the person for it.`);
    if (all.length > 1) no(`Not done. ${quoted(cell(one))} fits ${all.length} addresses in the contacts: ${listed(all.map(([mail, name]) => `${cell(name, 60)} (${cell(mail, 100)})`), 6)}. Ask the person which one is meant, and then use the address.`);
    out.push(all[0][0]);
  }
  return out;
}
/** Their names in the contacts, for the card, and who else has the same first name. An address alone does not say that it is the wrong Lena. @param {string[]} addresses @returns {Promise<{ names: Map<string, string>, warning: string }>} */
async function calledBy(addresses, here) {
  const names = new Map(), twins = [], ANSWERED = 'The person answered: ', answers = (here.log?.rows(here.run.room) ?? []).filter(({ kind, json }) => kind === 'result' && json.name === 'ask_person' && json.text?.startsWith(ANSWERED)).map(({ json }) => json.text.slice(ANSWERED.length));
  const said = [...here.run.said, ...answers].join('\n').toLowerCase(), ask = async (words) => (await everywhere(here.connections, (line) => line.contacts(words, here.signal), SHORT).catch(() => ({ found: [] }))).found;
  const end = Date.now() + SHORT; // An address book that is slow must not keep the card away. The addresses stand on it anyway.
  for (const address of addresses.slice(0, MOST_PEOPLE)) {
    if (Date.now() > end) break;
    const key = address.toLowerCase(), name = cell((await ask(key)).find(({ mails }) => mails.includes(key))?.name ?? '', 60), [first] = name.split(' ');
    if (!name || /[@()]/.test(name)) continue; // A shared address book could hold somebody whose name looks like another address.
    names.set(key, name);
    if (first.length < 2 || said.includes(key) || (name !== first && said.includes(name.toLowerCase()))) continue;
    for (const other of await ask(first)) if (other.name.split(' ')[0].toLowerCase() === first.toLowerCase() && other.mails.length && !other.mails.includes(key)) twins.push(`${cell(other.name, 60)} (${cell(other.mails[0], 100)})`);
  }
  return { names, warning: twins.length ? `You also know ${listed([...new Set(twins)], 3)}.` : '' };
}
const withNames = (addresses, names) => addresses.map((one) => (names.has(one.toLowerCase()) ? `${names.get(one.toLowerCase())} (${one})` : one)).join(', ');
const joined = (...parts) => [...new Set(parts.filter(Boolean))].join(' ') || undefined;

/** Where a new event goes. Without a name: the first calendar that can be changed. */
async function placeFor(wanted, here, says = '') {
  // Side by side: one that says nothing may not hold up the calendar that is meant. Without a name it stays the first one, and never another because that one is silent.
  const all = connected(here.connections, 'draft'), looks = await Promise.allSettled(all.map((one) => askOne(here.connections, all, one, async (line) => { const { calendars, me } = await line.places(here.signal); return calendars.filter((calendar) => calendar.write).map((calendar) => ({ one, line, calendar, me })); })));
  const places = looks.flatMap(({ value }) => value ?? []), named = wanted && places.find(({ calendar }) => calendar.name.toLowerCase() === wanted.toLowerCase()), silent = !named && looks.find(({ reason, value }) => reason || (!wanted && value.length))?.reason;
  if (silent) throw silent;
  return (wanted ? named : places[0]) ?? no(places.length ? `${says}There is no calendar with that name that can be changed. There ${places.length > 1 ? 'are' : 'is'}: ${listed(places.filter(({ calendar }) => !calendar.shared).map(({ calendar }) => quoted(calendar.name)), 8)}.` : `${says}There is no calendar here that can be changed.`);
}

/** The rule for a new event. */
async function addRule(args, here) {
  const { people: wished = [], calendar: wanted, action, id, day, ...given } = args, { title, start, ...event } = clean(given), people = await guests(wished, here);
  if (!title || !start) no('Not added. It needs a title and a start.');
  const { apart, write } = await lib(), zone = zoneOf(here);
  const { one, line, calendar, me } = await placeFor(wanted, here, 'Not added. '), from = [...mineOf(one, me)].find((address) => /^[^\s@/]+@[^\s@/]+$/.test(address)), whole = { ...event, title, start, zone, ...(people.length && { people, organizer: from }) };
  const [{ value: next, error }] = await apart('lookAt', [{ text: write({ uid: 'new', ...whole }), zone }], { signal: here.signal });
  if (!next) no(error ?? 'Not added. Repeating like this it is on no day at all.');
  const found = { action: 'add', one, line, calendar, event: whole, next }, rows = rowsOf(next, zone, here), odd = await atThatTime(args, next, here, zone), same = JSON.stringify([calendar.address, whole]);
  // What goes into a calendar that others can see is read there at once. So a standing order writes only a name and a time into it, and everything else asks.
  const isBare = !calendar.seen || (title.length <= 60 && !event.notes && !event.where), warning = joined(odd, borrowed(textOf(whole), here));
  if (!people.length) return { level: 'ask', found, same, ...(isBare && { act: { kind: 'calendar', action: 'add', calendar: calendar.address } }), card: { about: 'calendar', title: `Add ${quoted(title)} to ${calendar.shared ? `the calendar ${quoted(cell(calendar.name, 60))}` : 'your calendar'}?`, exact: rows.join('\n'), detail: `${calendar.shared ? '' : `It goes into ${calendar.name}. `}${calendar.seen ? `${SEEN} ` : ''}Nobody is invited.`, warning } };
  if (one.may !== 'send') return refuse(`Not added. Beeko may change this calendar, but not invite anybody. ${INVITE} Without people it can be added now.`);
  if (!from) return refuse('Not added. Beeko does not know the mail address of the person in this calendar, so it cannot invite anybody. Without people it can be added.');
  if (!await using(here.connections, one, (open) => open.invites(calendar, here.signal))) return refuse('Not added. This calendar service does not write to people, so nobody would hear of the invitation. Add it without people, and offer to write them a mail.');
  const rule = await inviteRule({ from, to: people, title, text: rows.join('\n') }, here);
  if (rule.level === 'refuse') return rule;
  const { names, warning: twins } = await calledBy(people, here);
  return { ...rule, found, same, card: { ...rule.card, warning: joined(odd, twins, rule.card.warning), ...(calendar.seen && { detail: `${SEEN} ${rule.card.detail}` }), title: `Invite ${people.length > 1 ? `${people.length} people` : people[0]} to ${quoted(title)}?`, exact: [...rows, row('Invites', withNames(people, names))].join('\n') } };
}
/** The one rule for everything that leaves in the name of the person, see rules.js. */
async function inviteRule(what, here) {
  const { line } = here.connections.has('mail') ? await here.connections.first('mail') : { line: { wroteTo: async () => false } };
  return sendRule({ kind: 'invitation', ...what }, knows(here, line), here);
}

/** Somebody was faster. When the person has seen the card already, they decide. @returns {Promise<string>} what the AI is told */
async function wasFaster(line, address, here) {
  const { name = 'Somebody', at } = await line.who(address, here.signal).catch(() => ({})), minutes = at && Math.max(1, Math.round((Date.now() - at) / 60_000));
  const { answered, text } = await here.ask({ question: `${name} changed this appointment ${!minutes || minutes > 59 ? 'in the meantime' : minutes === 1 ? 'a minute ago' : `${minutes} minutes ago`}. Look again?`, options: ['Look again', 'Skip'] });
  if (answered && /^look/i.test(text)) return 'Not done yet. Somebody changed this event in the meantime, and the person wants you to look again. Look with calendar_list, say what is different now, and only then try again with the new id.';
  return `Not done. Somebody changed this event in the meantime.${answered ? ` The person answered: ${brief(text)}` : ' Tell the person.'}`;
}

/** The rule for changing or removing an event that is there. */
async function changeRule(args, here) {
  const { action, id, day, people: wished = [], calendar: _, ...given } = args, { connections, signal } = here, zone = zoneOf(here), clock = here.clock.now(), { apart, isSame } = await lib();
  const seen = ids.get(id) ?? no('That is not the id of an event, or an old one. Take it from calendar_list.'), one = connected(connections).find((item) => item.id === seen.one) ?? no('That calendar is not connected any more.');
  if (one.may === 'read') return refuse('Not done. Beeko may only read this calendar. The person can allow it to change something under Connections in the app.');
  const { address } = seen, change = clean(given), removes = action === 'remove', answers = action === 'answer', people = removes || answers ? [] : await guests(wished, here);
  if (!removes && !answers && !Object.keys(change).length && !people.length) no(NOTHING);
  return using(connections, one, async (line) => {
    const { calendars, me } = await line.places(signal), calendar = calendars.find((item) => address.startsWith(item.address)), floats = calendar?.zone, mine = mineOf(one, me), from = [...mine].find((item) => /^[^\s@/]+@[^\s@/]+$/.test(item));
    const { text, etag } = await line.get(address, signal).catch((error) => (error.status === 404 ? no('That event is not there any more. Look with calendar_list.') : Promise.reject(error)));
    if (!isSame(seen.etag, etag)) {
      if (shown.has(args)) return refuse(await wasFaster(line, address, here));
      const [{ value }] = await apart('lookAt', [{ text, day: seen.day, zone, floats }], { signal });
      return { level: 'free', found: { result: { ok: false, text: `Not done. Somebody changed this event after you looked. ${value ? `Now it is:\n${lineOf({ ...value, one: one.id, address, etag }, zone, { notes: true })}\nSee whether it still fits, and use the new id.` : 'It is not on that day any more. Look with calendar_list.'}`, done: 'Did not change it, somebody else did', outside: 'the calendar, where others can write invitations', seen: 'your calendar' } } };
    }
    if (calendar && !calendar.write) return refuse('Not done. The person may only read this calendar. It belongs to somebody else.');
    const more = { ...change, ...(people.length && { people, organizer: from }) }, [{ value, error }] = await apart('plan', [{ text, day, of: seen.day, change: removes || answers ? undefined : more, zone, floats }], { signal });
    if (error) no(error);
    const { now, next, only, day: which, people: there, hosts } = value;
    if (!now) no('That day is not there. Take it from calendar_list.');
    if (answers) return answerRule(args, { one, line, address, etag, text, now, only, which, calendar, mine, floats, zone }, here);
    const theirs = hosts.some((host) => !mine.has(host)); // The person can take it out of their own calendar, also when it was cancelled. Everything else belongs to whoever invited.
    if (theirs && !(removes && (!only || only === 'all'))) return refuse(`Not done. Somebody else organises this event, so nobody but them can change it. With action answer Beeko can say yes, maybe or no to the invitation${removes ? ', also for one day' : ''}.`);
    if (theirs && here.run.job) return refuse('Not done. A scheduled run does not answer for the person. Tell them what you suggest.');
    if (!removes && !next) no('Not changed. Repeating like this it is on no day at all.');
    const rows = removes ? rowsOf(now, zone, here) : changesOf(now, next, zone, here), others = theirs ? [] : there.filter((who) => !mine.has(who)), fresh = people.filter((who) => !others.includes(who.toLowerCase())), all = [...others, ...fresh];
    if (!rows.length && !fresh.length) return { level: 'free', found: { result: { ok: true, known: true, text: 'It is so already. Nothing was changed.', done: 'It was so already' } } };
    const tells = all.length > 0 && await line.invites(calendar ?? { address: new URL('.', address).href }, signal);
    const found = { action, one, line, address, etag, now, next, only, which, change: { ...more, zone, ...(floats && { floats }), ...(only === 'all' && { of: now.day }) }, floats, writes: all, tells, text };
    // The rows are in it too: when a phone in another time zone writes meanwhile, 16:00 would be another moment than the one on the card.
    const same = hash(text) + JSON.stringify([more, action, only, which, all, zone, rows]), odd = !removes && (change.start !== undefined || change.end !== undefined) ? await atThatTime(args, next, here, zone, now.uid) : '';
    const on = only === 'one' ? ` only on ${dateOf(now.start, zone, clock)}` : only === 'after' ? ` on ${dateOf(now.start, zone, clock)} and all after it` : only === 'all' ? ' on all days' : '';
    const { names, warning: twins } = fresh.length ? await calledBy(fresh, here) : { names: new Map(), warning: '' };
    const card = {
      about: 'calendar', title: `${removes ? 'Remove' : 'Change'} ${quoted(now.title)}${on}?`, exact: [...rows, only && row('Which', WHICH[only]), theirs && row('Invited by', hostOf(now)), fresh.length && row('Invites', withNames(fresh, names)), others.length && row('Hear of it', others.join(', '))].filter(Boolean).join('\n'),
      warning: joined(odd, twins, !removes && borrowed(textOf(change), here, { known: textOf(now) })), detail: `${calendar?.seen ? `${SEEN} ` : ''}${theirs && !now.cancelled ? 'Whoever invited you may hear that you do not come. ' : ''}${removes ? KEPT : `Now it is on ${timeWords(now, zone, clock)}.`}`,
    };
    shown.add(args);
    if (!all.length) return { level: 'ask', found, same, card };
    if (one.may !== 'send') return refuse(`Not done. ${others.length ? 'Other people are part of this event, and the calendar service would write to them.' : 'Beeko may change this calendar, but not invite anybody.'} ${INVITE}`);
    if (here.run.job) return refuse('Not done. A scheduled run does not write to other people. Tell the person what you suggest.');
    if (all.length > MOST_PEOPLE) return refuse(`Not done. That would write to ${all.length} people, and ${MOST_PEOPLE} is the most.`);
    if (!fresh.length) return { level: 'serious', found, same, card: { ...card, detail: `${card.detail} ${tells ? 'Your calendar service writes to them, and that cannot be taken back.' : 'This calendar service may not write to them.'}` } };
    if (!from) return refuse('Not done. Beeko does not know the mail address of the person in this calendar, so it cannot invite anybody.');
    if (!tells) return refuse('Not done. This calendar service does not write to people, so nobody would hear of the invitation. Offer to write them a mail.');
    const rule = await inviteRule({ from, to: fresh, title: now.title, text: card.exact, known: [textOf(now), ...others].join('\n') }, here);
    return rule.level === 'refuse' ? rule : { ...rule, found, same, card: { ...rule.card, warning: joined(card.warning, rule.card.warning), title: rows.length ? card.title : `Invite ${fresh.length > 1 ? `${fresh.length} people` : fresh[0]} to ${quoted(now.title)}${on}?`, exact: card.exact, detail: `${card.detail} ${rule.card.detail}` } };
  });
}

// ---- Answering an invitation ----

const ANSWERS = { yes: ['ACCEPTED', 'Accept', 'Accepted'], maybe: ['TENTATIVE', 'Answer "maybe" to', 'Answered "maybe" to'], no: ['DECLINED', 'Decline', 'Declined'] }, SAID = { accepted: 'yes', tentative: 'maybe', declined: 'no' };
/** The rule for saying yes, maybe or no to somebody else. It goes only to the one who invited, so it needs no right to invite. */
async function answerRule(args, { one, line, address, etag, text, now, only, which, calendar, mine, floats, zone }, here) {
  const { says } = args, { signal } = here, { apart } = await lib(), host = now.organizer, [wanted, verb] = ANSWERS[says] ?? no('Not answered. Say yes, maybe or no.');
  if (!host || mine.has(host)) return refuse('Not answered. Nobody else organises this event, so there is no invitation to answer. Use change or remove.');
  if (here.run.job) return refuse('Not done. A scheduled run does not answer for the person. Tell them that the invitation waits.');
  if (only === 'after') no('An invitation is answered for one day or for all of them. Leave out "and after".');
  if (now.cancelled) no(`Not answered. ${hostOf(now)} has cancelled this event.`);
  const [{ value, error }] = await apart('answered', [{ text, says: wanted, me: [...mine], day: only === 'one' ? which : undefined, zone, floats }], { signal });
  if (error) no(error);
  if (value.known) return { level: 'free', found: { result: { ok: true, known: true, text: `The person has answered ${says} already. Nothing was changed.`, done: 'It was answered already' } } };
  const tells = await line.invites(calendar ?? { address: new URL('.', address).href }, signal), rows = [...rowsOf(now, zone, here), only && row('Which', WHICH[only]), row('Invited by', hostOf(now))].filter(Boolean);
  shown.add(args);
  return {
    level: 'ask', found: { action: 'answer', one, line, address, etag, now, only, which, says, written: value.text, floats, tells }, same: hash(text) + JSON.stringify([says, only, which, zone, rows]),
    card: {
      about: 'calendar', title: `${verb} the invitation to ${quoted(now.title)}${only === 'one' ? ` only on ${dateOf(now.start, zone, here.clock.now())}` : ''}?`, exact: rows.join('\n'),
      detail: tells ? 'Your calendar service tells them your answer.' : 'This calendar service does not say that it writes to people, so they may not hear of your answer.', warning: says === 'no' ? undefined : joined(await atThatTime(args, now, here, zone, now.uid)),
    },
  };
}

// ---- Putting back what was removed ----

const KEPT = 'A copy stays on your server for 30 days, so Beeko can put it back.', OLD = /^old-[0-9a-f]{12}$/, fileOf = (id) => `${id}.json`;
/** Keeps the file as it was, before anything is removed. left: a print of what stands there afterwards, or null. */
function keepOld(id, what, here) { try { writePrivate(here.store.path('replaced', fileOf(id)), JSON.stringify(what)); } catch (error) { console.error('Could not keep a copy of an event:', error.code ?? error.message); no('Not removed, because no copy of it could be kept on your server. Is its disk full?'); } }
const oldOne = (id, here) => { try { return JSON.parse(readFileSync(here.store.path('replaced', fileOf(id)), 'utf8')); } catch { return null; } };
/** What was removed in the last 30 days, the newest first. */
function oldOnes(here) {
  let names = []; try { names = readdirSync(here.store.path('replaced')); } catch { /* Nothing was replaced yet. */ }
  return names.map((name) => name.replace(/\.json$/, '')).filter((id) => OLD.test(id)).map((id) => ({ id, ...oldOne(id, here) })).filter(({ at }) => at).sort((a, b) => b.at - a.at);
}
/** The rule for putting it back, exactly as it was, and only when nobody has done something there since. */
async function restoreRule({ id = '' }, here) {
  const { apart } = await lib(), zone = zoneOf(here), clock = here.clock.now(), { signal } = here, old = OLD.test(id) ? oldOne(id, here) : null;
  if (!old) { const all = oldOnes(here); no(all.length ? `Which one? These were removed in the last 30 days:\n${all.slice(0, 20).map((one) => `${cell(one.title)}, ${one.when} | id ${one.id}`).join('\n')}` : 'Nothing was removed in the last 30 days, or its copy is gone.'); }
  const one = connected(here.connections).find((item) => item.id === old.one) ?? no('That calendar is not connected any more.');
  if (one.may === 'read') return refuse('Not done. Beeko may only read this calendar. The person can allow it to change something under Connections in the app.');
  return using(here.connections, one, async (line) => {
    const now = await line.get(old.address, signal).catch((error) => (error.status === 404 ? null : Promise.reject(error))), { calendars, me } = await line.places(signal), calendar = calendars.find((item) => old.address.startsWith(item.address));
    if (now?.text === old.text) return { level: 'free', found: { result: { ok: true, known: true, text: 'It is back already. Nothing was changed.', done: 'It was back already' } } };
    if ((now ? hash(now.text) : null) !== old.left) no('Not put back. Somebody has changed this event since then. Look with calendar_list, and change or add what is missing.');
    const [{ value, error }] = await apart('plan', [{ text: old.text, day: old.day, zone, floats: calendar?.zone }], { signal });
    const { now: event, only, people } = value ?? no(error), others = event.organizer && !mineOf(one, me).has(event.organizer) ? [] : people.filter((who) => !mineOf(one, me).has(who)), rows = [...rowsOf(event, zone, here), only && row('Which', WHICH[old.only ?? 'all']), others.length && row('Hear of it', others.join(', '))].filter(Boolean);
    if (others.length && one.may !== 'send') return refuse(`Not done. Other people are part of this event, and the calendar service would write to them. ${INVITE}`);
    if (others.length && here.run.job) return refuse('Not done. A scheduled run does not write to other people. Tell the person what you suggest.');
    const text = others.length ? (await apart('again', [{ text: old.text }], { signal }))[0].value : old.text;
    return {
      level: others.length ? 'serious' : 'ask', found: { action: 'restore', one, line, address: old.address, etag: now?.etag, now: event, text, floats: calendar?.zone, day: old.day, writes: others, tells: true }, same: JSON.stringify([id, old.address, now?.etag, rows]),
      card: { about: 'calendar', title: `Put ${quoted(event.title)} back into ${calendar && !calendar.shared ? 'your calendar' : 'the calendar'}?`, exact: rows.join('\n'), detail: `${calendar?.seen ? `${SEEN} ` : ''}You removed it on ${dateOf(new Date(old.at), zone, clock)}.${others.length ? ' Your calendar service writes to them, and that cannot be taken back.' : ''}` },
    };
  });
}

/** What the service says about the letters it wrote. */
function letters(event, writes, tells = true) {
  if (!writes?.length) return '';
  if (!tells) return ' This calendar service does not say that it writes to people. The others may not know of it.';
  const lost = event.people.filter(({ address, sent }) => writes.some((one) => one.toLowerCase() === address) && /^[345]/.test(sent)).map(({ address }) => address), known = event.people.some(({ sent }) => sent);
  return lost.length ? ` The calendar service could not reach ${listed(lost, MOST_PEOPLE)}. Tell the person.` : known ? ' The calendar service has written to them.' : ' The calendar service writes to them. It did not say whether that worked.';
}

/** @type {ToolBody} */
export const calendarChange = {
  name: 'calendar_change', verb: 'writing', changes: true, seconds: 90, where: 'web', works: works('calendar', 'draft'),
  title: ({ action, title, id }) => { const name = title ?? ids.get(id)?.title, what = name ? quoted(cell(name)) : 'an event'; return action === 'answer' ? `Answering the invitation to ${what}` : action === 'restore' ? `Putting ${what} back into the calendar` : `${{ add: 'Adding', change: 'Changing', remove: 'Removing' }[action]} ${what} in the calendar`; },
  about: ({ id, title }) => ids.get(id)?.address ?? id ?? title,
  rule: (args, here) => (args.action === 'add' ? addRule(args, here) : args.action === 'restore' ? restoreRule(args, here) : changeRule(args, here)),
  async run(args, here) {
    const { result, action, one, line, calendar, event, address, etag, now, only, which, change, writes, tells, next, text: old, written, says, day } = here.rule.found, { signal } = here;
    if (result) return result;
    const { apart } = await lib(), zone = zoneOf(here), clock = here.clock.now();
    /** Looks at what is there now, because only that counts. */
    const back = async (at, how) => {
      const { text, etag: mark } = await line.get(at, signal), [{ value }] = await apart('lookAt', [{ text, zone, floats: here.rule.found.floats, ...how }], { signal });
      return value ? { ...value, one: one.id, address: at, etag: mark } : no('The calendar took it, but it is not there. Look with calendar_list.');
    };
    const did = (at, there, more) => [[at, { one: one.id, title: there.title, start: there.start.getTime(), day: there.day, floats: here.rule.found.floats, ...more }]];
    return using(here.connections, one, async () => {
      if (action === 'add') {
        const { address: at } = await line.add(calendar, event, signal), there = await back(at);
        return { ok: true, did: did(at, there), text: `Added to ${calendar.shared ? 'the calendar' : cell(calendar.name, 60)}.${letters(there, event.people)}\n${lineOf(there, zone)}`, done: `Added ${quoted(cell(event.title))}, ${timeWords(there, zone, clock)}` };
      }
      if (action === 'restore') {
        await line.put(address, old, etag, signal).catch((error) => (error.changed ? no('Not put back. Somebody changed this event in the meantime. Look with calendar_list.') : Promise.reject(error)));
        forget(address);
        const there = await back(address, { day });
        return { ok: true, did: did(address, there), text: `It is back.${letters(there, writes, tells)}\n${lineOf(there, zone)}`, done: `Put ${quoted(cell(there.title))} back, ${timeWords(there, zone, clock)}`, outside: 'the calendar, where others can write invitations', seen: 'your calendar' };
      }
      if (action === 'answer') {
        try { await line.put(address, written, etag ?? '*', signal); } catch (error) { if (!error.changed) throw error; return { ok: false, text: await wasFaster(line, address, here), done: 'Did not answer, somebody changed it' }; }
        forget(address);
        const there = await back(address, only === 'one' ? { day: which } : {}), what = `${ANSWERS[says][2]} the invitation to ${quoted(cell(now.title))}`;
        return { ok: true, did: did(address, there), text: `${what}.${tells ? ' The calendar service tells them.' : ' This calendar service does not say that it writes to people, so they may not hear of it.'}`, done: what };
      }
      const removes = action === 'remove', keep = removes && { one: one.id, address, text: old, title: now.title, when: timeWords(now, zone, clock), at: clock, day: which, only }, copy = `old-${hash(JSON.stringify(keep)).slice(0, 12)}`, done = `${removes ? 'Removed' : 'Changed'} ${quoted(cell(now.title))}`;
      let at = address;
      if (removes) keepOld(copy, { ...keep, left: '' }, here); // Before anything is gone. What stands there afterwards is only known afterwards.
      try {
        if (only === 'after') at = (await line.split(address, etag, removes ? { ...change, gone: true } : change, which, signal)).address ?? address;
        else if (removes && only !== 'one') await line.remove(address, etag, signal);
        else await line.change(address, etag, removes ? { ...change, gone: true } : change, only === 'one' ? which : undefined, signal);
      } catch (error) {
        if (!error.changed) throw error;
        return { ok: false, text: await wasFaster(line, address, here), done: 'Did not change it, somebody else did' };
      }
      forget(address);
      if (removes) { const rest = !only || only === 'all' ? null : hash((await line.get(address, signal)).text); try { keepOld(copy, { ...keep, left: rest }, here); } catch { /* It cannot be put back by itself then, and saying so comes when somebody wants it. */ } }
      if (removes) return { ok: true, did: did(address, now, { gone: true }), text: `Removed${{ one: ' that day', after: ' that day and all after it', all: ' all of them' }[only] ?? ''}.${!writes.length ? '' : tells ? ' The calendar service tells the others.' : letters(now, writes, tells)} To put it back within 30 days: calendar_change with action restore and id ${copy}.`, done };
      const there = await back(at, only === 'one' ? { day: which } : only === 'all' && next.nth === now.nth ? { nth: now.nth } : {});
      return { ok: true, did: did(at, there), text: `Changed.${letters(there, writes, tells)} Now it is:\n${lineOf(there, zone)}`, done: `${done}, ${timeWords(there, zone, clock)}`, outside: 'the calendar, where others can write invitations', seen: 'your calendar' };
    });
  },
  async check(address, { one: id, title, start, day, floats, gone }, here) {
    const { apart } = await lib(), zone = zoneOf(here), line = await here.connections.line(here.connections.one(id)), name = quoted(cell(title));
    const file = await line.get(address, here.signal).catch((error) => (error.status === 404 ? null : Promise.reject(error))), [{ value: now }] = file ? await apart('lookAt', [{ text: file.text, day, zone, floats }], { signal: here.signal }) : [{}];
    if (gone) return now && !(day && !now.day) ? { ok: false, text: `${name} is still in your calendar` } : { ok: true, text: `${name} is gone from your calendar` };
    if (!now) return { ok: false, text: `${name} is not in your calendar` };
    return { ok: now.start.getTime() === start ? true : null, text: `${name} is on ${timeWords(now, zone, here.clock.now())}` };
  },
  /** A standing order may add to one calendar. It invites nobody, and it changes nothing that is there. */
  async right(row, here) {
    const [, wanted] = /^add (?:events?|appointments?) to (.+)$/i.exec(row) ?? [];
    if (!wanted) return null;
    const { calendar } = await placeFor(wanted, here), name = calendar.shared ? quoted(cell(calendar.name, 60)) : cell(calendar.name, 60), only = calendar.seen ? ', only a name and a time' : '';
    return {
      act: { kind: 'calendar', action: 'add', calendar: calendar.address }, says: `Add events to the calendar ${name}${only}, without inviting anybody${only && `. ${SEEN.slice(0, -1)}`}`, did: `Added an event to the calendar ${name}`,
      how: `calendar_change with action add and calendar ${JSON.stringify(calendar.name)}, ${only ? 'with a title and a time only, without notes, place and people' : 'without people'}`,
    };
  },
};

// ---- For the rounds, without AI ----

/** A name for one appointment on one day that is good for later: its day, its time, and a print of the appointment and of the day it is in its row. A row that was moved has other days, and is still the same appointment. */
const nameOf = (event, zone) => { const [day, time] = event.start.toLocaleString('sv-SE', { timeZone: zone }).split(' '); return `${day}${event.whole ? '' : `T${time.slice(0, 5)}`}.${printsOf(event)}`; };
const printsOf = ({ one, uid, day = '' }) => hash(`${one} ${uid}`).slice(0, 8) + hash(`${one} ${uid} ${day}`).slice(0, 8);
/** Everything between two days, with whose it is. missing and broken: what nobody could look into. silent: those of them that are a whole connection. */
async function lookAt({ connections }, from, to, { zone, signal }) {
  const closed = connections.all('calendar').find(({ problem }) => problem);
  if (closed) no(closed.problem);
  const missing = []; let broken = 0;
  const { found, missing: silent } = await everywhere(connections, async (line, one) => { const { me } = await line.places(signal), mine = mineOf(one, me), events = await line.events({ from, to, zone, signal }); missing.push(...events.missing ?? []); broken += events.broken ?? 0; return events.map((event) => ({ ...event, one: one.id, invited: Boolean(event.organizer) && !mine.has(event.organizer), says: event.people.find(({ address }) => mine.has(address))?.says, others: event.people.filter(({ address }) => !mine.has(address)) })); });
  return Object.assign(found.sort((a, b) => a.start - b.start), { broken, silent, missing: [...silent, ...missing] });
}
const MOST_NOTES = 4000;
/** A print of what the person sees. When it is another one at the answer, they see it again first. */
const printOf = (event) => hash(JSON.stringify([event.title, event.start.getTime(), event.end.getTime(), event.where, event.notes, event.rule, event.organizer, event.cancelled])).slice(0, 32);
const YOURS = { accepted: 'Accepted', tentative: 'Maybe', declined: 'Declined' };
/** One appointment for the screen of the phone, without the AI. It may have been moved since it got its name. @param {import('../server.js').Parts} parts @param {string} name */
export async function showEvent(parts, name, signal) { return sheetOf(await seek(parts, name, signal), parts, signal); }
async function seek(parts, name, signal) {
  const zone = zoneOf(parts), now = parts.clock.now(), day = Date.parse(name.slice(0, 10)), print = name.slice(-16), find = async (from, to) => { const all = await lookAt(parts, new Date(from), new Date(to), { zone, signal }); return all.find((event) => printsOf(event) === print) ?? all.find((event) => printsOf(event).startsWith(print.slice(0, 8))); };
  return (day && (await find(day - DAY, day + 2 * DAY) ?? await find(now - DAY, now + AHEAD))) || no('That appointment is no longer there.');
}
async function sheetOf(event, parts, signal) {
  const zone = zoneOf(parts), now = parts.clock.now(), one = parts.connections.one(event.one), asks = event.invited && !event.cancelled && Boolean(event.says), can = asks && one?.may !== 'read';
  const tells = !can || await parts.connections.line(one).then((line) => line.invites({ address: new URL('.', event.address).href }, signal)).catch(() => null); // Only a clear no is worth a word.
  const note = !asks ? '' : !can ? 'Beeko may only read this calendar. To answer from here, allow it to change something under Connections.' : [event.rule && 'Your answer counts for all of them.', tells === false && 'This calendar service does not say that it writes to people, so they may not hear of your answer.'].filter(Boolean).join(' ');
  const more = event.notes.length - MOST_NOTES, people = event.others.map((who) => who.name || who.address);
  const rows = [['When', timeWords(event, zone, now)], ['Where', event.where], ['Repeats', repeatWords(event.rule)], ['Invited by', event.invited && hostOf(event)], ['Your answer', asks && (YOURS[event.says] ?? 'Not given yet')], ['With', people.length && listed(people, MOST_PEOPLE)], ['Calendar', event.calendar]];
  return { title: event.title, rows: rows.flatMap(([label, text]) => (text ? [{ label, text: cell(String(text), 400) }] : [])), ...(event.notes.trim() && { text: event.notes.slice(0, MOST_NOTES).trim() }), ...(more > 0 && { more }), ...(event.cancelled && { warn: 'It was cancelled.' }), ...(can && { mark: printOf(event), ...(SAID[event.says] && { says: SAID[event.says] }) }), ...(note && { note }) };
}
/** Yes, maybe or no to an invitation, right from the screen that shows it. The AI has no part in it. Only the answer changes, and only when the invitation is still what the person saw.
 *  @param {import('../server.js').Parts} parts @param {{ event: string, says: 'yes'|'maybe'|'no', mark: string }} wanted @returns {Promise<{ thing: any, title?: string }>} title: of what was answered */
export async function answerEvent(parts, { event: name, says, mark }, signal) {
  const event = await seek(parts, name, signal), one = parts.connections.one(event.one), { apart } = await lib(), zone = zoneOf(parts), changed = async () => ({ thing: { ...await showEvent(parts, name, signal), warn: 'This appointment was changed a moment ago. Look at it again before you answer.' } });
  if (one.may === 'read') no('Beeko may only read this calendar. You can change that under Connections.');
  if (!event.invited || event.cancelled || printOf(event) !== mark) return changed();
  return using(parts.connections, one, async (line) => {
    const { me } = await line.places(signal), { text, etag } = await line.get(event.address, signal), [{ value, error }] = await apart('answered', [{ text, says: ANSWERS[says][0], me: [...mineOf(one, me)], zone }], { signal });
    if (error) no('This invitation does not name you with an address that Beeko knows. Answer in the mail that brought it.');
    if (!value.known) try { await line.put(event.address, value.text, etag ?? '*', signal); } catch (problem) { if (problem.changed) return changed(); throw problem; }
    return { thing: await showEvent(parts, name, signal), title: cell(event.title) };
  });
}
/** What others did in the calendar, and the day of the person. Every line stands alone. @param {import('../server.js').Parts} parts @returns {any[]} see itself/sources.js */
export const sources = (parts) => {
  const { connections, log } = parts;
  if (!connections.all('calendar').length) return [];
  const look = (from, to, how) => lookAt(parts, from, to, how);
  return [{
    name: 'calendar', asks: true,
    async news({ now, zone = 'UTC', signal }) {
      const old = log.state('calendar:known', null), all = connected(connections), marks = await Promise.allSettled(all.map((one) => askOne(connections, all, one, (line) => line.marks(signal)))), silent = marks.filter(({ reason }) => reason);
      if (all.length && silent.length === all.length) throw silent[0].reason;
      const mark = hash(marks.map(({ value }, index) => `${all[index].id} ${value}`).join('\n')), recent = (old?.news ?? []).filter(({ at, connection }) => now - at < DAY && connections.one(connection)), told = () => recent.map(({ at, ...item }) => item);
      if (!silent.length && old?.mark === mark && now - old.at < DAY / 4) return told();
      const events = {}, seen = await look(new Date(now), new Date(now + AHEAD), { zone, signal }), isWhole = !silent.length && !seen.silent.length;
      if (!old && !isWhole) return told(); // What is there from before would look new as soon as the silent one answers.
      for (const event of seen) if (event.invited) (events[hash(event.uid).slice(0, 16)] ??= []).push(event);
      const kept = (event) => [event.start.getTime(), event.end.getTime(), event.day ?? '', event.cancelled];
      const words = ([start, end], whole) => timeWords({ start: new Date(start), end: new Date(end), whole }, zone, now), add = (id, text, event) => recent.push({ at: now, id: `${event.one}/${id}`, connection: event.one, open: { event: nameOf(event, zone) }, level: 'ask', text: cell(text, 240), what: `Invitations from ${cell(event.organizer, 80)}`, about: event.organizer, seen: `an invitation from ${cell(event.organizer, 80)}` });
      if (old) for (const [uid, days] of Object.entries(events)) {
        const before = old.events[uid], [first] = days, title = quoted(cell(first.title));
        if (!before) { if (first.says === 'needs-action' && !first.cancelled) add(`${uid} new`, `${hostOf(first)} invites you to ${title}: ${words(kept(first), first.whole)}${first.rule ? `, ${repeatWords(first.rule)}` : ''}${first.where ? `, ${first.where}` : ''}`, first); continue; }
        const same = days.filter(({ day = '' }) => before.some((one) => one[2] === day)), pairs = same.length ? same.map((event) => [before.find((one) => one[2] === (event.day ?? '')), event]) : [[before.find(([start]) => start > now) ?? before.at(-1), first]]; // When all days were moved, each has another name.
        for (const [was, event] of pairs.filter(([one, event]) => one[0] !== event.start.getTime() || one[1] !== event.end.getTime() || one[3] !== event.cancelled).slice(0, 3)) {
          const is = kept(event), day = event.start.getTime();
          add(`${uid} ${is.join(' ')}`, event.cancelled ? `${title} on ${words(is, event.whole)} is cancelled` : dateOf(new Date(was[0]), zone, now) === dateOf(event.start, zone, now) && !event.whole ? `${title} moved from ${clockOf(new Date(was[0]), zone)} to ${clockOf(event.start, zone)} ${dateOf(event.start, zone, now) === dateOf(new Date(now), zone, now) ? 'today' : `on ${dateOf(event.start, zone, now)}`}${was[1] - was[0] === is[1] - is[0] ? '' : `, until ${clockOf(event.end, zone)}`}` : `${title} moved from ${words(was, event.whole)} to ${words([day, is[1]], event.whole)}`, event);
        }
      }
      if (connected(connections).length) log.setState('calendar:known', { mark: isWhole ? mark : '', at: now, events: { ...(!isWhole && old.events), ...Object.fromEntries(Object.entries(events).map(([uid, days]) => [uid, days.slice(0, 70).map(kept)])) }, // Nobody knows what became of those of the silent one, so they stay.
        news: recent });
      return told();
    },
    async brief({ now, zone = 'UTC', signal }) {
      const { wall } = await lib(), today = new Date(now).toLocaleDateString('sv-SE', { timeZone: zone }), midnight = startOf(today, zone, wall, 1), all = await look(new Date(now), new Date(now + AHEAD), { zone, signal });
      const lines = all.filter((event) => event.start < midnight && !event.cancelled && event.says !== 'declined').map((event) => ({ id: hash(`${event.uid} ${event.day ?? ''}`).slice(0, 16), open: { event: nameOf(event, zone) }, at: event.start.getTime(), text: cell(`${event.whole ? '' : `${clockOf(event.start, zone)} `}${event.title}${event.where ? `, ${event.where}` : ''}${event.whole ? ', the whole day' : ''}`, 240) }));
      // Each invitation has its own line, because each has its own answer. A tap opens it, and the answer is there.
      const open = all.filter((event) => event.invited && event.says === 'needs-action' && !event.cancelled).filter(({ uid }, at, those) => those.findIndex((other) => other.uid === uid) === at), first = open.slice(0, open.length > 3 ? 2 : 3), rest = open.length - first.length;
      // Without this the day could look emptier than it is.
      const gaps = [all.missing.length && `I could not look in: ${listed(all.missing.map((name) => cell(name, 60)), 4)}.`, all.broken && `${all.broken === 1 ? '1 entry' : `${all.broken} entries`} in your calendar could not be read.`].filter(Boolean).map((text) => ({ id: hash(text).slice(0, 16), text }));
      return [...lines, ...gaps, ...first.map((event) => ({ id: `invitation ${hash(event.uid).slice(0, 16)}`, needs: true, open: { event: nameOf(event, zone) }, text: cell(`${event.host || event.organizer} waits for your answer: ${quoted(cell(event.title))}, ${timeWords(event, zone, now)}`, 240) })), ...(rest ? [{ id: `invitations ${rest}`, needs: true, text: `${rest} more invitations wait for your answer.` }] : [])];
    },
  }];
};
