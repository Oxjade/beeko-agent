// Starts and stops Beeko on this server: for the terminal, for the service, and for the computer app.
// It prints nothing and never ends the program. What there is to say goes to onEvent, and what goes wrong comes back as a StartError.
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import brand from '../../brand.json' with { type: 'json' };
import { pairLink } from '../../shared/protocol.js';
import { Commands, within } from './commands.js';
import { Doors, listen } from './doors.js';
import { hold, sweep } from './hold.js';
import { readJoined } from './machines/joined.js';
import { called, serverName } from './name.js';
import { realNetwork } from './network.js';
import { reachText } from './says.js';
import { Hub, realClock } from './server.js';
import { Store } from './store.js';
import { createPlatform } from './tools/platform.js';
import { ownVoice } from './voice/own.js';
import { CallVoice } from './people/call-voice.js';
import { WrongSetting } from './way.js';

/** @typedef {{ type: 'phones', count: number }            // phones that are connected now, without the window on this machine itself
 *   | { type: 'paired', name: string }
 *   | { type: 'asks', count: number, title: string }       // open cards, and what the newest one asks
 *   | { type: 'busy', busy: boolean }
 *   | { type: 'notice', text: string }                     // a line for the person
 *   | { type: 'address', address: string|null }            // this server has another address now, so a code on the screen has to be made again
 *   | { type: 'log', text: string }                        // a line for the log of a server without a screen
 * } StartEvent */

/** @typedef {{
 *   hub: Hub, port: number, folder: string,
 *   newCode: (address?: string) => { link: string, until: number },   // the earlier code stops working. address: one of addresses(), when the best one does not fit
 *   endCode: () => void,                                   // the open code stops working
 *   addresses: () => string[],                             // where phones can reach this server, the best one first. Empty when they cannot, and then the link leads only to this server itself
 *   way: () => import('./doors.js').Way,                   // the same with all that belongs to it
 *   state: () => { phones: number, asks: number, busy: boolean },
 *   pass: () => any,                                       // see window.js
 *   stop: () => Promise<void>,                             // stops everything at once. The promise says when it has ended. May be called again
 * }} Started */

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', 'dist');
const WATCH_MS = 10_000;
const CLOSE_MS = 3000;
const QUIET_MS = 2000; // For the process that speaks to end.

/** Beeko could not start. message is for the person, cause is the error behind it. */
export class StartError extends Error {
  /** Another copy of Beeko has this data folder. */
  running = false;
  /** A setting is wrong, so another try would end the same way. */
  final = false;
  /** address: BEEKO_URL, BEEKO_ADDRESS or what belongs to them. @param {'port'|'folder'|'broken'|'address'} code @param {string} message @param {any} [cause] */
  constructor(code, message, cause) { super(message, { cause }); this.name = 'StartError'; this.code = code; }
}

/**
 * What is not given comes from the environment: BEEKO_PORT, BEEKO_URL, BEEKO_ADDRESS, BEEKO_LISTEN, BEEKO_PROXY, BEEKO_CONTAINER, BEEKO_NAME and BEEKO_HOME.
 * @param {{ port?: number, url?: string, address?: string, listens?: string, proxy?: string, container?: boolean, appFolder?: string, store?: Store, name?: string, onEvent?: (event: StartEvent) => void,
 *   clock?: any, net?: any, platform?: any, home?: string, network?: import('./network.js').Network, voiceStart?: typeof import('node:child_process').fork }} [options]
 *   port: 0 takes any free one. url, address: where phones reach it, instead of the address that is found. The last line is for tests.
 * @returns {Promise<Started>} Rejects with a StartError, and then nothing is left open.
 */
