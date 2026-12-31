// Serves the app, pairs phones and runs the encrypted connections to them. Builds the parts of the brain and joins them up.
import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { pipeline } from 'node:stream';
import nacl from 'tweetnacl';
import { WebSocket, WebSocketServer } from 'ws';
import brand from '../../brand.json' with { type: 'json' };
import { Channel, freshKey, MAX_BYTES, open, randomId, readEnvelope, seal, sharedKey, soundKey, toBase64, VERSION } from '../../shared/protocol.js';
import { SoundLine } from '../../shared/sound-line.js';
import { abilities } from './abilities.js';
import { Allow } from './allow.js';
import { Guard } from './guard.js';
import { answersTo, ownPage } from './hosts.js';
import { Lock } from './lock.js';
import { Speaker } from './voice/speaker.js';
import { Log } from './log.js';
import { forgetGone } from './made.js';
import { Memory } from './memory.js';
import { isLocal, isReady } from './model.js';
import { cleanName, ownName, Phones } from './phones.js';
import { Runs } from './run.js';
import { commandFor } from './says.js';
import { Schedule } from './schedule.js';
import { Skills } from './skills.js';
import { Tidy } from './tidy.js';
import { createPlatform } from './tools/platform.js';
import { clientOf } from './way.js';
import { Web } from './web.js';
import { voiceView } from './voice.js';

/** @typedef {import('../../shared/protocol.js').FromHub} FromHub */
/** @typedef {import('../../shared/protocol.js').ChatMessage} ChatMessage */
/** What a message that Beeko writes by itself holds from outside, for the cards that come later. text: its part of the message, when that is not all of it. @typedef {{ name: string, text?: string }} Seen */

/** @typedef {{ now: () => number, later: (fn: () => void, ms: number) => any, cancel: (handle: any) => void }} Clock */

/** A phone that is connected and has shown that it holds the key. zone comes from its phoneInfo message.
 *  can: what its app can do, such as 'open' and 'sign'. lang: its language, such as 'de-DE'. page: the address its app came from, in a browser.
 *  @typedef {{ deviceId: string, socket: WebSocket, channel: Channel, zone?: string, app?: string, can?: string[], lang?: string, page?: string }} ConnectedPhone */

/** What every part of the brain gets, once, in its constructor. Read the other parts from it when you need them, not in the constructor.
 *  @typedef {{
 *   store: import('./store.js').Store, log: Log, memory: Memory, skills: Skills, web: Web, allow: Allow, runs: Runs, tidy: Tidy, schedule: Schedule,
 *   clock: Clock, platform: import('./tools/platform.js').Platform,
 *   net: { resolve?: Function, allowed?: (ip: string) => boolean, plain?: boolean, dns?: { resolveSrv: Function, resolveMx: Function }, ask?: Function, patience?: number },   // only tests fill this in
 *   home: string,                                              // the person's home folder
 *   name: string,                                              // the name of this server, or empty: see name.js
 *   url: string,                                               // BEEKO_URL, the address behind a proxy, or empty
 *   send: (phone: ConnectedPhone, message: FromHub) => void,
 *   sendAll: (message: FromHub, without?: string, fit?: (phone: ConnectedPhone) => FromHub) => void,   // without: the id of a phone that does not get it. fit: the message as each phone gets it, when it is not the same for all
 *   say: (message: Partial<ChatMessage> & { text: string, seen?: Seen[] }, tell?: boolean) => ChatMessage,   // see Hub.say
 *   announce: (text: string) => void,                          // see Hub.announce
 *   settings: () => import('../../shared/protocol.js').Settings,
 *   connected: () => ConnectedPhone[],
 *   removePhone: (id: string) => boolean,
 *   lock: Lock,                                                // the keys of the phones, and which of them is open
 *   told: (text: string, phone: ConnectedPhone) => void,       // tells all other phones what this one changed: told('connected a mailbox', phone)
 *   back: (path: string) => string|null,                       // the address under which a browser reaches this server from outside, or null without BEEKO_URL
 * }} Parts */

