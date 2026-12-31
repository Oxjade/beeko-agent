// Is there something about a person in the words of a search? They go to a service that nobody here knows. What the person wrote in the chat goes out as it is, and so does
// what stands on the pages that were read, because the whole world knows it already.
import { ownWords } from '../own-words.js';

const DAY_MS = 86_400_000, LONG = 160;
const digits = (text) => text.replace(/\D/g, '');
const squeezed = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Numbers as people write them, in groups. Not those that belong to a word, such as 0x80070057 and KB5034441. */
const NUMBER = /(?<![\p{L}\p{N}_.#-])\+?\(?\d[\d ()./-]*\d(?![\p{L}_])/gu;
const VERSION = /^\d+(?:\.\d+)+$/, YEAR = /(?<!\d)(?:19|20)\d\d(?!\d)/, DAY = /^(?:(\d{4})[-./](\d{1,2})[-./](\d{1,2})|(\d{1,2})[-./ ]+(\d{1,2})[-./ ]+(\d{4}))$/;
const MONTHS = 'jan|feb|mar|mär|apr|may|mai|jun|jul|aug|sep|oct|okt|out|nov|dec|dez|dic|déc|ene|abr|ago|set|gen|mag|giu|lug|ott|fév|fev|avr|aoû|août';
const WRITTEN_DAY = new RegExp(`(?:\\b\\d{1,2}(?:\\.|st|nd|rd|th|er)?\\s+(?:de\\s+)?(?:${MONTHS})\\p{L}*\\.?,?\\s+(?:de\\s+)?|(?:\\b)(?:${MONTHS})\\p{L}*\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+)((?:19|20)\\d\\d)\\b`, 'giu');
const MAIL = /[^\s@<>"']+@[^\s@<>"']+\.\p{L}{2,}/gu;
/** A street and the number of a house. A year is no house. */
const HOUSE = '(?!(?:19|20)\\d\\d\\b)\\d{1,4}\\s?[a-z]?\\b';
const STREETS = [
  new RegExp(`\\p{L}[\\p{L}.'’-]*\\s+(?:street|st|road|rd|avenue|ave|lane|ln|drive|court|crescent|close|terrace|boulevard|blvd)\\.?,?\\s+${HOUSE}`, 'giu'),
  new RegExp(`(?<![\\d.])${HOUSE}\\s+(?:\\p{L}[\\p{L}.'’-]*\\s+){1,2}(?:street|st|road|rd|avenue|ave|lane|ln|drive|court|crescent|close|terrace|boulevard|blvd)\\b`, 'giu'),
  new RegExp(`\\p{L}[\\p{L}.-]*(?:straße|strasse|str\\.|gasse|allee|platz|damm|ufer|weg|laan|straat|gade|vej|gatan|gata)\\s+${HOUSE}`, 'giu'),
  new RegExp(`(?<!\\p{L})(?:rue|avenue|calle|avenida|piazza|viale|corso|rua|ulica|ul\\.)\\s+(?:\\p{L}[\\p{L}.'’-]*\\s+){1,4}${HOUSE}`, 'giu'),
  new RegExp(`(?<![\\d.])${HOUSE},?\\s+rue\\s+\\p{L}[\\p{L}.'’-]*`, 'giu'),
];
/** Letters and digits in one long word, as in a key. An address of a page has points and slashes. */
const CODE = /(?<![\p{L}\p{N}./:_-])(?=[\w+=-]*\d)(?=[\w+=-]*[a-z])[\w+=-]{24,}(?![\p{L}\p{N}./])/giu;

/** The first sign of each row of ten in other scripts. */
const TENS = [0x660, 0x6F0, 0x7C0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xE50, 0xED0, 0xF20];
const usual = (text) => text.normalize('NFKC').replace(/[^\P{Nd}0-9]/gu, (sign) => { const code = sign.codePointAt(0), from = TENS.find((zero) => code >= zero && code < zero + 10); return from ? String(code - from) : sign; });
const RANKED = /^\d+\s+(?:best|top|new|cheap|good|great|famous|popular|common|different|real|long|big|busy)/i;

function* found(words, outside, now) {
  for (const [text] of words.matchAll(MAIL)) yield ['an email address', text];
  for (const street of STREETS) for (const [text] of words.matchAll(street)) if (!RANKED.test(text)) yield ['a street with a number', text];
  for (const [text] of words.matchAll(CODE)) yield ['a long code', text];
  for (const [given] of words.matchAll(NUMBER)) {
    const text = given.trim(), day = DAY.exec(text), size = digits(text).length;
    if (day) { if (outside && Math.abs(Date.UTC(Number(day[1] ?? day[6]), 0) - now) > 731 * DAY_MS) yield ['a date', text]; continue; }
    if (VERSION.test(text) || /^97[89]\d{10}$|0{4,}$/.test(digits(text))) continue; // The number of a book is on every copy of it.
    if (size >= 8 && digits(text.replace(YEAR, '').replace(YEAR, '')).length >= (/\s/.test(text) ? 10 : 8)) yield ['a long number', text];
    else if (outside && text.split(/\D+/).some((group) => group.length >= 6)) yield ['a number that could be a code', text];
  }
  if (!outside) return;
  for (const [text, year] of words.matchAll(WRITTEN_DAY)) if (Math.abs(Date.UTC(Number(year), 0) - now) > 731 * DAY_MS) yield ['a date', text];
  if (digits(words).length > 24) yield ['many numbers', words];
  if (words.length > LONG) yield ['a long text', words];
}
const WHOLE = new Set(['many numbers', 'a long text']);

/** What nobody should send away without looking, each kind once, or an empty list.
 *  @param {string} words @param {{ said?: string[], known?: string[], outside?: boolean, now?: number }} [about] said: what the person wrote. known: the pages that were read.
 *  outside: something from outside was read, so it may want to know. Then a date long ago and a code of six digits count too. @returns {string[]} */
export function privateIn(words, { said = [], known = [], outside = false, now = Date.now() } = {}) {
  const there = [...said, ...known].map((text) => squeezed(usual(text)));
  words = usual(words);
  return [...new Set([...found(words, outside, now)].filter(([kind, text]) => !(WHOLE.has(kind) ? ownWords(text, [...said, ...known], 400, now) : there.some((one) => one.includes(squeezed(text))))).map(([kind]) => kind))];
}
