// Which number is this: country, kind and time of day there. What may never be dialled is decided here, by code, before anybody is asked.
// numbers.json comes from the public tables of Google (libphonenumber, Apache 2.0) and is made by make-numbers.mjs.
import { readFileSync } from 'node:fs';

let table = null;
const load = () => (table ??= JSON.parse(readFileSync(new URL('./numbers.json', import.meta.url), 'utf8')));
const fits = (pattern, text) => Boolean(pattern) && new RegExp(`^(?:${pattern})$`).test(text);

/** Kinds that can cost a lot, or whose price nobody can tell from the number. */
const COSTLY = {
  premium: 'It is an expensive service number.',
  shared: 'It is a service number with a price of its own.',
  personal: 'It is a personal number that can be expensive.',
  pager: 'It belongs to a pager.',
};
/** Dialled by itself or behind a country code, these reach the police, an ambulance or a fire brigade somewhere. */
const HELP = ['911', '112', '999', '000', '110', '119', '118', '113', '111', '100', '101', '102', '103', '108', '122', '995', '997', '998'];

/** @param {string} text what was given @param {string} [home] the person's own country, such as "DE", for numbers without a country code
 *  @returns {{ ok: true, number: string, country: string, kind: string, zones: string[], shown: string, warn?: string } | { ok: false, why: string }} */
export function phoneNumber(text, home) {
  const { countries, emergency } = load(),
    no = (why) => ({ ok: false, why });
  const bare = String(text)
    .normalize('NFKC')
    .trim()
    .replace(/\(0\)/, '')
    .replace(/[\s().\-\/\u2010-\u2015]/g, '');
  if (!/^\+?\d{2,20}$/.test(bare)) return no('That is not a phone number. Only digits may stand in it, with + and the country code in front.');
  const isHelp = (digits) => HELP.includes(digits) || fits(emergency[home], digits);
  if (isHelp(bare.replace(/^\+/, ''))) return no(EMERGENCY);
  let digits;
  if (bare.startsWith('+')) digits = bare.slice(1);
  else if (bare.startsWith('00')) digits = bare.slice(2);
  else if (home === 'US' || home === 'CA') digits = bare.length === 10 ? `1${bare}` : bare;
  else {
    const own = countries.find((item) => item.id === home);
    if (!own) return no('The country code is missing. Write the number with + and the country code.');
    digits = own.code + (own.zero && bare.startsWith(own.zero) ? bare.slice(own.zero.length) : bare);
  }
  if ([1, 2, 3].some((n) => HELP.includes(digits.slice(n)) && countries.some((item) => item.code === digits.slice(0, n)))) return no(EMERGENCY); // +49 112 is short, too.
  if (digits.length < 8 || digits.length > 15) return no(bare.length <= 6 ? 'Short numbers are never dialled.' : 'That number is too short or too long.');
  const code = [1, 2, 3].map((n) => digits.slice(0, n)).find((start) => countries.some((item) => item.code === start));
  if (!code) return no('There is no country with that code.');
  const rest = digits.slice(code.length),
    likely = countries.filter((item) => item.code === code && fits(item.any, rest));
  if (HELP.includes(rest) || likely.some((item) => fits(emergency[item.id], rest))) return no(EMERGENCY);
  const kindIn = ({ kinds }) => {
    for (const kind of ['premium', 'shared', 'personal', 'pager']) if (fits(kinds[kind], rest)) return kind;
    const [line, mobile] = [fits(kinds.line, rest), fits(kinds.mobile, rest)];
    return line && mobile ? 'line or mobile' : line ? 'line' : mobile ? 'mobile' : ['free', 'company', 'internet'].find((kind) => fits(kinds[kind], rest));
  };
  const found = likely.map((item) => ({ item, kind: kindIn(item), own: item.starts ? new RegExp(`^(?:${item.starts})`).test(rest) : !item.main })).filter(({ kind }) => kind);
  if (!found.length) return no('That number does not exist. Check it once more.');
  const { item, kind } = found.find(({ kind: k }) => k in COSTLY) ?? found.find(({ own }) => own) ?? found.find(({ item: i }) => i.main) ?? found[0];
  if (kind in COSTLY) return no(`Not allowed. ${COSTLY[kind]} Nobody can change that from the chat.`);
  if (item.id === '001') return no('Not allowed. Satellite and worldwide service numbers can be very expensive.');
  return {
    ok: true,
    number: `+${digits}`,
    country: item.id,
    kind,
    zones: zonesOf(digits),
    shown: spaced(digits, code),
    ...(kind === 'company' && { warn: 'It is a company number whose price may differ.' }),
  };
}
const EMERGENCY = 'Never. That is an emergency number. Tell the person to call it by themselves, now, from their phone.';
/** Easy to compare, the same everywhere: +49 30 5550 1234 is not tried, only groups of three or four from the end. */
function spaced(digits, code) {
  const rest = digits.slice(code.length);
  if (code === '1') return `+1 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`;
  const groups = [];
  let left = rest;
  while (left.length > 4) {
    groups.unshift(left.slice(-3));
    left = left.slice(0, -3);
  }
  return `+${code} ${[left, ...groups].join(' ')}`;
}