export async function startHub({ port = ownPort(), url = process.env.BEEKO_URL, address = process.env.BEEKO_ADDRESS, listens = process.env.BEEKO_LISTEN, proxy = process.env.BEEKO_PROXY,
  container = Boolean(process.env.BEEKO_CONTAINER), appFolder = APP, store, name = serverName(), onEvent = () => {},
  clock = realClock, net, platform = createPlatform(), home, network = realNetwork, voiceStart } = {}) {
  const commands = new Commands();
  let hub, lock, doors, voice, stopping;
  /** In its own turn, so that nothing the listener does can disturb the hub. */
  const tell = (event) => setImmediate(() => { if (!stopping) onEvent(event); });

  // ---- What goes on ----

  let last = { phones: 0, asks: '', busy: false }, looking = null, jobs = false;
  const phones = () => new Set(hub.parts.connected().filter((phone) => !phone.here).map((phone) => phone.deviceId)).size; // One that comes back can be there twice.
  const cards = () => hub.parts.allow.cards().sort((a, b) => b.at - a.at);
  const busy = () => !stopping && (jobs || hub.parts.runs.view().busy);
  /** Tells what is different. Changes in the same turn count as one. */
  function look() {
    looking ??= setImmediate(() => {
      looking = null;
      if (stopping) return;
      const open = cards(), now = { phones: phones(), asks: open.map((card) => card.id).join(), busy: busy() };
      if (now.phones !== last.phones) tell({ type: 'phones', count: now.phones });
      if (now.asks !== last.asks) tell({ type: 'asks', count: open.length, title: open[0]?.title ?? '' });
      if (now.busy !== last.busy) tell({ type: 'busy', busy: now.busy });
      last = now;
    });
  }

  // ---- The address, which can change while Beeko runs ----

  let best, trouble = '', watching, ending;
  function watch() {
    watching = clock.later(async () => {
      let problem = '';
      try { await doors.again(); } catch (error) { problem = explained(error, store.folder, name).message; }
      if (stopping) return;
      watch();
      if (problem && problem !== trouble) tell({ type: 'log', text: problem });
      trouble = problem;
      const [now = null] = doors.addresses();
      if (now === best) return;
      best = now;
      tell({ type: 'address', address: now });
      tell({ type: 'log', text: now ? `Phones can now reach ${brand.name} at ${doors.baseOf(now)}.` : reachText(doors.way(), name) });
    }, WATCH_MS);
  }
  function newCode(host) {
    const origin = doors.baseOf(host), { until, ...code } = hub.newCode();
    clock.cancel(ending);
    ending = clock.later(endCode, until - clock.now()); // Its time also ends when the clock is set back.
    return { link: pairLink({ origin, ...code }), until };
  }
  function endCode() { clock.cancel(ending); hub.endCode(); }

  // ---- The end ----

  async function end() {
    for (const timer of [watching, ending]) clock.cancel(timer);
    const closed = new Promise((resolve) => hub.server.once('close', resolve)), quiet = voice.close(); // Now, because a program that ends at once waits for nothing.
    try {
      doors.close();
      hub.close();
      hub.server.closeAllConnections();
      await Promise.all([within(CLOSE_MS, closed), commands.ended(), within(QUIET_MS, quiet)]);
    } finally { lock.close(); }
  }

  // ---- The start ----

  try {
    doors = new Doors({ url, address, listens, proxy, container, network });
    store ??= new Store();
    const joined = readJoined(store.folder);
    if (joined) throw final(new StartError('folder', `This machine belongs to the ${brand.name} on ${joined.server}, as ${joined.name}. For a ${brand.name} of its own, choose another data folder with BEEKO_HOME.`));
    lock = hold(store);
    if (!lock) {
      const taken = await tryPort(port);
      const error = new StartError(taken ? 'port' : 'folder', `${brand.name} is already running on ${called(name)}, so use that one, or stop it first.`, taken);
      throw Object.assign(error, { running: true });
    }
    sweep(store.folder);
    store.check(); // Before the hub opens its database.
    hub = new Hub({ store, name, appFolder, names: doors.names, url: doors.url, trusted: doors.trusted, clock, net, home, platform: commands.of(platform) });
    hub.parts.machines.address = () => { const [at] = doors.addresses(); return at ? doors.baseOf(at) : null; };
    voice = ownVoice(hub.parts, store.path('voice'), { start: voiceStart }); // Before the first phone asks what there is. It starts and loads nothing by itself.
    if (hub.parts.people) new CallVoice(hub.parts, { voice: store.path('voice'), ear: store.path('call-ear'), sentences: store.path('call-sentences') }, { start: voiceStart });
    hub.onNotice = (text) => tell({ type: 'notice', text });
    hub.onLog = (text) => tell({ type: 'log', text });
    hub.onPaired = (phone) => tell({ type: 'paired', name: phone });
    hub.onPhones = look;
    hub.onSent = (message) => {
      if (message.type === 'jobs') jobs = message.jobs.some((job) => job.running);
      if (['ask', 'asked', 'message', 'done', 'cleared', 'jobs'].includes(message.type)) look();
    };
    await doors.look();
    await doors.open(hub.server, port);
    hub.server.on('error', (error) => tell({ type: 'log', text: `The network had a problem: ${error.message}` })); // Without a listener it would end the whole program.
    hub.start(); // Only once the folder and the port are ours, so that a second copy never touches a run of the first.
  } catch (error) {
    stopping = Promise.resolve();
    doors?.close();
    try { hub?.close(); } catch {} // The first error is the one that matters.
    lock?.close();
    throw explained(error, store?.folder, name);
  }
  [best = null] = doors.addresses();
  watch();
  tell({ type: 'log', text: `${brand.name} is running on ${called(name)}. Its data stays in ${store.folder}` });
  tell({ type: 'log', text: reachText(doors.way(), name) });
  return {
    hub, port: doors.port, folder: store.folder, newCode, endCode, addresses: () => doors.addresses(), way: () => doors.way(),
    state: () => ({ phones: phones(), asks: cards().length, busy: busy() }),
    pass: () => hub.openWindow(),
    stop: () => (stopping ??= end()),
  };
}

