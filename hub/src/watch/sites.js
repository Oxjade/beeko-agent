// The websites and services that somebody named: does each one answer, and how long is its certificate good for. Plain code, so it needs no AI and costs nothing.
import { randomId } from '../../../shared/protocol.js';
import { PlainError } from '../checks.js';
import { isLate, longText, realLook, whenText } from '../health.js';
import { keep, kept } from '../itself/kept.js';
import { isPrivate } from '../way.js';

/** @typedef {{ id: string, name: string, address: string }} Site   name: as the person knows it, such as "example.com" */
/** The last look at one. since: it has been like this since then. why: what was wrong. @typedef {{ up: boolean, at: number, since: number, ms?: number, why?: string, ends?: number, life?: number }} Seen */

const FILE = 'sites.json', SEEN = 'watch:sites';
export const MOST = 20;
const WAIT_MS = 15_000, AGAIN_MS = 4000, MINUTE = 60_000, HOUR = 60 * MINUTE;
/** One look without an answer is a moment. The next one comes five minutes later. */
const LASTS = 4 * MINUTE;

/** What somebody typed, as a whole address. Throws a PlainError. @returns {URL} */
export function addressOf(text) {
  const typed = text.trim(), whole = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`, url = URL.parse(whole);
  if (!url || !/^https?:$/.test(url.protocol) || !(url.hostname.includes('.') || url.hostname.startsWith('[') || url.hostname === 'localhost')) throw new PlainError('That is not a web address. It looks like example.com');
  if (url.username || url.password) throw new PlainError('Leave the name and the password out of the address.');
  url.hash = '';
  return url;
}
/** At home: it answers without the internet. */
const atHome = (address) => { const { hostname } = new URL(address); return hostname === 'localhost' || /\.(local|lan|home|internal|home\.arpa|localhost)$/.test(hostname) || isPrivate(hostname.replace(/^\[|\]$/g, '')); };
const nameOf = ({ host, pathname, search }) => `${host.replace(/^www\./, '')}${pathname === '/' ? '' : pathname}${search}`.slice(0, 80);

const NOWHERE = 'Its name leads nowhere';
/** Why there was no answer, in words. */
function whyOf(error) {
  const code = error?.cause?.code ?? error?.cause?.errors?.[0]?.code ?? error?.code ?? '';
  if (error?.name === 'TimeoutError') return `It did not answer within ${WAIT_MS / 1000} seconds`;
  if (/ENOTFOUND|EAI_AGAIN/.test(code)) return NOWHERE;
  if (code === 'ECONNREFUSED') return 'It refuses connections';
  if (/^(CERT_|ERR_TLS|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO)/.test(code)) return code === 'CERT_HAS_EXPIRED' ? 'Its certificate has expired' : 'Its certificate is not valid';
  return 'It does not answer';
}
/** One look. A page that asks for a sign-in is up. Only the head of the answer is read. @returns {Promise<{ up: boolean, ms?: number, why?: string }>} */
export async function lookAt(address, { signal, get = fetch } = {}) {
  const began = performance.now(), late = AbortSignal.timeout(WAIT_MS);
  try {
    const answer = await get(address, { redirect: 'follow', headers: { 'user-agent': 'Beeko (is this site up?)' }, signal: signal ? AbortSignal.any([signal, late]) : late });
    await answer.body?.cancel().catch(() => {});
    const { status } = answer;
    return status >= 500 || status === 404 || status === 410 ? { up: false, why: status >= 500 ? `It answers with error ${status}` : 'The page is not there any more' } : { up: true, ms: Math.round(performance.now() - began) };
  } catch (error) {
    signal?.throwIfAborted();
    return { up: false, why: whyOf(error) };
  }
}

export class Sites {
  /** @param {import('../server.js').Parts} parts @param {{ get?: typeof fetch, certificate?: typeof realLook.certificate, again?: number }} [stand] for tests */
  constructor(parts, { get, certificate = realLook.certificate, again = AGAIN_MS } = {}) { Object.assign(this, { parts, get, certificate, again }); }

  /** @returns {Site[]} */
  list() { return this.parts.store.read(FILE, []); }
  /** @returns {Record<string, Seen>} */
  seen() { return kept(this.parts, SEEN, {}); }

  async add(text) {
    const url = addressOf(text), all = this.list(), guessed = !/^[a-z][a-z\d+.-]*:\/\//i.test(text.trim());
    if (all.some(({ address }) => address === url.href)) throw new PlainError(`I already watch ${nameOf(url)}.`);
    if (all.length >= MOST) throw new PlainError(`I can watch ${MOST} websites. Remove one first.`);
    let first = await lookAt(url.href, { get: this.get });
    if (!first.up && guessed) { // Somebody who types only the name does not know that this one has no HTTPS.
      const open = new URL(url.href); open.protocol = 'http:';
      const second = await lookAt(open.href, { get: this.get });
      if (second.up) { url.protocol = 'http:'; first = second; }
    }
    if (first.why === NOWHERE) throw new PlainError(`${nameOf(url)} leads nowhere. Is it spelled right?`);
    const site = { id: randomId(6), name: nameOf(url), address: url.href };
    this.parts.store.write(FILE, [...all, site]);
    this.#keep(site, first, await this.#certificateOf(site));
    return site;
  }
  remove(id) {
    const one = this.list().find((site) => site.id === id);
    if (!one) throw new PlainError('I do not watch that one any more.');
    this.parts.store.write(FILE, this.list().filter((site) => site.id !== id));
    const { [id]: gone, ...rest } = this.seen(); keep(this.parts, SEEN, rest);
    return one;
  }

  #keep({ id }, { up, ms, why }, shown) {
    const now = this.parts.clock.now(), all = this.seen(), old = all[id];
    all[id] = { up, at: now, since: old && old.up === up ? old.since : now, ...(up ? { ms } : { why }), ...(shown ?? (old?.ends && { ends: old.ends, life: old.life })) };
    keep(this.parts, SEEN, all);
  }
  async #certificateOf({ address }) {
    const { protocol, hostname, port } = new URL(address);
    if (protocol !== 'https:') return null;
    const shown = await this.certificate({ host: hostname, port: Number(port) || 443, name: hostname }).catch(() => null);
    return shown ? { ends: shown.ends, life: shown.life } : null;
  }

  async #online(signal) { return (await Promise.all(['1.1.1.1', '8.8.8.8'].map((host) => this.parts.platform.connectTime(host, 443, signal)))).some((ms) => ms !== null); }
  /** Looks at all of them. While this server itself has no internet, nothing new is known about those out there, so what was seen last stays. @param {AbortSignal} [signal] */
  async look(signal) {
    const all = this.list(), before = this.seen(), now = this.parts.clock.now();
    const found = await Promise.all(all.map(async (site) => {
      let one = await lookAt(site.address, { signal, get: this.get });
      if (!one.up) { await new Promise((done) => { setTimeout(done, this.again); }); one = await lookAt(site.address, { signal, get: this.get }); } // A moment is no trouble.
      return one;
    }));
    signal?.throwIfAborted();
    const doubted = all.filter((site, i) => !found[i].up && !atHome(site.address)), sure = !doubted.length || found.some(({ up }, i) => up && !atHome(all[i].address)) || await this.#online(signal);
    const shown = await Promise.all(all.map((site, i) => (found[i].up && !(before[site.id]?.ends && now - (before[site.id].at ?? 0) < HOUR && !isLate(before[site.id], now)) ? this.#certificateOf(site) : null)));
    const still = new Set(this.list().map(({ id }) => id)); // One may have been removed in the meantime.
    all.forEach((site, i) => { if (still.has(site.id) && (sure || !doubted.includes(site))) this.#keep(site, found[i], shown[i]); });
  }
}

const endsText = (ends, now) => (ends <= now ? `has ended ${longText(now - ends)} ago` : `ends in ${longText(ends - now)}`);
/** For the rounds, so that the alarm, "it is over", the quiet hours and the morning brief are the same as for everything else. */
export function source({ parts, sites, told }) {
  return {
    name: 'sites',
    async news({ now, zone, signal }) {
      if (!sites.list().length) return [];
      await sites.look(signal);
      told();
      const seen = sites.seen();
      return sites.list().flatMap(({ id, name }) => {
        const { up, why, since, ends, life } = seen[id] ?? {}, items = [];
        if (up === false) items.push({ id, level: 'now', slow: LASTS, what: name, keep: { name, from: since }, text: `${name} is down since ${whenText(since, now, zone)}. ${why}.` });
        if (ends && isLate({ ends, life }, now)) items.push({ id: `${id}-certificate`, level: 'now', what: `The certificate of ${name}`, keep: { name, certificate: true }, text: `The certificate of ${name} ${endsText(ends, now)}. Browsers warn everybody away after that.` });
        return items;
      });
    },
    async over({ name, from, certificate }, { gone }) { return certificate ? `The certificate of ${name} was renewed.` : `${name} works again. It was down for ${longText(gone - from)}.`; },
    async brief({ now, zone }) {
      const all = sites.list(), seen = sites.seen(), down = all.filter(({ id }) => seen[id]?.up === false);
      if (!all.length) return [];
      return down.length ? down.map(({ id, name }) => ({ id, warn: true, text: `${name} is down since ${whenText(seen[id].since, now, zone)}.` })) : [{ id: 'all', outside: false, text: all.length === 1 ? 'Your website works.' : `Your ${all.length} websites work.` }];
    },
  };
}
