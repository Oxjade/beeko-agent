// Safe web reading: which addresses are free, a guard for the home network, and pages turned into text.
import { lookup as dnsLookup } from 'node:dns';
import { request as plainRequest } from 'node:http';
import { request as secureRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { pipeline } from 'node:stream';
import { createBrotliDecompress, createGunzip } from 'node:zlib';
import brand from '../../brand.json' with { type: 'json' };
import { listed } from './checks.js';

/** @typedef {import('./allow.js').Rule} Rule */
/** @typedef {import('./tools/index.js').Here} Here */
/** @typedef {{ ok: boolean, url: string, status: number, text: string, links: string[] }} Page
 *  url is the final address. text begins with the title and the address, or says what went wrong. links: the first 40 addresses on the page.
 *  text always needs the fence, also when ok is false: it can hold words of the site. */

/** One spelling for the same address, or null when it is not an ordinary web address. */
export function plainAddress(text) {
  let url;
  try { url = new URL(String(text).trim()); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  url.hash = '';
  return url;
}
/** Every web address written in a text the person sent, or a page contained. */
export const addressesIn = (text) => (text.match(/https?:\/\/[^\s<>"'`）】」]{1,2000}/g) ?? [])
  .map((found) => {
    let end = found.length;
    while (end && '.,;:!?)]}'.includes(found[end - 1])) end--; // A pattern for this would be slow on a hostile page.
    return plainAddress(found.slice(0, end))?.href;
  }).filter(Boolean);

/** 'free' or 'ask', with the reason shown on the card.
 *  written: addresses the person wrote. links: links on pages already read. trusted: hosts of bundled skills.
 *  sites: hosts the person always allows. outside: run.outside or room.outside. me: the name of the agent. */
export function webRule(url, { written, links, trusted, sites, outside, me = brand.name }) {
  if (trusted.has(url.hostname) || written.has(url.href)) return { level: 'free' };
  if (outside) {
    if (links.has(url.href)) return { level: 'free', counted: true };
    if (sites.has(url.hostname) && !url.search && url.pathname.length <= 80) return { level: 'free' };
    return { level: 'ask', why: `${me} wrote this address itself.`, own: true };
  }
  if (sites.has(url.hostname)) return { level: 'free' };
  const parts = [...url.hostname.split('.'), ...url.pathname.split('/'), ...[...url.searchParams].flat()];
  if (url.href.length > 300 || parts.some((part) => part.length > 80)) return { level: 'ask', why: 'This address is unusually long. It could carry private details.' };
  return { level: 'free' };
}

const blocked = new BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(ip, bits, 'ipv4');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const oddV6 = new BlockList();
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) oddV6.addSubnet(ip, bits, 'ipv6');

/** True only for ordinary addresses on the public internet. */
export function isPublic(ip) {
  const version = isIP(ip);
  if (version === 4) return !blocked.check(ip, 'ipv4');
  if (version === 6) return publicV6.check(ip, 'ipv6') && !oddV6.check(ip, 'ipv6');
  return false;
}

const LOOK_MS = 10_000;
let mine = { at: -Infinity };
/** Whether a public address belongs to this server itself. What it runs there may be shut to everybody outside, and from here it would answer. A server has the whole /64 of its IPv6 address. */
export function isHere(ip, { now = performance.now(), read = networkInterfaces } = {}) {
  if (now - mine.at > LOOK_MS || read !== mine.read) {
    mine = { at: now, read, list: new BlockList() };
    for (const { address, family } of Object.values(read()).flat()) if (isPublic(address)) mine.list.addSubnet(address, family === 'IPv6' ? 64 : 32, family.toLowerCase());
  }
  return isPublic(ip) && mine.list.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}
/** Whether the person has written the name of this host. */
export const wrote = ({ said }, host) => said.some((text) => { const all = text.toLowerCase(), at = all.indexOf(host); return at >= 0 && !/[\p{L}\p{N}-]/u.test((all[at - 1] ?? ' ') + (all[at + host.length] ?? ' ')) && !/^\.[\p{L}\p{N}]/u.test(all.slice(at + host.length)); });

/** Node connects only to the addresses returned here, so the name cannot change in between. */
export function guardedLookup(allowed = isPublic, resolve = dnsLookup) {
  return (host, options, done) => resolve(host, { all: true, verbatim: true }, (error, list) => {
    if (error) return done(error);
    // Keep the public ones. Some networks add a translated address (64:ff9b::) beside every normal one.
    const good = list.filter((item) => allowed(item.address));
    if (!good.length) return done(new Error('That address is inside a private network.'));
    if (options.all) return done(null, good);
    done(null, good[0].address, good[0].family);
  });
}

// ---- A page to text ----

const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Set(['script', 'style', 'title', 'textarea', 'iframe']); // What is inside is not read as tags.
const GONE = new Set(['script', 'style', 'noscript', 'svg', 'template', 'textarea', 'iframe']);
const ALONE = new Set(['p', 'li', 'td', 'th', 'tr', 'dt', 'dd', 'option']); // Often not closed: the next one closes them.
const LINES = new Set(`address article aside blockquote br caption dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6
  header hr li main nav ol option p pre section table title tr ul`.split(/\s+/));
const HIDDEN = /display\s*:\s*none|visibility\s*:\s*hidden|(opacity|font-size)\s*:\s*0(?![\d.]*[1-9])/i;
const MAX_LINKS = 40;

const ENTITIES = {
  __proto__: null, amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bull: '•', middot: '·', deg: '°', times: '×',
  frac12: '½', plusmn: '±', larr: '←', rarr: '→', szlig: 'ß', oslash: 'ø', Oslash: 'Ø', aelig: 'æ', AElig: 'Æ', iexcl: '¡', iquest: '¿', shy: '',
};
const ACCENTS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', ring: '\u030A', cedil: '\u0327' };
const decode = (text) => text.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,9});/gi, (whole, name) => {
  if (name[0] === '#') {
    const code = /x/i.test(name[1]) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code && code <= 0x10FFFF ? String.fromCodePoint(code) : '';
  }
  const accent = ACCENTS[name.slice(1)];
  return ENTITIES[name] ?? (accent ? (name[0] + accent).normalize('NFC') : whole);
});

/** Where a tag ends. A ">" inside quotes does not count, unless the quote is never closed. */
function tagEnd(html, from) {
  let quote = '';
  for (let i = from; i < html.length; i++) {
    const char = html[i];
    if (quote) { if (char === quote) quote = ''; }
    else if (char === '>') return i;
    else if (char === '"' || char === "'") quote = char;
  }
  return html.indexOf('>', from);
}
function attributes(tag) {
  if (!/[a-z]/i.test(tag)) return {};
  const found = Object.create(null);
  for (const [, name, double, single, bare] of tag.slice(0, 4000).matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    found[name.toLowerCase()] ??= decode(double ?? single ?? bare ?? '');
  }
  return found;
}
/** Collects words. Spaces are joined, and every line break is kept once. */
class Lines {
  parts = []; links = []; last = '\n';
  add(text) {
    const next = /\s$/.test(this.last) ? text.replace(/^ /, '') : text;
    if (!next) return;
    this.parts.push(next);
    this.last = next.at(-1);
  }
  text() { return this.parts.join('').split('\n').map((line) => line.trimEnd()).filter((line) => !/^[-| ]*$/.test(line)).join('\n'); }
}

/** Walks through the page once, without patterns over the whole text, so that no page can keep the hub busy. It does not have to be
 *  exact, because the result is outside text in any case.
 *  @param {string} html @param {string} address for links without a host @returns {{ title: string, text: string, links: string[] }} */
export function pageToText(html, address) {
  const low = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase()); // Unlike toLowerCase, this never changes the length.
  const open = []; // { name, hidden, link }
  const count = Object.create(null);
  const [all, inner] = [new Lines(), new Lines()]; // inner: only what is in <main> or <article>.
  let title = '';
  let addresses = 0;
  const write = (text) => {
    if (open.at(-1)?.hidden) return;
    all.add(text);
    if (count.main || count.article) inner.add(text);
  };
  const say = (raw) => write(count.pre ? decode(raw) : decode(raw).replace(/\s+/g, ' '));
  const leave = () => {
    const { name, link } = open.pop();
    if (link) {
      write(` (${link})`);
      for (const lines of count.main || count.article ? [all, inner] : [all]) lines.links.push(link);
    }
    if (LINES.has(name)) write('\n');
    count[name]--;
  };
  const enter = (name, tag) => {
    if (ALONE.has(name) && open.at(-1)?.name === name) leave();
    const given = attributes(tag);
    const hidden = open.at(-1)?.hidden || GONE.has(name) || 'hidden' in given || given['aria-hidden'] === 'true' || HIDDEN.test(given.style ?? '');
    if (LINES.has(name)) write('\n');
    if (VOID.has(name)) return;
    let link;
    // An address takes time to read, so a page of nothing but links gets only its first thousand.
    if (name === 'a' && !hidden && given.href && !given.href.startsWith('#') && ++addresses <= 1000) link = plainAddress(URL.parse(given.href, address)?.href)?.href;
    open.push({ name, hidden, link });
    count[name] = (count[name] ?? 0) + 1;
    if (name === 'li') write('- ');
    if (name === 'td' || name === 'th') write(' | ');
  };

  for (let at = 0; at < html.length;) {
    let next = html.indexOf('<', at);
    while (next >= 0 && !/[a-z/!?]/.test(low[next + 1] ?? '')) next = html.indexOf('<', next + 1);
    if (next < 0) next = html.length;
    if (next > at) say(html.slice(at, next));
    if (next === html.length) break;
    if (html.startsWith('<!--', next)) {
      const end = html.indexOf('-->', next + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const end = tagEnd(html, next + 1);
    if (end < 0) break;
    at = end + 1;
    const [, closing, name] = /^<(\/?)([a-z][a-z\d-]*)/.exec(low.slice(next, next + 40)) ?? [];
    if (!name) continue;
    if (closing) {
      while (count[name] > 0) if (open.at(-1).name === name) { leave(); break; } else leave();
      continue;
    }
    enter(name, html.slice(next + 1 + name.length, end));
    if (!RAW.has(name)) continue;
    const close = low.indexOf(`</${name}`, at);
    if (close < 0) break;
    if (name === 'title' && !open.at(-1).hidden) title ||= decode(html.slice(at, close)).replace(/\s+/g, ' ').trim().slice(0, 200);
    at = close;
  }
  while (open.length) leave();
  const middle = inner.text();
  const used = middle.length > 500 ? inner : all;
  return { title, text: used === inner ? middle : all.text(), links: [...new Set(used.links)].slice(0, MAX_LINKS) };
}

// ---- Reading ----

const MAX_PAGE = 1_500_000;
const PAGE_MS = 28_000; // A little less than the 30 seconds of read_page, so that the plain message below arrives.
const KEEP_MS = 15 * 60_000;
const LINK_READS = 6;
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; Beeko)', accept: 'text/html,application/json,text/*;q=0.9,*/*;q=0.5', 'accept-encoding': 'gzip, br',
};

