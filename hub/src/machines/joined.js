// What a machine keeps when it belongs to the Beeko on another one, and its line there. It calls that server, so it works behind any router and opens no port.
// What it may do and which phones it believes is decided here. Nothing in arm.json ever changes because the server says so: what the server calls this machine, and that it no longer has it, stands in a file of its own.
import { existsSync, rmSync, statSync } from 'node:fs';
import WebSocket from 'ws';
import brand from '../../../brand.json' with { type: 'json' };
import program from '../../../package.json' with { type: 'json' };
import { codeOf } from '../../../shared/code.js';
import { labelOf, machineName } from '../../../shared/machine-name.js';
import { phoneText } from '../../../shared/phone-card.js';
import { Channel, freshKey, fromBase64, open, randomId, readEnvelope, seal, sharedKey } from '../../../shared/protocol.js';
import { alone } from '../hold.js';
import { readJson, writePrivate } from '../store.js';

export { labelOf, machineName };

/** @typedef {{ tap: string, finger?: string, app?: true, name?: string }} Known   a phone that this machine believes. tap: the open half of its quiet key. finger: the hash of its finger key. app: it uses the installed app. Without that mark it counts as a browser, see usesApp */
/** @typedef {{ origin: string, id: string, key: string, hub: string, server: string, name: string, shown?: string, may: 'look'|'change', look: string[], browser?: true, phones: Known[], removed?: boolean, joined?: string }} Joined
 *  hub: the number of that server, which stands in every yes. server: its name. name: what this machine calls itself. shown: what the person calls it on the phone, when that is something else. browser: the person allowed a yes from a browser here, with beeko join --browser yes. joined: a random number that this machine makes with every join, so that a program that runs notices one, whatever the server gave it */

/** The tools of a server that can also work on another machine. Nothing else that a server asks for exists there. */
export const LENT = ['check_internet', 'computer_status', 'find_files', 'open_item', 'read_file', 'run_command', 'screen_do', 'screen_look', 'send_file', 'service', 'take_screenshot', 'write_file'];
/** Those of them that use the programs on a screen. */
export const SCREEN = ['screen_do', 'screen_look'];

/** Counts up when the two sides would not understand each other any more. */
export const LINE = 1;
export const PATH = '/machine';
const ANSWER_MS = 10_000, LONGEST = 1024 * 1024;
/** While something runs, each side asks for a sign of life every 2 seconds, and after so many without one the line is dead. Counted and not by the clock: a program that was held up itself reads only afterwards what came meanwhile. */
export const BEAT_MS = 2000, MISSED = 3;
/** So long nothing may be heard. The server asks every line for a sign of life every 30 seconds. */
const QUIET_MS = 75_000, SOON_MS = 500, LAST_WAIT_MS = 15_000;

// ---- The file ----

