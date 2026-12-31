// Stand-ins for everything outside the hub. No test touches the internet, the real home folder or the real screen.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import os, { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Connection, pair } from '../../shared/connection.js';
import { fitsPhone, TYPES } from '../../shared/from-hub.js';
import { Channel, pairLink, randomId } from '../../shared/protocol.js';
import { SoundLine } from '../../shared/sound-line.js';
import { Hub } from '../src/server.js';
import { Store } from '../src/store.js';
import { createPlatform } from '../src/tools/platform.js';

// Whatever a test leaves open is closed at the end of its file. Without this, one failed test would keep the program running for ever.
const leftOpen = new Set();
const closeLater = (close) => {
  const once = () => { if (leftOpen.delete(once)) close(); };
  leftOpen.add(once);
  return once;
};
if (process.argv[1]?.endsWith('.test.js')) after(() => { for (const close of leftOpen) close(); });

// The app drops messages without the fields it builds on. So whatever a hub sends in any test has to have them. Set checked.on to false to send something wrong.
export const checked = { on: true };
const { seal } = Channel.prototype;
Channel.prototype.seal = function (message) {
  if (checked.on && TYPES.includes(message.type) && !fitsPhone(message)) throw new Error(`The app would drop this message: ${JSON.stringify(message).slice(0, 400)}`);
  return seal.call(this, message);
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Starts a server on 127.0.0.1. @returns {Promise<{ origin: string, port: number, close: () => void }>} */
async function serve(answer) {
  const server = createServer((request, response) => {
    Promise.resolve(answer(request, response)).catch((error) => { console.error('Fake server:', error); response.destroy(); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { port, origin: `http://127.0.0.1:${port}`, close: closeLater(() => { server.closeAllConnections(); server.close(); }) };
}
async function bodyOf(request) {
  let text = '';
  for await (const part of request) text += part;
  return text;
}
const cut = (text, size = 7) => text.match(new RegExp(`[^]{1,${size}}`, 'g')) ?? [];

// ---- AI services ----

/**
 * One turn of the fake AI, or a function that makes one from the request body. Used up one per request, in order:
 * @typedef {{
 *   text?: string, think?: string,           // sent in pieces of 7 characters
 *   calls?: [string, object|string][],       // [tool, arguments]; a string is sent as it is, so it can be broken JSON
 *   finish?: string,                         // default 'stop', or 'tool_calls' with calls
 *   status?: number, headers?: object, body?: string,   // an error instead of an answer
 *   drop?: boolean,                          // the connection breaks after the text, or with finish after the end of the answer
 *   hold?: boolean,                          // never finishes
 *   every?: number,                          // so many milliseconds between two pieces of text, as from a real service
 *   raw?: any[],                             // whole events sent as they are, instead of all of the above
 *   usage?: { input: number, cached?: number, output: number }
 * }} Turn
 */

/** What both fake services share. calls: every chat request, as { key, body }. */
function scripted(more) {
  return {
    /** @type {(Turn | ((body: any) => Turn))[]} */ script: [],
    /** @type {{ key: string, body: any }[]} */ calls: [],
    next(key, body) {
      this.calls.push({ key, body });
      const turn = this.script.shift();
      return typeof turn === 'function' ? turn(body) : turn;
    },
    ...more,
  };
}
const usageOf = (turn, body) => ({ input: Math.ceil(JSON.stringify(body.messages).length / 4), cached: 0, output: 10, ...turn.usage });

/** A pretend AI service in OpenAI style. Without a script it answers "Hello from the fake model." in three pieces.
 *  hold, status and cut work on that plain answer, as before: never finish, fail with this code, break off. */
export async function fakeAI(goodKey = 'sk-good') {
  const ai = scripted({ hold: false, status: 200, cut: false });
  const server = await serve(async (request, response) => {
    const key = (request.headers.authorization ?? '').replace('Bearer ', '');
    const text = await bodyOf(request);
    if (key !== goodKey) return response.writeHead(401).end('{}');
    if (request.url === '/v1/models') return response.end('{"data":[]}');
    const body = JSON.parse(text);
    const turn = ai.next(key, body);
    const send = (value) => response.write(`data: ${JSON.stringify(value)}\n\n`);
    const piece = (delta, finish = null) => send({ choices: [{ index: 0, delta, finish_reason: finish }] });
    const start = () => response.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!turn) {
      if (ai.status !== 200) return response.writeHead(ai.status).end('{}');
      start();
      piece({ content: 'Hello ' });
      if (ai.cut) return response.end();
      if (ai.hold) return;
      await wait(150);
      piece({ content: 'from the ' });
      piece({ content: 'fake model.' }, 'stop');
      return response.end('data: [DONE]\n\n');
    }
    if (turn.status) return response.writeHead(turn.status, { 'content-type': 'application/json', ...turn.headers }).end(turn.body ?? '{}');
    start();
    if (turn.raw) {
      turn.raw.forEach(send);
      return response.end('data: [DONE]\n\n');
    }
    if (turn.first) await wait(turn.first); // Milliseconds until the first word.
    for (const reasoning_content of cut(turn.think ?? '')) piece({ reasoning_content });
    for (const content of cut(turn.text ?? '')) { piece({ content }); if (turn.every) await wait(turn.every); }
    for (const [index, [name, args]] of (turn.calls ?? []).entries()) {
      const id = `call_${randomId(6)}`;
      piece({ tool_calls: [{ index, id, type: 'function', function: { name, arguments: '' } }] });
      for (const part of cut(typeof args === 'string' ? args : JSON.stringify(args))) piece({ tool_calls: [{ index, function: { arguments: part } }] });
    }
    if (turn.hold) return;
    if (turn.drop && turn.finish) piece({}, turn.finish);
    if (turn.drop) return setTimeout(() => response.destroy(), 20); // Lets the text arrive first.
    piece({}, turn.finish ?? (turn.calls ? 'tool_calls' : 'stop'));
    const { input, cached, output } = usageOf(turn, body);
    send({ choices: [], usage: { prompt_tokens: input, completion_tokens: output, prompt_cache_hit_tokens: cached, prompt_tokens_details: { cached_tokens: cached } } });
    response.end('data: [DONE]\n\n');
  });
  return Object.assign(ai, { url: `${server.origin}/v1`, close: server.close });
}

/** The same script in Ollama's own format. model: what /api/show says. @param {{ capabilities?: string[], context?: number }} [model] */
export async function fakeOllama({ capabilities = ['completion', 'tools', 'thinking'], context = 40_960 } = {}) {
  const ai = scripted();
  const server = await serve(async (request, response) => {
    const text = await bodyOf(request);
    if (request.url === '/api/version') return response.end('{"version":"0.0.0-fake"}');
    if (request.url === '/v1/models') return response.end('{"data":[]}');
    if (request.url === '/api/show') return response.end(JSON.stringify({ capabilities, details: { family: 'fake' }, model_info: { 'general.architecture': 'fake', 'fake.context_length': context } }));
    if (request.url !== '/api/chat') return response.writeHead(404).end('{}');
    const body = JSON.parse(text);
    const turn = ai.next('', body) ?? { text: 'Hello from the fake model.' };
    if (turn.status) return response.writeHead(turn.status, turn.headers).end(turn.body ?? '{}');
    const send = (value) => response.write(`${JSON.stringify({ model: body.model, ...value })}\n`);
    const piece = (message) => send({ message: { role: 'assistant', content: '', ...message }, done: false });
    response.writeHead(200, { 'content-type': 'application/x-ndjson' });
    if (turn.raw) {
      turn.raw.forEach(send);
      return response.end();
    }
    for (const thinking of cut(turn.think ?? '')) piece({ thinking });
    for (const content of cut(turn.text ?? '')) piece({ content });
    for (const [name, args] of turn.calls ?? []) piece({ tool_calls: [{ function: { name, arguments: args } }] });
    if (turn.hold) return;
    if (turn.drop) return setTimeout(() => response.destroy(), 20);
    const { input, output } = usageOf(turn, body);
    send({ message: { role: 'assistant', content: '' }, done: true, done_reason: turn.finish ?? 'stop', prompt_eval_count: input, eval_count: output });
    response.end();
  });
  return Object.assign(ai, { url: server.origin, close: server.close });
}

// ---- Websites ----

/** Lets names that end in .test reach this computer, and nothing else reach anything. Every test hub gets it. */
export const testNet = {
  resolve: (host, options, done) => (host.endsWith('.test')
    ? done(null, [{ address: '127.0.0.1', family: 4 }])
    : done(Object.assign(new Error(`${host} is not reachable from a test`), { code: 'ENOTFOUND' }))),
  allowed: (ip) => ip === '127.0.0.1',
  plain: true,
  dns: { resolveMx: async () => [], resolveSrv: async () => [] },
};

/** A pretend website. Any name that ends in .test leads to it: `${site.url}/path`, or site.at('evil.test', '/path').
 *  requests holds every request as { host, path, headers }.
 *  @param {Record<string, { type?: string, body?: string|Buffer, status?: number, headers?: object, redirect?: string }>} pages can be changed later; a path without its query also fits */
export async function fakeSite(pages) {
  const requests = [];
  const { port, close } = await serve((request, response) => {
    requests.push({ host: request.headers.host.split(':')[0], path: request.url, headers: request.headers });
    const page = pages[request.url] ?? pages[request.url.split('?')[0]];
    if (!page) return response.writeHead(404).end('Not found');
    if (page.redirect) return response.writeHead(302, { location: page.redirect }).end();
    response.writeHead(page.status ?? 200, { 'content-type': page.type ?? 'text/html; charset=utf-8', ...page.headers }).end(page.body ?? '');
  });
  const at = (host, path = '') => `http://${host}:${port}${path}`;
  return { url: at('site.test'), at, pages, requests, close };
}

// ---- Home Assistant ----

/** A pretend Home Assistant. states: { 'light.kitchen': { state: 'off', room: 'Kitchen', attributes: { friendly_name: 'Kitchen lamp' } } }.
 *  calls holds every service call as { service: 'light.turn_on', data }. Set stuck to true, and devices no longer change.
 *  @param {Record<string, { state: string, room?: string, attributes?: object }>} states */
export async function fakeHome(states, { token = 'home-token', unit = '°C' } = {}) {
  const home = { states, calls: [], stuck: false };
  const shown = ([entity_id, { state, attributes = {} }]) => ({ entity_id, state, attributes });
  const results = { turn_on: 'on', turn_off: 'off', lock: 'locked', unlock: 'unlocked', open_cover: 'open', close_cover: 'closed', media_play: 'playing', media_pause: 'paused', media_stop: 'idle', start: 'cleaning', return_to_base: 'returning' };
  function change(service, { entity_id, ...data }) {
    const device = states[entity_id];
    if (!device || home.stuck) return;
    device.state = results[service] ?? device.state;
    device.attributes = { ...device.attributes, ...data };
    if ('brightness_pct' in data) device.attributes.brightness = Math.round(data.brightness_pct * 2.55);
    if ('position' in data) device.attributes.current_position = data.position;
  }
  const server = await serve(async (request, response) => {
    const text = await bodyOf(request);
    const json = (value, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (request.headers.authorization !== `Bearer ${token}`) return json({ message: 'Unauthorized' }, 401);
    const [, api, part, kind, service] = request.url.split('/');
    if (api !== 'api') return json({}, 404);
    if (!part) return json({ message: 'API running.' });
    if (part === 'config') return json({ unit_system: { temperature: unit } });
    if (part === 'template') return response.end(Object.entries(states).map(([id, { room = '' }]) => `${id}|${room}\n`).join(''));
    if (part === 'states' && !kind) return json(Object.entries(states).map(shown));
    if (part === 'states') return states[kind] ? json(shown([kind, states[kind]])) : json({ message: 'Entity not found.' }, 404);
    if (part !== 'services' || request.method !== 'POST') return json({}, 404);
    const data = JSON.parse(text || '{}');
    home.calls.push({ service: `${kind}.${service}`, data });
    change(service, data);
    json([]);
  });
  return Object.assign(home, { url: server.origin, token, close: server.close });
}

// ---- This machine ----

/** What platform.health gives when all is well. Pass what is different. @param {Partial<import('../src/health.js').Health>} [changes] @returns {import('../src/health.js').Health} */
export const healthy = (changes = {}) => ({
  container: false, boot: 'one', up: 41 * 86_400 + 6 * 3600, disks: [{ place: '/', free: 61 * 1024 ** 3, size: 160 * 1024 ** 3, files: 90 }],
  memory: { free: 4.9 * 1024 ** 3, size: 8 * 1024 ** 3, swapFree: 0, swapSize: 0, killed: 0 }, busy: 11, load: 9, services: { systemd: true, failed: [] },
  containers: null, updates: { waiting: 0, security: 0, lists: null }, installing: false, restart: null, certificates: [], ...changes,
});

/** A pretend machine with a screen. ran and opened hold what was started. Pass other values or functions in `changes`;
 *  { run: realRun } lets commands really run.
 *  @param {Partial<import('../src/tools/platform.js').Platform>} [changes] */
export function fakePlatform(changes = {}) {
  const ran = [];
  const opened = [];
  return {
    ran, opened, os: 'linux', system: 'Ubuntu 24.04.1 LTS', container: false, hasScreen: () => true,
    health: async () => healthy(),
    service: async () => ({ state: 'active', sub: 'running', once: false, twins: [] }),
    run: async (command, { folder }) => { ran.push({ command, folder }); return { code: 0, output: '', ended: 'done' }; },
    freeMemory: async () => 4 * 1024 ** 3,
    battery: async () => ({ percent: 80, charging: false }),
    busiest: async () => [{ name: 'browser', cpu: 12, memory: 900 * 1024 ** 2 }],
    router: async () => '192.168.1.1',
    ping: async (host, times) => Array(times).fill(3),
    connectTime: async () => 20,
    lookupTime: async () => 15,
    download: async () => 80,
    wifi: async () => 70,
    findApp: async (name) => (name.toLowerCase() === 'spotify' ? { name: 'Spotify', target: '/apps/spotify' } : null),
    open: async (target, kind) => { opened.push({ target, kind }); return true; },
    canScreenshot: () => true,
    screenshot: async () => true,
    documentText: async () => null,
    ...changes,
  };
}
/** The real way to run a command, for tests about commands. */
/** How long this test really computed, in milliseconds. Unlike the clock, it does not count the time a busy machine gave to others. */
export function effort() {
  const from = process.cpuUsage();
  return () => { const { user, system } = process.cpuUsage(from); return (user + system) / 1000; };
}
export const realRun = (...args) => createPlatform().run(...args);

/** Time that moves only when a test says so. */
export function fakeClock(start = Date.UTC(2026, 11, 24, 9, 14)) {
  let now = start;
  let timers = [];
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    now: () => now,
    later(fn, ms) {
      const timer = { fn, at: now + ms };
      timers.push(timer);
      return timer;
    },
    cancel(timer) { timers = timers.filter((other) => other !== timer); },
    /** Lets this much time pass and runs each timer at its moment. For minutes and hours. */
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        this.cancel(next);
        now = Math.max(now, next.at);
        next.fn();
        await settle();
      }
      now = end;
      await settle();
    },
    /** The computer slept: the time is suddenly later, and each timer that is due runs once. For days. */
    async jump(ms) {
      now += ms;
      for (const timer of timers.filter((item) => item.at <= now).sort((a, b) => a.at - b.at)) {
        if (!timers.includes(timer)) continue; // Another one cancelled it.
        this.cancel(timer);
        timer.fn();
        await settle();
      }
    },
  };
}

// ---- A hub and its phones ----

const appDist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', 'dist');

/** A port that nobody uses, for a program that has to be told one. */
export async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return String(port);
}

/** A hub in a temporary folder. home is the person's home folder; Beeko's own is home/.beeko. Pass `home` of an earlier one, after stop(), to start again on the same files.
 *  @param {{ home?: string, clock?: any, net?: any, platform?: any, appFolder?: string }} [options] */
export async function startHub({ home = mkdtempSync(join(tmpdir(), 'beeko-test-')), clock, net = testNet, platform = fakePlatform(), appFolder = appDist, port = 0, ...stand } = {}) { // stand: for the parts of an ability, such as { people: { service } }
  const folder = join(home, '.beeko');
  const store = new Store(folder);
  const hub = new Hub({ store, name: 'Test PC', appFolder, clock, net, platform, home, stand });
  hub.start();
  await new Promise((resolve) => hub.server.listen(port, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${hub.server.address().port}`;
  const stop = closeLater(() => hub.close());
  const close = closeLater(() => { stop(); rmSync(home, { recursive: true, force: true }); });
  return {
    hub, store, folder, home, origin, platform, parts: hub.parts, log: hub.parts.log,
    link: () => pairLink({ origin, ...hub.newCode() }),
    /** Stops the hub and keeps its files. */ stop,
    /** Stops the hub and removes its files. */ close,
  };
}

/** The sound a phone gets. whole(id): all parts of one sentence, as soon as the last one is there. */
export function hears({ connection }) {
  let line = null, key = null, wake = () => {}; const parts = [];
  connection.onSound = (bytes) => {
    if (key !== connection.soundKey) line = new SoundLine(key = connection.soundKey, 'phone');
    const part = line.open(bytes); if (!part) return false;
    parts.push({ ...part, at: performance.now() }); wake();
  };
  return { parts, async whole(id) { for (;;) { const mine = parts.filter((part) => part.id === id); if (mine.at(-1)?.last) return mine; await new Promise((done) => { wake = done; }); } } };
}
export const samples = (parts) => parts.reduce((sum, { data }) => sum + Math.max(0, data.length - 4) * 2, 0);

/** A phone that uses the app's real connection code. saved comes from pair(). */
export function phone(saved) {
  /** @type {import('../../shared/protocol.js').FromHub[]} */
  const seen = [];
  const links = [], whys = [];
  const watchers = new Set();
  const connection = new Connection(saved, (link, why) => { links.push(link); whys.push(why); wake(); }, (message) => { seen.push(message); wake(); });
  const wake = () => { for (const look of watchers) look(); };
  let used = 0;
  /** Resolves as soon as look() gives something. */
  const when = (look, problem) => new Promise((resolve, reject) => {
    const check = () => {
      const found = look();
      if (found === undefined) return;
      clearTimeout(timer);
      watchers.delete(check);
      resolve(found);
    };
    const timer = setTimeout(() => { watchers.delete(check); reject(new Error(problem())); }, 20_000); // Long, because other programs may keep this computer busy. Only a test that fails waits for it.
    watchers.add(check);
    check();
  });
  return {
    connection, seen, links, whys, saved,
    /** The next message of this type that fits, after the one found last. */
    until: (type, test = () => true) => when(() => {
      const index = seen.findIndex((message, at) => at >= used && message.type === type && test(message));
      if (index < 0) return undefined;
      used = index + 1;
      return seen[index];
    }, () => `Never received "${type}". Got: ${seen.map((message) => message.type).join(', ')}`),
    /** Waits until the connection is in this state. */
    link: (state) => when(() => (links.at(-1) === state ? true : undefined), () => `The connection never became "${state}": ${links.join(', ')}`),
    send: (message) => connection.send(message),
    /** Sends a chat message and returns its id. */
    say(text, more) {
      const id = randomId();
      connection.send({ type: 'send', id, text, ...more });
      return id;
    },
    close: closeLater(() => connection.close()),
  };
}

/** Pairs a new phone and waits until it is ready. With ai, the hub uses that service. */
export async function readyPhone(world, ai, name = 'Test phone') {
  if (ai) world.store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  const one = phone(await pair(world.link(), name));
  await one.until('ready');
  return one;
}

/** This machine has these public addresses while work runs, as a rented server does. @param {string[]} addresses @param {() => any} work */
export async function withAddresses(addresses, work) {
  const { networkInterfaces: real } = os;
  os.networkInterfaces = () => ({ eth0: addresses.map((address) => ({ address, family: address.includes(':') ? 'IPv6' : 'IPv4' })) }); syncBuiltinESMExports();
  try { return await work(); } finally { os.networkInterfaces = real; syncBuiltinESMExports(); }
}
/** Waits for the next card and answers it. choice: 'once', 'always', 'no', or { text } for a question. Returns the card. */
export async function allow(one, choice = 'once', note) {
  const { card } = await one.until('ask');
  one.send({ type: 'answer', id: card.id, ...(typeof choice === 'string' ? { choice } : choice), ...(note && { note }) });
  return card;
}
