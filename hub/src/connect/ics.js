// What stands in the files of a calendar (iCalendar): on which days an appointment is, and changing it without losing what Beeko does not know.
// Anybody can send an invitation, and a rule like "every second, but only on 30 February" keeps a reader busy for ever. So the hub reads these files only in a thread of its own, with apart().
import { createHash } from 'node:crypto';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import ICAL from 'ical.js';
import { PlainError } from '../checks.js';

const DAY = 86_400_000, MOST_DAYS = 500, MOST_STEPS = 400_000; // As many as an appointment every hour has in 45 years.
const no = (text) => { throw new PlainError(text); };
export const tidy = (text, max = 200) => String(text ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, max);
/** The mail address of somebody in an event. iCloud names its own people with a path or a number there, and puts the address beside it. @param {any} who the line of the file */
const addressOf = (who) => { const value = String(who?.getFirstValue() ?? ''), beside = who?.getParameter('email'); return (/^mailto:/i.test(value) || !beside ? value.replace(/^mailto:/i, '') : String(beside)).trim().toLowerCase(); };

/** One appointment on one day. day: which one of a repeating event, by its first plan, such as 2027-01-04T18:00:00. rule: how it repeats. host: the name of the organizer. free: it stands there, but it takes no time. remind: so many minutes before it the devices of the person say so.
 *  @typedef {{ title: string, start: Date, end: Date, whole: boolean, where: string, notes: string, cancelled: boolean, free: boolean, remind?: number, repeats: boolean, day?: string, rule: string, uid: string, people: { address: string, name: string, says: string, sent?: string }[], organizer: string, host: string }} Day */
/** zone: where the person is. floats: the zone for a time without one, as the calendar says. @typedef {{ zone: string, floats?: string }} Clock */

// ---- Time zones, from what Node knows ----

const formats = new Map(), format = (zone, more) => { const key = `${zone} ${Object.keys(more)}`; if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat('en-US', { timeZone: zone, ...more })); return formats.get(key); };
const offsetAt = (zone, at) => { const text = format(zone, { timeZoneName: 'longOffset' }).formatToParts(at).find((part) => part.type === 'timeZoneName').value, [, sign, hours, minutes = 0] = /GMT(?:([+-])(\d+):(\d+))?/.exec(text); return hours ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) : 0; };
/** The moment when the clock on the wall shows this. */
export function wall(year, month, day, hour, minute, zone) {
  const guess = Date.UTC(year, month - 1, day, hour, minute), first = guess - offsetAt(zone, guess) * 60_000;
  return new Date(guess - offsetAt(zone, first) * 60_000);
}
/** What the clock on the wall shows at this moment. */
const shows = (at, zone) => { const local = new Date(at.getTime() + offsetAt(zone, at) * 60_000); return new ICAL.Time({ year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(), hour: local.getUTCHours(), minute: local.getUTCMinutes(), second: 0, isDate: false }); };
/** The description of a zone that a calendar file has to carry, for repeating events. Holds for zones with none or two changes a year, by the rule "the nth Sunday of a month". */
export function zoneText(zone, year, name = zone) {
  const changes = [], hours = (minutes) => `${minutes < 0 ? '-' : '+'}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, '0')}${String(Math.abs(minutes) % 60).padStart(2, '0')}`;
  for (let at = Date.UTC(year, 0, 1), was = offsetAt(zone, at); at < Date.UTC(year + 1, 0, 1); at += DAY) {
    if (offsetAt(zone, at + DAY) === was) continue;
    let [low, high] = [at, at + DAY];
    while (high - low > 60_000) { const middle = Math.floor((low + high) / 120_000) * 60_000; if (offsetAt(zone, middle) === was) low = middle; else high = middle; }
    const now = offsetAt(zone, high);
    changes.push({ local: new Date(high + was * 60_000), was, now }); was = now;
  }
  const part = (kind, start, was, now, rule = '') => `BEGIN:${kind}\r\nDTSTART:${start}\r\nTZOFFSETFROM:${hours(was)}\r\nTZOFFSETTO:${hours(now)}\r\n${rule}END:${kind}`;
  const only = offsetAt(zone, Date.UTC(year, 0, 1));
  const parts = changes.length !== 2 ? [part('STANDARD', '19700101T000000', only, only)] : changes.map(({ local, was, now }) => {
    const [month, day, weekday] = [local.getUTCMonth(), local.getUTCDate(), local.getUTCDay()], week = day + 7 > new Date(Date.UTC(year, month + 1, 0)).getUTCDate() ? -1 : Math.ceil(day / 7);
    // The rule starts in 1970, because a rule that starts this summer says nothing about the winter before it.
    const first = week < 0 ? new Date(Date.UTC(1970, month + 1, 0)) : new Date(Date.UTC(1970, month, 1 + 7 * (week - 1)));
    while (first.getUTCDay() !== weekday) first.setUTCDate(first.getUTCDate() + (week < 0 ? -1 : 1));
    const start = `${first.toISOString().slice(0, 10)}T${local.toISOString().slice(11, 19)}`.replace(/[-:]/g, '');
    return part(now > was ? 'DAYLIGHT' : 'STANDARD', start, was, now, `RRULE:FREQ=YEARLY;BYMONTH=${month + 1};BYDAY=${week}${WEEK[weekday]}\r\n`);
  });
  return `BEGIN:VTIMEZONE\r\nTZID:${name}\r\n${parts.join('\r\n')}\r\nEND:VTIMEZONE`;
}
const WEEK = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** The name of a zone as Node knows it. Some programs write "/citadel.org/20260101_1/Europe/Berlin". */
const known = (name) => name.replace(/^\/.*\/(?=\w+\/[\w+-]+$)/, '');
const zoneFrom = (name, year) => new ICAL.Component(ICAL.parse(`BEGIN:VCALENDAR\r\n${zoneText(known(name), year, name)}\r\nEND:VCALENDAR`)).getFirstSubcomponent('vtimezone');