/** Where the command beeko reads how the line is. */
export const LINE_FILE = 'link.json';
export const armFile = (folder) => `${folder}/arm.json`;
/** What only the server says: { id, shown, removed }. id: the place it is about, so that nothing of a server from before counts. */
const toldFile = (folder) => `${folder}/server-said.json`;
const readTold = (folder, id) => { let told = null; try { told = readJson(toldFile(folder), null); } catch {} return told?.id === id ? told : null; }; // It can be written again at any time, so a broken one counts for nothing.
/** Keeps what the server says, as long as this machine still belongs to it. @param {string} folder @param {string} id @param {{ shown?: string, removed?: true }} what */
export const saveTold = (folder, id, what) => { if (existsSync(armFile(folder))) writePrivate(toldFile(folder), JSON.stringify({ ...readTold(folder, id), id, ...what })); };
/** @param {string} folder @returns {Joined|null} */
export function readJoined(folder) {
  const own = readJson(armFile(folder), null), told = own && readTold(folder, own.id);
  return own && { ...own, ...(machineName(told?.shown) && { shown: machineName(told.shown) }), ...(told?.removed === true && { removed: true }) };
}
/** The command beeko and the program that runs both write arm.json, so each does it alone, from reading to writing. */
const byTurns = (folder, work) => alone(`${folder}/arm.lock`, work);
const write = (folder, joined) => writePrivate(armFile(folder), JSON.stringify(joined, null, 2));
/** What a server said or a phone allowed for it, each in a file of its own: what is always allowed, the services with their keys, its phones and their finger keys, and whether the speed is measured. */
const OF_SERVER = ['allowed.json', 'services-there.json', 'met.json', 'fingers.json', 'line-speed.json'];
/** All of that ends with the server, and so does what the desktop allowed for the screen. The notes about files that Beeko wrote here stay, because the card of a command goes by them. @param {string} folder */
export function forgetServer(folder) {
  for (const file of OF_SERVER) rmSync(`${folder}/${file}`, { force: true });
  let notes = {};
  try { notes = readJson(`${folder}/notes.json`, {}); } catch {} // Whoever needs a note says that the file is damaged.
  const { 'screen:portal': portal, ...rest } = notes;
  if (portal) writePrivate(`${folder}/notes.json`, JSON.stringify(rest, null, 2));
}
/** This machine belongs to a server from now on, and nothing from before it counts. @param {string} folder @param {Joined} joined */
export const saveJoined = (folder, joined) => byTurns(folder, () => { forgetServer(folder); rmSync(toldFile(folder), { force: true }); write(folder, { ...joined, joined: randomId(9) }); });
/** It belongs to none any more. */
export const endJoined = (folder) => byTurns(folder, () => { for (const file of [armFile(folder), toldFile(folder)]) rmSync(file, { force: true }); forgetServer(folder); });
/** Ends what this phone allowed for always. An entry from before the phones were written down ends too, because nobody knows whose it is. @param {string} folder @param {string} tap */
export function endRights(folder, tap) {
  const all = readJson(`${folder}/allowed.json`, []), left = all.filter(({ by }) => by && by !== tap);
  if (left.length < all.length) writePrivate(`${folder}/allowed.json`, JSON.stringify(left, null, 2));
}
/** Changes some of it. A file that is gone is never made again, because somebody on this machine took it away. */
export const changeJoined = (folder, change) => byTurns(folder, () => { const now = readJson(armFile(folder), null); if (now) write(folder, { ...now, ...(typeof change === 'function' ? change(now) : change) }); });
export const stampOf = (folder) => { try { const { mtimeMs, size } = statSync(armFile(folder)); return `${mtimeMs} ${size}`; } catch { return ''; } };

/** What the person calls it. */
export const nameOf = ({ name, shown }) => shown ?? name;

/** Whether this phone uses the installed app, as somebody on this machine or a phone that it believes said. The app brings its page along. The page of a browser comes from the server,
 *  so whoever took that over writes the page and holds the quiet key in it. Only a browser makes a passkey, so one with a passkey is a browser whatever else was said. That catches a mistake and no lie: the kind of a key comes
 *  from the server. The mark is what counts, and it only comes from a person here, from a phone with the app, or from the line that joined this machine, see join.js. @param {Known} phone @param {Record<string, { kind: string }>} fingers the whole finger keys by their hash */
export const usesApp = ({ app, finger }, fingers) => app === true && fingers[finger]?.kind !== 'passkey';

// ---- What a phone signs so that another one is believed, or not any more ----

/** That card for these keys, see shared/phone-card.js. @param {'trust'|'forget'} what @param {{ name: string, keys: Known, machines: string[] }} about machines: as labelOf gives them */
export const phoneCard = (what, { name, keys, machines }) => phoneText(what, { name, code: codeOf(keys), app: keys.app, machines });

// ---- The line that joins a machine ----

