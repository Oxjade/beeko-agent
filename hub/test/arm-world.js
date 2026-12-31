// A server, its phones and other machines, all in this test: each machine is a real arm with a home folder of its own, and the lines between them can be cut.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { Arm } from '../src/machines/arm.js';
import { joinWith, parseJoinLink, saveJoined } from '../src/machines/joined.js';
import { Store } from '../src/store.js';
import { fakeAI, fakePlatform, readyPhone, realRun } from './helpers.js';
import { passkey, phoneKey, quietKey } from './keys.js';

/** Closes it once: when the test says so, or at the end of the file. */
const leftOpen = new Set();
const closeLater = (close) => { const once = async () => { if (leftOpen.delete(once)) await close(); }; leftOpen.add(once); return once; };
if (process.argv[1]?.endsWith('.test.js')) after(async () => { for (const close of leftOpen) await close(); });

/** Waits until this is true. */
export async function until(test, what = String(test)) {
  for (let i = 0; i < 3000; i++) { const found = await test(); if (found) return found; await new Promise((resolve) => setTimeout(resolve, 10)); }
  throw new Error(`Never: ${what}`);
}

/** The pretend AI, which finds nothing wrong when Beeko checks an answer afterwards. Otherwise that question could take a line of the script that is for the next message. */
export async function calmAI() {
  const ai = await fakeAI(), next = ai.next.bind(ai);
  ai.next = (key, body) => {
    if (!String(body.messages.at(-1).content).startsWith('The person has your last answer now')) return next(key, body);
    ai.calls.push({ key, body });
    return { text: 'OK' };
  };
  return ai;
}

/** A way between two programs that can be cut like a cable: nothing goes through, and nobody is told. */
export async function wire(port) {
  const pairs = new Set();
  let open = true;
  const server = createServer((one) => {
    if (!open) return one.destroy();
    const other = connect(port, '127.0.0.1'), pair = { one, other };
    pairs.add(pair);
    for (const [from, to] of [[one, other], [other, one]]) from.on('data', (data) => { if (pair.dead) return; to.write(data); }).on('error', () => {}).on('close', () => { pairs.delete(pair); if (!pair.dead) to.destroy(); });
    return undefined;
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    /** The cable is out. Both ends still think that it is there. */
    cut() { open = false; for (const pair of pairs) pair.dead = true; },
    /** The line ends, and both ends notice. */
    drop() { for (const { one, other } of pairs) { one.destroy(); other.destroy(); } },
    mend() { open = true; },
    close: closeLater(() => { open = false; for (const { one, other } of pairs) { one.destroy(); other.destroy(); } server.close(); }),
  };
}

/** The page of a phone with a browser. */
const PAGE = 'https://beeko.example.com';
/** A phone with its two keys. It signs what a card asks for, as the app does. browser: it has the page of the server and a passkey, and not the app. */
export async function keyPhone(world, name = "Ada's Pixel", { finger = true, ai, browser = false } = {}) {
  const one = await readyPhone(world, ai, name), tap = quietKey(), hand = finger ? (browser ? passkey(PAGE) : phoneKey()) : null;
  if (browser) world.parts.connected().find(({ deviceId }) => deviceId === one.saved.deviceId).page = PAGE;
  one.send({ type: 'phoneInfo', app: browser ? 'web' : 'android', version: 3, can: ['sign'], zone: 'UTC' });
  one.send({ type: 'phoneKey', by: 'tap', key: tap.key });
  await one.until('phones');
  if (hand) {
    one.send({ type: 'getChallenge' });
    const { challenge } = await one.until('challenge');
    one.send({ type: 'phoneKey', by: 'finger', ...hand.made(challenge) });
    await one.until('phones');
  }
  const proof = (card, choice) => { const text = choice === 'always' ? card.sign.always : card.sign.text; return (card.sign.by === 'finger' ? hand ?? tap : tap).sign(text); };
  return Object.assign(one, {
    tap, hand, name, proof,
    /** What this phone puts behind the line that joins a machine. */
    keys: `&tap=${tap.key}${hand ? `&finger=${hand.key}` : ''}${browser ? '' : '&app=1'}`,
    /** The next card, and the yes to it. title: only one with these words. */
    async yes(choice = 'once', title = /./) { const { card } = await one.until('ask', (message) => title.test(message.card.title)); one.send({ type: 'answer', id: card.id, choice, ...(card.sign && choice !== 'no' && { proof: proof(card, choice) }) }); return card; },
    async no() { return one.yes('no'); },
    async link(id) { one.send({ type: 'addMachine', ...(id && { id }) }); return (await one.until('joinMachine')).command; },
  });
}

/** Another machine. Its home folder is real, and commands really run there. screen: see stand-in/eyes.js. Without it, none is touched. */
export async function machine(world, link, { name = 'pi', may = 'change', look = [], platform, on, through, home = realpathSync(mkdtempSync(join(tmpdir(), 'beeko-arm-'))), was, screen = null } = {}) {
  const store = new Store(join(home, '.beeko')), parsed = parseJoinLink(link);
  const joined = { ...await joinWith(parsed, { name, os: 'linux', was }), may, look, phones: parsed.phones };
  if (through) joined.origin = `http://127.0.0.1:${through.port}`;
  saveJoined(store.folder, joined);
  mkdirSync(join(home, 'Documents'), { recursive: true });
  writeFileSync(join(home, 'Documents', 'plan.txt'), 'the garden plan\n');
  const heard = [], start = () => new Arm({ store, home, measures: false, screen, platform: platform ?? fakePlatform({ run: realRun }), on: (what) => { heard.push(what); on?.(what); } });
  let arm = start();
  await until(() => world.parts.machines.isHere(joined.id), `${name} is here`);
  return {
    store, home, heard, joined, get arm() { return arm; },
    async again() { await arm.close(); arm = start(); },
    close: closeLater(async () => { await arm.close(); rmSync(home, { recursive: true, force: true }); }),
  };
}