const made = new Map();
/** A zone that no file describes, or null when nobody knows the name. */
function usual(name) {
  if (!made.has(name)) { try { made.set(name, new ICAL.Timezone(zoneFrom(name, new Date().getUTCFullYear()))); } catch { made.set(name, null); } }
  return made.get(name);
}

// ---- Reading ----

/** Opens a file: its events with their zones, and what a time in it means. @param {string} text @param {Clock} clock */
function open(text, { zone, floats = zone }) {
  const file = new ICAL.Component(ICAL.parse(text)), parts = file.getAllSubcomponents('vevent');
  const zones = new Map(file.getAllSubcomponents('vtimezone').map((part) => [part.getFirstPropertyValue('tzid'), new ICAL.Timezone(part)]));
  for (const part of parts) for (const prop of part.getAllProperties()) {
    const name = prop.getParameter('tzid');
    if (!name) continue;
    if (!zones.has(name)) zones.set(name, usual(name)); // Named in the file, but not described there.
    if (zones.get(name)) for (const value of prop.getValues()) if (value instanceof ICAL.Time) value.zone = zones.get(name);
  }
  const moment = (time) => (time.isDate ? wall(time.year, time.month, time.day, 0, 0, zone) // A whole day is one wherever the person is.
    : time.zone && time.zone !== ICAL.Timezone.localTimezone && time.zone.tzid !== 'floating' ? time.toJSDate() : wall(time.year, time.month, time.day, time.hour, time.minute, floats));
  const master = parts.find((part) => !part.getFirstProperty('recurrence-id'));
  return { file, parts, master, moment, zones };
}
/** So many minutes before the start the devices of the person say so. Nothing when there is no reminder that is counted from the start. */
function remindOf(component) {
  for (const alarm of component.getAllSubcomponents('valarm')) {
    const trigger = alarm.getFirstProperty('trigger'), before = trigger?.getFirstValue();
    if (before instanceof ICAL.Duration && trigger.getParameter('related') !== 'END' && before.toSeconds() <= 0 && !/^none$/i.test(alarm.getFirstPropertyValue('action') ?? '')) return Math.round(-before.toSeconds() / 60);
  }
  return undefined;
}
/** @returns {Day} */
function record({ component, attendees }, start, end, moment, { day, rule = '' } = {}) {
  const get = (name) => component.getFirstPropertyValue(name), remind = remindOf(component);
  return {
    title: tidy(get('summary')) || '(no title)', start: moment(start), end: moment(end), whole: start.isDate, where: tidy(get('location')), notes: String(get('description') ?? '').slice(0, 2000), cancelled: get('status') === 'CANCELLED', free: get('transp') === 'TRANSPARENT', ...(remind !== undefined && { remind }), repeats: Boolean(day), rule, uid: String(get('uid') ?? ''),
    ...(day && { day }), organizer: addressOf(component.getFirstProperty('organizer')), host: tidy(component.getFirstProperty('organizer')?.getParameter('cn'), 60),
    people: attendees.map((who) => ({ address: addressOf(who), name: tidy(who.getParameter('cn'), 60), says: String(who.getParameter('partstat') ?? 'NEEDS-ACTION').toLowerCase(), ...(who.getParameter('schedule-status') && { sent: String(who.getParameter('schedule-status')) }) })),
  };
}
/** Goes through the days of a repeating event, from the first or from begin, until work(day, nth, details) gives something. details() costs far more than a step, so it is only asked for the days that matter. */
function through(master, exceptions, work, begin) {
  if (/^(SECONDLY|MINUTELY)$/.test(master.getFirstPropertyValue('rrule')?.freq)) no('Beeko cannot read this appointment. It repeats every minute or faster.'); // Nobody has one. It only keeps a reader busy.
  const event = new ICAL.Event(master, { exceptions }), steps = event.iterator(begin);
  for (let count = 0, next; (next = steps.next()); count++) {
    if (count >= MOST_STEPS) no('Beeko cannot read this appointment. It repeats too often.'); // An empty list would say that nothing is there.
    const found = work(next, count, () => event.getOccurrenceDetails(next)); if (found !== undefined) return found;
  }
  return undefined;
}
/** For a plain "every so many hours or days": its last time before this moment, or nothing when it has to be counted from the start. Nobody has to go through thirty years of hours for one day. */
function lastBefore(master, at) {
  const [rule, more] = master.getAllProperties('rrule').map((prop) => prop.getFirstValue()), start = master.getFirstPropertyValue('dtstart'), step = { HOURLY: DAY / 24, DAILY: DAY }[rule?.freq] * rule?.interval;
  if (!step || more || rule.count || Object.keys(rule.parts).length || master.hasProperty('rdate') || (start.isDate && step % DAY)) return undefined;
  const first = Date.UTC(start.year, start.month - 1, start.day, start.hour), steps = Math.floor((at.getTime() - first) / step); // By the clock on the wall, as the rule counts.
  if (!(steps > 0)) return undefined;
  const day = new Date(first + steps * step), time = start.clone();
  time.resetTo(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), day.getUTCHours(), start.minute, start.second, start.zone); time.isDate = start.isDate;
  return time;
}
const isRepeating = (master) => new ICAL.Event(master).isRecurring();
const ruleOf = (master) => [master.getFirstPropertyValue('rrule')?.toString(), master.getFirstProperty('rdate') && 'RDATE'].filter(Boolean).join(' ');

