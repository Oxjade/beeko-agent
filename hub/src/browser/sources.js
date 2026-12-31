// Where an answer comes from. This is written down by code from what really happened: which pages were opened, which ones stood only in the list of a search, and whether a price
// that stands beside an address stands on that page too. The AI has no say in it.
import { addressesIn, isPublic } from '../web.js';

/** @typedef {{ url: string, asked?: string, title?: string, text: string, how: 'read'|'found' }} Page */
/** The field `sources` of a chat message, see shared/from-hub/browser.js. @typedef {{ url: string, title?: string, how: 'read'|'found'|'none'|'before'|'also', doubts?: string[] }} Source */

const MOST = 12, MOST_TEXT = 400_000, DOUBTS = 3, NEAR = 120;

/** One spelling for an address as people write it: without www, without what only says who sent the reader, and without the last slash. bare: without the question behind it too. */
function keyOf(address, bare = false) {
  const url = URL.parse(address);
  if (!url) return address;
  let path = url.pathname.replace(/\/+$/, '');
  try { path = decodeURIComponent(path); } catch { /* It stays as it is. */ }
  return `${url.host.replace(/^www\./, '')}${path}${bare ? '' : url.search}`.normalize('NFC');
}
export const siteOf = (address) => URL.parse(address)?.host.replace(/^www\./, '') ?? '';
/** What a page is called: the first line of its text is "title - address". */
const titleIn = (text, url) => { const [first] = text.split('\n', 1), end = first.lastIndexOf(' - http'); return end > 0 ? first.slice(0, end) : first.startsWith('http') ? '' : siteOf(url); };
const clean = (title) => title.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 120).toWellFormed();

/** Keeps what a tool has read or found, for the end of the answer. @returns {{ url: string, title?: string, how: string }[]} what the row in the log holds of it */
export function keepPages(run, pages, text) {
  return pages.map(({ url, asked, title = titleIn(text, url), text: own = text, how = 'read' }) => {
    const page = { url, title: clean(title), how };
    run.pages.push({ ...page, ...(asked && { asked }), text: own.slice(0, MOST_TEXT) });
    return page;
  });
}

/** All pages that can be meant, by their address. Several looks at one page are one entry. */
function known(run) {
  const all = new Map(), names = new Map();
  const add = ({ url, asked, title, text, how }, earlier) => {
    const key = keyOf(url), page = all.get(key) ?? { url, title, texts: [], how: 'found' };
    if (!all.has(key)) all.set(key, page);
    if (how === 'read') { page.how = earlier && page.how !== 'read' ? 'before' : 'read'; page.title = title || page.title; }
    page.texts.push(text);
    for (const name of [key, keyOf(url, true), ...(asked ? [keyOf(asked), keyOf(asked, true)] : [])]) if (!names.has(name)) names.set(name, page);
  };
  for (const { run: of, json } of run.job ? [] : run.parts.log.rows(run.room)) if (of !== run.id && json.pages) for (const page of json.pages) add({ ...page, text: json.text }, true);
  for (const page of run.pages) add(page);
  return { all: [...all.values()], find: (address) => names.get(keyOf(address)) ?? names.get(keyOf(address, true)) };
}