const PAIR_MS = 10 * 60_000;
const SIGN_IN_MS = 10_000;
const PING_MS = 30_000;
const CHECK_MS = 5000;
const DAY_MS = 86_400_000;
const AWAY_MS = 90 * DAY_MS;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg',
};

/** The parts and the pages that the abilities bring. */
/** What every ability gives to one thing. One that fails must not keep a message from the phones or a phone from its line, whatever is wrong with it. */
const ask = (what, ...args) => abilities.flatMap((one) => { try { return one[what]?.(...args) ?? []; } catch (error) { console.error(`${one.name} failed at "${what}":`, error); return []; } });
const own = abilities.flatMap((one) => Object.keys(one.parts ?? {}));
const doors = new Map(abilities.flatMap((one) => Object.entries(one.doors ?? {})));
const lines = new Map(abilities.flatMap((one) => Object.entries(one.lines ?? {})));

/** @type {Clock} */
export const realClock = { now: () => Date.now(), later: (fn, ms) => setTimeout(fn, ms).unref(), cancel: (handle) => clearTimeout(handle) };

export class Hub {
  #sockets;
  #phones = new Set();
  /** Sockets that have not signed in yet. @type {Guard} */
  #guard;
  #trusted;
  #hinted = false;
  #alive = new WeakSet();
  #pings;
  #check;
  #nextPrune = 0;
  #code = null;
  #problem = '';
  /** Gets lines for the terminal, and lines for the log. */
  onNotice = () => {};
  onLog = () => {};
  /** For start.js: a phone came or left, the name of a phone that was just paired, and what every phone was sent. */
  onPhones = () => {};
  onPaired = () => {};
  onSent = () => {};