/** The appointments of one file between two moments. A file that nobody can read is an error, and apart() keeps it away from the others. @param {string} text @param {Date} from @param {Date} to @param {string} zone the zone of the person @param {string} [floats] @returns {Day[]} */
export function expand(text, from, to, zone, floats = zone) {
  const { parts, master, moment } = open(text, { zone, floats }), out = [];
  const add = (event, start, end, more) => {
    const one = record(event, start, end, moment, more);
    if (one.start < to && (one.end > from || (one.end.getTime() === one.start.getTime() && one.start >= from))) out.push(one);
  };
  // Somebody was invited to some of the days only.
  if (!master) { for (const part of parts) { const event = new ICAL.Event(part); add(event, event.startDate, event.endDate, { day: event.recurrenceId.toString() }); } return out; }
  const event = new ICAL.Event(master);
  if (!event.isRecurring()) { add(event, event.startDate, event.endDate); return out; }
  const exceptions = parts.filter((part) => part !== master), rule = ruleOf(master);
  // Everything that is over two days before the first moment has no part in it. Only numbers are compared here, because there can be years of it.
  const { duration } = event, floor = new Date(from.getTime() - Math.max(0, duration.toSeconds()) * 1000 - 2 * DAY), first = floor.getUTCFullYear() * 10_000 + (floor.getUTCMonth() + 1) * 100 + floor.getUTCDate(), moved = new Set(exceptions.map((part) => part.getFirstPropertyValue('recurrence-id').toString()));
  const begin = lastBefore(master, floor), moves = exceptions.map((part) => new ICAL.Event(part)), isOutside = (time) => moment(time).getTime() > to.getTime() || (begin && time.compare(begin) < 0);
  // One that was moved into this time from a day that is not looked at.
  for (const one of moves) if (isOutside(one.recurrenceId)) add(one, one.startDate, one.endDate, { day: one.recurrenceId.toString(), rule });
  through(master, exceptions, (next, nth, details) => {
    if (next.year * 10_000 + next.month * 100 + next.day < first && !(moved.size && moved.has(next.toString()))) return undefined;
    if (moment(next).getTime() > to.getTime()) return true;
    const { item, startDate, endDate } = details();
    add(item, startDate, endDate, { day: next.toString(), rule });
    return out.length > MOST_DAYS || undefined;
  }, begin);
  return out;
}
/** "2027-01-04T18:00:00 and after" as the AI writes it. */
export function dayIn(text) {
  const [, at, more] = /^\s*(\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d)?Z?)?)?\s*(.*)$/s.exec(text ?? '');
  return { at, after: /\bafter\b|\bon(wards?)?\b|\bfrom\b/i.test(more) };
}
/** One day of an event as it is now, or the whole event with its first day. nth: how many come before it, and also a way to ask for one. @param {string} text @param {Clock & { day?: string, nth?: number }} which @returns {(Day & { nth: number })|null} */
export function lookAt(text, { day, nth: place, ...clock }) {
  const { parts, master, moment } = open(text, clock), wanted = dayIn(day).at;
  if (!parts.length) return null;
  if (!master) { const part = parts.find((one) => one.getFirstPropertyValue('recurrence-id').toString() === wanted) ?? parts[0], event = new ICAL.Event(part); return { ...record(event, event.startDate, event.endDate, moment, { day: event.recurrenceId.toString() }), nth: 0 }; }
  if (!isRepeating(master)) { const event = new ICAL.Event(master); return { ...record(event, event.startDate, event.endDate, moment), nth: 0 }; }
  return through(master, parts.filter((part) => part !== master), (next, nth, details) => {
    const name = next.toString();
    if (place === undefined ? !wanted || name.startsWith(wanted) : nth === place) { const { item, startDate, endDate } = details(); return { ...record(item, startDate, endDate, moment, { day: name, rule: ruleOf(master) }), nth }; }
    return wanted && name.slice(0, 10) > wanted.slice(0, 10) ? null : undefined;
  }) ?? null;
}

