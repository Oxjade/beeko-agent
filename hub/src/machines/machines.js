// The person's other machines. Each runs the same Beeko as an arm (arm.js): it calls this server, keeps the line open and does what is asked here, by its own rules.
// An arm is no phone. It never gets the chat, the memory or a card, and the only things it can say are what it is and the answer to a question.
import program from '../../../package.json' with { type: 'json' };
import { Channel, freshKey, open, randomId, readEnvelope, seal, sharedKey } from '../../../shared/protocol.js';
import { PlainError } from '../checks.js';
import { called } from '../name.js';
import { closeCards, sayEnded } from '../screen/ability.js';
import { servicesFrom } from './far.js';
import { viewFrom } from '../screen/view.js';
import { BEAT_MS, joinLink, labelOf, LENT, LINE, machineName, MISSED, nameOf } from './joined.js';
import { Ssh } from './ssh.js';
import { keysOf, knows, Trust } from './trust.js';

/** @typedef {import('../server.js').Parts} Parts */
/** @typedef {import('../server.js').ConnectedPhone} ConnectedPhone */
/** @typedef {{ id: string, name: string, shown?: string, at: number, seen: number, away?: boolean, trouble?: string, use: boolean, speed?: boolean, os: string, version?: string, service?: boolean,
 *   key?: string, system?: string, may: 'look'|'change', look: string[], browser?: boolean, tools: string[], screen: boolean, phones: { tap: string, finger?: string, app?: true }[],
 *   ssh?: string, port?: number, hostKey?: string }} Machine
 *  service: it runs as a service, and not in a terminal of the person. name: what it calls itself. shown: what the person calls it. phones: which ones it believes, as it says, and which of them it knows as the app. browser: whether it takes a yes from a browser too. An older one does not say it. ssh: "ada@192.168.1.20", when nothing of Beeko runs there */

const WORD_MS = 10 * 60_000, MOST_WORDS = 5, MOST_MACHINES = 50, SIGN_IN_MS = 10_000;
/** So long an answer about the rule may take, and so long a machine gets to say how it ended after a stop. */
const RULE_MS = 15_000, STOP_MS = 5000;
/** After so long without a word in the middle of something nobody waits any more. The machine itself ends everything after 10 seconds. */
const RETURN_MS = 14_000;
/** How often it looks whether a job that uses a screen there is over. */
const WATCH_MS = 250;
/** What a machine says about itself reaches the phones so often at most, and the disk so late. */
const SHOW_MS = 250, SAVE_MS = 1000, NOTE_MS = 10 * 60_000;
/** A machine says a few words when something changes there. One that says so many in ten seconds without being asked is broken or in the hands of somebody else, and has to wait a while. */
const MOST_SAID = 200, SAID_MS = 10_000, LOUD_MS = 5 * 60_000;
const SYSTEMS = ['mac', 'linux', 'windows'], GONE = 'That machine is no longer in the list.';

/** Nothing was sent there. */
export class Offline extends PlainError {}
/** It was sent, and nobody knows what became of it. */
export class Broken extends PlainError {}

const line = (text, most) => (typeof text === 'string' ? text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, most) : '');
const isKey = (text) => typeof text === 'string' && /^[\w-]{43}$/.test(text);

export class Machines {
  /** The address that other machines use for this server, from start.js. @type {() => string|null} */
  address = () => null;
  /** Those that are connected now. @type {Map<string, { id: string, socket: any, channel: Channel, session?: string, heardAt: number, missed: number, told?: string }>} */
  #lines = new Map();
  /** Open lines for joining, each good for ten minutes and once. @type {Map<string, { secret: string, until: number, machine?: string }>} */
  #words = new Map();
  #calls = new Map();
  /** Their screens: app, the program that is used there now, and the runs that looked at one. @type {Map<string, { app?: string, runs: Set<import('../run.js').Run>, off?: any }>} */
  #screens = new Map(); #stopped = new WeakMap(); #watched = false;
  /** What the machines said about themselves since the start. It stands above the file, so that a full disk or a machine that never stops talking holds nobody up. @type {Map<string, Partial<Machine>>} */
  #facts = new Map(); #loud = new Map();
  #beat; #soon; #late; #shown = -Infinity; #noted = 0; #watch; #end = new AbortController();

