// What comes out of the contacts and the calendar of a phone, as the AI reads it, and the days of a calendar that are asked for.
import { PlainError } from '../checks.js';

const DAY_MS = 86_400_000, NEXT = 7, MOST_DAYS = 62;
/** So many appointments come at once, see shared/from-phone/people.js. */
export const MOST_EVENTS = 100;

const dayIn = (at, zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at);
const plus = (day, days) => new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
function dayOf(text) {
  const day = String(text).trim().slice(0, 10), at = Date.parse(`${day}T12:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) throw new PlainError('Write the day like 2026-12-24.');
  return day;
}
/** The first and the last day. Without them today and the seven days after it. @returns {{ from: string, to: string }} */
export function daysFor({ from, to }, now, zone) {
  const first = from ? dayOf(from) : dayIn(now, zone), last = to ? dayOf(to) : from ? first : plus(first, NEXT);
  if (last < first) throw new PlainError('The last day has to be the first one or later.');
  if (last > plus(first, MOST_DAYS - 1)) throw new PlainError(`That is too long. Ask for ${MOST_DAYS} days at most.`);
  return { from: first, to: last };
}

/** One line stays one line, whatever somebody wrote into an invitation. */
export const cell = (text, most = 200) => String(text ?? '').replace(/[\s\p{C}|]+/gu, ' ').trim().slice(0, most);

/** @typedef {{ title: string, start: string, end: string, whole?: boolean, where?: string, notes?: string }} Event   for whole days start and end are days like 2026-12-24, and end is the last one */
/** @param {Event} event */
function lineOf({ title, start, end, whole, where, notes }, zone, more) {
  const part = (at, options) => new Intl.DateTimeFormat('en-GB', { timeZone: whole ? 'UTC' : zone, ...options }).format(at);
  const [first, last] = [start, end].map((text) => new Date(whole ? `${text.slice(0, 10)}T12:00:00Z` : text)), day = (at) => `${part(at, { weekday: 'short' })} ${dayIn(at, whole ? 'UTC' : zone)}`, clock = (at) => part(at, { hour: '2-digit', minute: '2-digit', hour12: false });
  if ([first, last].some((at) => Number.isNaN(at.getTime()))) return null;
  const one = day(first) === day(last);
  const time = whole ? `${day(first)}${one ? ', whole day' : ` to ${day(last)}, whole days`}` : `${day(first)} ${clock(first)}${first.getTime() === last.getTime() ? '' : ` to ${one ? '' : `${day(last)} `}${clock(last)}`}`;
  return { at: first.getTime() - (whole ? DAY_MS / 2 : 0), text: [time, cell(title) || 'No title', cell(where), more && cell(notes, 400) && `notes: ${cell(notes, 400)}`].filter(Boolean).join(' | ') };
}
/** @param {Event[]} events @returns {string} one line for each, the earliest first */
export function eventsText(events, zone) {
  const lines = events.map((event) => lineOf(event, zone, events.length <= 10)).filter(Boolean).sort((a, b) => a.at - b.at), lost = events.length - lines.length;
  return [
    events.length >= MOST_EVENTS && `There may be more than these ${MOST_EVENTS}. Ask for fewer days.`, lost > 0 && `${lost} could not be read.`, ...lines.map(({ text }) => text),
  ].filter(Boolean).join('\n');
}

/** @param {{ name: string, numbers?: string[], mails?: string[], notes?: string }} contact */
export const contactText = ({ name, numbers = [], mails = [], notes = '' }) => [[cell(name, 80), ...numbers.map((one) => cell(one, 40)), ...mails.map((one) => cell(one, 200))].filter(Boolean).join(', '), cell(notes, 1000) && `Notes: ${cell(notes, 1000)}`].filter(Boolean).join('\n');
