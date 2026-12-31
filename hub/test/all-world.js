// One Beeko with everything switched on at the same time, each ability against its own stand-in: search, the browser, mail, a calendar, a cloud folder, a service, the lights, two services at home,
// another machine, a screen, a number for calls and texts, ringing, the rounds, the brief and standing orders. For what only shows when all of it stands together.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { machine, keyPhone } from './arm-world.js';
import { findBrowser } from './browser-sites.js';
import { dav } from './dav-stand.js';
import { fakeHome, fakePlatform, fakeSite, testNet } from './helpers.js';
import { plug, portainer } from './lab-stand.js';
import { mcp } from './mcp-stand.js';
import { ACCOUNT, FakeEar, FakeVoice, NUMBER, OWN, PLACE, TOKEN } from './people-world.js';
import { post } from './post.js';
import { pushService } from './push-stand.js';
import { pretendScreen } from './stand-in/eyes.js';
import { Service } from './stand-in/service.js';

export const ME = 'ada@home.test', LENA = 'lena@example.org';
/** The passwords, keys and tokens of all stand-ins. None of them may reach the AI, a phone or the log. */
export const KEYS = ['testpass', 'cal-pass-4712', 'files-pass-4713', 'notes-key-4714', 'home-token-4715', 'ptr_abcDEF123456=', TOKEN];
let count = 0;
/** A mail as it lies in the mailbox, from a sender whom the person's own mail server confirmed. */
export const letter = (from, subject, text, at = Date.now()) => ({ raw: `Authentication-Results: mx.home.test; dmarc=pass header.from=${/@([^>]+)/.exec(from)[1]}\r\nFrom: ${from}\r\nTo: ${ME}\r\nSubject: ${subject}\r\nMessage-ID: <all${++count}@x.test>\r\nDate: ${new Date(at).toUTCString()}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n` });

/** Makes the pretend AI answer several jobs that ask it at the same time. Each job has a word of its own, which stands in its first message: jobs.push({ word, turns }). */
export function byWord(ai) {
  const jobs = [];
  ai.next = (key, body) => {
    ai.calls.push({ key, body });
    const text = body.messages.map(({ content }) => (typeof content === 'string' ? content : JSON.stringify(content))).join('\n'), turn = jobs.find(({ word, turns }) => turns.length && text.includes(word))?.turns.shift();
    return typeof turn === 'function' ? turn(body) : turn ?? { text: 'OK' };
  };
  return jobs;
}

// Three in the afternoon in Universal Time, whenever this runs, so that a call to New York is no call in the night.
const day = new Date(), shift = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 15) - day.getTime(), afternoon = { now: () => Date.now() + shift, later: (fn, ms) => setTimeout(fn, ms), cancel: clearTimeout };
/** What startHub needs for it. */
export function allOptions({ clock = afternoon, platform } = {}) {
  const screen = pretendScreen();
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'beeko-all-'))); process.on('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 5 })); // What the browser keeps.
  return { screen, hub: { net: testNet, clock, platform: platform ?? fakePlatform({ hasScreen: () => true }), browser: { program: findBrowser() ?? undefined, profile: join(folder, 'profile'), files: join(folder, 'files') }, screen: screen.stand } };
}

