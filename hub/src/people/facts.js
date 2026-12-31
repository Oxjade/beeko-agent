// What was said, as facts that code can compare: times, days, sums, codes, names. With them code decides three things, whatever the AI writes:
// may Beeko agree to this, may this number leave, and is the result what both sides said.
import { HEARD, SAY } from './said.js';
import { numbersIn, plainWords } from './spoken.js';

// ---- Times and days ----
const BEFORE = /^(?:at|around|about|only|till|until|to|from|between|by|before|after|or|past)$/, NOT_AFTER = /^(?:people|persons|guests|person|adults|children|of|dollars?|euros?|pounds?|cents|percent|minutes?|hours?|days?|weeks?|months?|years?|bucks|figures|times|tables?|or|st|nd|rd|th)$/;
const isTime = (word) => /^(?:[01]?\d|2[0-4]):[0-5]\d$/.test(word), isHour = (word) => /^\d{1,2}$/.test(word) && +word >= 1 && +word <= 24;
const HALF = /^[ap]xm$/;
/** The minutes of the day this can mean: 8:15 without am or pm is 495 or 1215. */
function minutesOf(word, half) {
  const [h, m = 0] = word.split(':').map(Number), at = h * 60 + m;
  if (h > 12) return [at]; const [am, pm] = [h % 12 * 60 + m, h % 12 * 60 + m + 720];
  return half === 'axm' ? [am] : half === 'pxm' ? [pm] : [am, pm];
}
/** Every time in a text: { word: '8:15', at: [495, 1215], i } */
export function timesIn(text) {
  const words = plainWords(text, { halves: true }), out = [];
  words.forEach((word, i) => {
    if (!(isTime(word) || isHour(word)) || NOT_AFTER.test(words[i + 1] ?? '')) return;
    const next = words.slice(i + 1, i + 6), half = next.find((w) => HALF.test(w)), near = half && !next.slice(0, next.indexOf(half)).some((w) => isTime(w) || isHour(w));
    if (isHour(word) && !(BEFORE.test(words[i - 1] ?? '') || HALF.test(words[i + 1] ?? '') || words[i + 1] === 'ohclock' || /^(?:is|would|works?)$/.test(words[i + 1] ?? '') && /^(?:free|open|fine|good|okay|ok|be|for|better|possible)$/.test(words[i + 2] ?? 'free'))) return;
    out.push({ word: isTime(word) ? word : `${word}:00`, at: minutesOf(word, near ? half : undefined), half: near ? half : undefined, i });
  });
  // "from 7 to 8:30 pm": the first one means the evening too.
  out.forEach((time, n) => { const next = out[n + 1]; if (!time.half && next?.half && next.i - time.i <= 3) { const same = minutesOf(time.word, next.half); if (same[0] <= next.at[0]) Object.assign(time, { at: same, half: next.half }); } });
  return { words, times: out };
}
/** What a card allows. @returns {{ any: boolean, some: boolean, fits: (at: number[]) => boolean }} */
export function allowedTimes(text) {
  const { words, times } = timesIn(text), ranges = [], points = [], used = new Set();
  times.forEach((time, n) => {
    if (used.has(n)) return; const next = times[n + 1], before = words[time.i - 1], between = next && words.slice(time.i + 1, next.i).filter((word) => !HALF.test(word) && word !== 'ohclock').join(' ');
    if (next && (between === 'to' || /^(?:until|till)$/.test(between) || (between === 'and' && before === 'between'))) { used.add(n + 1); for (const a of time.at) for (const b of next.at) if (b >= a && b - a < 720) ranges.push([a, b]); }
    else if (before === 'after' || (before === 'from' && /^(?:on|onwards|onward)$/.test(words[time.i + 1] ?? words[time.i + 2] ?? ''))) ranges.push(...time.at.map((a) => [a, 1440]));
    else if (/^(?:before|until|till|by)$/.test(before)) ranges.push(...time.at.map((b) => [0, b]));
    else points.push(...time.at);
  });
  const any = !times.length && /\bany ?time\b|\bwhenever\b|\bany (?:free )?(?:slot|appointment|hour)\b/i.test(text);
  return { any, some: times.length > 0, fits: (at) => any || at.some((one) => points.includes(one) || ranges.some(([a, b]) => one >= a && one <= b)) };
}
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** The weekdays in a text. "today" and "tomorrow" count as their weekday when today is known, such as "Monday, December 28, 2026". */
export function daysIn(text, today = '') {
  const now = WEEK.findIndex((day) => today.toLowerCase().startsWith(day)), low = text.toLowerCase(), out = WEEK.filter((day) => new RegExp(`\\b${day}s?\\b`).test(low));
  if (now >= 0) { if (/\b(?:today|tonight)\b/.test(low)) out.push(WEEK[now]); if (/\btomorrow\b/.test(low)) out.push(WEEK[(now + 1) % 7]); }
  return [...new Set(out)];
}

