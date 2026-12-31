// What a day of the person looks like: when they are free, and what they have at the same time. Worked out by code, because an AI that adds up times promises a lunch that does not fit.
const MINUTE = 60_000, FROM = 8, TO = 22, LEAST = 15 * MINUTE;
/** So many days get a line with the free time. More would only cost. */
export const MOST_FREE = 7;

/** Whether the person cannot be somewhere else then. @param {import('./dav.js').Found} event @param {Set<string>} mine their addresses */
export const isBusy = ({ whole, cancelled, free, shared, people, start, end }, mine) => !whole && !cancelled && !free && !shared && end > start && people.find(({ address }) => mine.has(address))?.says !== 'declined';

/** One line for each day, without what is over. busy: what takes time, in any order. first: the first day, as [year, month, day]. wall: see ics.js
 *  @param {{ start: Date, end: Date }[]} busy @param {{ first: number[], days: number, zone: string, now: number, wall: Function }} which @returns {string[]} */
export function freeLines(busy, { first: [year, month, day], days, zone, now, wall }) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }), name = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' }), all = busy.toSorted((a, b) => a.start - b.start), lines = [];
  for (let i = 0; i < days; i++) {
    const start = wall(year, month, day + i, FROM, 0, zone).getTime(), end = wall(year, month, day + i, TO, 0, zone).getTime(), gaps = [];
    if (end <= now) continue;
    let at = Math.max(start, Math.ceil(now / (5 * MINUTE)) * 5 * MINUTE);
    for (const one of all) {
      if (one.end <= at || one.start >= end) continue;
      if (one.start - at >= LEAST) gaps.push([at, one.start]);
      at = Math.max(at, one.end);
    }
    if (end - at >= LEAST) gaps.push([at, end]);
    lines.push(`${name.format(start)} ${new Date(start).toLocaleDateString('sv-SE', { timeZone: zone })}: ${gaps.map(([from, to]) => `${clock.format(from)} to ${clock.format(to)}`).join(', ') || 'nothing'}`);
  }
  return lines;
}
export const freeHead = `Free between ${String(FROM).padStart(2, '0')}:00 and ${TO}:00. Whole days and calendars of others are not counted:`;

/** "30 minutes before", for the card and for the AI. */
export function remindWords(minutes) {
  if (minutes === undefined) return '';
  const [count, unit] = !minutes ? [0] : minutes % 1440 === 0 ? [minutes / 1440, 'day'] : minutes % 60 === 0 ? [minutes / 60, 'hour'] : [minutes, 'minute'];
  return count ? `${count} ${unit}${count === 1 ? '' : 's'} before` : 'when it starts';
}
/** ", Berlin time", when one of the phones on the line has another time on its clock at that moment. A card that only says 16:00 means two things then. @param {{ zone?: string }[]} phones @param {string} zone @param {Date} at */
export function zoneNote(phones, zone, at) {
  const shows = (where) => at.toLocaleString('sv-SE', { timeZone: where });
  return phones.some((phone) => phone.zone && shows(phone.zone) !== shows(zone)) ? `, ${zone.split('/').at(-1).replaceAll('_', ' ')} time` : '';
}
