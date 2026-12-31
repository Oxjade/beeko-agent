// What a site gets to know without a card. A small number, a word of the page or a button with one letter on it says next to nothing, and twenty of them say the number of a card.
// So all of them are counted together for one site and one job, and neither a new page nor another way of telling begins a new count.
import { ownWords } from '../own-words.js';
import { isSecret, plainWords } from './words.js';

/** So many small things are free. Then comes a card that names them all, and after a yes the count begins again. */
const MOST = 3;

export class Ledger {
  #jobs = new WeakMap();
  /** The addresses that the person wrote are the same for a job and for its helpers. */
  #of({ written }, site) {
    const sites = this.#jobs.get(written) ?? new Map(), one = sites.get(site) ?? { sum: 0, says: [], keys: new Set(), turn: 1 };
    this.#jobs.set(written, sites.set(site, one));
    return one;
  }
  /** Whether this may go without a card. key: the same thing is counted once. */
  fits(run, site, weight, key) { const one = this.#of(run, site); return (key !== undefined && one.keys.has(key)) || one.sum + weight <= MOST; }
  add(run, site, weight, says, key) {
    const one = this.#of(run, site);
    if (!weight || (key !== undefined && one.keys.has(key))) return;
    if (key !== undefined) one.keys.add(key);
    one.sum += weight;
    one.says.push(says);
  }
  /** The person has seen all of it. */
  clear(run, site) { Object.assign(this.#of(run, site), { sum: 0, says: [] }); }
  /** What went there without a card, in one line, or ''. */
  says(run, site) {
    const { says } = this.#of(run, site), all = says.map((text) => text.replace(/\s+/g, ' ').slice(0, 60)).join(', ');
    return all ? `Already given there without asking: ${all.slice(0, 400)}.` : undefined;
  }
  /** Turning to page 2, then 3, then 4 says nothing. Any other order of numbers does. */
  isNext(run, site, number) { return number === this.#of(run, site).turn + 1; }
  turned(run, site, number) { this.#of(run, site).turn = number; }
}

const wordsOf = (text) => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** How much these words tell somebody who knows the page. 0: the person wrote them. Infinity: only the AI knows them.
 *  A day, a time, or words that stand on the page one after the other are one thing. @param {string} text @param {string[]} said @param {string[]} [page] its lines */
export function weightOf(text, said, page = []) {
  if (!ownWords(text, [...said, ...page])) return Infinity;
  const theirs = new Set(said.flatMap(wordsOf)), words = wordsOf(text), fresh = words.filter((word) => !theirs.has(word));
  if (!fresh.length) return 0;
  if (ownWords(text, [], 20) && !/\s/.test(text.trim())) return 1;
  const whole = ` ${words.join(' ')} `;
  return page.some((line) => ` ${wordsOf(line).join(' ')} `.includes(whole)) ? 1 : fresh.length;
}
/** The same for something that is pressed or chosen. One letter or a number is a key of a keyboard. */
export function pressWeight(words, said) {
  const own = wordsOf(words), theirs = new Set(said.flatMap(wordsOf));
  if (own.length && own.every((word) => theirs.has(word))) return 0;
  return own.length === 1 && (/^\d+$/.test(own[0]) || [...own[0]].length < 3) ? 1 : 0.5;
}
/** The words that stand in none of these texts. @param {string} text @param {string[]} known */
export function freshIn(text, known) { const there = new Set(known.flatMap(wordsOf)); return wordsOf(text).filter((word) => !there.has(word)); }

// ---- What is in a request ----

const MOST_ROWS = 30;
/** What a page sends, as names and values, or null when it is written in a way that cannot be shown like that. @param {string} body @returns {[string, string][]|null} */
export function rowsIn(body) {
  if (!body) return [];
  const rows = [], text = body.trim();
  if (/^[[{]/.test(text)) {
    let value;
    try { value = JSON.parse(text); } catch { return null; }
    const go = (name, one, deep) => {
      if (rows.length > MOST_ROWS || deep > 6) return void (rows.length = MOST_ROWS + 1);
      if (one && typeof one === 'object') for (const [key, inner] of Object.entries(one)) go([name, /^\d+$/.test(key) ? String(Number(key) + 1) : key].filter(Boolean).join(' '), inner, deep + 1);
      else rows.push([name, one === null ? 'nothing' : String(one)]);
    };
    go('', value, 0);
    return rows.length && rows.length <= MOST_ROWS && rows.every(([name]) => name) ? rows : null;
  }
  if (!/^[^\s=&]+=[^&\s]*(?:&[^\s=&]+=[^&\s]*)*$/.test(text)) return null;
  for (const [name, value] of new URLSearchParams(text)) rows.push([name, value]);
  return rows.length <= MOST_ROWS ? rows : null;
}
const MAIL = /[^\s"'<>(),;:=&@/\\]+@[^\s"'<>(),;:=&@/\\]+\.[\p{L}\d-]{2,}/gu;
/** Who gets something, and what they may do. Whoever writes a comment on a page must not decide that. */
const WHO = /(?:^|\s)(?:roles?|permissions?|access|access level|visibility|privacy|(?:is )?public|recipients?|receivers?|invitees?|members?|shared? with|collaborators?|assignees?|to|cc|bcc|audience|rolle|rechte|empfanger|an|rol|permisos?|destinatarios?|destinataires?|destinatari?o?)(?:\s\d+)?$/;
const squeezed = (text) => plainWords(text).replace(/[^\p{L}\p{N}@]+/gu, '');
/** Receivers and roles in a request that did not stand on the card. @param {string} url @param {string} body @param {string[]} seen what the person has read or written @returns {string[]} */
export function strangersIn(url, body, seen) {
  const known = squeezed(seen.join(' ')), found = [], { pathname = '', search = '' } = URL.parse(url) ?? {}, whole = (text) => { try { return decodeURIComponent(text.replaceAll('+', ' ')); } catch { return text; } };
  const rows = [...rowsIn(body) ?? [], ...new URLSearchParams(search)];
  for (const [name, value] of rows) if (value && WHO.test(plainWords(name.replace(/([a-z\d])([A-Z])/g, '$1 $2')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim())) found.push(value);
  for (const text of [whole(pathname), whole(search), whole(body)]) found.push(...text.match(MAIL) ?? []);
  return [...new Set(found)].filter((value) => squeezed(value) && !known.includes(squeezed(value)));
}

// ---- Rows of a card ----

const ENDS = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;
/** One row of a card for each field. The name comes from the page and the words from anybody, so neither can begin a row of its own: a further line is moved in. The app reads it back in factsBox().
 *  @param {Iterable<[string, string]>} fields */
export const rowsFor = (fields) => [...fields].map(([name, value]) => {
  const plain = name.normalize('NFC').replace(/[^\p{L}\p{N} ()'/-]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 38).trim(), [first = '', ...rest] = plain;
  return `${/\p{L}/u.test(first) ? first.toUpperCase() + rest.join('') : `Field ${plain}`.trim()}: ${String(value).split(ENDS).map((line) => line || ' ').join('\n    ')}`;
}).join('\n');
/** A password in a request is not for the screen. */
export const covered = ([name, value], secret) => [name, value && (isSecret(name) || (value.length > 2 && secret.has(value))) ? '(filled)' : value];