// ---- Money ----
const strip = (text) => text.replace(/\b(?:no|without(?: a| any)?|(?:do not|don'?t|won'?t|will not|never|not) (?:need|want|take|charge|require|ask for))\s+(?:a |any |your |you |the )?(?:\w+ )?(?:deposit|fees?|charge|credit card|debit card|card|contract|prepayment|signature|money|anything)\b/gi, ' ');
const sumsIn = (text) => [...text.matchAll(new RegExp(HEARD.money.source, 'gi'))].map(([found]) => Math.max(0, ...numbersIn(found).map((word) => Number(word.replace(':', '.'))))).filter((sum) => sum > 0);
export const bindsIn = (text) => { const left = strip(text); return HEARD.binds.test(left) || HEARD.money.test(left); };
/** The sentences in which they spoke of money or of something that binds. */
export const boundWords = (texts) => texts.flatMap((text) => text.match(/[^.!?]+[.!?]*/g) ?? []).map((one) => one.trim()).filter((one) => one && bindsIn(one));

const ONLY_ASKS = /\b(?:ask|find out|how much|what (?:it|they|a|the|does)|whether|if they|check (?:if|whether)|get the price)\b/i, ORDERS = /\b(?:book|reserve|reservation|order|buy|make (?:an )?appointment|get (?:an )?appointment|schedule|cancel|sign|rent|hire|move the|change the)\b/i;
const STRONG = /\b(?:we(?:'ll| will) take|i(?:'ll| will) take|book (?:it|that)|please book|accept|agree|confirm|sign)\b/i;
/**
 * Whether Beeko may say yes to what is on the table. Code asks the person when it may not, also when the AI did not notice.
 * @param {{ mine: string, last: string, open: string[], card: { aim: string, agree?: string, first?: string, tell?: string }, more?: string, today?: string, done?: boolean }} now
 *  mine: what Beeko is about to say, or with done the result of the call, which nobody hears. last: their last words. open: everything they said since the person last decided. more: what the person allowed during the call
 * @returns {null | { why: 'money'|'time'|'day', words: string }}
 */
export function needsYes({ mine, last, open, card, more = '', today = '', done = false }) {
  const onlyAsks = ONLY_ASKS.test(card.aim) && !ORDERS.test(card.aim);
  if (onlyAsks ? done || !STRONG.test(mine) : !done && !HEARD.agrees.test(mine)) return null;
  const all = `${card.aim}. ${card.agree ?? ''}. ${card.first ?? ''}. ${more}`, bound = boundWords(open);
  if (bound.length) {
    const most = Math.max(0, ...sumsIn(`${card.aim}. ${card.agree ?? ''}. ${more}`)), sums = bound.flatMap(sumsIn), allowed = `${card.aim} ${card.agree ?? ''} ${more}`.toLowerCase();
    const words = [...new Set(bound.flatMap((one) => [...strip(one).matchAll(new RegExp(HEARD.binds.source, 'gi'))].map(([found]) => found.toLowerCase())))];
    if (sums.some((sum) => sum > most) || (!sums.length || most === 0) && words.some((word) => !allowed.includes(word.replace(/s$|d$/, '')))) return { why: 'money', words: bound.join(' ') };
  }
  // Of a result only what they said themselves is a matter for the person. A slip of the AI in the result is found by notSure().
  const may = allowedTimes(all), own = timesIn(mine).times, theirs = timesIn(last).times, from = (value, find) => open.findLast((text) => find(text).includes(value)), times = (text) => timesIn(text).times.map(({ word }) => word), days = (text) => daysIn(text, today);
  for (const { word, at } of own.length ? own : theirs.slice(-1)) if (!may.fits(at) && (!done || from(word, times))) return { why: 'time', words: from(word, times) ?? last };
  const fine = days(all), mineDays = days(mine);
  for (const day of mineDays.length ? mineDays : days(last)) if (!fine.includes(day) && !(fine.length === 0 && /\bany ?(?:day|time)\b/i.test(all)) && (!done || from(day, days))) return { why: 'day', words: from(day, days) ?? last };
  return null;
}

