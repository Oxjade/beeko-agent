// The name of a machine or a phone as every side writes it: the app, the server and each machine. It stands in the text that a phone signs, so it has to be the same everywhere.
const LONGEST = 40, LONGEST_GIVEN = 32;

/** No comma, because several names stand in one line of a yes. An iPhone types a curved quote, and at most three marks sit on one letter, because more would lie over the next line. */
export const machineName = (name) => [...String(name ?? '').normalize('NFC').replace(/[\u2018\u2019\u02BC\u0060\u00B4]/g, "'").replace(/\s+/g, ' ').replace(/[^\p{L}\p{M}\p{N} ._'()-]/gu, '').replace(/(\p{M}{3})\p{M}+/gu, '$1').replace(/ +/g, ' ').trim()].slice(0, LONGEST).join('').trim();

const SIGN = String.raw`[\p{L}\p{N}]`;
/** Sixteen signs of a code in a row with a digit among them, see code.js, and four groups of four, in which a letter may only look like such a sign. */
const IN_ROW = /(?=\D{0,15}\d)[\dA-HJKMNP-TV-Z]{16}/i, IN_GROUPS = new RegExp(`(?<!${SIGN})(?:${SIGN}{4}[^\\p{L}\\p{N}]*){3}${SIGN}{4}(?!${SIGN})`, 'gu');
/** Reads like the code of a phone, whatever gaps stand in it, or like the title of the page with the code. */
export function isLikeCode(name) {
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC'), whole = plain.replace(/[^\p{L}\p{N}]/gu, '');
  return IN_ROW.test(whole) || /phones?code/i.test(whole) || (plain.match(IN_GROUPS) ?? []).some((one) => /\p{N}/u.test(one));
}
/** A name that a person or a server gave to a machine or a phone, as it may stand on a card: letters, digits, spaces and - _ ' and no full stop, so it is no sentence and no code. Any other one is left out and not repaired. @returns {string} '' when it cannot stand there */
export const givenName = (name) => (typeof name === 'string' && /^[\p{L}\p{M}\p{N} _'-]+$/u.test(name) && /[\p{L}\p{N}]/u.test(name) && machineName(name) === name && [...name].length <= LONGEST_GIVEN && !isLikeCode(name) ? name : '');
/** Whether this can be the name that a machine has for itself. It may be longer and hold a full stop, but not the end of a sentence. */
export const isOwnName = (name) => typeof name === 'string' && name !== '' && machineName(name) === name && !/\.(?!\S)/.test(name) && !isLikeCode(name);
const NAMELESS = 'a machine';
/** What a card and a signed text call a machine: its own name first, because that one is from the machine, and behind it in quotes the one that the person gave it. A name of several words stands in quotes too: without them it could pass for words of the card.
 *  When neither can stand there, the beginning of its number does, so that two of them can be told apart. */
export const labelOf = ({ name, shown, id }) => `${!isOwnName(name) ? NAMELESS : name.includes(' ') ? `"${name}"` : name}${shown !== name && givenName(shown) ? ` "${shown}"` : !isOwnName(name) && id ? ` (${id.slice(0, 6)})` : ''}`;
/** Whether labelOf could have written this. */
export const isLabel = (text) => { const [all, words, word, shown, id] = /^(?:a machine|"([^"]+)"|([^" ]+))(?: "([^"]+)"| \(([\w-]{4,6})\))?$/.exec(typeof text === 'string' ? text : '') ?? []; return all !== undefined && labelOf({ name: words ?? word, shown, id }) === text; };