// ---- Writing ----

const WRITE = 'Write the time like 2026-12-24T15:00, or only the date for a whole day.';
const read = (text) => { const [, date, clock, utc] = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d)(?::\d\d)?(Z)?)?$/.exec(String(text).trim()) ?? no(WRITE); try { const time = ICAL.Time.fromString(clock ? `${date}T${clock}:00${utc ?? ''}` : date); return time.toString().startsWith(date) ? time : no(WRITE); } catch { return no(WRITE); } };
const set = (part, name, value) => { if (value !== undefined) part.updatePropertyWithValue(name, value); };
/** Writes a time and the name of its zone, and keeps what else stands on that line. */
function setTime(part, name, { time, tzid }) {
  const prop = part.getFirstProperty(name) ?? part.addProperty(new ICAL.Property(name));
  prop.setValue(time.clone());
  if (tzid && !time.isDate) prop.setParameter('tzid', tzid); else prop.removeParameter('tzid');
}
/** What the person says is on their own clock. The appointment keeps the zone it has, so that all its other days stay right. like: the line of its start. */
function inItsZone(text, like, { zone, floats = zone }) {
  const time = read(text), old = like.getFirstValue(), tzid = like.getParameter('tzid');
  if (time.isDate) return { time };
  const utc = time.zone === ICAL.Timezone.utcTimezone, at = utc ? time.toJSDate() : wall(time.year, time.month, time.day, time.hour, time.minute, zone);
  if (old.isDate) return { time: shows(at, zone), tzid: zone };
  if (tzid === zone) return { time: shows(at, zone), tzid };
  if (tzid && !old.zone?.component) return { time: shows(at, floats), tzid }; // Nobody knows this zone.
  if (tzid) return { time: ICAL.Time.fromJSDate(at, true).convertToZone(old.zone), tzid };
  return { time: old.zone === ICAL.Timezone.utcTimezone ? ICAL.Time.fromJSDate(at, true) : shows(at, floats) };
}
const long = (time, duration) => { const end = time.clone(); end.addDuration(duration); return end; };
const HOUR = ICAL.Duration.fromSeconds(3600), WHOLE = ICAL.Duration.fromSeconds(86_400);
/** The new start and end. Without an end it takes as long as before. now: { like, start, end } as it is. */
function times({ start, end }, now, clock) {
  const begin = start === undefined ? { time: now.start, tzid: now.like.getParameter('tzid') } : inItsZone(start, now.like, clock), same = begin.time.isDate === now.start.isDate;
  const like = new ICAL.Property('dtstart'); like.setValue(begin.time); if (begin.tzid) like.setParameter('tzid', begin.tzid);
  const stop = end === undefined ? { ...begin, time: long(begin.time, same ? now.end.subtractDate(now.start) : begin.time.isDate ? WHOLE : HOUR) } : inItsZone(end, begin.tzid === now.like.getParameter('tzid') && same ? now.like : like, clock);
  if (stop.time.isDate !== begin.time.isDate) no('Start and end have to be of one kind: two times, or two days.');
  if (stop.time.toString() <= begin.time.toString() && (end !== undefined || begin.time.isDate)) no('Not changed. The end has to be after the start.');
  return { begin, stop };
}
function setTimes(part, { begin, stop }) { setTime(part, 'dtstart', begin); part.removeAllProperties('duration'); setTime(part, 'dtend', stop); }
/** Whoever was asked for the old time has to be asked again. */
const askAgain = (part) => { const me = addressOf(part.getFirstProperty('organizer')); for (const who of part.getAllProperties('attendee')) if (addressOf(who) !== me) { who.setParameter('partstat', 'NEEDS-ACTION'); who.setParameter('rsvp', 'TRUE'); } };
const words = (part, { title, where, notes, people = [], organizer }) => {
  set(part, 'summary', title); set(part, 'location', where); set(part, 'description', notes);
  const there = new Set(part.getAllProperties('attendee').map((who) => addressOf(who)));
  for (const who of people) if (!there.has(who.toLowerCase())) { const prop = new ICAL.Property('attendee'); prop.setValue(`mailto:${who}`); prop.setParameter('partstat', 'NEEDS-ACTION'); prop.setParameter('rsvp', 'TRUE'); part.addProperty(prop); }
  if (people.length && !part.hasProperty('organizer')) set(part, 'organizer', `mailto:${organizer}`);
};
/** One reminder in place of those that are there. Below 0: none. */
function setRemind(part, minutes) {
  if (minutes === undefined) return;
  for (const alarm of part.getAllSubcomponents('valarm')) part.removeSubcomponent(alarm);
  if (minutes < 0) return;
  const alarm = new ICAL.Component('valarm'), trigger = new ICAL.Property('trigger');
  set(alarm, 'action', 'DISPLAY'); set(alarm, 'description', String(part.getFirstPropertyValue('summary') ?? ''));
  trigger.setValue(ICAL.Duration.fromSeconds(-60 * minutes)); alarm.addProperty(trigger); part.addSubcomponent(alarm);
}
function mark(part) {
  const now = ICAL.Time.fromJSDate(new Date(), true);
  set(part, 'dtstamp', now); set(part, 'last-modified', now);
  set(part, 'sequence', Number(part.getFirstPropertyValue('sequence') ?? 0) + 1);
}
/** The zones that the file names have to be described in it. */
function describe(file) {
  const there = new Set(file.getAllSubcomponents('vtimezone').map((part) => part.getFirstPropertyValue('tzid')));
  for (const part of file.getAllSubcomponents('vevent')) for (const name of ['dtstart', 'dtend']) {
    const prop = part.getFirstProperty(name), zone = prop?.getParameter('tzid');
    if (zone && !there.has(zone)) { there.add(zone); try { file.addSubcomponent(zoneFrom(zone, prop.getFirstValue().year)); } catch { /* A name that only the other program knows. It was like that before. */ } }
  }
  return file.toString();
}
const rrule = (text) => { try { return ICAL.Recur.fromString(text.replace(/^RRULE:/i, '').trim()); } catch { return no('Beeko does not understand this way of repeating. It looks like FREQ=WEEKLY;BYDAY=MO.'); } };

