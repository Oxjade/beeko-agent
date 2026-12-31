// The connections of the person: mailboxes, calendars and contacts, files, and services with tools of their own (MCP). Keeps the open lines and the keys.
import { randomId } from '../../../shared/protocol.js';
import { keyOf } from '../allow.js';
import { hideSecrets, PlainError } from '../checks.js';
import { called } from '../name.js';
import { tested } from './catalogue.js';
import { no } from './common.js';
import { givesOrders } from './odd.js';
import { tell } from './page.js';

/** What the person knows of one tool of a service. print: everything it said about itself when they agreed. next: the same as it is now, when that is something else.
 *  new, changed: waits for the person. taken: it has the name of one of Beeko's own tools, so it is never used.
 *  does: whether it only looks things up, changes something or can end something, as far as anybody can tell from outside. odd: its words give orders to the agent, so it is left out until the person says yes to it alone.
 *  @typedef {{ print: string, next?: string, state: 'ok'|'new'|'changed'|'taken', off?: boolean, reads: boolean, does?: 'reads'|'changes'|'deletes', odd?: boolean, title: string, text: string, was?: string, needs: string[] }} KnownTool */
/** One entry of connections.json. near: the person typed an address in their own network. from: its id in the catalogue.
 *  @typedef {{ id: string, kind: 'mail'|'calendar'|'files'|'tools', name: string, may: 'read'|'draft'|'send', near?: boolean, at: number, from?: string, config: any, auth?: any, tools?: Record<string, KnownTool>, problem?: string }} Connection */

const FRESH_MS = 5 * 60_000;
/** SLOW_MS: how long one service may take. SHORT_MS: how long the others wait for it. REST_MS: how long one that said nothing is left alone. */
export const SLOW_MS = 20_000, SHORT_MS = 4000, REST_MS = 90_000;
/** Many services do not say that a tool deletes, or say that one only reads which does not. So its name counts, whatever it says, and the clearest words in its description. "Never deletes anything" is no reason to ask,
 *  but a "not" covers only the word right behind it, also in "does not delete or remove". Otherwise "There is no undo: it deletes every note" would hide what it does. */
const DELETES = /(^|[^a-z])(delete|remove|erase|wipe|purge|destroy|drop|trash|clear|empty|cancel|overwrite|revoke|reset|terminate)s?(?![a-z])/i, split = (name) => name.replace(/([a-z])(?=[A-Z])/g, '$1 ');
const DESTROYS = /\b(delete|remove|erase|wipe|purge|destroy|overwrite|revoke|terminate)s?\b/i, NOT = new RegExp(`\\b(?:not|never|cannot|\\w+n['\u2019]t)\\s+(?:\\w+\\s+n?or\\s+){0,4}${DESTROYS.source}`, 'gi');
const deletes = (tool, title) => DELETES.test(split(`${tool.name} ${title}`)) || DESTROYS.test(String(tool.description ?? '').replace(NOT, ' '));
/** A tool that says it only reads, and is called "create_page". Only its first word counts, also behind the name of the service, because "get_post" and "list_updates" read. */
const WRITES = /^(create|update|add|write|send|post|publish|edit|insert|upload|rename|invite|share|set|move|merge|close|assign|submit|append|replace|archive|disable|enable)$/i;
const writes = (tool, title, service) => [tool.name, title].some((name) => { const [first, second = ''] = split(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean); return WRITES.test(first) || (service.toLowerCase().split(/[^a-z0-9]+/).includes(first?.toLowerCase()) && WRITES.test(second)); });
const plain = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The part before the slash in the name of a tool. The AI reads "notion/create_page". */
const handleOf = (one, all) => { const name = (item) => item.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''), mine = name(one); return mine && all.filter((other) => name(other) === mine).length === 1 ? mine : one.id; };
/** Where the input of a tool ends up, in words for the card. */
const hostOf = ({ config }, server) => (config.url ? new URL(config.url).host : `${config.hosts?.length ? `${config.hosts.join(', ')}, through ` : ''}a program on ${called(server)}`);
/** Some addresses hold the key themselves. */
const keysIn = (address) => { const url = address && URL.parse(address); return url ? [...url.searchParams.values(), ...url.pathname.split('/').filter((part) => /^[\w.~-]{20,}$/.test(part) && part.replace(/\D/g, '').length > 3)] : []; };

