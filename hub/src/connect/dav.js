// Calendars, contacts and files at one address over CalDAV, CardDAV and WebDAV: Nextcloud, iCloud, Fastmail, Radicale and others.
import { randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import ICAL from 'ical.js';
import { PlainError } from '../checks.js';
import { apart, tidy, write } from './ics.js';
import { ask } from './net.js';

export { changed, expand, wall, write, zoneText } from './ics.js';

/** @typedef {{ address: string, name: string, write: boolean, shared: boolean, seen: boolean, zone?: string }} Place   a calendar or an address book. shared: it belongs to somebody else. seen: others can see it, also the person's own that they share or publish. zone: for events without one
 *  @typedef {import('./ics.js').Day & { calendar: string, shared: boolean, address: string, etag?: string }} Found
 *  @typedef {{ name: string, folder: boolean, size: number, changed: number, etag?: string }} File */

const no = (text, more) => { throw Object.assign(new PlainError(text), more); };
const DAY = 86_400_000, MOST_EVENTS = 500, PART = 4 * 1024 ** 2, KEEP_MS = 30 * 60_000;
const esc = (text) => String(text).replace(/[<>&"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
/** Whether two marks mean the same version. Some servers write them with quotes in one answer and without in the next. */
export const isSame = (one, other) => !one || !other || one.replace(/^W\/|"/g, '') === other.replace(/^W\/|"/g, '');
const slash = (address) => address.replace(/\/*$/, '/');

/** Services that have calendars and contacts on two hosts, and answer from others below the same name. The person types only the name. */
const KNOWN = [
  { name: 'iCloud', at: /(^|\.)icloud\.com$/, under: 'icloud.com', calendars: 'https://caldav.icloud.com/', books: 'https://contacts.icloud.com/' },
  { name: 'Fastmail', at: /(^|\.)fastmail\.(com|fm)$/, under: 'fastmail.com', calendars: 'https://caldav.fastmail.com/', books: 'https://carddav.fastmail.com/' },
];
const KINDS = [['calendars', 'caldav', 'calendar-home-set', 'calendar'], ['books', 'carddav', 'addressbook-home-set', 'addressbook']];

const TAG = /<(?:[?!][^<>]*|(\/?)([\w.:-]+)((?:"[^"]*"|'[^']*'|[^"'<>])*?)(\/?))>/y;
/** A small reader for the XML of these servers: { name, text, more, kids }, names without their prefix, more as it stands in the tag. No entities of its own, no DTD, so nothing can be pulled in. It goes over each letter once, whatever the server sends. */
export function xml(text) {
  const top = { name: '', text: '', more: '', kids: [] }, open = [top];
  const plain = (part) => part.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(lt|gt|amp|quot|apos));/gi, (all, hex, dec, name) => (name ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[name.toLowerCase()] : String.fromCodePoint(Math.min(hex ? parseInt(hex, 16) : Number(dec), 0x10ffff))));
  const upTo = (sign, from) => { const at = text.indexOf(sign, from); return at < 0 ? text.length : at; };
  for (let at = 0; at < text.length;) {
    const now = open.at(-1), from = upTo('<', at);
    now.text += plain(text.slice(at, from)); at = from;
    if (text.startsWith('<![CDATA[', at)) { at = upTo(']]>', from) + 3; now.text += text.slice(from + 9, at - 3); continue; }
    if (text.startsWith('<!--', at)) { at = upTo('-->', from) + 3; continue; }
    TAG.lastIndex = at;
    const [all = '<', end, name, more, closed] = TAG.exec(text) ?? [];
    at += all.length;
    if (name && end) { if (open.length > 1) open.pop(); }
    else if (name) {
      const item = { name: name.replace(/^.*:/, '').toLowerCase(), text: '', more, kids: [] };
      now.kids.push(item);
      if (!closed && open.push(item) > 40) no('The server sent something Beeko cannot read.');
    }
  }
  return top;
}
const all = (item, name) => item.kids.flatMap((kid) => [...(kid.name === name ? [kid] : []), ...all(kid, name)]);
const one = (item, ...path) => path.reduce((now, name) => now && all(now, name)[0], item);
/** Does this for a few at a time, so that a server is not asked a hundred things at once. */
export async function several(list, most, work) { const rest = [...list]; await Promise.all(Array.from({ length: Math.min(most, rest.length) }, async () => { while (rest.length) await work(rest.shift()); })); }

export class Dav {
  #found = null; #folder = null;
  /** @param {{ config: { url: string, user: string, password?: string }, near?: boolean, net?: any, token?: () => Promise<string>, known?: typeof KNOWN }} options   near: an address in the home network that the person typed. token: gives the key of a sign-in as it is now */
  constructor({ config, near = false, net = {}, token, known = KNOWN }) { Object.assign(this, { config, near, net, token, service: known.find(({ at }) => at.test(new URL(config.url).hostname)) }); }
  get host() { return new URL(this.config.url).host; }

  /** Where the password may go: to the host it was typed for and to hosts below its name, never without encryption when it was typed with it. Everything else is for the person to decide. */
  #right(address) {
    const from = new URL(this.config.url), to = new URL(address), same = to.hostname === from.hostname, below = (name) => to.hostname === name || to.hostname.endsWith(`.${name}`);
    if (same && from.protocol === 'https:' && to.protocol === 'http:') { to.protocol = 'https:'; to.port = from.port; } // A server behind a proxy often does not know that it is reached with HTTPS.
    const safe = to.protocol === 'https:' || (to.protocol === 'http:' && from.protocol === 'http:');
    if (safe && (same ? to.port === from.port || from.protocol !== to.protocol : below(from.hostname) || (this.service && below(this.service.under)))) return to.href;
    return no(`${from.host} sends Beeko on to ${to.host}. When that is yours too, enter ${to.host} as the address.`, { elsewhere: true });
  }
  async #call(method, address, { body, depth, headers = {}, signal, type = 'application/xml; charset=utf-8', most = 20_000_000, patience = this.net.patience ?? 30_000, hops = 0 } = {}) {
    const at = this.#right(address), { user, password } = this.config, slow = AbortSignal.timeout(patience);
    const authorization = this.token ? `Bearer ${await this.token()}` : `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
    const answer = await ask(at, { method, body, signal: signal ? AbortSignal.any([signal, slow]) : slow, near: this.near, net: this.net, most, headers: { authorization, ...(body !== undefined && { 'content-type': type }), ...(depth !== undefined && { depth: String(depth) }), ...headers } }).catch((error) => (slow.aborted && !signal?.aborted ? no(`${this.host} did not answer.`, { slow: true }) : Promise.reject(error)));
    const { status } = answer, to = answer.headers.location;
    if ([301, 302, 307, 308].includes(status) && to && hops < 4 && ['PROPFIND', 'REPORT', 'GET', 'OPTIONS', 'SEARCH'].includes(method)) return this.#call(method, new URL(to, at).href, { body, depth, headers, signal, type, most, patience, hops: hops + 1 });
    if (status === 401) return no(this.#refusal(String(answer.headers['www-authenticate'] ?? '')), { auth: true });
    if (status === 412) return no('It was changed somewhere else in the meantime. Look at it again first.', { status, changed: true });
    if (status >= 300) return no({ 403: `${this.host} does not allow that.`, 404: 'That is not there.', 423: 'Somebody else is working on it right now. Try again later.', 507: `There is no room left at ${this.host}.` }[status] ?? `${this.host} answered with error ${status}.`, { status });
    return { ...answer, address: at };
  }
  #refusal(ways) {
    if (/digest/i.test(ways) && !/basic/i.test(ways)) return `${this.host} wants a way to sign in that Beeko does not know (Digest). Turn on Basic there.`;
    if (this.service) return `${this.service.name} did not accept this password. It needs an app password, not your usual one.`;
    return `${this.host} did not accept this name and password.${/nextcloud/i.test(ways) ? ' With two-factor sign-in it needs an app password, which you make in the security settings of Nextcloud.' : ''}`;
  }
  async #props(address, props, depth = 0, signal) {
    return this.#read(await this.#call('PROPFIND', address, { depth, signal, body: `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="urn:ietf:params:xml:ns:carddav" xmlns:s="http://calendarserver.org/ns/" xmlns:o="http://owncloud.org/ns"><d:prop>${props.map((name) => `<${name}/>`).join('')}</d:prop></d:propfind>` }));
  }
  /** What a server says about each address. What it does not have is left out. */
  #read({ text, address }) {
    return all(xml(text), 'response').flatMap((item) => {
      const at = URL.parse(tidy(one(item, 'href')?.text, 2000), address);
      const kids = item.kids.filter((kid) => kid.name === 'propstat' && !/\s[45]\d\d\b/.test(one(kid, 'status')?.text ?? '')).flatMap((kid) => one(kid, 'prop')?.kids ?? []);
      return at ? [{ address: at.href, etag: one({ kids }, 'getetag')?.text.trim() || undefined, item: { kids } }] : [];
    });
  }

  // ---- Where things are ----

  /** A Nextcloud lies in a folder of its host, and people copy the address of any of its pages. */
  #cloud(address = this.config.url) { const { origin, pathname } = new URL(address); return slash(origin + pathname.replace(/\/(index\.php|remote\.php|apps|login|settings)(\/.*)?$/, '')); }
  /** The person behind this name and password, from any address the person gave. itself: the address is a calendar or an address book already. */
  async #principal(kind, known, type, signal) {
    const url = this.service?.[kind] ?? this.config.url;
    let trouble, itself;
    for (const start of new Set([url, new URL(`/.well-known/${known}`, url).href, `${this.#cloud(url)}remote.php/dav/`, new URL('/', url).href])) {
      try {
        const found = await this.#props(start, ['d:current-user-principal', 'd:resourcetype'], 0, signal);
        for (const { address, item } of found) {
          const href = one(item, 'current-user-principal', 'href')?.text.trim();
          if (href) return { person: new URL(href, address).href };
          if (one(item, 'resourcetype', type)) itself ??= address;
        }
      } catch (error) { if (error.auth || error.slow || signal?.aborted) throw error; if (!trouble || error.elsewhere) trouble = error; }
    }
    return { itself, trouble };
  }
  /** Finds the calendars and address books. me: the addresses under which the person takes part in events, mostly of mail.
   *  @param {AbortSignal} [signal] @returns {Promise<{ calendars: Place[], books: Place[], me: string[] }>} */
  async places(signal) {
    if (this.#found && Date.now() < this.#found.until) return this.#found;
    const out = { calendars: [], books: [], me: [] }, homes = {};
    let trouble;
    for (const [kind, known, home, type] of KINDS) {
      try {
        if (!homes[kind]) {
          const { person, itself, trouble: why } = await this.#principal(kind, known, type, signal);
          if (person) for (const { address, item } of await this.#props(person, ['c:calendar-home-set', 'a:addressbook-home-set', 'c:calendar-user-address-set'], 0, signal)) {
            for (const [other, , set] of KINDS) { const at = all(item, set).flatMap((part) => all(part, 'href')).map(({ text }) => new URL(text.trim(), address).href); if (at.length) homes[other] ??= at; }
            for (const { text } of all(item, 'calendar-user-address-set').flatMap((part) => all(part, 'href'))) out.me.push(text.trim().replace(/^mailto:/i, '').toLowerCase());
          }
          homes[kind] ??= itself && [itself];
          if (!homes[kind] && why) throw why;
        }
        for (const at of homes[kind] ?? []) out[kind].push(...await this.#placesIn(at, type, signal));
      } catch (error) { if (signal?.aborted || ((error.auth || error.slow) && !out.calendars.length)) throw error; if (!trouble || error.elsewhere) trouble = error; }
    }
    if (!out.calendars.length && !out.books.length) throw trouble?.elsewhere || !trouble?.status ? trouble ?? new PlainError(`There is no calendar and no address book at ${this.host}.`) : new PlainError(`There is no calendar and no address book at ${this.host}.`);
    return this.#found = { ...out, until: Date.now() + (trouble ? 60_000 : KEEP_MS) };
  }
  async #placesIn(home, type, signal) {
    const found = await this.#props(home, ['d:resourcetype', 'd:displayname', 'c:supported-calendar-component-set', 'c:calendar-timezone', 'd:current-user-privilege-set', 'o:invite', 's:publish-url'], 1, signal);
    return found.flatMap(({ address, item }) => {
      const kinds = one(item, 'resourcetype'), parts = one(item, 'supported-calendar-component-set'), may = one(item, 'current-user-privilege-set'), zone = /^TZID[^:\n]*:(.+)$/m.exec(one(item, 'calendar-timezone')?.text ?? '')?.[1].trim();
      if (!kinds || !one(kinds, type) || (parts && all(parts, 'comp').length && !all(parts, 'comp').some(({ more }) => /name\s*=\s*["']VEVENT["']/i.test(more)))) return []; // A list of tasks is no calendar.
      const shared = Boolean(one(kinds, 'shared')) || /_shared_by_/.test(address), write = !may || ['write', 'write-content', 'bind', 'all'].some((right) => all(may, right).length > 0);
      return [{ address: slash(address), name: tidy(one(item, 'displayname')?.text, 60) || decodeURIComponent(slash(address).split('/').at(-2)), write, shared, seen: shared || Boolean(one(kinds, 'shared-owner') ?? one(item, 'invite', 'user') ?? one(item, 'publish-url')), ...(isZone(zone) && { zone }) }];
    }).sort((a, b) => Number(a.shared) - Number(b.shared)); // A new appointment goes into the first one, and that is the person's own.
  }

  // ---- Calendar ----

  /** What happens between two moments in all calendars, repeating events taken apart. missing: calendars that did not answer. broken: how many entries nobody can read.
   *  @param {Date} from @param {Date} to @param {{ words?: string, zone?: string, signal?: AbortSignal }} [how] zone: of the person @returns {Promise<Found[] & { missing: string[], broken: number }>} */
  async between(from, to, { words = '', zone = 'UTC', signal } = {}) {
    const { calendars } = await this.places(signal), stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, ''), files = [], missing = [];
    // A day more on both sides, because a server thinks of whole days in another zone.
    const body = `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from.getTime() - DAY)}" end="${stamp(to.getTime() + DAY)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    let trouble;
    await several(calendars, 6, async (calendar) => {
      try { for (const { address, etag, item } of this.#read(await this.#call('REPORT', calendar.address, { depth: 1, body, signal }))) { const text = one(item, 'calendar-data')?.text; if (text) files.push({ calendar, address, etag, text }); } } catch (error) {
        if (error.auth || signal?.aborted) throw error;
        if (error.status === 404) this.#found = null; // Somebody deleted it.
        trouble = error; missing.push(calendar.name);
      }
    });
    if (trouble && missing.length === calendars.length) throw trouble;
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean), found = [];
    const days = await apart('expand', files.map(({ text, calendar }) => ({ text, from, to, zone, floats: calendar.zone ?? zone })), { signal });
    files.forEach(({ calendar, address, etag }, i) => { for (const day of days[i].value ?? []) if (wanted.every((word) => `${day.title} ${day.where} ${day.notes} ${day.people.map((who) => `${who.name} ${who.address}`).join(' ')}`.toLowerCase().includes(word))) found.push({ ...day, calendar: calendar.name, shared: calendar.shared, address, etag }); });
    return Object.assign(found.sort((a, b) => a.start - b.start).slice(0, MOST_EVENTS), { missing, broken: days.filter(({ error }) => error).length });
  }
  events({ from, to, words, zone, signal }) { return this.between(from, to, { words, zone, signal }); }
  /** The mark of each calendar, which changes with everything in it. For looking often. @returns {Promise<string>} */
  async marks(signal) {
    const { calendars } = await this.places(signal), marks = [];
    await several(calendars, 6, async ({ address }) => { const [found] = await this.#props(address, ['s:getctag', 'd:sync-token'], 0, signal); marks.push(`${address} ${one(found.item, 'getctag')?.text ?? one(found.item, 'sync-token')?.text ?? Math.random()}`); });
    return marks.sort().join('\n');
  }
  /** Reads one file of a calendar. */
  async get(address, signal) { const { text, headers } = await this.#call('GET', address, { signal }); return { text, etag: headers.etag }; }
  /** Whether this server writes to the people of an event by itself. */
  async invites(calendar, signal) { const { headers } = await this.#call('OPTIONS', calendar.address, { signal }); return /calendar-auto-schedule/i.test(String(headers.dav ?? '')); }
  /** Who changed an entry last, as far as the server says it. @returns {Promise<{ name?: string, at?: number }>} */
  async who(address, signal) {
    const [found] = await this.#props(address, ['s:updated-by', 'd:getlastmodified'], 0, signal).catch(() => []), by = found && one(found.item, 'updated-by'), at = Date.parse(found && one(found.item, 'getlastmodified')?.text.trim());
    return { ...(by && { name: tidy([one(by, 'first-name')?.text, one(by, 'last-name')?.text].filter(Boolean).join(' '), 60) || undefined }), ...(at && { at }) };
  }
  /** The line can end after the server took a change and before it says so. Then what is there now counts, not the broken line: a second try would write it twice, and undoing half of it would lose days. */
  async #sure(write, address, isDone, signal) {
    try { return await write(); } catch (error) {
      if (error.status || error.auth || error.elsewhere || signal?.aborted) throw error;
      const now = await this.get(address, AbortSignal.timeout(10_000)).catch((problem) => ({ gone: problem.status === 404, lost: problem.status !== 404 }));
      if (now.lost) no(`${this.host} did not answer, so nobody knows yet whether it was written. Look with calendar_list before you try again.`, { unsure: true });
      if (!isDone(now)) throw error;
    }
  }
  #put(address, body, headers, signal, type = 'text/calendar; charset=utf-8') { return this.#sure(() => this.#call('PUT', address, { body, headers, signal, type }), address, ({ gone, etag }) => !gone && (!headers['if-match'] || !isSame(headers['if-match'], etag)), signal); }
  async add(calendar, event, signal) {
    const uid = randomBytes(16).toString('hex'), address = new URL(`${uid}.ics`, slash(calendar.address)).href;
    await this.#put(address, write({ uid, ...event }), { 'if-none-match': '*' }, signal);
    return { address, uid };
  }
  /** Writes a whole file, only over the version with this mark, or where nothing is. */
  async put(address, text, etag, signal) { await this.#put(address, text, etag ? { 'if-match': etag } : { 'if-none-match': '*' }, signal); }
  async #fresh(address, etag, signal) { const now = await this.get(address, signal); return !isSame(etag, now.etag) ? no('It was changed somewhere else in the meantime. Look at it again first.', { changed: true }) : { ...now, headers: { 'if-match': now.etag ?? '*' } }; }
  /** Changes an event, or one day of a repeating one, only when it is still as it was seen. change: see changed() */
  async change(address, etag, change, day, signal) {
    const { text, headers } = await this.#fresh(address, etag, signal), [{ value, error }] = await apart('changed', [{ text, change, day }], { signal });
    await this.#put(address, value ?? no(error), headers, signal);
  }
  /** Changes or removes one day of a repeating event and all after it. The new days come first, so that nothing is lost when the second step fails. @returns {Promise<{ address?: string }>} where the new days are */
  async split(address, etag, change, day, signal) {
    const uid = randomBytes(16).toString('hex'), { text, headers } = await this.#fresh(address, etag, signal), [{ value, error }] = await apart('split', [{ text, change: { ...change, uid }, day }], { signal }), { old, next } = value ?? no(error);
    const fresh = next && new URL(`${uid}.ics`, address).href;
    if (next) await this.#put(fresh, next, { 'if-none-match': '*' }, signal);
    try { await this.#put(address, old, headers, signal); } catch (problem) { if (next && !problem.unsure) await this.#call('DELETE', fresh).catch(() => {}); throw problem; }
    return { address: fresh };
  }
  async remove(address, etag, signal) { await this.#sure(() => this.#call('DELETE', address, { headers: { 'if-match': etag ?? '*' }, signal }), address, ({ gone }) => gone, signal); }

  // ---- Files (WebDAV, such as Nextcloud) ----

  /** The folder that was connected. For a Nextcloud its own address is enough. */
  async #root(signal) {
    if (this.#folder) return this.#folder;
    const typed = slash(this.config.url.replace(/[?#].*$/, '')), cloud = this.#cloud(), isFolder = async (address) => { const [found] = await this.#props(address, ['d:resourcetype'], 0, signal); return found && one(found.item, 'resourcetype', 'collection') ? slash(address) : null; };
    const ways = [
      () => (/\/remote\.php\/dav\/$/.test(typed) ? null : isFolder(typed)),
      async () => { const [found] = await this.#props(`${cloud}remote.php/dav/`, ['d:current-user-principal'], 0, signal), name = slash(one(found.item, 'current-user-principal', 'href')?.text.trim() ?? '').split('/').at(-2); return name && isFolder(`${cloud}remote.php/dav/files/${name}/`); }, // Somebody can sign in with their mail address, and the folder has another name.
      () => isFolder(`${cloud}remote.php/webdav/`),
    ];
    let trouble;
    for (const way of ways) { try { const found = await way(); if (found) return this.#folder = found; } catch (error) { if (error.auth || error.elsewhere || signal?.aborted) throw error; if (!error.status) trouble ??= error; } }
    throw trouble ?? new PlainError(`There is no folder that Beeko can open at ${this.host}.`);
  }
  /** The address of a path, never outside the folder that was connected. */
  async #file(path, signal) {
    const steps = path.split('/').filter(Boolean);
    if (steps.some((step) => /^\.\.?$/.test(step) || /[\\\p{Cc}]/u.test(step))) no('That is outside the connected folder.');
    return (await this.#root(signal)) + steps.map(encodeURIComponent).join('/');
  }
  #about({ address, etag, item }) {
    let name; try { name = decodeURIComponent(address.replace(/\/$/, '').split('/').at(-1)); } catch { return []; }
    return name && !/[/\\]/.test(name) ? [{ name, folder: Boolean(one(item, 'resourcetype', 'collection')), size: Number(one(item, 'getcontentlength')?.text ?? 0), changed: Date.parse(one(item, 'getlastmodified')?.text.trim()) || 0, etag }] : [];
  }
  /** One folder of it. @returns {Promise<File[]>} */
  async files(path = '', signal) {
    const address = slash(await this.#file(path, signal)), items = await this.#props(address, ABOUT, 1, signal), own = new URL(address).pathname;
    return items.filter((item) => slash(new URL(item.address).pathname) !== own).flatMap((item) => this.#about(item));
  }
  /** One file or folder, or null when there is none. @returns {Promise<File|null>} */
  async info(path, signal) {
    try { const [found] = await this.#props(await this.#file(path, signal), ABOUT, 0, signal); return found ? { ...this.#about(found)[0], name: path.split('/').filter(Boolean).at(-1) ?? '' } : null; } catch (error) { if (error.status === 404) return null; throw error; }
  }
  /** A small file at once. */
  async read(path, signal) { return this.#call('GET', await this.#file(path, signal), { signal }); }
  /** Loads the first bytes of a file into a new one on this server, in parts, so that a large one does not fill the memory. size: how many */
  async download(path, to, { size, etag }, signal) {
    const address = await this.#file(path, signal), file = await open(to, 'wx', 0o600);
    try {
      for (let from = 0; from < size;) {
        const { status, bytes } = await this.#call('GET', address, { signal, patience: 120_000, most: size + PART, headers: { range: `bytes=${from}-${Math.min(from + PART, size) - 1}`, ...(etag && { 'if-match': etag }) } });
        if (!bytes.length || (status !== 206 && bytes.length < size)) no('The file changed while Beeko was loading it. Try again.');
        const length = Math.min(bytes.length, size - from); // A server that knows no parts sends all of it.
        await file.write(bytes, 0, length, from); from += length;
      }
    } finally { await file.close(); }
  }
  /** Writes a file. Without a mark only a new one, otherwise only over the version with this mark. */
  async upload(path, bytes, etag, signal) {
    try { await this.#call('PUT', await this.#file(path, signal), { body: bytes, signal, type: 'application/octet-stream', headers: etag ? { 'if-match': etag } : { 'if-none-match': '*' } }); } catch (error) { if ([404, 409].includes(error.status)) no('That folder does not exist there.'); throw error; }
  }

  // ---- Contacts ----

  /** What one file of an address book says. */
  #person(text) {
    const card = new ICAL.Component(ICAL.parse(text)), every = (name) => card.getAllProperties(name).map((prop) => tidy([prop.getFirstValue()].flat(2).filter(Boolean).join(' '), 120)).filter(Boolean);
    return { name: every('fn')[0] ?? '', mails: every('email').map((mail) => mail.toLowerCase()), phones: every('tel').map((tel) => tel.replace(/^tel:/, '')), work: every('org')[0], birthday: every('bday')[0], address: every('adr')[0], nick: every('nickname')[0], also: every('nickname') };
  }
  /** One person, with the mark of the file. */
  async contact(address, signal) { const { text, etag } = await this.get(address, signal); return { ...this.#person(text), text, etag }; }
  /** Somebody new in the first address book, or more about somebody who is there. The new lines go in front of the end, so everything else in the file stays as another program wrote it. @returns {Promise<string>} its address */
  async saveContact({ name, mails = [], phones = [], work }, address, etag, signal) {
    const words = (text) => text.replace(/([\\;,])/g, '\\$1'), [last, ...first] = name.split(' ').reverse(), uid = randomBytes(16).toString('hex'), line = (text) => ICAL.helpers.foldline(text);
    const more = [...mails.map((mail) => `EMAIL;TYPE=INTERNET:${words(mail)}`), ...phones.map((tel) => `TEL;TYPE=CELL:${words(tel)}`), work && `ORG:${words(work)}`].filter(Boolean).map((text) => `${line(text)}\r\n`).join('');
    if (!address) {
      const { books: [book] } = await this.places(signal), at = new URL(`${uid}.vcf`, book.address).href;
      await this.#put(at, `BEGIN:VCARD\r\nVERSION:3.0\r\nPRODID:-//Beeko//EN\r\nUID:${uid}\r\n${line(`FN:${words(name)}`)}\r\n${line(`N:${first.length ? words(last) : ''};${words(first.length ? first.reverse().join(' ') : last)};;;`)}\r\n${more}END:VCARD\r\n`, { 'if-none-match': '*' }, signal, 'text/vcard; charset=utf-8');
      return at;
    }
    const { text, headers } = await this.#fresh(address, etag, signal), end = text.toUpperCase().lastIndexOf('END:VCARD');
    if (end < 0) no('This entry of the address book cannot be read, so nothing was added to it.');
    await this.#put(address, (text.slice(0, end) + more + text.slice(end)).replace(/^REV[:;].*$/im, `REV:${new Date().toISOString().replace(/\.\d+/, '')}`), headers, signal, 'text/vcard; charset=utf-8');
    return address;
  }

  /** People whose name, address, number or company has all these words in it. @returns {Promise<{ name: string, nick?: string, mails: string[], phones: string[], work?: string, birthday?: string, address?: string, at: string }[]>} at: the file of this person */
  async contacts(words, signal) {
    const { books } = await this.places(signal), found = [], wanted = String(words).toLowerCase().split(/\s+/).filter(Boolean), digits = String(words).replace(/\D/g, ''), isNumber = digits.length > 3 && !/\p{L}|@/u.test(words);
    if (!wanted.length) return [];
    // The server looks for the longest word, the rest is compared here. A number is written in a hundred ways, so all of them come over, without pictures.
    const match = (name, more) => `<a:prop-filter name="${name}">${more}</a:prop-filter>`, text = `<a:text-match collation="i;unicode-casemap" match-type="contains">${esc(wanted.toSorted((a, b) => b.length - a.length)[0])}</a:text-match>`;
    const body = `<?xml version="1.0"?><a:addressbook-query xmlns:d="DAV:" xmlns:a="urn:ietf:params:xml:ns:carddav"><d:prop><a:address-data>${['VERSION', 'UID', ...WANTED].map((name) => `<a:prop name="${name}"/>`).join('')}</a:address-data></d:prop><a:filter test="anyof">${isNumber ? match('TEL', '') : WANTED.slice(0, 5).map((name) => match(name, text)).join('')}</a:filter></a:addressbook-query>`;
    await several(books, 4, async (book) => {
      for (const { item, address: at } of this.#read(await this.#call('REPORT', book.address, { depth: 1, body, signal }))) {
        try {
          const { also, ...person } = { ...this.#person(one(item, 'address-data').text), at }, says = [person.name, ...also, ...person.mails, person.work].join(' ').toLowerCase();
          if (isNumber ? person.phones.some((tel) => tel.replace(/\D/g, '').includes(digits.replace(/^0+/, ''))) : wanted.every((word) => says.includes(word) || person.phones.some((tel) => tel.includes(word)))) found.push(person);
        } catch {} // One broken card must not hide the others.
      }
    });
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }
}
const ABOUT = ['d:resourcetype', 'd:getcontentlength', 'd:getlastmodified', 'd:getetag'], WANTED = ['FN', 'EMAIL', 'TEL', 'ORG', 'NICKNAME', 'BDAY', 'ADR'];
const isZone = (name) => { try { return Boolean(name && new Intl.DateTimeFormat('en', { timeZone: name })); } catch { return false; } };