/** A new event as a file. Without an end it takes an hour, or the whole day. people: they are invited, and organizer is the person.
 *  @param {{ uid: string, title: string, start: string, end?: string, where?: string, notes?: string, repeat?: string, remind?: number, zone: string, people?: string[], organizer?: string }} event */
export function write({ uid, title, start, end, where, notes, repeat, remind, zone, people = [], organizer }) {
  const file = new ICAL.Component('vcalendar'), part = new ICAL.Component('vevent'), like = new ICAL.Property('dtstart');
  set(file, 'version', '2.0'); set(file, 'prodid', '-//Beeko//EN');
  const first = read(start); like.setValue(first); if (!first.isDate) like.setParameter('tzid', zone);
  if (first.zone === ICAL.Timezone.utcTimezone) { like.setValue(shows(first.toJSDate(), zone)); }
  const begin = { time: like.getFirstValue(), tzid: like.getParameter('tzid') };
  setTimes(part, times({ end }, { like, start: begin.time, end: long(begin.time, begin.time.isDate ? WHOLE : HOUR) }, { zone }));
  set(part, 'uid', uid); set(part, 'dtstamp', ICAL.Time.fromJSDate(new Date(), true)); words(part, { title, where, notes, people, organizer }); setRemind(part, remind);
  if (repeat) set(part, 'rrule', rrule(repeat));
  file.addSubcomponent(part);
  return describe(file);
}