const UNPACK = new Map([['gzip', createGunzip], ['x-gzip', createGunzip], ['br', createBrotliDecompress]]); // A map, because a site can also send the word "constructor".

function explain(error, url, upgraded) {
  if (/private network/.test(error.message)) return 'That address is inside a private network, so I did not read it.';
  if (error.name === 'TimeoutError') return `${url.hostname} did not answer in time.`;
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) return `Could not find ${url.hostname}. The name may be wrong, or this server cannot reach its DNS.`;
  if (upgraded) return 'This site only works without encryption, so I did not read it.';
  if (/CERT|SELF_SIGNED|SIGNATURE/.test(error.code ?? '')) return `${url.hostname} has no valid certificate, so I did not read it.`;
  return `Could not reach ${url.hostname}.`;
}
/** In the encoding that the site or the page names. */
function toText(bytes, type) {
  const name = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(bytes.toString('latin1', 0, 2048))?.[1] ?? 'utf-8';
  try { return new TextDecoder(name).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
const isWords = (type) => /^(text\/|application\/([\w.+-]*\+)?(json|xml)|application\/(javascript|x-ndjson|yaml))/.test(type);

export class Web {
  #kept = new Map();

  /** @param {import('./server.js').Parts} parts  parts.net goes into guardedLookup; plain skips the https and port rule */
  constructor(parts) { this.parts = parts; }

  /** Turns http into https. Gives the reason when an address can never be read. */
  #prepare(url) {
    const { allowed = isPublic, plain } = this.parts.net;
    const secure = new URL(url);
    if (!plain) secure.protocol = 'https:';
    // Node does not look up a host that is already a number, so the guard below would never see it.
    const host = secure.hostname.replace(/^\[|\]$/g, '');
    const problem = isIP(host) && !allowed(host) ? 'That address is inside a private network, so I did not read it.'
      : !plain && secure.port ? 'I can only read ordinary web addresses, without a port number.' : undefined;
    return { secure, problem, upgraded: secure.protocol !== url.protocol };
  }

  /** The rule for read_page and for a watch on a page. Uses here.run.written, links, linkReads, outside and roomOutside, allow.sites() and skills.trustedSites().
   *  found is { url: URL }. A free link is noted in run.linkReads at once, so that calls that run together cannot pass the limit. @param {string} address @param {Here} here @returns {Rule} */
  rule(address, here) {
    const url = plainAddress(address);
    if (!url) return { level: 'refuse', text: 'That is not a full web address. It must start with https:// and hold no name or password.' };
    const { problem } = this.#prepare(url);
    if (problem) return { level: 'refuse', text: problem };
    const { run, allow, skills } = here;
    const sites = allow.sites(), me = here.store.agentName();
    let { level, why, own, counted } = webRule(url, { written: run.written, links: run.links, trusted: skills.trustedSites(), sites, outside: run.outside || run.roomOutside, me });
    const seen = [...new Set([...run.seen ?? [], ...run.seenBefore ?? []])];
    if (own && seen.length) why = `${me} read ${listed(seen)} in this chat, and it wrote this address itself.`;
    if (counted && !run.results?.has(url.href) && !run.linkReads.has(url.href) && run.linkReads.size >= LINK_READS) [level, why] = ['ask', `${me} already followed ${LINK_READS} links on its own.`];
    if (level === 'free') {
      if (counted && !run.results?.has(url.href)) run.linkReads.add(url.href);
      return { level, found: { url } };
    }
    const sends = [...url.searchParams].map(([name, value]) => `${name} = ${value}`).join(', ');
    return {
      level, found: { url }, same: url.href,
      card: { about: 'web', title: 'Read this web address?', exact: url.href, warning: why, ...(sends && { detail: `Sends to ${url.hostname}: ${sends}` }) },
      // On a site that is already on the list, "Always allow" would change nothing, and a saved yes must not cover this address.
      ...(!sites.has(url.hostname) && { always: { kind: 'site', values: [url.hostname], label: `Read pages on ${url.hostname}`, button: 'Always allow this site' } }),
    };
  }

  /**
   * Reads a page (7.5). Keeps results for 15 minutes. The text has no fence yet.
   * @param {URL} url @param {{ signal: AbortSignal, mayGo?: (url: URL) => boolean, fresh?: boolean, named?: (host: string) => boolean }} options
   *   mayGo is asked before a redirect to another host; without it such a redirect stops. fresh skips the kept result, for a watch. named: whether the person wrote this host, so that it may be this server itself.
   * @returns {Promise<Page>} Throws only when the signal stops it.
   */
  async read(url, { signal, mayGo = () => false, fresh = false, named = () => true }) {
    const now = this.parts.clock.now();
    for (const [address, { at }] of this.#kept) if (now - at > KEEP_MS || this.#kept.size > 20) this.#kept.delete(address);
    const kept = this.#kept.get(url.href);
    if (kept && !fresh) return kept.page;
    const page = await this.#follow(url, AbortSignal.any([signal, AbortSignal.timeout(PAGE_MS)]), mayGo, named);
    signal.throwIfAborted();
    if (page.ok) this.#kept.set(url.href, { at: now, page });
    return page;
  }

  async #follow(start, signal, mayGo, named) {
    let url = start;
    let reached = 0; // The answer of the last site. After a redirect even "Could not find <name>" holds words that a stranger chose.
    for (let hops = 0; ; hops++) {
      const { secure, problem, upgraded } = this.#prepare(url);
      const failed = (text, status = reached) => ({ ok: false, url: secure.href, status, text, links: [] });
      if (problem) return failed(problem);
      url = secure;
      let answer;
      try { answer = await this.#get(url, signal, named); } catch (error) { return failed(explain(signal.aborted ? signal.reason : error, url, upgraded)); }
      const { status, type, location, bytes, cut } = answer;
      if (location) {
        const next = plainAddress(URL.parse(location, url)?.href);
        if (!next) return failed('This page leads to something that is not a web page.', status);
        if (hops === 3) return failed('This page leads from one address to the next, so I stopped after 3.', status);
        if (next.hostname !== url.hostname && !mayGo(next)) return failed(`Not read. This page leads to another site. To go there, call read_page with ${next.href}`, status);
        [url, reached] = [next, status];
        continue;
      }
      if (type && !isWords(type)) return failed(`This is not a page but a file (${type.split(';')[0].slice(0, 60)}), so I cannot read it.`, status);
      const raw = toText(bytes, type);
      const isPage = /html/.test(type) || (!type && /^\s*</.test(raw));
      const { title, text, links } = isPage ? pageToText(raw, url.href) : { title: '', text: raw, links: [] };
      if (status >= 400) return failed(`${url.hostname} answered with error ${status}.\n${text.slice(0, 500)}`.trim(), status);
      const notes = [
        isPage && raw.length > 5000 && text.length < 200 && 'This page seems to need a real browser, so the text may be incomplete. Do not guess the rest.',
        cut && 'This page is very long. Only the first 1.5 MB was read.',
      ].filter(Boolean);
      return { ok: true, url: url.href, status, links, text: [`${title && `${title} - `}${url.href}`, ...notes, '', text || '(no text)'].join('\n') };
    }
  }

  /** One request. Stops at 1.5 MB, counted after unpacking, because a small packed page can hold gigabytes. */
  async #get(url, signal, named) {
    const { allowed: may = isPublic, resolve: find } = this.parts.net, allowed = named(url.hostname) ? may : (ip) => may(ip) && !isHere(ip), number = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(number) && !allowed(number)) throw new Error('That address is inside a private network.'); // Node never looks up a number, so the lookup below would not see it.
    return new Promise((resolve, reject) => {
      const send = url.protocol === 'https:' ? secureRequest : plainRequest;
      const request = send(url, { signal, headers: HEADERS, lookup: guardedLookup(allowed, find), agent: false }, async (response) => {
        const { statusCode: status, headers } = response;
        const type = (headers['content-type'] ?? '').toLowerCase();
        if (status >= 300 && status < 400 && headers.location) {
          response.destroy();
          return resolve({ status, type, location: headers.location });
        }
        const unpack = UNPACK.get(headers['content-encoding']);
        const body = unpack ? pipeline(response, unpack(), () => {}) : response; // A broken connection ends both.
        const chunks = [];
        let size = 0;
        try {
          for await (const chunk of body) {
            chunks.push(chunk);
            size += chunk.length;
            if (size > MAX_PAGE) break; // Leaving the loop also closes the connection.
          }
          resolve({ status, type, bytes: Buffer.concat(chunks).subarray(0, MAX_PAGE), cut: size > MAX_PAGE });
        } catch (error) { reject(error); }
      });
      request.on('error', reject);
      request.end();
    });
  }
}