const KEY = /^[\w-]{43}$/;
/** @param {{ origin: string, id: string, secret: string, phones?: Known[] }} link   phones: only when the server itself prints it. A phone puts its own keys behind the line. */
export const joinLink = ({ origin, id, secret, phones = [] }) => `${origin}/#join=${id}.${secret}${phones.map(({ tap, finger, app }) => `&tap=${tap}${finger ? `&finger=${finger}` : ''}${app ? '&app=1' : ''}`).join('')}`;
/** Reads the link, also out of the whole command with its quotes. Each tap begins a phone, and the finger and the mark of the app behind it belong to the same one. */
export function parseJoinLink(text) {
  const [, origin, id, secret, keys] = /(?:^|[\s'"])(https?:\/\/[^/#?\s'"]+)\/?#join=([\w-]{4,64})\.([\w-]{43})((?:&(?:(?:tap|finger)=[\w-]{43}|app=1)){0,60})(?=$|[\s'"])/.exec(String(text).trim()) ?? [];
  if (!origin || fromBase64(secret)?.length !== 32) return null;
  const phones = [];
  for (const [, kind, key] of keys.matchAll(/&(tap|finger|app)=([\w-]+)/g)) {
    const last = phones.at(-1);
    if (kind === 'tap') phones.push({ tap: key });
    else if (!last || last.app || last[kind]) return null;
    else last[kind] = kind === 'app' || key;
  }
  return { origin, id, secret, phones };
}

const socketTo = (origin) => new WebSocket(`${origin.replace(/^http/, 'ws')}${PATH}`, { handshakeTimeout: ANSWER_MS, maxPayload: LONGEST, perMessageDeflate: false });
const older = (v) => (Number(v) > LINE ? `The ${brand.name} on this machine is older than the one on the server. Update it here first.` : `The ${brand.name} on the server is older than this one. Update it there first.`);

/** Uses the link once. Rejects with a sentence for the person. @param {NonNullable<ReturnType<typeof parseJoinLink>>} link @param {{ name: string, os: string, was?: { id: string, key: string } }} me   was: its place on that server from before, which it keeps then
 *  @returns {Promise<Pick<Joined, 'origin'|'id'|'key'|'hub'|'server'|'name'>>} */
export function joinWith(link, { name, os, was }) {
  const unreachable = `${link.origin} does not answer. Check that ${brand.name} runs there and that this machine is in its network or VPN. When that page opens in a browser, the reverse proxy does not pass WebSocket on.`;
  return new Promise((resolve, reject) => {
    let key = null;
    const socket = socketTo(link.origin), fail = (message) => { clearTimeout(timer); socket.terminate(); reject(new Error(message)); };
    const timer = setTimeout(() => fail(unreachable), ANSWER_MS);
    socket.on('error', () => fail(unreachable)).on('close', () => fail(unreachable)).on('message', (data) => {
      const envelope = readEnvelope(data);
      if (envelope.t === 'challenge' && !key) {
        if (envelope.line !== LINE) return fail(older(envelope.line));
        const mine = freshKey();
        key = sharedKey(link.secret, mine, envelope.key, 'phone');
        if (!key) return fail(unreachable);
        socket.send(JSON.stringify({ t: 'join', id: link.id, key: mine.half, box: seal(key, { name, os, version: program.version, ...(was && { was }) }) }));
      } else if (envelope.t === 'joined' && key) {
        const got = open(key, envelope.box);
        if (!got || !/^[\w-]{4,64}$/.test(got.id) || !KEY.test(got.key) || !/^[\w-]{4,64}$/.test(got.hub) || !machineName(got.name)) return fail('That server could not prove that it made this line. Make a new one on your phone.');
        clearTimeout(timer);
        resolve({ origin: link.origin, id: got.id, key: got.key, hub: got.hub, server: machineName(got.server) || 'your server', name: machineName(got.name) }); // The address is the one from the link, whatever the reply says.
        socket.close();
      } else if (envelope.t === 'denied') fail(envelope.reason === 'broken' ? 'Your server could not write this machine down. Its disk may be full. Make room there, then type the same line again.' : envelope.reason === 'wait' ? 'Too many wrong lines came from this network. Try again in 10 minutes.' : 'That line was already used or has run out. Make a new one on your phone: Connections, then Add a machine.');
    });
  });
}