/** A day as expand() names it: on the clock of the event. */
const nameOf = (time, { zone }) => (time.isDate ? time : time.convertToZone(zone)).toString();
/** The entry that one day of a repeating event has of its own, if it has one. */
const ownOf = ({ parts, master }, day) => parts.find((part) => part !== master && nameOf(part.getFirstPropertyValue('recurrence-id'), day) === day.toString());
/** The line that names one day of a repeating event. */
const atDay = (name, master, day) => { const tzid = master.getFirstProperty('dtstart').getParameter('tzid'), prop = new ICAL.Property(name); prop.setValue(day.clone()); if (tzid) prop.setParameter('tzid', tzid); return prop; };
/** The entry of one day. It is made when that day has none of its own. */
function entryOf(all, day) {
  const { file, master } = all, own = ownOf(all, day);
  if (own) return own;
  const part = new ICAL.Component(structuredClone(master.jCal)), tzid = master.getFirstProperty('dtstart').getParameter('tzid');
  for (const name of ['rrule', 'rdate', 'exdate', 'exrule']) part.removeAllProperties(name);
  setTimes(part, { begin: { time: day, tzid }, stop: { time: long(day, new ICAL.Event(master).duration), tzid } });
  part.addProperty(atDay('recurrence-id', master, day)); file.addSubcomponent(part);
  return part;
}
/** One day of a repeating event gets an entry of its own, or none any more. */
function changeOne(all, day, change, clock) {
  const { file, master } = all, first = master.getFirstProperty('dtstart');
  if (change.gone) { const own = ownOf(all, day); if (own) file.removeSubcomponent(own); master.addProperty(atDay('exdate', master, day)); return mark(master); }
  const part = entryOf(all, day), like = part.getFirstProperty('dtstart'); like.getFirstValue().zone = first.getFirstValue().zone;
  return changePart(part, change, clock, { like, start: like.getFirstValue(), end: new ICAL.Event(part).endDate });
}
function changePart(part, change, clock, now) {
  words(part, change); setRemind(part, change.remind);
  if (change.start !== undefined || change.end !== undefined) { setTimes(part, times(change, now, clock)); askAgain(part); }
  mark(part);
}
/** All days of a repeating event. day: the one that the person spoke about. Moves the pattern, and with it the days that were left out or are different. */
function changeAll({ parts, master }, day, change, clock) {
  const was = { summary: master.getFirstPropertyValue('summary'), location: master.getFirstPropertyValue('location'), description: master.getFirstPropertyValue('description') }, others = parts.filter((part) => part !== master);
  words(master, change); setRemind(master, change.remind);
  for (const part of others) { // What was different there stays different.
    const now = Object.entries({ summary: change.title, location: change.where, description: change.notes }).filter(([name, value]) => value !== undefined && part.getFirstPropertyValue(name) === was[name]);
    for (const [name, value] of now) set(part, name, value);
    words(part, { people: change.people, organizer: change.organizer }); setRemind(part, change.remind);
    if (now.length || change.people?.length || change.remind !== undefined) mark(part);
  }
  if (change.repeat) set(master, 'rrule', rrule(change.repeat));
  if (change.start !== undefined || change.end !== undefined) {
    const like = master.getFirstProperty('dtstart'), first = like.getFirstValue().clone(), length = new ICAL.Event(master).duration, { begin, stop } = times(change, { like, start: day, end: long(day, length) }, clock);
    if (begin.time.isDate !== first.isDate) no('Not changed. Between a time and whole days Beeko can change only one day at a time.');
    const date = (time) => Date.UTC(time.year, time.month - 1, time.day), days = Math.round((date(begin.time) - date(day)) / DAY), seconds = (begin.time.hour - day.hour) * 3600 + (begin.time.minute - day.minute) * 60;
    const move = (time) => { const next = time.clone(); next.adjust(days, 0, 0, time.isDate ? 0 : seconds); return next; }, rule = master.getFirstPropertyValue('rrule');
    const start = move(first), tzid = like.getParameter('tzid');
    if (rule) {
      const by = Object.keys(rule.parts);
      if (days && by.length && !(rule.freq === 'WEEKLY' && by.length === 1 && rule.parts.BYDAY?.length === 1)) no('Not changed. This appointment repeats in a way that Beeko cannot move to another day. It can change the time of all of them, or move one at a time.');
      if (days && rule.parts.BYDAY) rule.parts.BYDAY = [WEEK[start.dayOfWeek() - 1]];
      if (rule.until) rule.until = move(rule.until);
      set(master, 'rrule', rule);
    }
    for (const part of [master, ...others]) for (const name of ['exdate', 'rdate', 'recurrence-id']) for (const prop of part.getAllProperties(name)) {
      const values = prop.getValues();
      if (!values.every((value) => value instanceof ICAL.Time)) no('Not changed. This appointment repeats in a way that Beeko cannot change. It can change one day at a time.');
      if (name === 'recurrence-id' && nameOf(part.getFirstPropertyValue('dtstart'), first) === nameOf(values[0], first)) { const own = part.getFirstProperty('dtstart').getParameter('tzid'), begins = move(values[0]); setTimes(part, { begin: { time: begins, tzid: own }, stop: { time: long(begins, stop.time.subtractDate(begin.time)), tzid: own } }); mark(part); }
      if (values.length > 1) prop.setValues(values.map(move)); else prop.setValue(move(values[0]));
    }
    setTimes(master, { begin: { time: start, tzid }, stop: { time: long(start, stop.time.subtractDate(begin.time)), tzid } });
    for (const part of [master, ...others]) askAgain(part);
  }
  mark(master);
}
const pattern = (master, day) => { const name = dayIn(day).at, first = master.getFirstPropertyValue('dtstart'); if (!name) return first.clone(); const time = ICAL.Time.fromString(name.length === 10 && !first.isDate ? `${name}T${first.toString().slice(11)}` : name); if (time.zone !== ICAL.Timezone.utcTimezone) time.zone = first.zone; return time; };

/** The same file with a change. day: only this one of a repeating event, as expand() names it. of: without a day, the one that the person spoke about, from which the new time is counted. Everything Beeko does not know stays in the file.
 *  @param {string} text @param {{ title?: string, where?: string, notes?: string, start?: string, end?: string, repeat?: string, gone?: boolean, of?: string } & Clock} change @param {string} [day] */