  /** @param {Parts} parts */
  constructor(parts) { this.parts = parts; this.ssh = new Ssh(parts); this.trust = new Trust(this); }
  start() {
    this.#beat = setInterval(() => this.#listen(), BEAT_MS);
    this.#beat.unref();
    // This server may have another name since the last start, and a card must never leave open which of two it means.
    for (const one of this.all()) if (this.parts.name && nameOf(one).toLowerCase() === this.parts.name.toLowerCase()) this.#says(one.id, { shown: this.#ownName(nameOf(one), one.id) });
  }
  close() {
    this.trust.close(); clearInterval(this.#beat); clearInterval(this.#watch); for (const { off } of this.#screens.values()) clearTimeout(off); clearTimeout(this.#soon); this.#end.abort();
    if (this.#lines.size) this.#note();
    if (this.#late) { clearTimeout(this.#late); this.#keep(); }
    for (const call of [...this.#calls.values()]) call.reject(new Broken('Beeko was stopped.'));
  }

  // ---- The list ----

  /** @returns {Machine[]} */
  all() { return this.parts.store.read('machines.json', []).map((one) => ({ ...one, ...this.#facts.get(one.id) })); }
  /** @param {string} id */
  find(id) { return this.all().find((one) => one.id === id); }
  #save(machines) { this.parts.store.write('machines.json', machines); this.#show(); }
  #change(id, change) { this.#save(this.all().map((one) => (one.id === id ? { ...one, ...change } : one))); }
  /** For what nobody here decided: it counts at once and is written down a moment later. When that fails, it is only forgotten after a restart. */
  #says(id, facts) {
    this.#facts.set(id, { ...this.#facts.get(id), ...facts });
    this.#late ??= setTimeout(() => { this.#late = null; this.#keep(); }, SAVE_MS);
    this.#show();
  }
  /** Those that are here now were seen now. Written down often enough that "since" is still right after a power cut. */
  #note() { this.#noted = this.parts.clock.now(); for (const id of this.#lines.keys()) if (this.find(id)) this.#says(id, { seen: this.#noted }); }
  #keep() { try { this.parts.store.write('machines.json', this.all()); } catch (error) { console.error('Could not write down what the machines said:', error.message); } }
  /** It was asked and gave no answer, or it did. With SSH nobody knows more than that. @param {string} id @param {boolean} there @param {string} [trouble] why it lets nobody in */
  reached(id, there, trouble = '') { if (this.find(id)) this.#says(id, { away: !there, trouble, ...(there && !trouble && { seen: this.parts.clock.now() }) }); }
  /** Whether it can be asked right now. SSH only shows that when it is tried. */
  isHere(id) { return this.#lines.get(id)?.session !== undefined || Boolean(this.find(id)?.ssh); }
  /** Where this tool can work beside this server. @param {string} tool */
  with(tool) { return this.all().filter((one) => one.use && (one.ssh ? tool === 'run_command' : one.tools.includes(tool))); }
  /** What must never reach the AI or a phone. */
  secrets() { return [...this.all().map(({ key }) => key), ...this.ssh.secrets()]; }

  /** @param {ConnectedPhone} phone */
  list(phone) {
    const { store, name, clock, platform, line: own } = this.parts, keys = keysOf(store.device(phone.deviceId)?.keys), measured = own?.speed;
    return [
      { id: 'm0', name: called(name, true), os: platform.system ?? '', here: true, seen: clock.now(), may: 'change', use: true, version: program.version, screen: Boolean(platform.hasScreen?.()), ...(measured !== undefined && { speed: measured }), ...(own?.where?.place === 'rented' && { rented: true }), ...(this.parts.screen?.problem && { problem: this.parts.screen.problem }) }, // Such as a right that macOS wants from the person.
      ...this.all().map((one) => {
        const about = { id: one.id, name: nameOf(one), os: one.system ?? one.os, here: this.isHere(one.id), seen: this.isHere(one.id) ? clock.now() : one.seen, may: one.may, use: one.use, ...(one.speed !== undefined && { speed: one.speed }) };
        if (one.ssh) return { ...about, here: !one.away && !one.trouble, seen: one.seen, ...(one.trouble && { problem: one.trouble }) };
        const problem = this.#isLoud(one.id) ? `It sent far more than a machine has to say, so Beeko does not listen to it for ${LOUD_MS / 60_000} minutes. When that happens again, look what runs on it, or remove it.` : one.version !== program.version && `It has Beeko ${one.version}, and your server has ${program.version}. Update Beeko on both.`;
        const no = this.trust.why(one, phone); // One word. The app has the sentence for it.
        return { ...about, version: one.version, screen: one.screen, ...(one.screen && { uses: one.tools.includes('screen_look') }), ...(typeof one.service === 'boolean' && { service: one.service }), signed: true, services: Boolean(one.services), look: one.look, knows: knows(one, keys) && (!keys.finger || knows(one, keys, 'finger')), ...(one.browser !== undefined && { browser: one.browser }), ...(no && { no }), ...(problem && { problem }) };
      }),
    ];
  }
  /** Tells every phone, once for all that changes in the same moment. */
  #show() {
    this.#soon ??= setTimeout(() => {
      this.#soon = null; this.#shown = performance.now();
      if (!this.#end.signal.aborted) for (const phone of this.parts.connected()) this.parts.send(phone, { type: 'machines', machines: this.list(phone) });
    }, Math.max(0, this.#shown + SHOW_MS - performance.now()));
  }

  // ---- What a phone asks for ----

  /** The page was opened. A phone that some machine does not know yet can be made known now, by another one. */
  asked(phone) {
    this.parts.send(phone, { type: 'machines', machines: this.list(phone) });
    this.tellAll();
    this.trust.look(phone);
  }
  /** Makes the line that joins a machine. id: one that joined before, and gets a new line. by: the phone that asks. Without it the line was made on this server itself. @returns {{ link: string, until: number, again: boolean }} */
  word({ id, origin, phones, by } = {}) {
    const { clock } = this.parts, now = clock.now();
    if (id && !this.find(id)?.key) throw new PlainError(GONE);
    if (!id && this.all().length >= MOST_MACHINES) throw new PlainError(`More than ${MOST_MACHINES} machines are not possible. Remove one first.`);
    for (const [name, { until }] of this.#words) if (until <= now) this.#words.delete(name);
    while (this.#words.size >= MOST_WORDS) this.#words.delete(this.#words.keys().next().value);
    const [name, secret, until] = [randomId(9), randomId(32), now + WORD_MS];
    this.#words.set(name, { secret, until, machine: id, by });
    return { link: joinLink({ origin, id: name, secret, phones }), until, again: Boolean(id) };
  }
  /** The lines that a phone asked for end with it. @param {string} by its id */
  forgetWords(by) { for (const [name, word] of this.#words) if (word.by === by) this.#words.delete(name); }
  /** @param {ConnectedPhone} phone */
  async add(phone, { id, ssh, fingerprint }) {
    if (ssh) return this.#addSsh(phone, ssh, fingerprint);
    // A page in a browser stands at an address that works from elsewhere. The one of the app does not.
    const page = /^https?:\/\/(?!localhost|127\.)/.test(phone.page ?? '') ? phone.page : null, origin = this.address() ?? (this.parts.url || page);
    if (!origin) throw new PlainError(`Other machines cannot reach ${called(this.parts.name)} yet. The command beeko status says there what is missing.`);
    const { link, until, again } = this.word({ id, origin, by: phone.deviceId });
    this.parts.send(phone, { type: 'joinMachine', command: `${again ? 'sudo beeko join' : 'sudo sh server/install.sh --join'} '${link}'`, until });
  }
  async #addSsh(phone, address, fingerprint) {
    const found = await this.ssh.meet(address, fingerprint, this.#end.signal);
    if (!found.machine) return this.parts.send(phone, { type: 'joinMachine', command: found.command, until: this.parts.clock.now() + WORD_MS, fingerprint: found.fingerprint });
    const old = this.all().find((one) => one.ssh === found.machine.ssh && one.port === found.machine.port), now = this.parts.clock.now();
    const one = { ...found.machine, id: old?.id ?? randomId(9), name: old?.name ?? this.#ownName(found.machine.name), at: now, seen: now, use: true, may: 'change', look: [], tools: [], screen: false, phones: [], away: false, trouble: '' };
    this.#facts.delete(one.id);
    this.#save([...this.all().filter(({ id }) => id !== one.id), { ...old, ...one }]);
    this.parts.told(`connected ${nameOf(one)} with SSH`, phone);
  }
  /** @param {ConnectedPhone} phone */
  async set(phone, { id, name, use, speed, remove }) {
    if (id === 'm0') {
      if (speed === undefined || this.parts.line?.speed === undefined) throw new PlainError(`${called(this.parts.name, true)} is your server itself. That cannot be changed here.`);
      this.parts.line.speed = speed;
      return this.#show();
    }
    const one = this.find(id);
    if (!one) throw new PlainError(GONE);
    if (remove) return this.#remove(one, phone);
    const wanted = name === undefined ? undefined : machineName(name);
    if (name !== undefined && !wanted) throw new PlainError('Write a name with letters or numbers.');
    if (wanted && wanted !== nameOf(one) && this.#taken(one.id).has(wanted.toLowerCase())) throw new PlainError('Another machine already has that name.');
    this.#change(id, { ...(wanted && { shown: wanted === one.name ? undefined : wanted }), ...(use !== undefined && { use }) });
    if (wanted) this.tellAll();
    if (use === false) this.#send(this.#lines.get(id), { type: 'screenStop' });
    if (use !== undefined && use !== one.use) this.parts.told(`${use ? 'lets' : 'no longer lets'} ${this.parts.store.agentName()} use ${nameOf(one)}`, phone);
    // Whether it tests its line is written down there, and comes back with what it says about itself.
    if (speed !== undefined) await this.ask(id, { step: 'speed', on: speed }).catch((error) => { throw new PlainError(error instanceof Offline ? `${nameOf(one)} is offline. Nothing was changed there.` : `${nameOf(one)} did not answer. Try again in a moment.`); });
    return undefined;
  }
  /** How the lines at the other machines are, for the rounds. Only numbers count. @param {AbortSignal} [signal] @returns {Promise<{ name: string, state: any }[]>} */
  async lines(signal) {
    const asked = this.all().filter((one) => one.use && one.key && this.isHere(one.id));
    const all = await Promise.all(asked.map(async (one) => ({ name: nameOf(one), state: lineState(await this.ask(one.id, { step: 'line' }, { signal, ms: 5000 }).catch(() => null), this.parts.clock.now()) })));
    return all.filter(({ state }) => state);
  }
  #remove(one, phone) {
    this.#save(this.all().filter(({ id }) => id !== one.id));
    if (one.ssh) this.ssh.forget(one);
    else { // It gets told, now or when it calls the next time, so that it stops calling.
      this.parts.store.write('machines-gone.json', [...this.parts.store.read('machines-gone.json', []), { id: one.id, key: one.key }].slice(-MOST_MACHINES));
      this.#dismiss(this.#lines.get(one.id));
    }
    this.#uses(one.id); this.#facts.delete(one.id);
    for (const call of [...this.#calls.values()].filter(({ machine }) => machine === one.id)) call.reject(new Broken('It was removed.'));
    this.trust.settle();
    this.parts.told(`removed ${nameOf(one)}`, phone);
  }
  #dismiss(open) {
    if (!open) return;
    this.#lines.delete(open.id);
    open.socket.send(open.channel.seal({ type: 'removed' }));
    open.socket.close();
    setTimeout(() => open.socket.terminate(), 1000).unref();
  }

  #taken(but) { return new Set([this.parts.name, ...this.all().filter(({ id }) => id !== but).flatMap(({ name, shown }) => [name, shown])].filter(Boolean).map((name) => name.toLowerCase())); }
  /** Two machines never have the same name, because the name stands on every card. */
  #ownName(name, but) {
    const taken = this.#taken(but), wish = machineName(name) || 'machine';
    for (let n = 2, next = wish; ; n++) { if (!taken.has(next.toLowerCase())) return next; next = `${wish.slice(0, 36)} ${n}`; }
  }

  // ---- The line of a machine ----

  /** Somebody came in at /machine. @param {import('ws').WebSocket} socket @param {{ known: () => void, wrong: () => void, tired: () => boolean }} door */
  enter(socket, door) {
    const fresh = freshKey();
    let mine = null, over = false;
    const deadline = setTimeout(() => mine || socket.terminate(), SIGN_IN_MS);
    const end = (last) => { over = true; socket.send(JSON.stringify(last)); socket.close(); setTimeout(() => socket.terminate(), 1000).unref(); };
    socket.on('close', () => { clearTimeout(deadline); if (mine) this.#left(mine); });
    const alive = () => Object.assign(mine, { heardAt: performance.now(), missed: 0 });
    socket.on('pong', () => { if (mine) alive(); });
    const hear = (data) => {
      if (over) return undefined;
      const envelope = readEnvelope(data);
      if (mine) {
        const message = envelope.t === 'box' ? mine.channel.open(envelope.box) : null;
        if (!message) return socket.terminate();
        alive();
        if (!(message.type === 'answer' && this.#calls.has(message.id)) && this.#isTooMuch(mine)) return socket.terminate();
        return this.#heard(mine, message);
      }
      if (door.tired()) return end({ t: 'denied', reason: 'wait' });
      if (envelope.t === 'join') {
        const box = this.#join(envelope, fresh);
        if (!box) { door.wrong(); return end({ t: 'denied', reason: 'code' }); }
        door.known();
        return end({ t: 'joined', box });
      }
      if (envelope.t !== 'hello') return undefined;
      const one = this.find(envelope.machine), gone = one ? null : this.parts.store.read('machines-gone.json', []).find(({ id }) => id === envelope.machine);
      const key = sharedKey((one ?? gone)?.key, fresh, envelope.key, 'hub'), channel = key && new Channel(key, 'hub');
      if (channel?.open(envelope.box)?.type !== 'hello') return end({ t: 'denied', reason: 'machine' });
      door.known();
      if (one && this.#isLoud(one.id)) return end({ t: 'denied', reason: 'loud' });
      if (gone) { over = true; return this.#dismiss({ id: gone.id, socket, channel }); }
      mine = { id: one.id, socket, channel, heardAt: performance.now(), missed: 0 };
      this.#lines.get(one.id)?.socket.terminate(); // Only one line for each. The old one may be dead without anybody having noticed.
      this.#lines.set(one.id, mine);
      const phones = this.#phones(one);
      mine.told = JSON.stringify(phones);
      return socket.send(channel.seal({ type: 'welcome', ...phones }));
    };
    // Nothing that a machine sends, and no full disk, may end the whole program: the phones need it.
    socket.on('message', (data) => { try { hear(data); } catch (error) { console.error('Could not answer a machine:', error.message); if (mine || over) socket.terminate(); else end({ t: 'denied', reason: 'broken' }); } });
    socket.send(JSON.stringify({ t: 'challenge', line: LINE, key: fresh.half }));
  }

  #isLoud(id) { return performance.now() - (this.#loud.get(id) ?? -Infinity) < LOUD_MS; }
  #isTooMuch(mine) {
    const now = performance.now();
    if (now - (mine.since ?? -Infinity) > SAID_MS) Object.assign(mine, { since: now, said: 0 });
    if (++mine.said <= MOST_SAID) return false;
    this.#loud.set(mine.id, now); this.#show();
    return true;
  }

  /** Somebody used a line for joining. The word in it is gone after that. */
  #join({ id, key: half, box }, fresh) {
    const { store, name: server, clock, announce } = this.parts, now = clock.now(), word = this.#words.get(id);
    if (!word || word.until <= now || (word.by && !store.device(word.by))) return null; // The command beeko removes phones too, from another program.
    const secret = sharedKey(word.secret, fresh, half, 'hub'), me = secret && open(secret, box);
    if (!me) return null;
    // One that belonged here before keeps its place, when the line was made for it or when it still has its old key.
    const old = this.all().find((one) => one.key && (one.id === word.machine || (one.id === me.was?.id && one.key === me.was.key)));
    const one = {
      use: true, shown: undefined, look: [], tools: [], screen: false, phones: [], may: 'look', ...old,
      id: old?.id ?? randomId(9), key: randomId(32), name: old && machineName(me.name) === old.name ? old.name : this.#ownName(me.name, old?.id), os: SYSTEMS.includes(me.os) ? me.os : 'linux', version: line(me.version, 20), at: now, seen: now,
    };
    this.#lines.get(one.id)?.socket.terminate();
    this.#facts.delete(one.id); this.#loud.delete(one.id);
    this.#save([...this.all().filter((other) => other.id !== one.id), one]);
    this.#words.delete(id); // Not before it is written down, so that the line still works when the disk was full.
    announce(`${old ? `${nameOf(one)} was joined to Beeko once more, with a new line.` : `A new machine now belongs to Beeko: ${nameOf(one)}.`} If that was not you, remove it under Connections in the menu.`);
    return seal(secret, { id: one.id, key: one.key, hub: store.id(), server: called(server), name: one.name });
  }

  /** The only things that an arm can say. */
  #heard(mine, message) {
    if (message.type === 'answer') {
      const call = this.#calls.get(message.id);
      this.#send(mine, { type: 'got', id: message.id });
      if (call?.machine === mine.id) call.resolve(Object(message.value)); // Otherwise nobody asked, or somebody else was asked.
      return;
    }
    if (message.type === 'stopped') { // Somebody took the mouse there, or pressed Stop.
      const one = this.find(mine.id);
      if (one) for (const run of this.#screens.get(mine.id)?.runs ?? []) { this.#stopped.set(run, message.why); closeCards(this.parts, run, labelOf(one)); }
      return;
    }
    if (message.type === 'view') { const one = this.find(mine.id), view = viewFrom(message.view); if (one && view) this.parts.screen?.show(view, nameOf(one)); return; }
    if (message.type !== 'machine' || !this.find(mine.id)) return;
    const before = this.find(mine.id), had = JSON.stringify(before.services), now = this.parts.clock.now(), first = mine.session === undefined, list = (value, most) => (Array.isArray(value) ? value.slice(0, most) : []);
    mine.session = line(message.session, 40);
    this.#says(mine.id, {
      os: SYSTEMS.includes(message.os) ? message.os : 'linux', system: line(message.system, 60), version: line(message.version, 20), service: typeof message.service === 'boolean' ? message.service : undefined, may: message.may === 'change' ? 'change' : 'look', screen: message.screen === true, seen: now, speed: typeof message.speed === 'boolean' ? message.speed : undefined,
      look: list(message.look, 20).map((folder) => line(folder, 300)).filter(Boolean), tools: LENT.filter((name) => list(message.tools, 30).includes(name)), services: servicesFrom(message.services),
      browser: typeof message.browser === 'boolean' ? message.browser : undefined, phones: list(message.phones, 50).filter((one) => isKey(one?.tap)).map(({ tap, finger, app }) => ({ tap, ...(isKey(finger) && { finger }), ...(app === true && { app }) })),
    });
    const after = this.find(mine.id);
    if (['browser', 'phones'].some((field) => JSON.stringify(after[field]) !== JSON.stringify(before[field]))) this.parts.allow.again(); // The person typed something there, and an open card may count now.
    if (JSON.stringify(after.services) !== had) this.parts.services?.tell();
    this.#uses(mine.id, line(message.using, 40));
    this.trust.settle();
    if (!first) return;
    if (message.using && !this.#screens.get(mine.id)?.runs.size) this.#send(mine, { type: 'screenStop' }); // The job was over before the line came back.
    const doing = list(message.doing, 200);
    for (const call of [...this.#calls.values()].filter(({ machine }) => machine === mine.id)) {
      clearTimeout(call.back);
      if (call.session !== mine.session) call.reject(new Broken('It was started again.'));
      else if (!doing.includes(call.id)) this.#send(mine, call.message); // It never got there. If it did, the machine knows its id and does it only once.
    }
  }
  #left(mine) {
    if (this.#lines.get(mine.id) !== mine) return;
    this.#lines.delete(mine.id);
    if (this.find(mine.id)) this.#says(mine.id, { seen: this.parts.clock.now() });
    const screen = this.#screens.get(mine.id); // Without a line it lets go of the mouse by itself.
    if (screen?.app) { clearTimeout(screen.off); screen.off = setTimeout(() => { if (!this.#lines.has(mine.id)) this.#uses(mine.id); }, RETURN_MS); }
    for (const call of [...this.#calls.values()].filter(({ machine }) => machine === mine.id)) call.back = setTimeout(() => call.reject(new Broken('It did not come back.')), Math.max(0, RETURN_MS - (performance.now() - Math.max(mine.heardAt, call.at))));
  }
  /** While a question is open, a dead line has to be noticed within seconds. The server itself only asks every 30. */
  #listen() {
    if (this.#lines.size && this.parts.clock.now() - this.#noted > NOTE_MS) this.#note();
    for (const id of new Set([...[...this.#calls.values()].map(({ machine }) => machine), ...[...this.#screens].filter(([, { app }]) => app).map(([one]) => one)])) {
      const mine = this.#lines.get(id);
      if (!mine) continue;
      if (mine.missed++ >= MISSED) mine.socket.terminate(); else mine.socket.ping();
    }
  }
  #send(mine, message) { if (mine?.socket.readyState === 1) mine.socket.send(mine.channel.seal(message)); }

  /** Asks a machine and waits for its answer, also over a short break of the line. Rejects with Offline when nothing was sent, and with Broken when nobody knows.
   *  @param {string} id @param {object} question see arm.js @param {{ signal?: AbortSignal, ms?: number }} [options] @returns {Promise<any>} whatever it says. It may be anything */
  ask(id, question, { signal, ms = RULE_MS } = {}) {
    signal?.throwIfAborted();
    const mine = this.#lines.get(id);
    if (mine?.session === undefined || mine.socket.readyState !== 1) return Promise.reject(new Offline('It is offline.'));
    this.#tell(mine);
    if (![...this.#calls.values()].some(({ machine }) => machine === id)) mine.missed = 0;
    const call = { id: randomId(9), machine: id, session: mine.session, at: performance.now() };
    call.message = { type: 'do', id: call.id, ...question };
    return new Promise((resolve, reject) => {
      const end = (how) => (value) => {
        if (!this.#calls.delete(call.id)) return;
        clearTimeout(timer); clearTimeout(call.back); signal?.removeEventListener('abort', stopped);
        how(value);
      };
      Object.assign(call, { resolve: end(resolve), reject: end(reject) });
      // After a stop it gets a moment to say how it ended, because that is better than not knowing.
      const stop = (then) => { clearTimeout(timer); this.#send(this.#lines.get(id), { type: 'stop', id: call.id }); timer = setTimeout(() => call.reject(then()), STOP_MS); };
      const stopped = () => stop(() => signal.reason);
      let timer = setTimeout(() => stop(() => new Broken('It did not answer in time.')), ms);
      signal?.addEventListener('abort', stopped, { once: true });
      this.#calls.set(call.id, call);
      this.#send(mine, call.message);
    });
  }

  // ---- Their screens ----

  /** This run looks at a program there. That machine only hears what it is asked, so it has to be told when the job is over: until then it holds the mouse. @param {string} id @param {import('../run.js').Run} run */
  looksAt(id, run) {
    const one = this.#screens.get(id) ?? { runs: new Set() };
    one.runs.add(run);
    this.#screens.set(id, one);
    this.#watch ??= setInterval(() => this.#ended(), WATCH_MS).unref();
  }
  #ended() {
    let open = 0;
    for (const [id, { runs }] of this.#screens) for (const run of runs) {
      if (!this.parts.screen.isOver(run)) { open++; continue; }
      runs.delete(run);
      this.#send(this.#lines.get(id), { type: 'over', run: run.id });
    }
    if (!open) { clearInterval(this.#watch); this.#watch = null; }
  }
  /** What that machine says it uses now, or nothing. */
  #uses(id, app) {
    const one = this.#screens.get(id) ?? { runs: new Set() };
    if ((one.app ?? '') === (app ?? '') || (app && !one.app && !one.runs.size)) return; // Without a job of this server nothing is used there, whatever that machine says.
    clearTimeout(one.off);
    this.#screens.set(id, { ...one, app: app || undefined });
    if (app && this.#watched) this.#send(this.#lines.get(id), { type: 'watch', on: true });
    this.parts.screen?.tell();
  }
  /** For the phones: which screens are in use. */
  screens() { return [...this.#screens].flatMap(([id, { app }]) => { const one = app && this.find(id); return one ? [{ type: 'screenUse', on: true, app, machine: nameOf(one) }] : []; }); }
  /** Why a card about such a screen closed, for the AI. */
  endedBy(run) { return sayEnded(this.#stopped.get(run)); }
  stopScreens() { for (const [id, { app }] of this.#screens) if (app) this.#send(this.#lines.get(id), { type: 'screenStop' }); }
  /** Whether a phone wants to see what goes on there. A machine that comes back or begins later is asked then. */
  watchScreens(on) { this.#watched = on; for (const [id, { app }] of this.#screens) if (app || !on) this.#send(this.#lines.get(id), { type: 'watch', on }); }
  seenScreens(n) { for (const [id, { app }] of this.#screens) if (app) this.#send(this.#lines.get(id), { type: 'viewSeen', n }); }
  /** The chat was cleared, and with it what the person allowed in it. */
  forgetScreens() { for (const id of this.#screens.keys()) this.#send(this.#lines.get(id), { type: 'cleared' }); }

  // ---- The phones ----

  /** The keys of a phone are different now, it uses the app and no browser any more, or it was removed. @param {ConnectedPhone} [phone] the one that changed something */
  changed(phone) { this.tellAll(); this.trust.settle(); if (phone) this.trust.look(phone); else this.trust.forget(); this.#show(); this.parts.allow.again(); }
  /** What a machine has to know to check a yes: the keys of the phones. It takes only those that somebody on it, or a phone that it believes, made known. */
  #phones(one) {
    return { name: nameOf(one), phones: this.parts.store.devices().filter(({ keys }) => keys?.tap).map(({ name, keys: { tap, finger } }) => ({ name, tap, ...(finger && { finger: { id: finger.id, kind: finger.kind, spki: finger.spki, origin: finger.origin } }) })) };
  }
  #tell(mine) {
    const one = this.find(mine.id), phones = one && this.#phones(one), text = JSON.stringify(phones);
    if (!one || text === mine.told) return;
    mine.told = text;
    this.#send(mine, { type: 'keys', ...phones });
  }
  /** Brings the machines up to date with the keys and the names. */
  tellAll() { for (const mine of this.#lines.values()) if (mine.session !== undefined) this.#tell(mine); }
}
/** What a machine says about its line, see state() in line.js. It may say anything, so only numbers go on from here. */
function lineState(said, now) {
  const { rented, slow, last, breaks } = Object(said), under = (most) => (...all) => all.every((one) => Number.isFinite(one) && one >= 0 && one <= most), time = under(now + 86_400_000), speed = under(1e6);
  if (rented === true) return { rented };
  if (!Array.isArray(breaks)) return null;
  return {
    slow: slow && time(slow.since) && Array.isArray(slow.last) && slow.last.length <= 5 && speed(slow.usual, ...slow.last) ? { since: slow.since, usual: slow.usual, last: slow.last } : null,
    last: last && time(last.at) && speed(last.v) ? { at: last.at, v: last.v } : null,
    breaks: breaks.slice(-200).filter((one) => time(one?.from, one?.to) && one.from <= one.to).map(({ from, to }) => ({ from, to })),
  };
}