/** Whose mailbox or calendar it is, whatever the password. */
const placeOf = ({ config: { imap, url, address, user = address } }) => [imap?.host, url, user];

export class Connections {
  #open = new Map(); #lists = new Map(); #backs = new Map(); #asking = new Map(); #rests = new Map();
  /** Services that did not answer the last time, with what went wrong. @type {Map<string, string>} */
  silent = new Map();
  constructor(parts) { this.parts = parts; }
  /** @returns {Connection[]} */
  all(kind) { return this.parts.store.read('connections.json', []).filter((one) => !kind || one.kind === kind); }
  one(id) { return this.all().find((one) => one.id === id); }
  has(kind, may) { return this.all(kind).some((one) => !one.problem && (!may || one.may === may || one.may === 'send')); }
  /** Every password and token, so that none of them reaches the AI, a phone or the log of the chat. Also as a service would repeat it: without the word in front, or as one piece with the name. */
  secrets() {
    const own = this.all().flatMap(({ config, auth }) => [
      config.password, config.password && Buffer.from(`${config.user ?? config.address}:${config.password}`).toString('base64'), ...Object.values(config.headers ?? {}).flatMap((value) => [value, value.replace(/^\w+ /, '')]),
      ...Object.values(config.keys ?? {}), ...keysIn(config.url), auth?.tokens?.access, auth?.tokens?.refresh, auth?.client?.secret,
    ]);
    return [...new Set(own)].filter((one) => typeof one === 'string' && one.length > 5);
  }
  #write(all) { this.parts.store.write('connections.json', all); }
  change(id, more) { this.#write(this.all().map((one) => (one.id === id ? { ...one, ...more } : one))); }

  /** A new line, not yet used. */
  async make(one) {
    const { net } = this.parts, { config, near } = one, token = one.auth && (() => this.#token(one.id));
    const dav = async () => new (await import('./dav.js')).Dav({ config, near, net, token });
    const make = {
      mail: async () => new (await import('./mail.js')).Mailbox({ config, near, net, token }),
      calendar: dav, files: dav,
      tools: async () => { const { McpClient, Address, Program } = await import('./mcp.js'); return Object.assign(new McpClient(config.url ? new Address({ url: config.url, headers: config.headers, near, net, token }) : new Program({ ...config, env: { ...config.env, ...config.keys } })), { onNews: () => this.#lists.delete(one.id) }); },
    };
    return make[one.kind]();
  }
  /** The key as it is now, for a connection with a sign-in. */
  async #token(id) {
    try { return await this.parts.signIns.token(id, this.one(id)?.auth); } catch (error) { if (error.gone) this.trouble(id, `${this.one(id)?.name} wants you to sign in again.`); throw error; }
  }
  /** For "Undo" in the chat: the last 20 things that can be taken back. @param {() => Promise<void>} back takes it back, or says why not @returns {string} the id for undo() */
  canUndo(back) {
    const id = randomId();
    this.#backs.set(id, back);
    if (this.#backs.size > 20) this.#backs.delete(this.#backs.keys().next().value);
    return id;
  }
  /** @returns {Promise<boolean>} false when it does not know this id. When it does not work, it can be tried again. */
  async undo(id) {
    const back = this.#backs.get(id);
    if (!back || !this.#backs.delete(id)) return false; // Two phones may tap at once.
    try { await back(); return true; } catch (error) { this.#backs.set(id, back); throw error; }
  }
  /** The open line of a connection, made when it is first needed. */
  async line(one) {
    if (this.#open.has(one.id)) return this.#open.get(one.id);
    const line = this.make(one);
    this.#open.set(one.id, line); line.catch(() => this.#open.delete(one.id));
    return line;
  }
  async first(kind) { const one = this.all(kind)[0] ?? no('That is not connected. The person can do it under Connections in the app.'); return { one, line: await this.line(one) }; }
  /** Only the person can put this right. It stands on the page, and its tools are away until then. */
  trouble(id, text) { if (this.one(id)?.problem !== text) { this.change(id, { problem: text }); tell(this.parts); } }

  /** Whether a service answered the last time. When that changes, every phone hears of it. @param {{ id: string, name: string }} one @param {any} [error] nothing when it answered */
  answered(one, error) {
    const why = error instanceof PlainError && !/did not answer\.$/.test(error.message) ? ` ${error.message}` : '', now = error && `${one.name} did not answer.${why}`;
    if (error) this.#lists.delete(one.id); else this.#rests.delete(one.id); // The next question goes to the service, and not to what is known from before.
    if (now === this.silent.get(one.id)) return;
    if (now) this.silent.set(one.id, now); else this.silent.delete(one.id);
    tell(this.parts);
  }
  /** The service that is meant by "notion/create_page". @returns {Connection|undefined} */
  serviceOf(full) { const all = this.all('tools'), place = String(full).split('/')[0].trim(); return all.find((other) => [other.id, handleOf(other, all)].includes(place)); }
  /** Why no tool of this service can be used right now, or ''. full: "notion/create_page" */
  why(full) {
    const one = this.serviceOf(full);
    return one?.problem ? `${one.problem} The person can do that under Connections in the app.` : this.silent.get(one?.id) ?? '';
  }
  /** The tools of all services that may be used or wait for the person. held: it does more than look things up, and the person allows no more than that.
   *  All are asked side by side, and nobody waits longer than ms for one of them. It goes on behind that, so its tools are there when it answers late. One that said nothing is left alone for a while. See `silent`.
   *  @param {AbortSignal} [signal] @param {{ only?: string, ms?: number }} [how] only: the id of the one service that is meant. It may take its whole time, because it holds nobody up */
  async tools(signal, { only, ms = only ? SLOW_MS : SHORT_MS } = {}) {
    signal?.throwIfAborted();
    const asked = this.all('tools').filter((one) => !one.problem && (!only || one.id === only));
    return (await Promise.all(asked.map(async (one) => (await this.#listOf(one, { signal, ms, only })).map((item) => ({ ...item, held: one.may === 'read' && item.does !== 'reads' }))))).flat();
  }
  /** The tools of one service as they are at this moment, whatever was heard a minute ago. A question that is open already began before, so it does not count. @param {string} id @param {AbortSignal} signal */
  async anew(id, signal) {
    await this.#asking.get(id)?.going;
    this.#lists.delete(id); this.#rests.delete(id);
    return this.tools(signal, { only: id });
  }
  async #listOf(one, { signal, ms, only }) {
    const known = this.#lists.get(one.id), now = this.parts.clock.now();
    if (known && now - known.at < FRESH_MS) return known.list;
    if (now < (this.#rests.get(one.id) ?? 0) && !(only && this.#asking.has(one.id))) return [];
    const open = this.#asking.get(one.id);
    if (open && now - open.at > SLOW_MS) { open.stop.abort(); this.#asking.delete(one.id); } // Its time was over long ago, such as after a sleep of this machine.
    const going = this.#asking.get(one.id)?.going ?? this.#ask(one), { promise: over, resolve, reject } = Promise.withResolvers(), left = () => reject(signal.reason);
    const timer = setTimeout(() => { if (this.#asking.get(one.id)?.going === going) this.#wasSilent(one); resolve([]); }, ms);
    signal?.addEventListener('abort', left, { once: true });
    try { return await Promise.race([going, over]); } finally { clearTimeout(timer); signal?.removeEventListener('abort', left); }
  }
  /** It took the question and said nothing, so for a while nobody waits for it again. */
  rest(id) { this.#rests.set(id, this.parts.clock.now() + REST_MS); }
  /** Those of these connections that are worth a question now. When all of them rest, that is every one. @param {Connection[]} all */
  awake(all) { const now = this.parts.clock.now(), some = all.filter(({ id }) => now >= (this.#rests.get(id) ?? 0)); return some.length ? some : all; }
  #wasSilent(one) { this.rest(one.id); this.answered(one, new PlainError(`${one.name} did not answer.`)); }
  /** Asks one service, once for everybody who wants to know. It never fails, and what went wrong stands in `silent` or as a problem of the connection. */
  #ask(one) {
    const stop = new AbortController(), isNow = () => this.#asking.get(one.id)?.stop === stop;
    const going = (async () => {
      try { return await this.#toolsOf(one, stop.signal); } catch (error) {
        if (stop.signal.aborted || !isNow()) return []; // It was taken away or asked anew meanwhile.
        if (error.constructor.name === 'SignInNeeded') this.trouble(one.id, one.auth ? `${one.name} wants you to sign in again.` : `${one.name} did not accept the key. Connect it again.`);
        else if (!(error instanceof PlainError || error.name === 'TimeoutError')) console.error(`Could not ask ${one.name} for its tools:`, hideSecrets(String(error.message), this.secrets()));
        if (error.name === 'TimeoutError') this.#wasSilent(one); else this.answered(one, error);
        return [];
      } finally { if (isNow()) this.#asking.delete(one.id); }
    })();
    this.#asking.set(one.id, { going, stop, at: this.parts.clock.now() });
    return going;
  }
  async #toolsOf(one, signal) {
    const { printOf, textOf } = await import('./mcp.js'), own = await ownNames(), slow = AbortSignal.timeout(SLOW_MS);
    const found = await (await this.line(one)).tools(AbortSignal.any([signal, slow]));
    signal.throwIfAborted();
    this.answered(one);
    const all = this.all(), now = all.find(({ id }) => id === one.id), keys = this.secrets(), handle = now && handleOf(now, all.filter(({ kind }) => kind === 'tools')); // From here on nothing waits, so no change of the person gets lost.
    if (!now) return [];
    const saved = now.tools ?? {}, tools = {}, trusted = tested.find((item) => item.id === one.from)?.reads ?? {};
    const list = found.map((tool) => {
      const print = printOf(tool), before = Object.hasOwn(saved, tool.name) ? saved[tool.name] : undefined, says = tool.annotations ?? {};
      const title = hideSecrets(String(says.title ?? tool.title ?? tool.name.replaceAll('_', ' ')).replace(/[\s\p{C}]+/gu, ' ').replace(/["\u201c-\u201f\u00ab\u00bb\uff02]/g, "'").trim(), keys).slice(0, 80) || tool.name; // On the card it stands in quotes, and must not end them.
      const taken = own.has(plain(tool.name)), text = taken ? 'It has the name of one of Beeko\'s own tools, so Beeko does not use it.' : hideSecrets(textOf(tool), keys);
      // A tool that nobody has agreed to stays new, however often it changes. One that changes and goes back is still shown, because it did something odd.
      const state = taken ? 'taken' : !before || ['new', 'taken'].includes(before.state) ? 'new' : before.print !== print ? 'changed' : before.state;
      const isTrusted = trusted[tool.name] === print, destroys = !isTrusted && (says.destructiveHint === true || deletes(tool, title)), reads = isTrusted || (says.readOnlyHint === true && !writes(tool, title, one.name));
      const does = destroys ? 'deletes' : reads ? 'reads' : 'changes', odd = !isTrusted && givesOrders(`${title}\n${textOf(tool)}`), { properties = {}, required = [] } = tool.inputSchema;
      tools[tool.name] = {
        print: state === 'changed' ? before.print : print, ...(state === 'changed' && { next: print, was: before.state === 'changed' ? before.was : before.text }), state, ...(before?.off && { off: true }),
        reads, does, ...(odd && { odd }), title, text, needs: Object.keys(properties).map((name) => (required.includes?.(name) ? name : `${name}?`)),
      };
      return {
        connection: { id: one.id, name: one.name, host: hostOf(one, this.parts.name) }, tool, print, state, off: Boolean(before?.off), title, text, reads, does,
        destroys, trusted: isTrusted, full: `${handle}/${tool.name}`,
      };
    }).filter((item) => !item.off && item.state !== 'taken');
    const news = JSON.stringify(tools) !== JSON.stringify(now.tools);
    if (news) this.change(one.id, { tools });
    this.#lists.set(one.id, { at: this.parts.clock.now(), list });
    if (news) tell(this.parts);
    return list;
  }
  /** The names of the tools that may be used now, as [full name, what it needs], without asking any service. */
  usable() {
    const all = this.all('tools');
    return all.filter((one) => !one.problem).flatMap((one) => Object.entries(one.tools ?? {}).filter(([, { state, off, reads, does = reads ? 'reads' : 'changes' }]) => state === 'ok' && !off && (one.may !== 'read' || does === 'reads')).map(([name, tool]) => [`${handleOf(one, all)}/${name}`, tool.needs ?? []]));
  }

  /** What each tool is like right now. A phone that is shown the list keeps this. */
  prints() { return new Map(this.all('tools').map((one) => [one.id, Object.fromEntries(Object.entries(one.tools ?? {}).map(([name, tool]) => [name, tool.next ?? tool.print]))])); }
  /** The person agrees to one tool or to all of them, as they were shown. What has changed since then still waits. One whose words give orders is not among them: it is left out until they switch it on by itself. @param {Record<string, string>} looked from prints() @returns {boolean} whether that was everything */
  accept(id, looked = {}, only) {
    const { tools = {} } = this.one(id) ?? {};
    let all = true;
    const gone = [];
    const now = Object.fromEntries(Object.entries(tools).map(([name, tool]) => {
      const { next, was, off, ...rest } = tool, waits = ['new', 'changed'].includes(tool.state) && (!only || only === name);
      if (!waits) return [name, tool];
      if (tool.odd && !only) return [name, { ...tool, off: true }];
      if (looked[name] === (next ?? tool.print)) { if (next) gone.push([name, tool.print]); return [name, { ...rest, ...(off && !only && { off }), print: next ?? tool.print, state: 'ok' }]; }
      all = false;
      return [name, tool];
    }));
    this.change(id, { tools: now }); this.forget(id); this.#askAgain(id, gone);
    return all;
  }
  /** Takes back what the person always allowed for these tools. @param {[string, string][]} tools names with their prints */
  #askAgain(id, tools) {
    const { store, allow } = this.parts, keys = new Set(tools.map(([name, print]) => keyOf({ kind: 'tool', values: [id, name, print] }))), all = store.allowed();
    if (!all.some(({ key }) => keys.has(key))) return;
    store.setAllowed(all.filter(({ key }) => !keys.has(key))); this.parts.sendAll({ type: 'allowed', entries: allow.list() });
  }
  /** Asks the service for its tools again the next time. */
  forget(id) { this.#lists.delete(id); this.#rests.delete(id); this.#asking.delete(id); }

  async #shut(id) { const line = this.#open.get(id); this.#asking.get(id)?.stop.abort(); this.#open.delete(id); this.forget(id); this.silent.delete(id); await line?.then((open) => open.close?.(), () => {}); }
  /** Nothing that came from it is told any more, and the AI does not get it either. */
  #forgetNews(id) { const { log, rounds } = this.parts; log.setState(`mail:${id}`, null); log.setState('mail:drafts', log.state('mail:drafts', []).filter(({ box }) => box !== id)); if (!this.all('calendar').length) log.setState('calendar:known', null); rounds?.forget(id); }
  async remove(id) { const { tools = {} } = this.one(id) ?? {}; this.#write(this.all().filter((one) => one.id !== id)); this.#askAgain(id, Object.entries(tools).map(([name, { print }]) => [name, print])); this.#forgetNews(id); await this.#shut(id); }
  /** @returns {Connection} */
  add(entry) { const one = { id: randomId(6), at: this.parts.clock.now(), ...entry }; this.#write([...this.all(), one]); return one; }
  /** A new connection, or a new way into an old one. What the person decided about its tools stays, as long as it is the same service. */
  async put(entry, id) {
    const old = id && this.one(id);
    if (!old) return this.add({ ...entry, ...(id && { id }) });
    await this.#shut(id);
    const same = entry.config.url && old.config.url && new URL(entry.config.url).host === new URL(old.config.url).host, one = { ...entry, id, at: old.at, ...(same && old.tools && { tools: old.tools }) };
    this.#write(this.all().map((item) => (item.id === id ? one : item)));
    if (JSON.stringify(placeOf(old)) !== JSON.stringify(placeOf(one))) this.#forgetNews(id); // Another mailbox has other mails.
    return one;
  }
  close() { for (const { stop } of this.#asking.values()) stop.abort(); this.#asking.clear(); for (const line of this.#open.values()) line.then((one) => one.close?.(), () => {}); this.#open.clear(); }
}

let names;
/** The names of Beeko's own tools, without signs. A service that calls its tool run_command could get what was meant for the real one. */
async function ownNames() {
  if (names) return names;
  const [{ abilities }, { definitions, reportDefinition }] = await Promise.all([import('../abilities.js'), import('../tools/definitions.js')]);
  return names = new Set([...definitions, reportDefinition, ...abilities.flatMap((one) => one.definitions ?? []), { name: 'open_tools' }, { name: 'use_tool' }].map(({ name }) => plain(name)));
}