export function changed(text, { zone, floats, of, ...change }, day) {
  const all = open(text, { zone: zone ?? 'UTC', floats }), master = all.master ?? all.parts[0] ?? no('That event is not there.'), clock = { zone, floats };
  if (day && all.master) changeOne(all, pattern(master, day), change, clock);
  else if (change.gone) no('Remove the whole event instead.');
  else if (all.master && isRepeating(master)) changeAll(all, pattern(master, of), change, clock);
  else { if (change.repeat) set(master, 'rrule', rrule(change.repeat)); const event = new ICAL.Event(master); changePart(master, change, clock, { like: master.getFirstProperty('dtstart'), start: event.startDate, end: event.endDate }); }
  return describe(all.file);
}
/** This day and all after it. The old event ends before that day, and with a change a new one begins there. @returns {{ old: string, next?: string }} */
export function split(text, { zone, floats, of, uid, ...change }, day) {
  const before = open(text, { zone, floats }), { master } = before, first = pattern(master, day), after = (time) => nameOf(time, first) >= first.toString();
  /** Leaves out the single days on one side. */
  const keep = ({ file, parts, master: own }, fits) => {
    for (const part of parts) if (part !== own && !fits(part.getFirstPropertyValue('recurrence-id'))) file.removeSubcomponent(part);
    for (const name of ['exdate', 'rdate']) for (const prop of own.getAllProperties(name)) { const values = prop.getValues().filter(fits); if (!values.length) own.removeProperty(prop); else if (values.length > 1) prop.setValues(values.map((value) => value.clone())); else prop.setValue(values[0].clone()); }
  };
  const rule = master.getFirstPropertyValue('rrule');
  let left = 0;
  if (rule?.count) { const steps = rule.iterator(master.getFirstPropertyValue('dtstart')); for (let next, n = 0; n < rule.count && (next = steps.next()); n++) if (after(next)) left++; }
  let next;
  if (!change.gone) {
    const later = open(text, { zone, floats }), { master: own } = later, tzid = own.getFirstProperty('dtstart').getParameter('tzid'), start = pattern(own, day), length = new ICAL.Event(own).duration, more = own.getFirstPropertyValue('rrule');
    keep(later, after);
    if (more) { if (more.count) more.count = left; set(own, 'rrule', more); }
    setTimes(own, { begin: { time: start, tzid }, stop: { time: long(start, length), tzid } });
    own.getFirstPropertyValue('dtstart').zone = start.zone;
    for (const part of later.file.getAllSubcomponents('vevent')) set(part, 'uid', uid);
    changeAll({ ...later, parts: later.file.getAllSubcomponents('vevent') }, start, change, { zone, floats });
    next = describe(later.file);
  }
  keep(before, (time) => !after(time));
  if (rule) {
    const last = pattern(master, day);
    if (last.isDate) last.adjust(-1, 0, 0, 0); else last.adjust(0, 0, 0, -1);
    rule.count = null; rule.until = last.isDate || !last.zone?.component ? last : last.convertToZone(ICAL.Timezone.utcTimezone); // With a zone the end of a rule has to be in UTC.
    set(master, 'rrule', rule);
  }
  mark(master);
  return { old: describe(before.file), ...(next && { next }) };
}

// ---- Answering an invitation ----

/** The answer of the person to an invitation of somebody else, for one day or for all of them. Only the answer changes: everything else belongs to whoever invited, and many servers refuse more.
 *  @param {string} text @param {{ says: 'ACCEPTED'|'TENTATIVE'|'DECLINED', me: string[], day?: string } & Clock} how me: the addresses of the person @returns {{ text: string, known: boolean }} known: they said so already */
export function answered(text, { says, me, day, ...clock }) {
  const all = open(text, clock), { file, parts, master } = all, wanted = dayIn(day).at, mine = (part) => part.getAllProperties('attendee').filter((who) => me.includes(addressOf(who)));
  const some = !wanted ? parts : master ? (isRepeating(master) ? [entryOf(all, pattern(master, day))] : [master]) : parts.filter((part) => part.getFirstPropertyValue('recurrence-id').toString() === wanted);
  const lines = some.flatMap(mine), known = lines.length > 0 && lines.every((who) => String(who.getParameter('partstat')).toUpperCase() === says);
  if (!lines.length) no('Not answered. This invitation does not name the person with an address that Beeko knows, so nobody would count the answer. They can answer in the mail that brought it.');
  const now = ICAL.Time.fromJSDate(new Date(), true);
  for (const part of some) { for (const who of mine(part)) { who.setParameter('partstat', says); who.removeParameter('rsvp'); } set(part, 'dtstamp', now); }
  return { text: file.toString(), known };
}
/** The same file, newer than every letter that went out about it. A calendar throws an invitation away that is older than the one that took it back. */
export function again(text) {
  const file = new ICAL.Component(ICAL.parse(text));
  for (const part of file.getAllSubcomponents('vevent')) { set(part, 'dtstamp', ICAL.Time.fromJSDate(new Date(), true)); set(part, 'sequence', Number(part.getFirstPropertyValue('sequence') ?? 0) + 2); }
  return file.toString();
}

/** Everybody who is part of the days that change, and everybody who organises them. One day can have other people than the rest, and the calendar service writes to all of them. */
function peopleOf(text, clock, only, day) {
  const all = open(text, clock), { parts, master } = all, first = master && day && pattern(master, day);
  const some = !first || !only || only === 'all' ? parts : only === 'one' ? [ownOf(all, first) ?? master] : parts.filter((part) => part === master || nameOf(part.getFirstPropertyValue('recurrence-id'), first) >= first.toString());
  const get = (name) => [...new Set(some.flatMap((part) => part.getAllProperties(name).map((who) => addressOf(who))))].filter(Boolean);
  return { people: get('attendee'), hosts: get('organizer') };
}
/** What a change would do, for the card: the day that it is about, how it would be, and which days change. only: "one", "after" or "all", and nothing for an event that does not repeat. of: the day that the person looked at. people, hosts: see peopleOf().
 *  @param {string} text @param {{ day?: string, of?: string, change?: any } & Clock} what @returns {{ now: Day|null, next?: Day|null, only?: 'one'|'after'|'all', day?: string, people: string[], hosts: string[] }} */
