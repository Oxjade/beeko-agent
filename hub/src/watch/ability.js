// The first screen: one look at this server and at the websites somebody named, what is wrong, and one tap to put it right. No AI is asked for any of it.
import { randomId } from '../../../shared/protocol.js';
import { PlainError } from '../checks.js';
import { mayDo, problemsOf } from '../health.js';
import { runCommand } from '../tools/computer.js';
import { source, Sites } from './sites.js';

const GB = 1024 ** 3, SETTLE_MS = 2500, BIG_SECONDS = 60, FRESH_MS = 20_000, SEEN_MS = 45_000;
const UNIT = /^[\w@][\w@:.-]{0,80}\.(service|timer)$/, BOX = /^[A-Za-z\d][\w.-]{0,80}$/;

/** What can be done about a problem. fix: the words on the button, when Beeko may. command: what it would run. how: the line for the person, when it may not. looks: Beeko can show what takes the room.
 *  service: Beeko runs as the service that install.sh makes, which has no root and may only do what the person allowed there. Pure. @param {{ id: string }} problem */
export function remedy({ id }, health, { service = Boolean(process.env.BEEKO_SERVICE), may = mayDo() } = {}) {
  const [, kind, about] = /^([a-z]+):?([^]*)$/.exec(id);
  if (kind === 'service' && UNIT.test(about)) return service && may.restart.includes(about) ? { fix: 'Restart it', command: `systemctl restart ${about}` } : { how: `sudo systemctl restart ${about}` };
  if (kind === 'container' && BOX.test(about)) { const program = health.containers?.program ?? 'docker'; return health.containers?.allowed ? { fix: 'Restart it', command: `${program} restart ${about}` } : { how: `sudo ${program} restart ${about}` }; }
  if (kind === 'disk') return { looks: true };
  if (kind === 'certificate') return { how: 'sudo certbot renew' };
  if (kind === 'updates') return service && may.update ? { fix: 'Install them', command: 'systemctl start --no-block beeko-update.service' } : { how: 'sudo apt update && sudo apt upgrade' };
  if (kind === 'restart') return { how: 'sudo reboot' };
  return {};
}
/** The first sentence is the title, the rest stands small below it. */
const inTwo = (text) => { const [, title = text, note] = /^(.+?[.!?]) (?=\p{Lu})(.+)$/su.exec(text) ?? []; return { title: title.replace(/\.$/, ''), ...(note && { note }) }; };
/** The words for somebody who does not know what a service or a container is. The exact name stays in the note, because it is what they would search for. Pure. */
export function inPlain({ id, text, level }) {
  const [, kind, about] = /^([a-z]+):?([^]*)$/.exec(id), rest = text.slice(text.indexOf(about) + about.length).trim(), capital = (words) => words.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
  if (kind === 'service') return { title: `${about.replace(/\.(service|timer)$/, '')} stopped working`, note: `${about} ${rest}` };
  if (kind === 'container') return { title: `${about} ${/restarting/.test(rest) ? 'keeps crashing' : /unhealthy/.test(rest) ? 'is not well' : 'stopped working'}`, note: `Its container ${rest}` };
  if (kind === 'disk' && / free \(/.test(text)) return { title: `The disk ${about === '/' || !about ? '' : `${about} `}${level === 'soon' ? 'is filling up' : 'is almost full'}`, note: capital(text.slice(text.indexOf(' has ') + 5)).replace(/^(.+? free)/, 'Only $1') };
  return inTwo(text);
}
/** What the card says before a repair. The command stands on it as always. Only for the commands above, because an AI that writes its own words here could call anything a restart. Pure. */
export const cardOf = (id) => (id === 'updates' ? { title: 'Install the updates?', warning: 'Some things may restart by themselves on the way.' } : { title: `Restart ${plainName(id)}?`, warning: 'It is away for a moment. Nothing is deleted.' });
/** "shop" for "service:shop.service". */
const plainName = (id) => id.slice(id.indexOf(':') + 1).replace(/\.(service|timer)$/, '');
const plural = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** The largest folders from the lines of du. One that holds almost nothing but another one on the list says less than that one. Pure. @param {string} text @param {string} top @returns {{ path: string, size: number }[]} */
export function largest(text, top) {
  const all = text.split('\n').map((line) => /^(\d+)\t(\/.*)$/.exec(line)).filter(Boolean).map(([, size, path]) => ({ path, size: Number(size) })).filter(({ path }) => path !== top).sort((a, b) => b.size - a.size);
  const inside = (one, other) => other.path.startsWith(`${one.path}/`), shown = [];
  for (const one of all) {
    if (all.some((other) => inside(one, other) && other.size > one.size * 0.7)) continue;
    if (shown.some((other) => inside(other, one))) continue; // The one around it stands there already.
    shown.push(one);
    if (shown.length === 6) break;
  }
  return shown;
}

export class Watch {
  #last = null; #looking = null; #again = null; #busy = new Set(); #stop = new AbortController();
  /** @param {import('../server.js').Parts} parts */
  constructor(parts, stand) { this.parts = parts; this.sites = new Sites(parts, stand); this.source = source({ parts, sites: this.sites, told: () => this.#tell() }); }
  close() { this.#stop.abort(); }

  /** A look at the server. Several phones that ask at the same time get the same one. */
  #health(fresh) {
    const { platform, clock, url } = this.parts, now = clock.now();
    if (!fresh && this.#last && now - this.#last.at < FRESH_MS) return Promise.resolve(this.#last);
    return this.#looking ??= platform.health({ url, now, ending: this.#stop.signal }).then((health) => (this.#last = { at: clock.now(), health })).finally(() => { this.#looking = null; });
  }

  async view({ fresh = false } = {}) {
    const { store } = this.parts, { at, health } = await this.#health(fresh), { zone } = store.options(), seen = this.sites.seen(), list = this.sites.list();
    const found = problemsOf(health, at, { zone }).map((problem) => { const { command, ...what } = remedy(problem, health); return { id: problem.id, bad: problem.level === 'bad', ...inPlain(problem), ...what }; });
    const down = list.filter(({ id }) => seen[id]?.up === false).map(({ id, name: site }) => ({ id: `site:${id}`, bad: true, site: id, title: `${site} is down`, note: `${seen[id].why}.` }));
    const [disk] = health.disks, services = health.services?.systemd, boxes = health.containers?.list?.length;
    return {
      type: 'now', at, problems: [...down, ...found].sort((a, b) => Number(b.bad) - Number(a.bad)),
      facts: [disk && `${Math.round(disk.free / GB)} GB free`, services && !health.services.failed.length && 'all services run', boxes && plural(boxes, 'container')].filter(Boolean),
      sites: list.map((site) => { const { up = null, since, ms, why, ends } = seen[site.id] ?? {}; return { ...site, up, ...(since && { since }), ...(ms !== undefined && { ms }), ...(why && { why }), ...(ends && { ends }) }; }),
    };
  }
  /** Somebody looks at the screen now, so what stands there about the websites may not be minutes old. */
  lookAgain(now = false) {
    const { clock } = this.parts, seen = Object.values(this.sites.seen());
    if (this.#again || !this.sites.list().length || (!now && seen.every(({ at }) => clock.now() - at < SEEN_MS))) return;
    this.#again = this.sites.look(this.#stop.signal).then(() => this.#tell(), () => {}).finally(() => { this.#again = null; }); // Without internet the last look stays, and the server says so itself.
  }
  /** Everybody who has the app open sees it change. */
  #tell() { this.view().then((view) => { if (!this.#stop.signal.aborted) this.parts.sendAll(view); }, () => {}); }

  /** What a run of the AI would bring along. Nobody has read anything here, and the person tapped the button themselves. */
  #here() {
    const run = { id: `watch-${randomId(6)}`, own: true, message: { id: randomId() }, seen: new Set(), seenBefore: new Set(), outside: false, roomOutside: false, said: [], request: [], written: new Set() };
    return { ...this.parts, run, signal: this.#stop.signal, waiting() {} };
  }
  /** Shows the card with the command, and runs it after the yes. @returns {Promise<{ ok: boolean, text: string }>} */
  async fix(id) {
    const { clock, allow, store } = this.parts, { health, at } = await this.#health(true), problem = problemsOf(health, at, { zone: store.options().zone }).find((one) => one.id === id);
    if (!problem) { this.#tell(); return { ok: true, text: 'That is over already.' }; }
    const { command } = remedy(problem, health);
    if (!command) throw new PlainError('I may not do that on this server.');
    if (this.#busy.has(id)) throw new PlainError('I am already at it.');
    this.#busy.add(id);
    try {
      const name = id === 'updates' ? problem.name : plainName(id), args = { why: `Because ${problem.name} ${problem.was || 'is not right'}`, command, folder: '~' }, here = this.#here();
      const rule = async (...asked) => { const found = await runCommand.rule(...asked); return found.card ? { ...found, card: { ...found.card, said: undefined, ...cardOf(id) } } : found; };
      const allowed = await allow.check({ name: runCommand.name, rule }, args, here);
      if (!allowed.ok) return { ok: false, text: allowed.declined ? 'Nothing was changed.' : allowed.text };
      const done = await runCommand.run(args, { ...here, rule: allowed.rule });
      await new Promise((resolve) => { clock.later(resolve, SETTLE_MS); });
      const after = await this.#health(true), still = problemsOf(after.health, after.at, {}).some((one) => one.id === id);
      this.#tell();
      if (!still) this.lookAgain(true); // A website may have been down because of it.
      return still ? { ok: false, text: done.ok ? `I did it, but ${name} is still not right.` : `It did not work. ${done.text.split('\n').slice(1).join(' ').slice(0, 200)}` } : { ok: true, text: `${name} is fine again.` };
    } finally { this.#busy.delete(id); }
  }
  /** What takes the room on a disk. It only looks. */
  async big(id) {
    const { platform, home } = this.parts, { health } = await this.#health(false), disk = health.disks.find(({ place }) => `disk:${place}` === id);
    if (!disk) throw new PlainError('That disk is not there any more.');
    const top = disk.place || home, { output } = await platform.run(`du -x -B1 -d 4 '${top.replaceAll("'", "'\\''")}' 2>/dev/null`, { folder: home, signal: this.#stop.signal, seconds: BIG_SECONDS });
    return largest(output, top);
  }
}

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'watch', ready: () => true, parts: { watch: Watch },
  sources: ({ watch }) => (watch ? [watch.source] : []),
  errors: { addSite: 'settingsError site', removeSite: 'settingsError site', fixNow: 'settingsError fix', whatIsBig: 'settingsError fix' },
  actions: {
    async getNow({ watch, send }, phone) { send(phone, await watch.view()); watch.lookAgain(); },
    async addSite({ watch, sendAll, told }, phone, { address }) { const { name } = await watch.sites.add(address); sendAll(await watch.view()); told(`started to watch ${name}`, phone); },
    async removeSite({ watch, sendAll, told }, phone, { id }) { const { name } = watch.sites.remove(id); sendAll(await watch.view()); told(`stopped watching ${name}`, phone); },
    fixNow: async ({ watch, send }, phone, { id }) => send(phone, { type: 'fixed', id, ...await watch.fix(id) }),
    whatIsBig: async ({ watch, send }, phone, { id }) => send(phone, { type: 'big', id, list: await watch.big(id) }),
  },
};