// ---- The port ----

function ownPort() {
  const port = Number(process.env.BEEKO_PORT || 4747);
  if (Number.isInteger(port) && port > 0 && port < 65_536) return port;
  throw final(new StartError('port', 'BEEKO_PORT must be a number from 1 to 65535.'));
}
/** Why this port cannot be used, or undefined when it is free. */
async function tryPort(port) {
  const server = createServer();
  try { await listen(server, port); } catch (error) { return error; }
  server.close();
}

// ---- What went wrong, in words ----

const final = (error) => Object.assign(error, { final: true });
/** @returns {StartError} */
function explained(error, folder, name) {
  if (error instanceof StartError) return error;
  if (error instanceof WrongSetting) return final(new StartError('address', error.message, error));
  const { code, syscall, port, path = folder, errcode = error.cause?.errcode } = error;
  const again = `start ${brand.name} again`;
  if (code === 'EADDRINUSE') return new StartError('port', `Another program already uses port ${port}. Stop it, or set BEEKO_PORT to another port.`, error);
  if (syscall === 'listen') return new StartError('port', `${called(name, true)} does not let ${brand.name} use port ${port}, so ${port < 1024 ? 'choose one above 1023' : 'restart it'}, and then ${again}.`, error);
  if (code === 'ERR_SOCKET_BAD_PORT') return final(new StartError('port', 'The port must be a number from 1 to 65535.', error));
  const problem = errcode & 0xff; // A number of SQLite: 8 cannot write, 10 cannot read or write, 13 full, 14 cannot open.
  if (['ENOSPC', 'EDQUOT'].includes(code) || problem === 13) return new StartError('folder', `The disk is full, so free some space, and then ${again}.`, error);
  if (syscall || [8, 10, 14].includes(problem)) return new StartError('folder', `${brand.name} cannot use ${path}, so check that it is yours and can be changed, and then ${again}.`, error);
  if (code === 'ERR_SQLITE_ERROR') return new StartError('broken', `${join(folder, 'beeko.db')} is damaged. Move it away to start with an empty chat.`, error);
  if (error.constructor !== Error) return new StartError('broken', `Something in ${folder} is damaged (${error.message}). Move that folder away to start fresh.`, error);
  return new StartError('broken', error.message, error);
}