export function plan(text, { day, of, change, ...clock }) {
  const wanted = dayIn(day), at = wanted.at ?? (wanted.after ? of : undefined), now = lookAt(text, { ...clock, day: at ?? of });
  if (!now?.repeats) return { now, ...(now && change && { next: lookAt(changed(text, { ...change, ...clock }), clock) }), ...(now ? peopleOf(text, clock) : { people: [], hosts: [] }) };
  const only = !at || (wanted.after && !now.nth) ? 'all' : wanted.after ? 'after' : 'one', all = peopleOf(text, clock, only, now.day);
  if (!change) return { now, only, day: now.day, ...all };
  const next = only === 'one' ? lookAt(changed(text, { ...change, ...clock }, now.day), { ...clock, day: now.day })
    : only === 'after' ? lookAt(split(text, { ...change, ...clock, uid: 'x' }, now.day).next, clock) : (({ nth }) => { const file = changed(text, { ...change, ...clock, of: now.day }); return lookAt(file, { ...clock, nth }) ?? lookAt(file, clock); })(now);
  return { now, next, only, day: now.day, ...all };
}

// ---- A thread of its own ----

const WORK = { expand: ({ text, from, to, zone, floats }) => expand(text, from, to, zone, floats), lookAt: ({ text, ...which }) => lookAt(text, which), changed: ({ text, change, day }) => changed(text, change, day), split: ({ text, change, day }) => split(text, change, day), plan: ({ text, ...what }) => plan(text, what), answered: ({ text, ...how }) => answered(text, how), again: ({ text }) => again(text) };
/** Files that did not come to an end, so that nobody waits for them a second time. */
const stuck = new Set(), printOf = (text) => createHash('sha256').update(text).digest('base64');
/** How long a file may take: what does not repeat takes no time and comes first, and a rule that may have no end comes last. So the dentist is there, whatever else is in the calendar. */
function costOf(text) {
  const rules = text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).flatMap((part) => part.split('END:VEVENT')[0].match(/^RRULE.*/gim) ?? []);
  return !rules.length ? 0 : rules.some((rule) => /HOURLY|MINUTELY|SECONDLY|BY(?!DAY=)/i.test(rule)) ? 2 : 1;
}
/** Does one of these for many files. A file that takes longer than patience is given up, and the others go on. All together they get budget, because somebody waits for them: what does not fit into it counts as not read.
 *  @param {'expand'|'lookAt'|'changed'|'split'|'plan'|'answered'|'again'} work @param {any[]} items what the function takes, with the file as text @param {{ signal?: AbortSignal, patience?: number, budget?: number }} [how] both in milliseconds @returns {Promise<{ value?: any, error?: string }[]>} in the same order */
export async function apart(work, items, how) {
  const order = items.map((item, place) => ({ item, place, cost: items.length > 1 ? costOf(item.text) : 0 })).sort((a, b) => a.cost - b.cost), done = await inTurn(work, order.map(({ item }) => item), how), out = [];
  order.forEach(({ place }, i) => { out[place] = done[i]; });
  return out;
}
async function inTurn(work, items, { signal, patience = 5000, budget = 15_000 } = {}) {
  let ended = 0, until = Infinity; // The more of them have no end, the less time each gets. The time for all begins with the first thread, which can take long on a busy server.
  const out = [], endless = { error: 'Beeko cannot read this appointment. Its way of repeating does not come to an end.' }, late = { error: 'Beeko did not get to this appointment. Too much in this calendar repeats very often.' };
  while (out.length < items.length) {
    signal?.throwIfAborted();
    if (stuck.has(printOf(items[out.length].text))) { out.push(endless); continue; }
    if (performance.now() >= until) { out.push(late); continue; }
    const rest = items.slice(out.length), next = rest.findIndex(({ text }) => stuck.has(printOf(text))), some = next > 0 ? rest.slice(0, next) : rest, goal = out.length + some.length;
    await new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { calendar: work, items: some }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
      let timer, there = false;
      const end = (go, value) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); worker.removeAllListeners(); worker.on('error', () => {}); worker.terminate(); go(value); };
      const stop = () => end(reject, signal.reason), giveUp = () => { stuck.add(printOf(items[out.length].text)); ended++; if (stuck.size > 5000) stuck.delete(stuck.values().next().value); out.push(endless); end(resolve); };
      const wait = (ms) => { clearTimeout(timer); const left = until - performance.now(); timer = left < ms ? setTimeout(() => end(resolve), Math.max(0, left)) : setTimeout(giveUp, ms); }; // When the time for all is over, nothing is known about the one it was at.
      wait(60_000);
      signal?.addEventListener('abort', stop);
      worker.on('message', (result) => { there = true; until = Math.min(until, performance.now() + budget); if (result) out.push(result); if (out.length >= goal) end(resolve); else wait(Math.max(500, patience / (ended + 1))); });
      worker.on('error', (error) => (there ? giveUp() : end(reject, error))); // It ran out of memory over this one, or it never began.
    });
  }
  return out;
}
if (!isMainThread && workerData?.calendar) {
  parentPort.postMessage(null);
  for (const item of workerData.items) {
    let result;
    try { result = { value: WORK[workerData.calendar](item) }; } catch (error) { result = { error: error instanceof PlainError ? error.message : 'Beeko cannot read this appointment.' }; }
    parentPort.postMessage(result);
  }
}