const edge = '[\\p{L}\\p{N}._~%/-]', escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Which pages this text names, in the order in which they stand there. An address that nobody opened is named too. */
function namedIn(text, { all, find }) {
  const at = [], addresses = addressesIn(text);
  let from = 0;
  for (const url of addresses) { const place = text.indexOf(siteOf(url), from); from = Math.max(from, place); at.push([place, find(url) ?? { url, title: '', texts: [], how: 'none' }]); }
  const rest = addresses.length ? text.replace(/https?:\/\/[^\s<>"'`）】」]+/g, (address) => ' '.repeat(address.length)) : text; // "fernhost.example/prices", without the beginning.
  for (const page of all) {
    const site = siteOf(page.url), names = [keyOf(page.url), keyOf(page.url, true), ...(all.filter(({ url }) => siteOf(url) === site).length === 1 ? [site] : [])];
    const place = names.map((name) => rest.search(new RegExp(`(?<!${edge})(?:www\\.)?${escaped(name)}/?(?!${edge.replace('.', '')}|\\.[\\p{L}\\p{N}])`, 'iu'))).find((found) => found >= 0);
    if (place !== undefined) at.push([place, page]);
  }
  return [...new Set(at.sort(([a], [b]) => a - b).map(([, page]) => page))].filter((page, index, list) => page.how !== 'none' || list.findIndex(({ url }) => keyOf(url) === keyOf(page.url)) === index);
}

// ---- Prices ----

const CODES = Intl.supportedValuesOf('currency').join('|'), WORDS = 'euros?|dollars?|pounds?|francs?|franken|kron(?:er|or|en)|yen|yuan|rupees?|rupien|naira|rand|pesos?|reais|real|zloty|złoty|lira|shillings?|cents?';
const MONEY = `(?:\\p{Sc}|(?<!\\p{L})(?:(?:US|A|C|NZ|HK|S)\\$|(?:${CODES}|${WORDS}|kr|zł|Kč|Fr\\.|Rs\\.?)(?!\\p{L})))`, NUMBER = `\\d{1,3}(?:[.,'’\\u00A0\\u202F ]\\d{3})+(?:[.,]\\d{1,2})?(?![\\d])|\\d+(?:[.,]\\d{1,2})?(?!\\d)`;
const AMOUNT = new RegExp(`(?<!\\d[.,]?)(?:(?<before>${MONEY})\\s?(?<one>${NUMBER})|(?<two>${NUMBER})(?:[.,]-+)?\\s?(?<after>${MONEY}))`, 'giu');
const ABOUT = /(?:~|≈|(?<!\p{L})(?:about|around|roughly|approx(?:imately|\.)?|nearly|almost|over|under|below|above|up to|less than|more than|some|ca\.?|circa|etwa|rund|ungefähr|knapp|unter|über|bis|environ|cerca de|unos)(?!\p{L}))\s*$/iu;
/** 1234.5 from "1,234.50", "1.234,50" and "1 234,5". */
function valueOf(number) {
  const whole = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(number.replace(/[\s'’]/g, ''));
  return Number(`${whole[1].replace(/\D/g, '')}.${whole[2] ?? 0}`);
}
const amountsIn = (text) => [...text.matchAll(AMOUNT)].filter(({ index }) => !ABOUT.test(text.slice(Math.max(0, index - 20), index))).map(({ 0: words, index, groups }) => ({ words: words.trim(), at: index, value: valueOf(groups.one ?? groups.two) }));
/** What two prices make that stand beside each other, such as a night and its tax. */
const sumsIn = (text) => new Set(amountsIn(text).flatMap(({ at, value }, i, all) => all.slice(i + 1, i + 4).filter((next) => next.at - at < NEAR).map((next) => value + next.value)));
const numbersIn = (text) => new Set([...text.matchAll(new RegExp(`(?<![\\d])(?:${NUMBER})`, 'gu')), ...text.matchAll(/(?<!\d)\d+(?:[.,]\d{1,2})?(?!\d)/g)].map(([number]) => valueOf(number)));
const same = (a, b) => Math.abs(a - b) < 0.006;

/** What belongs together: a row of a table, a point of a list with all that is indented below it, or a few lines without a gap. */
function blocksOf(text) {
  const blocks = [];
  let open = false, list = false;
  for (const line of text.split('\n')) {
    const point = /^(?:[-*+•]|\d{1,3}[.)])\s/.test(line), row = /^\s*\|/.test(line), deeper = /^\s{2,}\S/.test(line);
    if (!line.trim() || /^#{1,6}\s/.test(line)) { if (!list || !line.startsWith(' ')) open = false; list &&= open; continue; }
    if (row || point || !open || (list && !deeper && row)) blocks.push(line); else blocks[blocks.length - 1] += `\n${line}`;
    open = !row; list = point || (list && deeper);
  }
  return blocks;
}

/** Prices that stand beside a page which does not hold them, by the page. Sums, differences and a year of twelve months are counting and no mistake.
 *  @returns {Map<any, string[]>} */
function doubtsIn(text, pages, said) {
  const doubts = new Map(), all = amountsIn(text).map(({ value }) => value), wrote = numbersIn(said.join('\n'));
  for (const block of blocksOf(text)) {
    const amounts = amountsIn(block), named = amounts.length ? namedIn(block, pages).filter(({ texts }) => texts.length) : [];
    if (!named.length) continue;
    const whole = named.flatMap(({ texts }) => texts).join('\n'), there = [...numbersIn(whole)], joined = whole.replace(/\D+/g, ' ');
    let sums = null;
    const stands = (value) => wrote.has(value) || there.some((one) => same(one, value)) || (!Number.isInteger(value) && new RegExp(`(?<!\\d)${Math.trunc(value)} ?${String(Math.round((value % 1) * 100)).padStart(2, '0')}(?!\\d)`).test(joined)); // 5 90, where the cents stand small above.
    const counted = (value) => [...(sums ??= sumsIn(whole))].some((one) => same(one, value)) || there.some((one) => Math.abs(one * 12 - value) < 0.13 || Math.abs(one / 12 - value) < 0.011) || all.some((a) => all.some((b) => a !== value && b !== value && (same(a + b, value) || same(Math.abs(a - b), value))));
    for (const { words, value } of amounts) if (!stands(value) && !counted(value)) for (const page of named) doubts.set(page, [...new Set([...(doubts.get(page) ?? []), words])]);
  }
  return doubts;
}

// ---- What the phone gets ----

/** Is this an address that anybody can open? One in the own network is no source. */
export const isOutside = (address) => { const { hostname = '' } = URL.parse(address) ?? {}; return /\.\p{L}[\p{L}\p{N}-]+$/u.test(hostname) ? !/\.(?:local|lan|home|internal|localhost)$/i.test(hostname) : isPublic(hostname.replace(/^\[|\]$/g, '')); };
const wordsOf = (run) => [...run.said, ...run.request];
/** The prices of the answer that do not stand on the page beside them, as lines for the check. @param {import('../run.js').Run} run */
export function priceDoubts(run) {
  const { text } = run.message;
  if (!text || !run.pages.length) return [];
  return [...doubtsIn(text, known(run), wordsOf(run))].flatMap(([{ url }, amounts]) => amounts.map((words) => `${words} does not stand on ${siteOf(url)}`)).slice(0, DOUBTS);
}
/** The pages behind an answer: first those that it names, then what was read besides. An empty list when nothing was looked up. @param {import('../run.js').Run} run @returns {Source[]} */
export function sourcesOf(run) {
  const { text } = run.message;
  if (!text || (!run.pages.length && !/https?:\/\//.test(text))) return [];
  const pages = known(run), doubts = run.pages.length ? doubtsIn(text, pages, wordsOf(run)) : new Map();
  const named = namedIn(text, pages).filter(({ how, url }) => how !== 'none' || (run.pages.length && isOutside(url) && !run.written.has(url)));
  const besides = pages.all.filter((page) => page.how === 'read' && !named.includes(page));
  return [...named.map((page) => ({ page, how: page.how })), ...besides.map((page) => ({ page, how: named.length ? 'also' : 'read' }))].slice(0, MOST)
    .map(({ page, how }) => ({ url: page.url, ...(page.title && { title: page.title }), how, ...(doubts.has(page) && { doubts: doubts.get(page).slice(0, DOUBTS) }) }));
}