  /** names: what this server is called on the network, when the person chose a name of their own. Without it the hub does not answer to that name.
   *  url: where phones reach it through a proxy. trusted: that proxy, see clientOf in way.js.
   *  The last four are for tests: see section 1.1. @param {{ store: import('./store.js').Store, name: string, appFolder: string, names?: string[], url?: string, trusted?: any,
   *   clock?: Clock, net?: Parts['net'], platform?: Parts['platform'], home?: string }} options */
  constructor({ store, name, appFolder, names = [], url = '', trusted = null, clock = realClock, net = {}, platform = createPlatform(), home = homedir(), stand = {} }) { // stand: what a part of an ability gets in a test, by its name
    this.appFolder = appFolder;
    this.names = [name, ...names];
    this.#trusted = trusted;
    this.#guard = new Guard(clock.now, (from) => { if (url) this.onLog(`Refused ${from}: 10 wrong pairing codes.`); }); // Always in this form, so that fail2ban can read it.
    /** @type {Parts} */
    const parts = this.parts = {
      store, name, url, clock, net, platform, home, log: new Log(store.folder, clock.now),
      send: (phone, message) => this.#send(phone, message),
      sendSound: (phone, part) => this.sendSound(phone, part),
      sendAll: (message, without, fit = () => message) => { for (const phone of this.#phones) if (!without || phone.deviceId !== without) this.#send(phone, fit(phone)); this.onSent(message); ask('sent', parts, message); },
      say: (message, tell) => this.say(message, tell),
      announce: (text) => this.announce(text),
      settings: () => this.settings(),
      connected: () => [...this.#phones],
      removePhone: (id) => this.removePhone(id),
      told: (text, phone) => ask('sent', parts, parts.lock.told(text, phone), phone),
      back: (path) => (url ? new URL(path, url).href : null),
    };
    for (const [key, Part] of Object.entries({ lock: Lock, memory: Memory, skills: Skills, web: Web, allow: Allow, runs: Runs, tidy: Tidy, schedule: Schedule, voice: Speaker, ...Object.assign({}, ...abilities.map((one) => one.parts)) })) parts[key] = new Part(parts, stand[key]);
    this.requests = new Phones(parts);
    this.server = createServer((request, response) => this.#serve(request, response));
    const verifyClient = ({ req: { headers } }, tell) => (answersTo(headers.host, this.names) && ownPage(headers, url) ? tell(true) : tell(false, 403));
    this.#sockets = new WebSocketServer({ server: this.server, maxPayload: MAX_BYTES, verifyClient });
    this.#sockets.shouldHandle = (request) => pathOf(request) === '/connect' || lines.has(pathOf(request));
    this.#sockets.on('connection', (socket, request) => { this.#pages.set(socket, request.headers.origin); this.#connect(socket, request); });
    this.#sockets.on('error', () => {}); // The HTTP server reports the same error.
    this.#pings = setInterval(() => this.#checkAlive(), PING_MS).unref();
  }

  /** Call once, before the first phone can connect. */
  start() {
    const { store, clock, memory, runs, tidy, schedule } = this.parts;
    store.check();
    for (const device of store.devices()) if (!device.lastSeen) store.sawDevice(device.id, clock.now()); // Paired with the first version.
    this.#checkPhones();
    memory.start();
    runs.start();
    tidy.start();
    schedule.start();
    for (const name of own) this.parts[name].start?.();
    this.#started = true;
    this.#noticeGone();
  }
  #started = false;
  close() {
    const { clock, runs, tidy, schedule, allow, log } = this.parts;
    clearInterval(this.#pings);
    clock.cancel(this.#check);
    for (const part of [...own.map((name) => this.parts[name]), schedule, tidy, allow, runs]) part.close?.();
    for (const socket of this.#sockets.clients) socket.terminate();
    this.#sockets.close();
    this.server.close();
    log.close();
  }

  /** Makes a new one-time pairing code. Any earlier code stops working. until: when it ends. */
  newCode() {
    this.#code = { id: randomId(9), secret: toBase64(nacl.randomBytes(32)), expires: this.parts.clock.now() + PAIR_MS };
    return { id: this.#code.id, secret: this.#code.secret, until: this.#code.expires };
  }
  /** The open code stops working. */
  endCode() { this.#code = null; }

  /** Puts a finished message from Beeko in the chat that nobody asked for: a reminder, the result of a task, a notice.
   *  With tell false the model does not see it in later runs. seen stays on this server. @returns {ChatMessage} */
  say({ seen, ...message }, tell = true) {
    const { log, runs, sendAll } = this.parts;
    const whole = { id: randomId(), role: 'assistant', at: log.nextAt(), ...message };
    log.saveMessage(whole);
    sendAll({ type: 'message', message: whole });
    sendAll({ type: 'done', message: whole });
    if (tell) runs.told(whole, seen);
    return whole;
  }
  /** A change that matters for safety (7.8): shown in the terminal, and in the chat when another phone should know. */
  announce(text, more) {
    this.onNotice(text);
    if (this.parts.store.devices().length > 1) this.say({ text, ...more }, false);
  }

  settings() {
    const model = this.parts.store.model();
    const home = this.parts.store.home();
    return {
      baseUrl: model.baseUrl, model: model.model, ready: isReady(model), tools: model.tools, images: model.images, note: model.note, local: isLocal(model.baseUrl),
      ...this.parts.store.options(), ...Object.assign({}, ...ask('settings', this.parts)), home: home && { url: home.url, ready: Boolean(home.token) },
      voice: voiceView(this.parts.store, this.parts.voiceFile?.view()),
    };
  }

  /** Forgets a phone, ends what it had open, such as a call, the browser or what it had asked for, and then cuts its connection. False when there is no such phone. */
  removePhone(id) {
    const { store, clock } = this.parts;
    if (!store.removeDevice(id, clock.now())) return false; // First of all, so that it stays out whatever happens next.
    this.#checkPhones();
    return true;
  }

  /** Cuts off phones that are no longer on the list, and forgets those that stayed away for 90 days. The list can change outside this program. */
  #checkPhones() {
    const { store, log, clock } = this.parts;
    const now = clock.now();
    clock.cancel(this.#check);
    this.#check = clock.later(() => this.#checkPhones(), CHECK_MS);
    try {
      const here = new Set([...this.#phones].map((phone) => phone.deviceId));
      for (const { id, lastSeen = now } of store.devices()) {
        if (here.has(id) && now - lastSeen > DAY_MS) store.sawDevice(id, now);
        else if (!here.has(id) && now - lastSeen > AWAY_MS) store.removeDevice(id, now);
      }
      this.#noticeGone();
      const known = new Set(store.devices().map((device) => device.id));
      for (const phone of this.#phones) if (!known.has(phone.deviceId)) this.#cut(phone);
      if (now < this.#nextPrune) return;
      this.#nextPrune = now + DAY_MS;
      store.prune(now);
      log.prune();
      forgetGone(log);
    } catch (error) {
      console.error('Could not check the paired phones:', error.message);
      for (const phone of this.#phones) this.#cut(phone); // Without the list nobody is known. It may be back in a moment, so nothing of theirs is thrown away.
    }
  }
  /** The last word tells the phone that it was removed. It comes through the encrypted connection, so nobody else can say it. */
  #cut(phone) {
    this.#send(phone, { type: 'removed' });
    this.#phones.delete(phone); // Closing takes a moment. Nothing may be sent in the meantime.
    this.#gone(phone);
    this.onPhones();
    letGo(phone.socket);
  }

  #serve(request, response) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); // No other website can show these pictures or run these scripts.
    if (!answersTo(request.headers.host, this.names)) {
      return response.writeHead(421, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" }).end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>${brand.name}</title><body style="margin:3rem 1.5rem;font:1.1rem/1.5 system-ui,sans-serif">
<p>${brand.name} does not answer to this name.<p>If it is yours, set BEEKO_URL to it, with https:// in front, and restart ${brand.name}.`);
    }
    // Older iPhones do not count the encrypted connection as 'self', so this server is named once more. The app talks to nothing else.
    const { url } = this.parts, named = /^([\w.-]+|\[[\da-f:]+\])(:\d+)?$/i.test(request.headers.host ?? '') ? ` ws://${request.headers.host} wss://${request.headers.host}` : '';
    const host = url ? ` ${url.replace('https:', 'wss:')}` : named;
    response.setHeader('Content-Security-Policy',
      `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'${host}; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
    response.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    const door = doors.get(`${request.method} ${request.url?.split('?')[0]}`);
    if (door) return void Promise.resolve(door(this.parts, request, response)).catch((error) => { console.error('A page could not be answered:', error); if (!response.headersSent) response.writeHead(500); response.end(); });
    if (request.method !== 'GET' && request.method !== 'HEAD') return response.writeHead(405).end();
    let path;
    try {
      path = decodeURIComponent(new URL(request.url ?? '/', 'http://hub').pathname);
    } catch {
      return response.writeHead(400).end();
    }
    if (path === '/alive') return response.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('ok'); // For a program that watches this one. It says nothing more.
    const file = normalize(join(this.appFolder, path === '/' ? 'index.html' : path));
    const infoOf = (name) => { const info = statSync(name, { throwIfNoEntry: false }); return info?.isFile() ? info : null; };
    let info = null;
    try { if (file.startsWith(this.appFolder + sep)) info = infoOf(file); } catch { /* Not a name that a file can have. */ }
    if (!info) return response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    // The build leaves a compressed copy next to each text file.
    const packed = infoOf(`${file}.gz`), smaller = packed !== null && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '');
    // The browser asks with this whether what it has is still the same, and then nothing is sent. Another file, or the same one written again, has another mark.
    const sent = smaller ? packed : info, etag = `"${createHash('sha256').update([sent.size, sent.mtimeMs, sent.ctimeMs, smaller].join(' ')).digest('base64url').slice(0, 16)}"`;
    const same = (request.headers['if-none-match'] ?? '').split(',').some((one) => [etag, '*'].includes(one.trim().replace(/^W\//, '')));
    response.writeHead(same ? 304 : 200, {
      ...(!same && { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': sent.size }), etag,
      'cache-control': path.startsWith('/parts/') ? 'public, max-age=31536000, immutable' : 'no-cache', // Their names change with their content.
      ...(packed !== null && { vary: 'accept-encoding' }), ...(smaller && !same && { 'content-encoding': 'gzip' }),
    });
    if (same || request.method === 'HEAD') return response.end();
    pipeline(createReadStream(smaller ? `${file}.gz` : file), response, () => {}); // Closes the file too when the browser leaves early.
  }

  #connect(socket, request) {
    socket.on('error', () => socket.terminate()); // Before anything else: an error without a listener ends the whole program.
    const from = clientOf(request, this.#trusted);
    this.#guard.enter(socket, from)?.terminate(); // The one that waited longest makes room, so that silent strangers never keep a phone out.
    if (from === 'proxy' && !this.#hinted) {
      this.#hinted = true;
      this.onLog('The proxy does not say who connects, so all phones count as one. Let it send X-Forwarded-For.');
    }
    this.#alive.add(socket);
    socket.on('pong', () => this.#alive.add(socket));
    const line = lines.get(pathOf(request));
    if (line) { // Not a phone, so it never gets near anything below. It signs in by itself, or goes.
      socket.on('close', () => this.#guard.leave(socket));
      return line(this.parts, socket, { known: () => this.#guard.leave(socket), wrong: () => this.#guard.wrong(from), tired: () => this.#guard.tired(from) });
    }
    const fresh = freshKey();
    /** @type {ConnectedPhone|null} */
    let phone = null;
    const deadline = setTimeout(() => phone || socket.terminate(), SIGN_IN_MS);
    socket.on('close', () => {
      clearTimeout(deadline);
      this.#guard.leave(socket);
      if (this.#phones.delete(phone)) { this.#gone(phone); this.parts.voice.left(phone); this.parts.ear?.left(phone); this.onPhones(); }
    });
    socket.on('message', (data, binary) => {
      const envelope = binary ? {} : readEnvelope(data);
      try {
        if (phone) {
          if (socket.readyState !== WebSocket.OPEN) return; // Already let go.
          if (binary) { // Sound. Without an ear on this server no phone has a reason to send any.
            const part = this.parts.ear && this.parts.store.device(phone.deviceId) && phone.sound.open(data);
            return part ? this.parts.ear.sound(phone, part) : socket.terminate();
          }
          const message = envelope.t === 'box' && phone.channel.open(envelope.box);
          if (!message) return socket.terminate();
          if (!this.parts.store.device(phone.deviceId)) return this.#checkPhones();
          this.requests.handle(phone, message);
        } else if (envelope.t === 'pair') {
          this.#pair(socket, envelope, fresh, from);
        } else if (envelope.t === 'hello') {
          phone = this.#signIn(socket, envelope, fresh);
        } else {
          socket.terminate();
        }
      } catch (error) { // Such as a damaged file. The phone tries again and again, so it is said once.
        if (error.message !== this.#problem) this.onNotice(`A phone could not connect. ${this.#problem = error.message}`);
        socket.terminate();
      }
    });
    socket.send(JSON.stringify({ t: 'challenge', v: VERSION, key: fresh.half }));
  }

  #pair(socket, { id, key: half, box }, fresh, from) {
    const { store, clock, name: hubName } = this.parts;
    const code = this.#code, tired = this.#guard.tired(from); // Then nothing is computed for this address, not even for the right code.
    const key = !tired && code && code.id === id && code.expires > clock.now() ? sharedKey(code.secret, fresh, half, 'hub') : null;
    const request = key && open(key, box);
    if (!request) {
      if (!tired) this.#guard.wrong(from);
      socket.send(JSON.stringify({ t: 'denied', reason: tired ? 'wait' : 'code' }));
      return socket.close();
    }
    this.#code = null;
    const name = ownName(cleanName(request.name) || 'Phone', store.devices());
    const device = { id: randomId(9), name, key: toBase64(nacl.randomBytes(32)), pairedAt: clock.now(), lastSeen: clock.now() };
    store.addDevice(device);
    this.#noticeGone();
    socket.send(JSON.stringify({ t: 'paired', box: seal(key, { deviceId: device.id, key: device.key, hubName }) }));
    socket.close();
    this.onPaired(name);
    this.announce(`A new phone can now use Beeko: ${name}. If that was not you, remove it under Phones in the menu.`, { phone: name });
  }

  #signIn(socket, { device: id, key: half, box }, fresh) {
    const { store, clock } = this.parts;
    const device = store.device(id), removed = device ? null : store.removed(id);
    if (!device && !removed) {
      socket.send(JSON.stringify({ t: 'denied', reason: 'device' }));
      socket.close();
      return null;
    }
    const key = sharedKey((device ?? removed).key, fresh, half, 'hub'), channel = key && new Channel(key, 'hub');
    if (!channel?.open(box)) { socket.terminate(); return null; } // Someone who knows the id of the phone, but not its key.
    const phone = { deviceId: id, socket, channel, sound: new SoundLine(soundKey(key), 'hub'), page: this.#pages.get(socket) }; // page: where its app came from, for a passkey
    if (removed) { this.#left.add(phone); this.#cut(phone); return phone; } // It has nothing here that could end.
    this.#send(phone, this.#ready(phone));
    for (const message of ask('now', this.parts, phone)) this.#send(phone, message);
    this.#guard.leave(socket);
    this.#phones.add(phone);
    this.onPhones();
    store.sawDevice(id, clock.now());
    return phone;
  }

  /** Everybody hears once that a phone went away. removed: it went for good and is off the list already, so its keys and addresses go too. */
  #gone(phone, removed = null) {
    if (this.#left.has(phone)) return;
    this.#left.add(phone);
    const { allow, runs } = this.parts;
    for (const one of [{ left: () => { allow.left(phone); if (removed) runs.forget(phone.deviceId); } }, ...abilities]) {
      try { one.left?.(this.parts, phone, removed); } catch (error) { console.error('Could not end what a phone had open:', error); } // None of them may keep a phone on the list.
    }
  }
  #left = new WeakSet();
  /** Finds the phones that were taken off the list, wherever that happened: here, after 90 days, or with the command beeko, also while this program was off. Each may be connected, also twice, or not at all. */
  #noticeGone() {
    if (!this.#started) return;
    const { store, log } = this.parts, ids = store.devices().map(({ id }) => id), before = log.state('phones', []);
    if (ids.join() === before.join()) return;
    for (const id of before) {
      if (ids.includes(id)) continue;
      const here = [...this.#phones].filter((phone) => phone.deviceId === id);
      for (const phone of here.length ? here : [{ deviceId: id }]) this.#gone(phone, store.removed(id) ?? { id });
    }
    try { log.setState('phones', ids); } catch (error) { console.error('Could not save which phones are known:', error.message); } // Such as a full disk. Then they are told again.
  }

  #pages = new WeakMap();
  /** Everything a phone needs to show the present state. @param {ConnectedPhone} phone @returns {FromHub} */
  #ready(phone) {
    const { store, log, runs, allow, schedule, name, platform } = this.parts;
    const { messages, more } = log.chat();
    const { busy, status, reply } = runs.view();
    return {
      type: 'ready', version: VERSION, now: this.parts.clock.now(), hubName: name, settings: this.settings(), history: reply ? [...messages, reply] : messages, more,
      busy, status, cards: allow.cards(phone), jobs: schedule.list(), upcoming: schedule.upcoming(), screen: platform.canScreenshot(), abilities: abilities.filter((one) => one.ready?.(this.parts)).map((one) => one.name),
      pair: commandFor('pair'), folder: store.folder,
    };
  }

  #send(phone, message) {
    if (phone.socket.readyState === WebSocket.OPEN) phone.socket.send(phone.channel.seal(message));
  }

  /** A part of sound for one phone, see SoundLine.seal(). Returns the bytes that still wait for it, so that the voice does not run far ahead of a slow line. */
  sendSound(phone, part) {
    if (!this.#phones.has(phone) || phone.socket.readyState !== WebSocket.OPEN) return -1;
    phone.socket.send(phone.sound.seal(part));
    return phone.socket.bufferedAmount;
  }

  #checkAlive() {
    for (const socket of this.#sockets.clients) {
      if (!this.#alive.delete(socket)) socket.terminate();
      else socket.ping();
    }
  }
}

const pathOf = (request) => (request.url ?? '').split('?')[0];

/** Closes a connection after its last words have gone out. One that does not close by itself is cut soon after. */
function letGo(socket) {
  socket.close();
  setTimeout(() => socket.terminate(), 2000).unref();
}