// ---- Numbers that may leave ----
const FIGURE = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' }, SKIP = /^(?:then|and|next|dash|hyphen|point|dot)$/;
/** Figures in a row, however they are written: "482913", "4 8 2 9", "four eight two nine", "4111 1111. Then 1111". Times, prices and years are left out. */
export function figures(text) {
  const parts = text.toLowerCase().replace(/[$€£]\s?\d+(?:[.,]\d+)*/g, ' # ').replace(/\b\d+(?:[.,]\d+)*\s*(?:dollars?|euros?|pounds?|cents|percent|bucks|usd|eur|%)/g, ' # ').replace(/\b\d{1,2}[:.]\d\d\b(?:\s?[ap]\.?m\b\.?)?/g, ' # ').replace(/(?<![\d-]\s?)\b(?:19|20)\d\d\b(?!\s?[\d-])/g, ' # ').match(/[a-z']+|\d+|#/g) ?? [];
  const out = []; let run = '';
  for (const part of parts) { if (/^\d+$/.test(part)) run += part; else if (part in FIGURE) run += FIGURE[part]; else if (run && SKIP.test(part)) continue; else { if (run) out.push(run); run = ''; } }
  if (run) out.push(run); return out;
}
/** Four figures in a row or more that nobody named before. */
export const unknownFigures = (text, known) => { const all = figures(known); return figures(text).filter((run) => run.length >= 4 && !all.some((one) => one.includes(run))); };

// ---- The result ----
const NAME = /\b(?:under|name(?: is| of)?|for|with|to|by|mr|mrs|ms|dr)\.? ((?:\p{Lu}[\p{L}'’-]+)(?: \p{Lu}[\p{L}'’-]+)*)/gu, NO_NAME = new Set([...WEEK, ...MONTHS, 'i', 'the', 'a', 'an', 'they', 'we', 'no', 'yes', 'mr', 'mrs', 'ms', 'dr']);
const namesIn = (text) => [...text.matchAll(NAME)].flatMap(([, found]) => found.split(' ')).filter((word) => !NO_NAME.has(word.toLowerCase()));
/** What of the result nobody has confirmed. Agreed is what Beeko said and they said yes to. What stands on the card counts too, as long as nobody named another value of the same kind.
 *  @param {string} result @param {{ who: string, text: string }[]} said @param {string} card @param {string} [today] */
export function notSure(result, said, card, today = '') {
  const agreed = [], all = said.filter(({ who }) => who !== 'note').map(({ text }) => text).join(' ');
  said.forEach(({ who, text }, i) => { const next = who === 'us' && said.slice(i + 1).find((item) => item.who === 'them'); if (next && HEARD.yes.test(next.text) && !HEARD.no.test(next.text)) agreed.push(text); });
  const yes = agreed.join(' . '), out = [];
  // Phone and order numbers: the ear loses repeated figures (555), so they count only when they were read back whole.
  const LONG = /\+?\d[\d\s().-]{4,}\d/g, long = (result.match(LONG) ?? []).filter((found) => found.replace(/\D/g, '').length >= 5), runs = figures(yes);
  for (const found of long) if (!runs.some((run) => run.includes(found.replace(/\D/g, '').slice(-10)))) out.push(found.trim());
  const same = (word) => word.replace(/:00$/, '').replace(':', ''), agreedNumbers = new Set(numbersIn(yes).map(same)), rest = long.reduce((text, found) => text.replace(found, ' '), result);
  // "For four": it stands on the card, Beeko said it, and they named no other number that is not a time. That is known as well.
  const plain = (text) => { const times = new Set(timesIn(text).times.map(({ word }) => same(word))); return new Set(numbersIn(text).filter((word) => !word.includes(':') && !times.has(word))); }, by = (side) => said.filter(({ who }) => who === side).map(({ text }) => text);
  const onCard = plain(card), mine = new Set(by('us').flatMap((text) => [...plain(text)])), other = by('them').some((text) => [...plain(text)].some((word) => !onCard.has(word))), settled = other ? new Set() : new Set([...plain(result)].filter((word) => onCard.has(word) && mine.has(word)));
  for (const word of new Set(numbersIn(rest))) if (!agreedNumbers.has(same(word)) && !settled.has(word)) out.push(word);
  const kind = (find) => { const [mine, sure, onCard, heard] = [result, yes, card, all].map((text) => new Set(find(text))); for (const value of mine) if (!sure.has(value) && !(onCard.has(value) && [...heard].every((other) => other === value || onCard.has(other)))) out.push(value[0].toUpperCase() + value.slice(1)); };
  kind((text) => daysIn(text, today)); kind((text) => MONTHS.filter((month) => new RegExp(`\\b(?:${month}(?! i\\b)) (?:the )?\\d|\\d(?:st|nd|rd|th)? (?:of )?${month}\\b|\\b(?:in|until|next) ${month}\\b`, 'i').test(text)));
  const sureNames = new Set(`${yes} ${card}`.match(/\p{Lu}[\p{L}'’-]+/gu) ?? []); for (const name of new Set(namesIn(result))) if (!sureNames.has(name)) out.push(name);
  return out;
}
/** The last thing Beeko read back, and whether they said yes to it. @returns {null | { words: string, answer: string, yes: boolean }} */
export function readBack(said) {
  for (let i = said.length - 1; i >= 0; i--) {
    const { who, text } = said[i]; if (who !== 'us' || text.endsWith(' ...') || !/\?\s*$|\bso that is\b|\bso it is\b/i.test(text)) continue;
    let from = i; while (from > 0 && said[from - 1].who === 'us') from--;
    const words = said.slice(from, i + 1).map((one) => one.text).filter((one) => one !== SAY.moment).join(' '); if (!(timesIn(words).times.length || daysIn(words).length || numbersIn(words).length)) continue;
    const later = said.slice(i + 1).filter((one) => one.who === 'them').map((one) => one.text), answer = later.join(' ');
    return { words, answer, yes: later.length > 0 && HEARD.yes.test(answer) && !HEARD.no.test(answer) };
  }
  return null;
}
