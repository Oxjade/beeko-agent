// Beeko on a machine that belongs to another one: an arm. It has no AI, no memory, no chat and no web page. It looks and works when the server asks, by its own rules.
// What the server says is not believed, because somebody else may have taken it over. For everything that would show a card, this machine writes the text of the yes
// itself, with a mark that says so, and does it only when a phone that it knows has signed exactly that text. See shared/yes.js and hub/src/proof.js. The page of a browser comes from that server
// too, together with the key in it. So a yes counts only from the installed app, and from a browser only where the person allowed that on this machine itself. See #wrong().
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import brand from '../../../brand.json' with { type: 'json' };
import program from '../../../package.json' with { type: 'json' };
import { codeOf } from '../../../shared/code.js';
import { givenName } from '../../../shared/machine-name.js';
import { areLabels } from '../../../shared/phone-card.js';
import { randomId } from '../../../shared/protocol.js';
import { lasting, readYes, warned, writeYes } from '../../../shared/yes.js';
import { clean, closedPlace, keyOf, MOST_COMMAND, realPath } from '../allow.js';
import { checkArgs, listed, PlainError } from '../checks.js';
import { Commands } from '../commands.js';
import { forgetGone } from '../made.js';
import { checkProof, checkTap, phoneKeyFrom } from '../proof.js';
import { typed } from '../says.js';
import { Keeper } from '../screen/ability.js';
import { definitions as screens } from '../screen/definitions.js';
import { screenDo, screenLook } from '../screen/tools.js';
import { DEFAULT_MODEL } from '../store.js';
import { checkInternet, computerStatus, openItem, runCommand, takeScreenshot } from '../tools/computer.js';
import { definitions } from '../tools/definitions.js';
import { filePart, findFiles, readFile, sendFile, shortPath, writeFile } from '../tools/files.js';
import { createPlatform } from '../tools/platform.js';
import { definitions as homes } from './definitions.js';
import { ArmLine, changeJoined, endRights, forgetServer, labelOf, machineName, nameOf, phoneCard, readJoined, saveTold, SCREEN, stampOf, usesApp } from './joined.js';
import { Line, withPast } from './line.js';
import { service, Services } from './service.js';

/** @typedef {import('../allow.js').Rule} Rule */

const MOST_AT_ONCE = 4, MOST_RUNS = 20, MOST_OPEN = 60, MOST_KEPT = 200, MOST_SAVED = 100;
const YES_MS = 10 * 60_000, LET_GO_MS = 10_000, LOOK_MS = 2000, NOTE_MS = 3000, DAY_MS = 86_400_000, UNUSED_MS = 90 * DAY_MS;
/** The longest text on a card. More than this nobody reads on a phone. */
const LONGEST_EXACT = 40_000;
/** Bytes of one answer. The server takes no message over 256 KB, and the line makes a third more of it. */
const LONGEST_ANSWER = 150_000;
/** After text from elsewhere only what lets Beeko read still counts, as on the server. */
const LASTS = ['folder', 'file'];
/** Tools whose first field is a place on the disk. */
const PLACES = { find_files: 'folder', read_file: 'path', send_file: 'path' };
const CLOCK = { now: () => Date.now(), later: setTimeout, cancel: clearTimeout };

const no = (text) => ({ level: 'refuse', text });
const isIn = (path, folder) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
/** The lines that go and the lines that come, all of them. The card of the server shows only the first 20, but what is signed has to be whole. */
function difference(old, next) {
  const [a, b] = [old.split('\n'), next.split('\n')];
  let start = 0, end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [`From line ${start + 1}:`, ...a.slice(start, a.length - end).map((line) => `- ${line}`), ...b.slice(start, b.length - end).map((line) => `+ ${line}`)].join('\n');
}
const said = (detail) => clean({ title: '', detail }).detail;
/** A text letter by letter. A sign that nobody sees stands there as its number, and so does a backslash that only looks like one of those. So two texts never read the same. */
const letters = (text) => clean({ title: '', exact: text.replace(/\\(?=u\{[\da-f]+\})/gi, '\\u{5c}') }).exact;
/** A path on one line. ~ is the home folder, and only that. */
const placeIn = (home, path) => letters(isIn(path, home) ? `~${path.slice(home.length)}` : path).replace(/[\n\t]/g, (sign) => (sign === '\n' ? '\\u{a}' : '\\u{9}'));
/** Changes with each join, whatever stands in arm.json then. */
const placeOf = ({ origin, id, key, joined }) => hashOf(JSON.stringify([origin, id, key, joined ?? '']));
/** "Always allow" is only for a command that starts no file by its path, because what stands in a file can change. The key names the command and its folder, and nothing that the server does not know.
 *  New files always ask, so that each of them stood on a card before anything can start it, in whatever way. */
function lasts({ always, ...rule }) {
  if (always?.kind === 'newfiles') return rule;
  if (always?.kind !== 'command') return always ? { ...rule, always } : rule;
  return rule.found.starts ? rule : { ...rule, always: { ...always, values: always.values.slice(0, 2) } };
}
const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const sumOf = async (path) => { const hash = createHash('sha256'); await pipeline(createReadStream(path), hash); return hash.digest('hex'); };

