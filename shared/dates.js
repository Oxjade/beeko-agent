// How a day is written for a person, one way for the whole program: "Friday, 25 December".
/** @param {number|Date} at @param {{ zone?: string, weekday?: boolean, year?: boolean, now?: number|Date }} [how] year: the year too. With now it comes only when it is another one than now. */
export function dateWords(at, { zone, weekday = true, year = false, now } = {}) {
  const parts = (moment) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(moment).map(({ type, value }) => [type, value]));
  const day = parts(at), withYear = now === undefined ? year : day.year !== parts(now).year;
  return `${weekday ? `${day.weekday}, ` : ''}${day.day} ${day.month}${withYear ? ` ${day.year}` : ''}`;
}