/** The countries behind +1. Among them a number "abroad" is still a call as at home, and a free number reaches all of them. */
export const AMERICA = new Set(['US', 'CA', 'PR', 'VI', 'GU', 'AS', 'MP', 'AG', 'AI', 'BB', 'BM', 'BS', 'DM', 'DO', 'GD', 'JM', 'KN', 'KY', 'LC', 'MS', 'SX', 'TC', 'TT', 'VC', 'VG']);
/** Every phone number in a text, as it was written and as it is dialled. added: the country code did not stand there. only: look for this one number, which is much quicker in a long page full of figures. @returns {{ number: string, wrote: string, added: boolean }[]} */
export function numbersInText(text, home, only) {
  const out = new Map(),
    end = only?.slice(-6);
  for (const [found] of String(text).matchAll(/\+?\(?\d[\d\s().\-\/\u2010-\u2015]{4,28}\d/g)) {
    if (end && !found.replace(/\D/g, '').includes(end)) continue;
    const parts = [...found.matchAll(/\+?\d+/g)];
    for (let a = 0; a < parts.length; a++)
      for (let b = a; b < parts.length; b++) {
        // "212 555 0143 3 pm": the figures behind it belong to something else.
        const wrote = found.slice(parts[a].index, parts[b].index + parts[b][0].length);
        if (wrote.replace(/\D/g, '').length < 7) continue;
        const to = phoneNumber(wrote, home);
        if (!to.ok || out.has(to.number) || (only && to.number !== only)) continue;
        out.set(to.number, { number: to.number, wrote: wrote.trim(), added: !/^\+|^00/.test(wrote.trim()) });
        if (only) return [...out.values()];
      }
  }
  return [...out.values()];
}
/** The figures of every number in a text, for texts without a country code when nobody knows which country is meant. */
export const figuresInText = (text) =>
  [...String(text).matchAll(/\+?\(?\d[\d\s().\-\/\u2010-\u2015]{4,28}\d/g)]
    .map(([found]) => ({ wrote: found.trim(), digits: found.replace(/\D/g, '') }))
    .filter(({ digits }) => digits.length >= 7);
/** Two numbers that somebody can take for each other: the same end, or at most two figures different. */
export function near(a, b) {
  const [x, y] = [a, b].map((text) => text.replace(/\D/g, ''));
  if (x === y) return false;
  if (x.slice(-7) === y.slice(-7)) return true;
  const [p, q] = [x.slice(-10), y.slice(-10)];
  return p.length === q.length && [...p].filter((figure, i) => figure !== q[i]).length <= 2;
}

/** The time zones where this number can be. One for most, several for some mobile and service numbers. */
function zonesOf(digits) {
  const { zones, zoneNames } = load();
  for (let n = digits.length; n; n--) {
    const found = zones[digits.slice(0, n)];
    if (found !== undefined) return found.split(' ').map((i) => zoneNames[+i]);
  }
  return [];
}
export const timeIn = (zone, at) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
const minutes = (time) => +time.slice(0, 2) * 60 + +time.slice(3);

/** Whether it is a decent hour there: in every zone the number can be in. near: the person's own zone, which counts for a number of their own country that could be anywhere in it.
 *  @returns {{ ok: boolean, time: string, zone: string }} the time at the place where it is worst */
export function decentHour({ zones, kind, number = '' }, at, { from = '08:00', to = '21:00', near } = {}) {
  // A free number of North America is answered somewhere in it, mostly in the United States, and often by day and night.
  const free = kind === 'free' && number.startsWith('+1');
  const all = free
    ? zones.includes(near)
      ? [near]
      : ['America/New_York', 'America/Los_Angeles']
    : zones.length > 3 && zones.includes(near)
      ? [near]
      : zones.length
        ? zones
        : [near ?? 'UTC'];
  const looks = all.map((zone) => ({ zone, time: timeIn(zone, at) })).map((look) => ({ ...look, ok: minutes(look.time) >= minutes(from) && minutes(look.time) < minutes(to) }));
  return looks.find(({ ok }) => !ok) ?? looks[0];
}