/** Keeps the line to the server, and calls again by itself. */
export class ArmLine {
  #socket = null; #channel = null; #joined; #on; #heard; #retry; #beat; #wait = 1000; #closed = false; #busy = false; #ready = false; #missed = 0;
  /** When something was last heard. As long as nothing was, the line may be dead without anybody having noticed. */
  heardAt = performance.now();
  /** @param {Joined} joined @param {{ link: (state: 'online'|'offline'|'removed', why?: string) => void, message: (message: any) => void }} on */
  constructor(joined, on) { this.#joined = joined; this.#on = on; this.#connect(); }
  get online() { return this.#ready; }
  /** While something runs, a dead line has to be noticed within seconds, because nobody can press Stop. */
  busy(on) {
    this.#busy = on; clearInterval(this.#beat);
    if (on) this.#beat = setInterval(() => { if (!this.#ready) return; if (this.#missed++ >= MISSED) this.#lost(); else if (this.#socket.readyState === WebSocket.OPEN) this.#socket.ping(); }, BEAT_MS);
  }
  /** False when there is no line. */
  send(message) {
    if (!this.#ready || this.#socket?.readyState !== WebSocket.OPEN) return false;
    this.#socket.send(this.#channel.seal(message));
    return true;
  }
  close() { this.#closed = true; clearInterval(this.#beat); this.#drop(); }

  #alive(heard = true) {
    if (heard) { this.heardAt = performance.now(); this.#missed = 0; }
    clearTimeout(this.#heard); this.#heard = setTimeout(() => this.#lost(), this.#ready ? QUIET_MS : ANSWER_MS);
  }
  #drop() {
    clearTimeout(this.#heard); clearTimeout(this.#retry);
    const socket = this.#socket;
    this.#socket = this.#channel = null; this.#ready = false;
    socket?.terminate();
  }
  #lost(state = 'offline', why) {
    this.#drop();
    if (state === 'removed') this.#closed = true;
    this.#on.link(state, why);
    if (this.#closed) return;
    this.#retry = setTimeout(() => this.#connect(), this.#busy ? SOON_MS : this.#wait * (0.8 + Math.random() * 0.4)); // Not all machines at the same moment after the server was away.
    this.#wait = Math.min(this.#wait * 2, LAST_WAIT_MS);
  }
  #connect() {
    if (this.#closed) return;
    this.#drop();
    let socket;
    try { socket = socketTo(this.#joined.origin); } catch { return this.#lost(); }
    this.#socket = socket;
    this.#alive(false);
    const mine = () => this.#socket === socket, lost = (...how) => { if (mine()) this.#lost(...how); };
    socket.on('error', () => lost()).on('close', () => lost()).on('ping', () => mine() && this.#alive()).on('pong', () => mine() && this.#alive()).on('message', (data) => {
      if (!mine()) return;
      const envelope = readEnvelope(data);
      if (envelope.t === 'challenge' && !this.#channel) {
        if (envelope.line !== LINE) return lost('offline', older(envelope.line));
        const fresh = freshKey(), key = sharedKey(this.#joined.key, fresh, envelope.key, 'phone');
        if (!key) return lost();
        this.#channel = new Channel(key, 'phone');
        socket.send(JSON.stringify({ t: 'hello', machine: this.#joined.id, key: fresh.half, box: JSON.parse(this.#channel.seal({ type: 'hello' })).box })); // The box proves that it holds the key.
      } else if (envelope.t === 'denied') lost('offline', envelope.reason === 'loud' ? 'This machine sent far too much, so the server does not listen to it for some minutes.' : 'The server does not know this machine.'); // Anybody on the way can say this, so nothing is given up because of it.
      else if (envelope.t === 'box' && this.#channel) {
        const message = this.#channel.open(envelope.box);
        if (!message) return lost();
        if (message.type === 'removed') return lost('removed'); // It came through the line, so only the server itself can have said it.
        if (message.type === 'welcome') { this.#ready = true; this.#wait = 1000; this.#on.link('online'); }
        this.#alive();
        this.#on.message(message);
      }
    });
  }
}

/** A new number for whatever has to be told apart. */
export const fresh = () => randomId(9);