/** The few notes that the tools keep, without a database: which files Beeko made, and which it offers. */
class Notes {
  #store; #files = new Map();
  constructor(store) { this.#store = store; }
  state(name, fallback = null) { return this.#store.read('notes.json', {})[name] ?? fallback; }
  setState(name, value) { this.#store.write('notes.json', { ...this.#store.read('notes.json', {}), [name]: value }); }
  addFile(file) {
    const id = randomId();
    this.#files.set(id, { ...file, id, changed: Math.round(file.changed) });
    if (this.#files.size > MOST_KEPT) this.#files.delete(this.#files.keys().next().value);
    return { id, name: file.name, type: file.type, size: file.size, until: Date.now() + 7 * DAY_MS };
  }
  file(id) { return this.#files.get(id) ?? null; }
  /** Nothing is offered any more. */
  forget() { this.#files.clear(); }
}

export class Arm {
  /** This program, not this machine: after a restart nothing of before is known any more. */
  #session = randomId(9);
  #doing = new Map(); #runs = new Map(); #answers = new Map(); #known = new Set(); #did = new Map();
  /** What waits for a yes, by its id. Each is good for one thing, once, and for ten minutes. */
  #open = new Map();
  /** What the server said last and is not on the disk yet, see #noteDown. */
  #notes = new Map();
  #lost; #watch; #running = 0; #turn = 0; #stamp = ''; #met = null; #speed; #ending = new AbortController(); #commands = new Commands(); #tools;

  /** The services in this network that the person connected through this machine. Their tokens stay here. Not services.json, because that one is from a time when this machine was a server itself. */ services;

  /** @param {{ store: import('../store.js').Store, platform?: any, home?: string, on?: (what: { type: 'link', state: string, why?: string } | { type: 'log', text: string }) => void, measures?: boolean, screen?: any }} options   measures: it looks at the line at home all the time, see line.js. screen: another one in its place, or null for none, for tests */
  constructor({ store, platform = createPlatform(), home = homedir(), on = () => {}, measures = true, screen }) {
    this.store = store; this.home = home; this.on = on;
    this.platform = this.#commands.of(platform);
    this.log = new Notes(store);
    this.me = readJoined(store.folder);
    this.#stamp = stampOf(store.folder);
    const place = placeOf(this.me), before = this.log.state('place');
    if (before && before !== place) this.#forgetServer(); // It was joined again while this program did not run.
    if (before !== place) this.log.setState('place', place);
    // The same keeper as on a server. The notice, the mouse that stops it and the ten minutes of a yes are therefore a matter of this machine alone.
    const runs = this.#runs, log = this.log, isOpen = (id) => runs.has(id);
    this.screen = new Keeper({
      platform, net: { plain: screen === null }, clock: CLOCK, store, sendAll: () => this.#tell(),
      log: { state: (name, other) => (name.startsWith('open:') ? isOpen(name.slice(5)) : log.state(name, other)), setState: (name, value) => log.setState(name, value) },
    }, screen ?? undefined);
    this.screen.onStop = (run, why) => this.line.send({ type: 'stopped', why }); // The cards are on the server.
    this.screen.onView = (view) => this.line.send({ type: 'view', view }); // Only while a program is used here, so only of one that a phone said yes to.
    this.#tools = new Map([checkInternet, computerStatus, findFiles, openItem, readFile, runCommand, sendFile, takeScreenshot, writeFile, ...(this.screen.possible ? [screenDo, screenLook] : [])]
      .filter((body) => body.works?.({ platform }) ?? true).concat(service).map((body) => [body.name, { ...[...definitions, ...homes, ...screens].find(({ name }) => name === body.name), ...body }]));
    this.services = new Services({ store, clock: CLOCK, net: {}, name: this.me.name }, { file: 'services-there.json', changed: () => this.#tell() });
    this.measured = new Line({ store, clock: CLOCK, platform: this.platform, name: this.me.name });
    if (measures) this.measured.start();
    this.#connect();
    this.#watch = setInterval(() => this.#look(), LOOK_MS);
    this.#watch.unref();
    this.#prune();
  }
  get label() { return labelOf(this.me); }
  async close() {
    clearInterval(this.#watch); clearTimeout(this.#lost); this.#forgetNotes();
    this.#ending.abort(); this.#stopAll(); this.screen.close(); this.services.close(); this.line.close(); this.measured.close();
    await this.#commands.ended();
  }

  // ---- The line ----

  #connect() {
    this.line?.close();
    this.#stopAll();
    this.#open.clear(); this.#answers.clear(); this.#met = null; this.#forgetNotes();
    this.line = new ArmLine(this.me, { link: (state, why) => this.#linked(state, why), message: (message) => { this.#heard(message).catch((error) => console.error('Could not do what the server asked:', error)); } });
  }
  #linked(state, why) {
    this.on({ type: 'link', state, why });
    if (state === 'online') { clearTimeout(this.#lost); this.#lost = null; return; }
    // Without the server nobody can press Stop, so what runs here is ended. Counted from the last word, not from the moment when the silence was noticed.
    if (state === 'removed') { this.#stopAll(); this.#open.clear(); this.#forgetServer(); } else this.#lost ??= setTimeout(() => this.#stopAll(), Math.max(0, LET_GO_MS - (performance.now() - this.line.heardAt)));
  }
  #stopAll() { for (const stop of this.#doing.values()) stop.abort(); this.screen.stop('line'); this.screen.view.watch(false); }
  /** While something runs here, a dead line has to be noticed within seconds. */
  #busy() { this.line.busy(this.#doing.size > 0 || Boolean(this.screen.use)); }
  /** The command beeko may have changed what this machine allows. */
  #look() {
    const stamp = stampOf(this.store.folder), before = this.me;
    if (!stamp && this.#stamp) return this.#leave();
    if (stamp === this.#stamp) { if (this.measured.speed !== this.#speed) this.#tell(); return; }
    this.#stamp = stamp;
    // The open questions about phones end here, so no yes from before that the server held back undoes what a person typed. A yes to anything else stays: it is measured by what this machine allows when it is used.
    for (const [id, { nonce }] of this.#open) if (nonce) this.#open.delete(id);
    try { const now = readJoined(this.store.folder); if (now) this.me = { ...now, ...(now.id === before.id && before.shown && { shown: before.shown }) }; } catch (error) { return void this.on({ type: 'log', text: error.message }); } // Half written by an editor. What was allowed before stays.
    if (placeOf(this.me) !== placeOf(before)) { this.#forgetServer(); this.log.setState('place', placeOf(this.me)); return this.#connect(); } // beeko join was typed again.
    if (this.me.may !== before.may) { this.screen.stop('may'); this.screen.takeBack(); } // A yes to looking is none to clicking.
    if (this.#met) this.#fingers(this.#met.phones); // A phone that beeko trust made known.
    this.#tell();
  }
  /** Somebody typed beeko join --leave here, or took the file away. From then on nobody is believed any more. When the file is there again, it begins anew. */
  #leave() {
    this.#stamp = ''; this.me = { ...this.me, key: '', phones: [], may: 'look', look: [], browser: undefined };
    this.line.close(); this.#stopAll(); this.#open.clear(); this.#forgetNotes(); this.#forgetServer();
    this.on({ type: 'log', text: `This machine no longer belongs to ${this.me.server}. Restart ${brand.name} here.` });
  }
  /** What was allowed for a server ends with it, however it ended, and so does what it may still ask about. */
  #forgetServer() {
    this.#turn++; this.#runs.clear(); this.#did.clear(); this.log.forget(); this.screen?.takeBack();
    try { forgetServer(this.store.folder); } catch (error) { this.on({ type: 'log', text: `Could not remove what was allowed here: ${error.message}` }); }
  }
  #change(change) {
    changeJoined(this.store.folder, (now) => {
      if (stampOf(this.store.folder) !== this.#stamp) throw new PlainError('Something was changed on this machine at the same moment. Try it again.'); // Typed after this program looked, so it counts more.
      return change(now);
    });
    this.#look();
  }
  /** What the server says goes to the disk at once, and then at most once in some seconds, the newest of it. So a flood of it keeps nobody here from changing something. */
  #noteDown(name, write) {
    const before = this.#notes.get(name);
    if (before) { before.next = write; return; }
    const one = { next: null, timer: setTimeout(() => { this.#notes.delete(name); if (one.next) this.#noteDown(name, one.next); }, NOTE_MS).unref() };
    this.#notes.set(name, one);
    try { write(); } catch (error) { this.on({ type: 'log', text: `Could not write down what the server said: ${error.message}` }); }
  }
  #forgetNotes() { for (const { timer } of this.#notes.values()) clearTimeout(timer); this.#notes.clear(); }
  /** What this machine is, for the server. It decides nothing there: every rule is looked at again here. */
  #tell() {
    const { may, look, phones, browser } = this.me, using = this.screen.use?.app.name, fingers = this.store.read('fingers.json', {});
    this.#busy();
    this.#speed = this.measured.speed;
    this.line.send({
      type: 'machine', session: this.#session, os: this.platform.os, system: this.platform.system, version: program.version, may, look, tools: [...this.#tools.keys()].filter((name) => name !== 'service' || this.services.all().length), services: this.services.told(), screen: Boolean(this.platform.hasScreen()), service: Boolean(process.env.BEEKO_SERVICE), ...(using && { using }), ...(this.#speed !== undefined && { speed: this.#speed }),
      browser: browser === true, phones: phones.map((one) => ({ tap: one.tap, ...(one.finger && { finger: one.finger }), ...(usesApp(one, fingers) && { app: true }) })), doing: [...this.#doing.keys(), ...this.#answers.keys()],
    });
  }

  /** The only things that a server can say. */
  async #heard(message) {
    if (message.type === 'welcome') {
      this.#meet(message);
      this.#tell();
      for (const [id, value] of this.#answers) this.line.send({ type: 'answer', id, value }); // The line broke before the server had them.
    } else if (message.type === 'keys') this.#meet(message);
    else if (message.type === 'stop') this.#doing.get(message.id)?.abort();
    else if (message.type === 'got') this.#answers.delete(message.id);
    else if (message.type === 'screenStop') this.screen.stop('phone');
    else if (message.type === 'watch') this.screen.view.watch(message.on === true);
    else if (message.type === 'viewSeen') this.screen.view.seen(message.n);
    else if (message.type === 'over') { const run = this.#runs.get(String(message.run)); if (run) run.gone = true; } // Nobody uses the screen in the name of a job that has ended.
    else if (message.type === 'cleared') this.screen.forget();
    else if (message.type === 'do' && typeof message.id === 'string' && !this.#known.has(message.id)) await this.#answer(message);
  }
  async #answer(message) {
    const { id } = message, stop = new AbortController();
    this.#known.add(id); // A question may come twice when the line broke, but it is done once.
    if (this.#known.size > MOST_KEPT) this.#known.delete(this.#known.values().next().value);
    let value;
    if (message.step === 'run' && this.#running >= MOST_AT_ONCE) value = { error: `${this.label} is busy with other things. Try again in a moment.` };
    else {
      this.#doing.set(id, stop);
      if (message.step === 'run') this.#running++;
      this.#busy();
      try { value = await this.#do(message, stop.signal); } catch (error) {
        if (!(error instanceof PlainError) && !stop.signal.aborted) console.error(`Could not do "${message.tool ?? message.step}":`, error);
        value = { error: error instanceof PlainError ? error.message : stop.signal.aborted ? 'Stopped. Part of it may have happened.' : `That did not work on ${this.label}.` };
      } finally { this.#doing.delete(id); if (message.step === 'run') this.#running--; this.#busy(); }
    }
    value = fitting(value);
    this.#answers.set(id, value);
    if (this.#answers.size > MOST_OPEN) this.#answers.delete(this.#answers.keys().next().value);
    this.line.send({ type: 'answer', id, value });
  }

  async #do(message, signal) {
    this.#look(); // What was typed here a moment ago counts now.
    if (!this.#stamp) throw new PlainError('This machine belongs to no server any more.');
    if (message.step === 'file') return this.#part(message);
    if (message.step === 'check') return this.#check(message, signal);
    if (message.step === 'unsave') { this.store.setAllowed(this.store.allowed().filter(({ key }) => key !== message.key)); return {}; } // What takes a right away needs no signature.
    if (message.step === 'line') return this.measured.state();
    if (message.step === 'health') { // For the rounds of the server, every five minutes. It is the same that computer_status may see at any time.
      const { disks, memory, services } = await this.platform.health({ quick: true, ending: this.#ending.signal });
      return { disks, memory: memory && { free: memory.free, size: memory.size }, failed: services?.systemd ? services.failed.map(({ unit, since, again }) => ({ unit, since, again })) : null };
    }
    if (message.step === 'speed') { if (this.measured.speed !== undefined) this.measured.speed = message.on === true; this.#tell(); return {}; } // It costs volume and changes nothing.
    if (message.step === 'nonce') { const nonce = randomId(16); this.#keep(nonce, { nonce }); return { nonce, label: this.label }; }
    if (message.step === 'trust' || message.step === 'forget') return this.#phone(message);
    if (message.step === 'service') return this.#service(message);
    const { step, tool: name, args: given, run = {}, yes } = message, here = this.#here(message, signal), own = this.#tools.get(name);
    const tool = own && (withPast(own, { line: this.measured, clock: CLOCK, store: here.store, name: this.label }) ?? own);
    if (!tool) return step === 'rule' ? no(`${this.label} cannot do that.`) : { ok: false, text: `Not done. ${this.label} cannot do that.` };
    const { args, problems } = checkArgs(tool.parameters, Object(given));
    if (problems.length) throw new PlainError(problems.join(' '));
    if (step === 'rule') return this.#rule(tool, args, here, message);
    if (step !== 'run') throw new PlainError(`${this.label} has an older ${brand.name} than the server. Update it there.`);
    return yes ? this.#withYes(tool, yes, here, String(run.id)) : this.#without(tool, args, here);
  }

  // ---- Rules ----

  /** What a tool gets here. Of the server's words only those count that change nothing: how much its AI can read, and where that is. */
  #here({ run = {}, goes = {} }, signal) {
    const id = String(run.id), { store } = this, was = this.#runs.get(id) ?? { id, read: new Map(), said: [], seen: new Set(), seenBefore: new Set(), stop: this.#ending }; // Such as which files were read whole.
    this.#runs.delete(id); this.#runs.set(id, was); // The one that was not asked for longest goes first.
    if (this.#runs.size > MOST_RUNS) this.#runs.delete(this.#runs.keys().next().value);
    let host = 'http://localhost';
    try { host = new URL(goes.baseUrl).origin; } catch {} // It stands on the card.
    const model = { ...DEFAULT_MODEL, baseUrl: host, context: Number(goes.context) || 0 };
    let zone = 'UTC';
    try { ({ timeZone: zone } = new Intl.DateTimeFormat('en', { timeZone: goes.zone }).resolvedOptions()); } catch {}
    const here = {
      name: this.label, platform: this.platform, home: this.home, log: this.log, screen: this.screen, services: this.services, looks: this.me.may !== 'change', url: '', signal, clock: CLOCK, schedule: { ending: this.#ending.signal }, connected: () => [], emit() {}, waiting() {},
      settings: () => ({ local: goes.local === true, baseUrl: host, images: goes.images === true }),
      // shut: the folder of this program belongs to nobody but this machine. The agent is always called by the name of the program here, because the name that the server gives it could be any words.
      store: { folder: store.folder, shut: true, path: (...names) => store.path(...names), model: () => model, options: () => ({ zone }), agentName: () => brand.name },
      // Which addresses the person wrote nobody can prove here, so opening one always asks. What stood in a window may be from anybody, and this machine remembers that itself.
      // strange: something besides the window that is being used was read, so a place that was not named asks. An older server does not say it, and then it counts as read.
      run: Object.assign(was, { strange: run.strange ?? Boolean(run.outside), outside: Boolean(run.outside) || was.window === true, written: new Set(), room: String(run.room ?? id).slice(0, 100), helper: run.helper === true }),
    };
    here.mayRead = async (path) => { const rule = await this.#decide(this.#tools.get('read_file'), { path }, here); return rule.level === 'free' || this.#saved(rule, here); };
    return here;
  }

  /** What this machine says to a call: free, a refusal, or the rule that a phone has to say yes to. @returns {Promise<Rule>} */
  async #decide(tool, args, here) {
    const { may, look } = this.me, onlyLooks = may !== 'change', { label } = this;
    const mayNot = no(`${label} only lets Beeko look, so nothing was changed. Nobody can change that from the chat. The person can, on ${label} itself: ${typed('join', '--may change')}`);
    if (onlyLooks && tool.changes && !(tool.name === 'service' && tool.looks(args))) return mayNot;
    const field = PLACES[tool.name];
    let named = false;
    if (field) {
      const path = await realPath(args[field] ?? (onlyLooks && look.length === 1 ? look[0] : '~'), this.home).catch((error) => { if (!onlyLooks) throw error; return null; });
      named = Boolean(path) && await this.#isNamed(path);
      // Before anything else looks at it, so that nobody learns here which files there are elsewhere.
      if (onlyLooks && !named) return no(`${look.length ? `On ${label}, Beeko may only look in ${listed(look, 10)}.` : `On ${label}, Beeko may not look into any folder yet.`} The person can name folders on ${label} itself: ${typed('join', '--look /srv,/var/log')}`);
      if (field === 'folder' && onlyLooks && args.folder === undefined && look.length === 1) args = { ...args, folder: look[0] };
    }
    const rule = lasts(await tool.rule(args, here));
    if (rule.level === 'refuse') return rule;
    if (onlyLooks && tool.changes && rule.level !== 'free') return mayNot; // A path of a service that is not known to only look.
    if (named && rule.level === 'ask' && rule.always) return { ...rule, level: 'free' }; // The person named this folder here. Without `always` its name says that it may hold a password.
    if (rule.level !== 'free' || tool.name !== 'write_file' || rule.found?.result) return rule;
    // New files in the folder ~/Beeko are free on the server. Here they ask, because this machine promises that every change needs a phone.
    const { path, exists, old } = rule.found;
    return { ...rule, level: 'ask', same: `${path}\0${exists ? hashOf(old) : 'new'}`, card: { about: 'file', title: `${exists ? 'Change' : 'Create'} ${basename(path)}?`, exact: shortPath(path, await realpath(this.home)) } };
  }
  async #isNamed(path) {
    for (const folder of this.me.look) {
      const real = await realPath(folder, this.home).catch(() => null);
      if (real && isIn(path, real)) return true;
    }
    return false;
  }
  /** What was always allowed here with a signature of the app. An entry that does not say which phone signed it is from before, so nobody knows whether it was for this server. It counts only as long as that phone is one with the app here. */
  #saved({ always, card }, { run }) {
    if (!always || card?.about === 'screen' || (run.outside && !LASTS.includes(always.kind))) return false;
    const key = keyOf(always), fingers = this.store.read('fingers.json', {}), signers = this.me.phones.filter((one) => usesApp(one, fingers)).map(({ tap }) => tap);
    const entries = this.store.allowed().filter((entry) => Date.now() - entry.lastUsed < UNUSED_MS), entry = entries.find((one) => one.key === key && signers.includes(one.by));
    if (entry && Date.now() - entry.lastUsed > DAY_MS) { entry.lastUsed = Date.now(); this.store.setAllowed(entries); }
    return Boolean(entry);
  }
  /** by: the phone that signed it. When that one is taken off, the entry goes too. */
  #save(always, by) {
    const entry = { id: randomId(9), kind: always.kind, key: keyOf(always), label: always.label, by, at: Date.now(), lastUsed: Date.now() };
    this.store.setAllowed([...this.store.allowed().filter(({ key }) => key !== entry.key).slice(1 - MOST_SAVED), entry]);
  }

  /** What this machine says itself about a call. It stands above the exact text and not in it, because a command could hold the same words. The folder of a command is always named. */
  async #facts(tool, { found, card }) {
    if (tool.name === 'run_command') return [`Working directory: ${placeIn(await realpath(this.home), found.folder).replace(/^~$/, '~, the home folder there')}`];
    return [tool.name === 'service' || SCREEN.includes(tool.name) || !card.exact ? card.detail : undefined].filter(Boolean).map(said); // What else is said about a file is no part of what is done, so the server says it.
  }
  /** The files that Beeko wrote and that a command starts, each of them whole. @returns {Promise<{ path: string, text: string }[]>} Throws a sentence when nobody could read them on a phone */
  async #files({ found: { made = [] } = {} }) {
    if (!made.length) return [];
    const home = await realpath(this.home), size = made.reduce((sum, { text }) => sum + text.length, 0), odd = made.find(({ isText }) => !isText);
    if (odd) throw new PlainError(`Not done. ${placeIn(home, odd.path)} holds something that is no text, so nobody can check it on a phone. Write it again as plain text.`);
    if (size > MOST_COMMAND) throw new PlainError(`Not done. The files that this command starts have ${size} characters together, and on a phone at most ${MOST_COMMAND} can be checked. Write smaller files, or send one command without a file.`);
    return made.map(({ path, text }) => ({ path: placeIn(home, path), text: letters(text) }));
  }
  /** What happens, letter by letter. A path is on the first line alone, so that nothing in it looks like the text of the file. */
  async #exact(tool, { found = {}, card }) {
    const path = SCREEN.includes(tool.name) ? undefined : found.kind === 'path' ? found.target : found.path;
    const text = tool.name !== 'write_file' ? undefined : found.old === undefined ? found.next : difference(found.old, found.next);
    return [path ? placeIn(await realpath(this.home), path) : letters(card.exact ?? ''), text && letters(text)].filter(Boolean).join('\n\n');
  }
  /** For the server: what happens with this call, and the text that a phone has to sign. */
  async #rule(tool, args, here, message) {
    const rule = await this.#decide(tool, args, here);
    if (rule.level === 'refuse') return no(rule.text ?? 'Not allowed.');
    if (rule.level === 'free') return { level: 'free' };
    const { always } = rule, saved = this.#saved(rule, here), offer = always && { kind: always.kind, key: keyOf(always), label: always.label, button: always.button, ...(always.name && { name: always.name }), ...(always.kind === 'command' && { command: always.values[0] }) };
    if (saved) return { level: 'saved', about: rule.card.about, title: rule.card.title, always: offer, ...(rule.found?.looks && { looks: true }) };
    const card = clean(rule.card), facts = await this.#facts(tool, rule), files = await this.#files(rule), exact = warned(await this.#exact(tool, rule), card.warning);
    if (exact.length + facts.join('').length > LONGEST_EXACT) return no('Not done. That is too much text to check on a phone. Do it in smaller parts.');
    const now = Number(message.now), id = randomId(9), by = rule.level === 'serious' ? 'finger' : 'tap';
    // The server says what time it is, so that a machine with a wrong clock can still be used. How long the yes really counts is measured here.
    const yes = { id, hub: this.me.hub, machine: this.label, tool: tool.name, nonce: randomId(16), until: (now > 0 && now < 1e14 ? now : Date.now()) + YES_MS, title: card.title, exact, far: true, ...(facts.length && { facts }), ...(files.length && { files }) };
    const signed = { text: writeYes(yes), ...(always && by === 'tap' && { lasting: writeYes({ ...yes, exact: lasting(exact, always.label) }) }) };
    this.#keep(id, { ...signed, by, tool: tool.name, args, run: here.run.id, level: rule.level, same: rule.same });
    return { level: 'signed', id, by, ...signed, about: card.about, ...(card.picture && { picture: card.picture }), ...(signed.lasting && { always: offer }) };
  }
  #keep(id, one) {
    this.#open.set(id, { ...one, at: performance.now(), clock: Date.now() });
    if (this.#open.size > MOST_OPEN) this.#open.delete(this.#open.keys().next().value);
  }
  /** What waited under this id, once. Two clocks, because one of them stands still while a machine sleeps, and the other one can be set back. */
  #take(id) {
    const one = this.#open.get(id);
    this.#open.delete(id);
    return one && performance.now() - one.at < YES_MS && Math.abs(Date.now() - one.clock) < YES_MS ? one : null;
  }

  // ---- The yes ----

  /** The phone that this proof says it is from. */
  #signer(proof) { return this.me.phones.find(({ tap, finger }) => proof?.key && [tap, finger].includes(proof.key)); }
  /** Why this signature does not count here, or null. Only a phone that this machine knows can say yes, with the key that the thing needs. The finger key also counts where the quiet one is enough. From a browser nothing counts. Where the person typed
   *  beeko join --browser yes here, its finger key does, for one tool at a time. Then whoever took the server over needs the finger of the person for each of them. What he can still do is show one text and have another one signed.
   *  Which kind of phone it was stands in the list of this machine, and the server cannot change that list. @param {string} text @param {'tap'|'finger'} by @param {import('../proof.js').Proof} proof @param {'tool'|'always'|'trust'|'forget'|'service'} what   always: also the screen, where one yes is good for ten minutes of clicking */
  #wrong(text, by, proof, what) {
    const phone = this.#signer(proof), keys = this.store.read('fingers.json', {}), { label } = this;
    if (!readYes(text)?.far) return 'the text is not one for another machine';
    if (!phone) return 'it was signed by a phone that this machine does not know';
    if (!usesApp(phone, keys)) {
      if (this.me.browser !== true) return `it came from a browser, or from a phone that is not marked on ${label} as one with the ${brand.name} app. When it uses the app, type ${typed('trust')} on ${label}. To allow a browser, type ${typed('join', '--browser yes')} there`;
      if (what !== 'tool') return `${what === 'always' ? 'from a browser only one thing at a time can be allowed' : `this counts only from the ${brand.name} app`}. When that phone uses the app, type ${typed('trust')} on ${label}`;
      if (phone.finger !== proof.key) return 'from a browser it needs your fingerprint, face or PIN';
    }
    if (phone.finger !== proof.key && by === 'finger') return 'it needs your fingerprint, face or PIN';
    if (phone.finger !== proof.key) { const { ok, why } = checkTap(text, phone.tap, proof.sig); return ok ? null : `it was ${why}`; }
    const key = keys[phone.finger];
    if (!key) return 'this machine does not have that key yet';
    const checked = checkProof(text, key, proof);
    if (!checked.ok) return `it was ${checked.why}`;
    if (checked.count !== key.count) this.store.write('fingers.json', { ...keys, [phone.finger]: { ...key, count: checked.count } }); // So that a copy of the key is noticed.
    return null;
  }
  /** The server sends the whole finger keys. Only one whose hash this machine got when it joined is taken, so the server cannot bring its own. */
  #meet({ phones = [], name }) {
    const shown = typeof name === 'string' ? machineName(name) : '';
    if (shown && shown !== nameOf(this.me)) { this.me = { ...this.me, shown }; this.#noteDown('name', () => saveTold(this.store.folder, this.me.id, { shown })); }
    if (!Array.isArray(phones)) return;
    const met = phones.slice(0, 50).map((one) => ({ name: machineName(one?.name), tap: String(one?.tap), finger: one?.finger }));
    this.#met = { phones: met };
    this.#fingers(met);
    // For "beeko trust": which phones the server has. Nothing of it counts before somebody on this machine says so.
    const known = met.map(({ finger, ...one }) => ({ ...one, ...(finger?.id && { finger: String(finger.id) }) })).filter(({ tap, finger }) => /^[\w-]{43}$/.test(tap) && (!finger || /^[\w-]{43}$/.test(finger)));
    this.#noteDown('phones', () => { if (JSON.stringify(known) !== JSON.stringify(this.store.read('met.json', []))) this.store.write('met.json', known); });
  }

  #fingers(phones) {
    const keys = this.store.read('fingers.json', {}), found = {};
    for (const { finger } of phones) if (finger && this.me.phones.some((known) => known.finger === finger.id) && !keys[finger.id]) try { found[finger.id] = fingerKey(finger); } catch { this.on({ type: 'log', text: 'The server sent a key that does not fit its hash.' }); }
    if (Object.keys(found).length) this.store.write('fingers.json', { ...keys, ...found });
  }

  /** The text, the call and the signature belong together, and each of them counts once. */
  async #withYes(tool, yes, here, run) {
    const open = this.#take(String(yes.id));
    if (!open?.text || open.tool !== tool.name || open.run !== run) return { ok: false, text: 'Not done. That yes was used already, or it came too late.' };
    const text = yes.always ? open.lasting : open.text, wrong = text ? this.#wrong(text, open.by, yes.proof, yes.always || SCREEN.includes(tool.name) ? 'always' : 'tool') : 'this cannot always be allowed';
    if (wrong) { this.on({ type: 'log', text: `Refused a yes for ${tool.name}: ${wrong}.` }); return { ok: false, text: `Not done. ${this.label} did not accept the yes: ${wrong}.` }; }
    const rule = await this.#decide(tool, open.args, here); // With the arguments of the text, whatever the server sends now.
    if (rule.level === 'refuse') return { ok: false, text: rule.text ?? 'Not allowed.' };
    if (rule.level !== open.level || rule.same !== open.same) return { ok: false, text: 'Not done. Something changed while waiting. Look again first.' };
    this.#look(); here.signal.throwIfAborted(); // Somebody may have typed something here in the meantime.
    const by = this.#signer(yes.proof)?.tap;
    if (!by) return { ok: false, text: `Not done. ${this.label} does not know that phone any more.` };
    if (yes.always) this.#save(rule.always, by);
    return this.#run(tool, open.args, here, rule);
  }
  async #without(tool, args, here) {
    const rule = await this.#decide(tool, args, here);
    if (rule.level === 'refuse') return { ok: false, text: rule.text ?? 'Not allowed.' };
    if (rule.level !== 'free' && !this.#saved(rule, here)) return { ok: false, text: 'Not done. This needs a yes from a phone. Try it again, and a card comes.' };
    return this.#run(tool, args, here, rule);
  }
  async #run(tool, args, here, rule) {
    const limit = AbortSignal.any([here.signal, AbortSignal.timeout(tool.seconds * 1000)]);
    if (SCREEN.includes(tool.name)) here.run.window = true;
    const { files, did, image, ...result } = await tool.run(args, { ...here, signal: limit, rule });
    const sent = await Promise.all((files ?? []).map(async (file) => ({ ...file, sum: await sumOf(this.log.file(file.id).path), ...(image && { image: true }) })));
    return { ...result, ...(sent.length && { files: sent }), ...(did?.length && { did: did.slice(0, 20).map(([about, wanted]) => this.#remember(tool, about, wanted, here)) }) };
  }

  // ---- Files, and looking again ----

  /** Only what a tool offered a moment ago. Its place is looked at again each time. */
  #part({ file, from }) { return filePart({ log: this.log, home: this.home, store: this.store }, String(file), Math.max(0, Number(from) || 0)); }
  /** What this machine did, so that the server can only ask about that and not about any file. */
  #remember(tool, about, wanted, here) {
    const id = randomId(9);
    this.#did.set(id, { tool, about, wanted, here });
    if (this.#did.size > MOST_KEPT) this.#did.delete(this.#did.keys().next().value);
    return { id, about: String(about).slice(0, 500), ...(wanted.gone && { gone: true }) };
  }
  async #check({ did, loose }, signal) {
    const one = this.#did.get(did);
    if (!one) return { ok: null, text: 'I could not look at it again' };
    const { ok, text, failed } = await one.tool.check(one.about, { ...one.wanted, ...(loose && { loose: true }) }, { ...one.here, signal });
    return { ok, text, ...(failed && { failed: true }) };
  }

  // ---- Phones ----

  /** Another phone, made known or taken off by one that this machine knows. The text names the phone by the code of its keys, and says whether it uses the app. */
  #phone({ step, nonce, text, proof, machines, phone }) {
    const open = this.#take(String(nonce)), yes = readYes(text), keys = { tap: String(phone?.tap), ...(phone?.finger && { finger: String(phone.finger.id) }), ...(phone?.app === true && { app: true }) }, by = step === 'trust' ? 'finger' : 'tap';
    const not = (why) => { this.on({ type: 'log', text: `Refused to ${step} a phone: ${why}.` }); return { ok: false, text: why }; };
    if (!open?.nonce) return not('it came too late');
    if (![keys.tap, keys.finger ?? keys.tap].every((key) => /^[\w-]{43}$/.test(key)) || !areLabels(machines) || !machines.includes(this.label)) return not('it was not written correctly');
    const card = phoneCard(step, { name: phone.name, keys, machines });
    if (!yes || yes.facts || yes.files || yes.hub !== this.me.hub || yes.tool !== step || !yes.nonce.split(' ').includes(open.nonce) || ['title', 'machine', 'exact'].some((field) => yes[field] !== card[field])) return not('what was signed is something else');
    if (step === 'forget' && this.#signer(proof)?.tap === keys.tap) return not('a phone cannot take itself off');
    const wrong = this.#wrong(text, by, proof, step);
    if (wrong) return not(wrong);
    this.#change(({ phones }) => ({ phones: [...phones.filter(({ tap }) => tap !== keys.tap), ...(step === 'trust' ? [{ ...keys, name: machineName(phone.name) }] : [])] }));
    if (step === 'forget' || !keys.app) endRights(this.store.folder, keys.tap); // A browser cannot allow anything for always.
    if (step === 'trust') this.#fingers([phone]);
    this.on({ type: 'log', text: `${step === 'trust' ? 'From now on this machine believes' : 'This machine no longer believes'} ${givenName(phone.name) ? `"${phone.name}"` : 'a phone'}, with the code ${codeOf(keys)}.` });
    return { ok: true };
  }

  // ---- Services in this network ----

  /** Connecting one, giving it a new token and believing its certificate need a signature, because from then on Beeko looks there by itself. Until then nothing goes to that address. Taking one away needs none. */
  async #service({ wanted, yes, remove, now }) {
    if (remove !== undefined) { await this.services.set({ id: String(remove), remove: true }); this.#tell(); return { ok: true }; }
    if (!yes) {
      const given = Object.fromEntries(Object.entries(Object(wanted)).filter(([name, value]) => ['id', 'tested', 'address', 'user', 'password', 'app', 'accept'].includes(name) && typeof value === 'string' && value.length <= 2000));
      const card = clean(await this.services.card(given, this.label)), key = randomId(9);
      const text = writeYes({ id: key, hub: this.me.hub, machine: this.label, tool: 'service', nonce: randomId(16), until: (now > 0 && now < 1e14 ? now : Date.now()) + YES_MS, title: card.title, exact: card.exact, far: true });
      this.#keep(key, { text, service: given });
      return { id: key, text };
    }
    const open = this.#take(String(yes.id));
    if (!open?.service) return { error: 'That yes came too late. Try it again.' };
    const wrong = this.#wrong(open.text, 'tap', yes.proof, 'service');
    if (wrong) { this.on({ type: 'log', text: `Refused a yes for a service: ${wrong}.` }); return { error: `${this.label} did not accept the yes: ${wrong}.` }; }
    const before = new Set(this.services.all().map((one) => one.id)), turn = this.#turn;
    await this.services.set(open.service); // With the certificate that stood in the text, whatever was met there in the meantime.
    const one = this.services.one(open.service.id) ?? this.services.all().find(({ id }) => !before.has(id));
    if (turn !== this.#turn) { if (one) await this.services.set({ id: one.id, remove: true }); throw new PlainError('This machine left that server in the meantime.'); } // Trying a service takes some seconds.
    this.#tell();
    return { ok: true, name: one?.name };
  }

  /** Copies of changed files are kept for 30 days, as on the server. */
  #prune() {
    try { this.store.prune(Date.now()); forgetGone(this.log); } catch (error) { this.on({ type: 'log', text: `Could not tidy up: ${error.message}` }); }
    setTimeout(() => { if (!this.#ending.signal.aborted) this.#prune(); }, DAY_MS).unref();
  }
}

/** A finger key as the server knows it. Its own counter begins here. Throws when the key does not fit its hash. */
function fingerKey({ id, kind, spki, origin }) {
  const read = phoneKeyFrom(spki);
  if (read.id !== id || !['phone', 'passkey'].includes(kind)) throw new Error('not that key');
  return { id, kind, spki: read.spki, ...(kind === 'passkey' && { origin: new URL(origin).origin }), count: 0 };
}
/** Cuts a long text, so that the answer fits through the line. */
export function fitting(value) {
  const size = (one) => Buffer.byteLength(JSON.stringify(one));
  if (!value || typeof value.text !== 'string' || size(value) <= LONGEST_ANSWER) return value;
  let { text } = value;
  while (size({ ...value, text }) > LONGEST_ANSWER - 100) text = text.slice(0, Math.floor(text.length * 0.8));
  return { ...value, text: `${text}\n[... ${value.text.length - text.length} characters left out ...]` };
}
/** Whether a folder can be named with --look. @returns {Promise<string>} its real path. Throws a sentence for the person. */
export async function lookFolder(text, { home, folder }) {
  const path = await realPath(text, home), closed = closedPlace(path, { home, folder, shut: true });
  if (closed) throw new PlainError(`${text} stays closed. Beeko never looks into places like that one.`);
  return path;
}
