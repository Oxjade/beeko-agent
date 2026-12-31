// Does a text tell anybody something? Not when the person wrote each word of it in this chat, or when it came from the very place it goes to.
const words = (text) => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const DAY_MS = 86_400_000;
/** A number of one or two digits, a day near today and a time say nothing about a person. A day long ago is more likely a birthday than an appointment. */
const SMALL = /^\d{1,2}$/, PLAIN = /^(\d{1,2}|\d{1,2}:\d\d|true|false)$/, DAY = /^\d{4}-\d\d-\d\d(?:t\d\d:\d\d(?::\d\d)?z?)?$/;
const isNear = (text, now) => DAY.test(text) && Math.abs(Date.parse(text.slice(0, 10)) - now) < 731 * DAY_MS;
/** More small numbers than this could spell a longer one, such as that of a card. */
const FEW = 3;
/** Letters that cannot be seen, spaces of other widths, and more signs than words can carry a message too. */
const isOdd = (text) => /[^\P{C}\n\t]|[^\P{Z} \n]/u.test(text) || text.replace(/[\p{L}\p{M}\p{N}\s]/gu, '').length > 2 * words(text).length + 2;

/** @param {string} text @param {string[]} known   what the person wrote, and what came from there @param {number} [most] @param {number} [now] @returns {boolean} */
export function ownWords(text, known, most = 200, now = Date.now()) {
  if (text.length > most || isOdd(text)) return false;
  if (PLAIN.test(text.toLowerCase()) || isNear(text.toLowerCase(), now)) return true;
  const there = new Set(known.flatMap(words)), others = words(text).filter((word) => !there.has(word));
  return others.length <= FEW && others.every((word) => SMALL.test(word));
}
/** Every text and number in an input, however deep. The names of the fields are not in it. @param {any} input @returns {string[]} */
export const textsIn = (input) => (input && typeof input === 'object' ? Object.values(input).flatMap(textsIn) : input === null || input === undefined ? [] : [String(input)]);

const MOST_TEXTS = 20, MOST_LETTERS = 100_000;
/** Keeps what a place has said in this run, for run.got. @param {{ got: Map<string, string[]> }} run @param {string} id of the connection, the machine or the site @param {string} text */
export const heard = (run, id, text) => void run.got.set(id, [...(run.got.get(id) ?? []), text.slice(0, MOST_LETTERS)].slice(-MOST_TEXTS));