/** Connects everything, as a phone does it. world: from startHub. one: a phone of keyPhone, or none, and then one is paired. @returns what stands behind it, and close() */
export async function everything(world, { ai, one, browser = true } = {}) {
  const { hub, parts, store } = world, offs = [], phone = one ?? await keyPhone(world, "Ada's tablet", { ai });
  /** Sends what the page would send, and waits until the server says that it stands. A refusal ends it, with its words. */
  const until = async (type, message, test = () => true) => {
    const from = phone.seen.length;
    phone.send(message);
    for (let i = 0; i < 2000; i++) {
      const fresh = phone.seen.slice(from), wrong = fresh.find((one) => one.type === 'settingsError'), found = fresh.find((one) => one.type === type && test(one));
      if (found) return found;
      if (wrong) throw new Error(`${JSON.stringify(message).slice(0, 200)}: ${wrong.error}`);
      await new Promise((done) => setTimeout(done, 10));
    }
    throw new Error(`Never: ${JSON.stringify(message).slice(0, 200)}. Got ${phone.seen.slice(from).map((one) => one.type).join(', ')}`);
  };
  // ---- Mail, calendar, files, a service ----
  const box = await post({ messages: [letter(`Lena Berg <${LENA}>`, 'Dinner on Friday', 'Does Friday at 7 work for you?')], folders: { Invoices: [] }, address: ME });
  const calendar = await dav({ user: 'ada', password: KEYS[1] }), cloud = await dav({ user: 'ada', password: KEYS[2], files: { 'plan.txt': 'the garden plan\n' } }), notes = await mcp({ key: KEYS[3] });
  offs.push(() => box.close?.(), () => calendar.close(), () => cloud.close(), () => notes.close());
  const connected = (more) => (message) => message.connections.some(more);
  await until('connections', { type: 'setConnection', kind: 'mail', address: ME, user: 'testuser', password: KEYS[0], imap: `mail.test:${box.config.imap.port}`, smtp: `mail.test:${box.config.smtp.port}`, may: 'send' }, connected(({ kind }) => kind === 'mail'));
  await until('connections', { type: 'setConnection', kind: 'calendar', address: `http://cal.test:${calendar.port}`, user: 'ada', password: KEYS[1] }, connected(({ kind }) => kind === 'calendar'));
  await until('connections', { type: 'setConnection', kind: 'files', address: `http://cloud.test:${cloud.port}/`, user: 'ada', password: KEYS[2] }, connected(({ kind }) => kind === 'files'));
  const { connections } = await until('connections', { type: 'setConnection', kind: 'tools', address: notes.url, password: KEYS[3] }, connected(({ kind, tools }) => kind === 'tools' && tools));
  await until('connections', { type: 'setConnection', id: connections.find(({ kind }) => kind === 'tools').id, accept: true }, connected(({ kind, tools }) => kind === 'tools' && tools?.every(({ state }) => state === 'ok')));
  // ---- The home: lights, and two services ----
  const lights = await fakeHome({ 'light.kitchen': { state: 'off', room: 'Kitchen', attributes: { friendly_name: 'Kitchen lamp' } }, 'lock.front': { state: 'locked', room: 'Hall', attributes: { friendly_name: 'Front door' } } }, { token: KEYS[4] });
  const [box2, router] = [await portainer({ token: KEYS[5] }), await plug()];
  offs.push(() => lights.close(), () => box2.close?.(), () => router.close?.());
  store.setHome({ url: lights.url, token: lights.token });
  await until('connections', { type: 'setConnection', kind: 'home', tested: 'portainer', address: box2.url, password: KEYS[5] }, connected(({ name }) => /Portainer/.test(name)));
  await until('connections', { type: 'setConnection', kind: 'home', app: 'Router plug', address: router.url }, connected(({ name }) => name === 'Router plug'));
  // ---- Search, and the browser ----
  const site = await fakeSite({ '/': { body: '<title>Lamp shop</title><h1>Lamps</h1><p>A lamp costs 12 euros.</p><button>Add to basket</button>' },
    '/sign-in': { body: '<!doctype html><meta name="viewport" content="width=device-width"><title>Sign in</title><h1>Sign in</h1><form><p><input name="user" aria-label="User" style="font-size:24px"></p><p><input name="password" type="password" aria-label="Password" style="font-size:24px"></p></form>' } });
  const engine = createServer((request, response) => response.end(JSON.stringify({ results: [{ title: 'Lamp shop', url: site.at('shop.test', '/'), content: 'Lamps from 12 euros' }] })));
  await new Promise((done) => engine.listen(0, '127.0.0.1', done));
  offs.push(() => site.close(), () => { engine.closeAllConnections(); engine.close(); });
  await until('browser', { type: 'setSearch', use: 'searxng', address: `http://127.0.0.1:${engine.address().port}` }, ({ search }) => search === 'searxng');
  // ---- Another machine ----
  parts.machines.address = () => world.origin;
  const { command } = await until('joinMachine', { type: 'addMachine' }), pi = await machine(world, command.replace(/'$/, `${phone.keys}'`), { name: 'pi', screen: undefined });
  offs.push(() => pi.close());
  // ---- A number of its own ----
  const { people } = parts, spoken = [], voice = new FakeVoice(), local = (kind) => `${kind}://127.0.0.1:${people.door?.port}`, route = (address) => address.replace(PLACE, local('http')).replace(PLACE.replace('https', 'wss'), local('ws'));
  const line = await new Service({ account: ACCOUNT, token: TOKEN, number: NUMBER, route }).open();
  Object.assign(people, { port: 0, ready: false, lookUp: [50, 100], places: { api: line.api, prices: line.api, lookups: line.api, fetch: (address, more) => fetch(route(address), more) }, talker: () => ({ ear: new FakeEar(spoken), voice, end() {} }) });
  offs.push(() => line.close?.());
  await until('line', { type: 'setLine', service: 'twilio', account: ACCOUNT, secret: TOKEN, owner: 'Ada Stone', own: OWN, address: PLACE, number: NUMBER }, ({ line: { calls } }) => calls);
  // ---- Ringing, and what it does by itself ----
  const push = await pushService(), pocket = push.phone();
  offs.push(() => push.close());
  await until('ring', { type: 'pushOn', ...pocket.subscription });
  await until('itself', { type: 'setItself', every: 2, brief: '08:00' }, ({ brief }) => brief);
  return { phone, box, calendar, cloud, notes, lights, containers: box2, router, site, engine, pi, line, people, spoken, push, pocket, async close() { for (const off of offs.reverse()) await off(); if (!one) phone.close(); hub.close?.(); } };
}
