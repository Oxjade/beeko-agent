// Starting and stopping Beeko: used ports, second copies, folders that do not work, commands that still run, crashes, sleep and changing networks.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pair } from '../../shared/connection.js';
import { parsePairLink } from '../../shared/protocol.js';
import { addressesOf, realNetwork } from '../src/network.js';
import { Hub } from '../src/server.js';
import { startHub, StartError } from '../src/start.js';
import { Store } from '../src/store.js';
import { createPlatform } from '../src/tools/platform.js';
import { allow, fakeAI, fakeClock, fakePlatform, healthy, phone, readyPhone, testNet } from './helpers.js';
import { at, CLI, fakeNetwork, LOOP, runs } from './net-helpers.js';

const windows = process.platform === 'win32';
const MAIN = fileURLToPath(new URL('../src/main.js', import.meta.url));
const MINUTE = 60_000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits until look() gives something true. Long, because the computer may be busy; only a test that fails waits for it. */
async function until(look, what = String(look)) {
  for (const end = Date.now() + 20_000; Date.now() < end; await pause(20)) { const found = await look(); if (found) return found; }
  throw new Error(`Never happened: ${what}`);
}

let ai;
const homes = [], running = new Set();
before(async () => { ai = await fakeAI(); });
after(async () => {
  for (const beeko of running) await beeko.stop();
  ai.close();
  for (const home of homes) rmSync(home, { recursive: true, force: true });
});
function newHome() { homes.push(mkdtempSync(join(tmpdir(), 'beeko-start-'))); return homes.at(-1); }

/** Beeko on a free port, in a temporary home. The rest goes to startHub. */
async function begin({ home = newHome(), ...options } = {}) {
  const events = [], store = new Store(join(home, '.beeko'));
  const beeko = await startHub({ port: 0, address: '127.0.0.1', store, home, name: 'Test PC', net: testNet, platform: fakePlatform(), onEvent: (event) => events.push(event), ...options });
  running.add(beeko);
  const of = (type) => events.filter((event) => event.type === type);
  return { ...beeko, home, store, events, of, link: () => beeko.newCode().link };
}
const failed = async (options) => { const error = await begin(options).then(() => null, (problem) => problem); assert.ok(error instanceof StartError, String(error?.stack ?? 'It started.')); return error; };
/** Another program that uses a port. */
async function otherProgram(port = 0) {
  const server = createServer().listen(port);
  await new Promise((resolve, reject) => { server.on('listening', resolve); server.on('error', reject); });
  return { port: server.address().port, close: () => new Promise((resolve) => server.close(resolve)) };
}
const freePort = async () => { const other = await otherProgram(); await other.close(); return other.port; };
const alive = (pid) => { try { process.kill(pid, 0); return !/^\d+ \(.*\) Z/.test(existsSync(`/proc/${pid}/stat`) ? readFileSync(`/proc/${pid}/stat`, 'utf8') : ''); } catch { return false; } };
/** The program itself, as in a terminal. */
const terminal = (env, home = newHome()) => ({ ...process.env, HOME: home, BEEKO_ADDRESS: '127.0.0.1', BEEKO_ALLOW_ROOT: '1', ...env });
const runMain = (env) => new Promise((resolve) => execFile(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN], { env: terminal(env), timeout: 15_000 }, (error, out, problem) => resolve({ code: error?.code ?? 0, out, problem })));

test('it tells what goes on: a phone, a card, work and lines for the person', async () => {
  const one = await begin();
  assert.deepEqual(one.state(), { phones: 0, asks: 0, busy: false });
  const code = one.newCode();
  assert.equal(parsePairLink(code.link).origin, `http://127.0.0.1:${one.port}`);
  assert.ok(Math.abs(code.until - Date.now() - 10 * MINUTE) < 5000);
  const mine = await readyPhone(one, ai, 'Pocket');
  await until(() => one.of('phones').length);
  assert.deepEqual(one.of('paired'), [{ type: 'paired', name: 'Pocket' }]);
  assert.match(one.of('notice')[0].text, /^A new phone can now use Beeko: Pocket\./);
  assert.deepEqual([one.of('phones'), one.state().phones], [[{ type: 'phones', count: 1 }], 1]);

  ai.script = [{ calls: [['run_command', { why: 'Look around', command: 'ls' }]] }, { text: 'All good.' }];
  mine.say('Look around');
  const { card } = await mine.until('ask');
  await until(() => one.of('asks').length);
  assert.deepEqual(one.of('asks'), [{ type: 'asks', count: 1, title: card.title }]);
  assert.deepEqual(one.state(), { phones: 1, asks: 1, busy: true });
  mine.send({ type: 'answer', id: card.id, choice: 'once' });
  await mine.until('done');
  await until(() => one.of('busy').length === 2);
  assert.deepEqual(one.of('asks').at(-1), { type: 'asks', count: 0, title: '' });
  assert.deepEqual(one.of('busy').map((event) => event.busy), [true, false]);

  // The same phone, there twice, counts once.
  const again = phone(mine.saved);
  await again.link('online');
  assert.equal(one.hub.parts.connected().length, 2);
  assert.equal(one.state().phones, 1);
  mine.close();
  again.close();
  await until(() => one.state().phones === 0 && one.of('phones').length === 2);
  assert.deepEqual(one.of('phones').map((event) => event.count), [1, 0]);
  await one.stop();
});

test('a scheduled task counts as work too', async () => {
  const one = await begin();
  one.store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  ai.script = [{ text: 'The disk has enough room, so there is nothing to do today, and nothing to worry about either.' }];
  one.hub.parts.schedule.add({ kind: 'task', what: 'Look at the disk', at: '09:30', days: ['every day'] }); // Its trial run starts now.
  assert.equal(one.state().busy, true);
  await until(() => one.of('busy').length === 2);
  assert.deepEqual([one.of('busy').map((event) => event.busy), one.state().busy], [[true, false], false]);
  await one.stop();
});

test('the window of this computer comes in with its Pass, and does not count as a phone', { skip: !Hub.prototype.openWindow && 'window.js is not here yet' }, async () => {
  const one = await begin(), pass = one.pass();
  assert.deepEqual([pass.origin, pass.here], [`http://127.0.0.1:${one.port}`, true]);
  const window = phone(pass), mine = await readyPhone(one, ai);
  await window.until('ready');
  await until(() => one.of('phones').length);
  assert.deepEqual([one.of('phones').map((event) => event.count), one.state().phones, one.hub.parts.connected().length], [[1], 1, 2]);
  await one.stop();
  await window.link('offline');
  for (const each of [window, mine]) each.close();
  const next = await begin({ home: one.home, port: one.port }), old = phone(pass); // It ended with the hub.
  await old.link('offline');
  assert.equal(next.hub.parts.connected().length, 0);
  old.close();
  await next.stop();
});

test('a used port: said in one sentence, and nothing is left open, so another port works at once', async () => {
  const other = await otherProgram(), home = newHome();
  const error = await failed({ home, port: other.port });
  assert.deepEqual([error.code, error.running], ['port', false]);
  assert.equal(error.message, `Another program already uses port ${other.port}. Stop it, or set BEEKO_PORT to another port.`);
  const one = await begin({ home });
  await one.stop();
  await other.close();
  assert.equal((await failed({ home, port: 70_000 })).message, 'The port must be a number from 1 to 65535.');
});

test('a second copy never touches a run of the first, on the same port or another one', async () => {
  const one = await begin(), mine = await readyPhone(one, ai);
  let go;
  const held = new Promise((resolve) => { go = resolve; });
  one.hub.parts.platform.health = async () => { await held; return healthy(); };
  ai.script = [{ calls: [['computer_status', {}]] }, { text: 'There is enough memory.' }];
  mine.say('How is the server?');
  await mine.until('step');
  const open = one.hub.parts.log.states('open:'), jobs = readFileSync(join(one.folder, 'devices.json'), 'utf8');
  assert.equal(open.length, 1);

  const same = await failed({ home: one.home, port: one.port }), another = await failed({ home: one.home });
  assert.deepEqual([same.code, another.code, same.running, another.running], ['port', 'folder', true, true]);
  for (const { message } of [same, another]) assert.equal(message, 'Beeko is already running on Test PC, so use that one, or stop it first.');
  // The same from a terminal, which says what it always said about a used port.
  assert.deepEqual(await runMain({ BEEKO_HOME: one.folder, BEEKO_NAME: 'Test PC', BEEKO_PORT: one.port }),
    { code: 1, out: '', problem: `Port ${one.port} is already in use. Beeko may already be running. To use another port, set BEEKO_PORT.\n` });
  assert.deepEqual(await runMain({ BEEKO_HOME: one.folder, BEEKO_NAME: 'Test PC', BEEKO_PORT: await freePort() }),
    { code: 1, out: '', problem: 'Could not start: Beeko is already running on Test PC, so use that one, or stop it first.\n' });

  assert.deepEqual([one.hub.parts.log.states('open:'), readFileSync(join(one.folder, 'devices.json'), 'utf8')], [open, jobs]);
  go();
  const { message } = await mine.until('done');
  assert.deepEqual([message.text, message.error, one.hub.parts.log.chat().messages.length], ['There is enough memory.', undefined, 2]);
  mine.close();
  await one.stop();
  await (await begin({ home: one.home })).stop(); // Free again.
});

test('three copies that start at the same moment: only one runs', async () => {
  const home = newHome(), folder = join(home, 'data');
  const copies = await Promise.all([1, 2, 3].map(async () => {
    const program = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN], { env: terminal({ BEEKO_HOME: folder, BEEKO_PORT: await freePort() }, home) });
    let said = '';
    for (const stream of [program.stdout, program.stderr]) stream.on('data', (text) => { said += text; });
    await until(() => /is running on|already running/.test(said), 'a word from the copy');
    return { program, runs: /is running on/.test(said) };
  }));
  assert.equal(copies.filter((copy) => copy.runs).length, 1);
  for (const { program } of copies) program.kill('SIGKILL');
});

test('a data folder that cannot be used', async () => {
  const home = newHome(), file = join(home, 'file');
  writeFileSync(file, '');
  const old = process.env.BEEKO_HOME;
  try {
    for (const folder of [file, join(file, 'below'), ...(process.platform === 'linux' ? ['/sys/beeko'] : [])]) {
      process.env.BEEKO_HOME = folder;
      const error = await failed({ store: undefined });
      assert.deepEqual([error.code, error.message], ['folder', `Beeko cannot use ${folder}, so check that it is yours and can be changed, and then start Beeko again.`]);
    }
  } finally { if (old === undefined) delete process.env.BEEKO_HOME; else process.env.BEEKO_HOME = old; }
  const full = new Store(join(home, 'full'));
  full.setText = () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', syscall: 'write' }); };
  const error = await failed({ store: full });
  assert.deepEqual([error.code, error.message], ['folder', 'The disk is full, so free some space, and then start Beeko again.']);
});

test('a data folder with a broken file: the file is named, let go, and Beeko starts once it is moved away', async () => {
  const earlier = await begin(), mine = await readyPhone(earlier, ai);
  mine.say('Hello');
  await mine.until('done');
  mine.close();
  await earlier.stop();
  const whole = readFileSync(join(earlier.folder, 'beeko.db'));
  const torn = Buffer.from(whole).fill(0x5a, 4096); // The first page is still good.
  for (const [name, text, says] of [
    ['model.json', '{"model": ', 'is damaged. Fix it, or move it away to start fresh.'],
    ['schedules.json', '{}', 'is damaged. Fix it, or move it away to start fresh.'],
    ['chat.json', '[', 'is damaged. Fix it, or move it away to start fresh.'],
    ['beeko.db', 'not a database'.repeat(100), 'cannot be used (file is not a database). Move it away to start with an empty chat.'],
    ['beeko.db', torn, 'is damaged. Move it away to start with an empty chat.'],
  ]) {
    const home = newHome(), folder = join(home, '.beeko'), path = join(folder, name);
    mkdirSync(folder);
    writeFileSync(path, text);
    const error = await failed({ home });
    assert.deepEqual([error.code, error.message], ['broken', `${path} ${says}`]);
    if (process.platform === 'linux') {
      const open = readdirSync('/proc/self/fd').map((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`); } catch { return ''; } });
      assert.deepEqual(open.filter((item) => item.startsWith(home)), []);
    }
    renameSync(path, `${path}.away`);
    await (await begin({ home })).stop();
  }
  const home = newHome();
  mkdirSync(join(home, '.beeko'));
  writeFileSync(join(home, '.beeko', 'settings.json'), '{"names": null}');
  const odd = await failed({ home });
  assert.equal(odd.code, 'broken');
  assert.match(odd.message, /^Something in .+\.beeko is damaged \(.+\)\. Move that folder away to start fresh\.$/);
});

test('stop() ends a running command with everything it started, and takes no longer than it must', { skip: windows }, async () => {
  for (const stubborn of [true, false]) {
    const one = await begin({ platform: { ...fakePlatform(), run: createPlatform().run } }), mine = await readyPhone(one, ai);
    const pids = join(one.home, 'pids');
    // A child, and a grandchild in the background. The stubborn ones do not listen to a polite request to end.
    const deaf = stubborn ? `trap '' TERM; ` : '';
    ai.script = [{ calls: [['run_command', { why: 'Wait', command: `${deaf}(${deaf}echo $$ >> ${pids}; sleep 60 & echo $! >> ${pids}; wait) & echo $! >> ${pids}; while :; do sleep 1; done` }]] }];
    mine.say('Wait');
    await allow(mine);
    const family = await until(() => existsSync(pids) && readFileSync(pids, 'utf8').trim().split('\n').length === 3 && readFileSync(pids, 'utf8').trim().split('\n').map(Number));
    assert.ok(family.every(alive));
    const began = performance.now();
    await one.stop();
    assert.deepEqual(family.filter(alive), [], stubborn ? 'stubborn' : 'polite');
    if (!stubborn) assert.ok(performance.now() - began < 2000);
    mine.close();
  }
});

test('what a finished command left open stays open', { skip: windows }, async () => {
  const one = await begin({ platform: { ...fakePlatform(), run: createPlatform().run } }), mine = await readyPhone(one, ai);
  ai.script = [{ calls: [['run_command', { why: 'Start', command: `sleep 60 > ${join(one.home, 'out')} 2>&1 & echo $! > ${join(one.home, 'pid')}` }]] }, { text: 'It runs.' }];
  mine.say('Start');
  await allow(mine);
  await mine.until('done');
  mine.close();
  await one.stop();
  const pid = Number(readFileSync(join(one.home, 'pid'), 'utf8'));
  assert.ok(alive(pid));
  process.kill(pid);
});

test('stop() while an answer is being written: what was written stays, and the next start says so', async () => {
  const one = await begin(), mine = await readyPhone(one, ai);
  ai.script = [{ text: 'The first half of a long answer', hold: true }];
  mine.say('Tell me a story');
  await mine.until('delta', () => mine.seen.filter((message) => message.type === 'delta').map((message) => message.text).join('') === 'The first half of a long answer');
  await pause(2200); // An answer is saved every two seconds.
  one.events.length = 0;
  const [first, second] = [one.stop(), one.stop()];
  assert.equal(first, second);
  await first;
  await one.stop();
  await mine.link('offline');
  mine.close();
  await pause(50);
  assert.deepEqual(one.events, []); // Nothing is told any more.
  await (await otherProgram(one.port)).close(); // The port is free.

  const next = await begin({ home: one.home });
  const { messages } = next.hub.parts.log.chat();
  assert.deepEqual(messages.map((message) => [message.role, message.text, message.error]),
    [['user', 'Tell me a story', undefined], ['assistant', 'The first half of a long answer', 'Beeko restarted while I was working on that.']]);
  await next.stop();
});

test('after stop() nothing keeps the program running', async () => {
  const home = newHome();
  const script = `import { startHub } from ${JSON.stringify(new URL('../src/start.js', import.meta.url).href)};
    const beeko = await startHub({ port: 0 });
    beeko.newCode();
    await fetch('http://127.0.0.1:' + beeko.port); // A connection that stays open for the next question.
    await beeko.stop();
    console.log('stopped');`;
  const { error, out, problem } = await new Promise((resolve) => execFile(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script],
    { env: { ...process.env, BEEKO_HOME: join(home, 'data') }, timeout: 15_000 }, (error, out, problem) => resolve({ error, out, problem })));
  assert.deepEqual([error, out, problem], [null, 'stopped\n', '']); // start.js itself says nothing.
});

test('a start after a crash that left things behind', { skip: windows }, async () => {
  const home = newHome(), folder = join(home, '.beeko');
  const program = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN], { env: terminal({ BEEKO_HOME: folder, BEEKO_PORT: await freePort() }, home) });
  const link = await until(async () => /http\S+#pair=\S+/.exec((await runs([...CLI, 'pair', '--link'], { BEEKO_HOME: folder })).out)?.[0], 'the printed link');
  new Store(folder).changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  const mine = phone(await pair(link, 'Test phone'));
  await mine.until('ready');
  ai.script = [{ calls: [['computer_status', {}]] }, { text: 'Half an ans', hold: true }];
  mine.say('How is the server?');
  await mine.until('delta', () => mine.seen.filter((message) => message.type === 'delta').map((message) => message.text).join('') === 'Half an ans');
  program.kill('SIGKILL');
  await new Promise((resolve) => program.on('exit', resolve));
  mine.close();
  const [old, young] = ['model.json.4711.tmp', 'devices.json.4712.tmp'].map((name) => join(folder, name));
  for (const path of [old, young]) writeFileSync(path, '{"key": "sk-half');
  utimesSync(old, new Date(Date.now() - 5 * MINUTE), new Date(Date.now() - 5 * MINUTE));

  const next = await begin({ home });
  assert.deepEqual([existsSync(old), existsSync(young)], [false, true]);
  const { messages } = next.hub.parts.log.chat();
  assert.equal(messages.length, 2);
  assert.match(messages[1].error, /^Beeko restarted while I was working on that\./);
  assert.equal(messages[1].steps.length, 1);
  assert.equal(next.store.devices().length, 1);
  const back = phone({ ...mine.saved, origin: `http://127.0.0.1:${next.port}` });
  await back.until('ready', (message) => !message.busy && message.history.length === 2);
  back.close();
  await next.stop();
});

test('the server sleeps for a night: a reminder, the phones and the code', async () => {
  const clock = fakeClock(), one = await begin({ clock }), mine = await readyPhone(one, ai);
  const away = phone(await pair(one.link(), 'Tablet'));
  await away.until('ready');
  away.close();
  await until(() => one.state().phones === 1);
  one.hub.parts.schedule.add({ kind: 'reminder', what: 'Water the plants', at: '09:30', days: ['every day'] });
  const code = one.newCode();
  assert.equal(code.until, clock.now() + 10 * MINUTE);
  await clock.jump(8 * 60 * MINUTE);

  const { message } = await mine.until('message', (item) => item.message.from);
  assert.match(message.text, /^Reminder from .*, late because Beeko was not running: Water the plants$/);
  assert.equal(mine.seen.filter((item) => item.type === 'done' && item.message.from).length, 1); // Once, however long it slept.
  await assert.rejects(pair(code.link, 'Late phone'), /already used or has run out/);
  const back = phone(away.saved);
  await back.until('ready', (item) => item.history.some((old) => old.id === message.id));
  await until(() => one.state().phones === 2);
  assert.ok((await pair(one.link(), 'New phone')).key);
  for (const each of [mine, back]) each.close();
  await one.stop();
});

test('a code also ends after ten minutes when the clock was set back', async () => {
  const time = fakeClock();
  let off = 0;
  const one = await begin({ clock: { ...time, now: () => time.now() + off } });
  const first = one.link();
  await time.advance(4 * MINUTE);
  const second = one.link();
  off = -3 * 60 * MINUTE;
  await time.advance(7 * MINUTE); // The end of the first one does not end the second one.
  assert.ok((await pair(second, 'In time')).key);
  await assert.rejects(pair(first, 'Too late'), /already used or has run out/);
  const third = one.link();
  off = -9 * 60 * MINUTE;
  await time.advance(11 * MINUTE);
  await assert.rejects(pair(third, 'Too late'), /already used or has run out/);
  await one.stop();
});

const hostOf = ({ link }) => new URL(link).hostname;

test('the address changes while it runs', async () => {
  const clock = fakeClock(), network = fakeNetwork({ ...LOOP, wlan0: at('192.168.1.5') }, '192.168.1.5');
  const one = await begin({ clock, network, address: undefined });
  await until(() => one.of('log').length);
  assert.deepEqual(one.of('log').map((event) => event.text), [`Beeko is running on Test PC. Its data stays in ${one.folder}`,
    `Phones in the same network reach it at http://192.168.1.5:${one.port}. From elsewhere, set BEEKO_URL or BEEKO_ADDRESS.\nOthers in that network can open the page too, but only a pairing code lets a phone in.`]);
  assert.equal(hostOf(one.newCode()), '192.168.1.5');
  await clock.advance(MINUTE);
  assert.deepEqual([one.of('address'), network.asked], [[], 1]);
  Object.assign(network, { now: { ...LOOP, wlan0: at('192.168.7.20') }, out: '192.168.7.20' });
  assert.equal(hostOf(one.newCode()), '192.168.7.20'); // A new code is right at once.
  await clock.advance(MINUTE);
  network.now = LOOP;
  await clock.advance(MINUTE);
  network.now = { ...LOOP, wlan0: at('192.168.7.20') };
  await clock.advance(MINUTE);
  await until(() => one.of('address').length === 3);
  assert.deepEqual(one.of('address').map((event) => event.address), ['192.168.7.20', null, '192.168.7.20']);
  assert.deepEqual(one.of('log').slice(2, 4).map((event) => event.text), [`Phones can now reach Beeko at http://192.168.7.20:${one.port}.`, 'Test PC has no network now, so no phone can reach it.']);
  await one.stop();
  network.now = LOOP;
  await clock.advance(MINUTE);
  assert.equal(one.of('address').length, 3);
});

test('no network at all: it starts, and says so', async () => {
  const one = await begin({ network: { interfaces: () => { throw new Error('Nothing there'); }, wayOut: async () => null }, address: undefined });
  await until(() => one.of('log').length);
  assert.equal(one.of('log')[1].text, 'Test PC has no network now, so no phone can reach it.');
  const code = one.newCode();
  assert.deepEqual([hostOf(code), one.addresses()], ['127.0.0.1', []]);
  assert.ok((await pair(code.link, 'This server')).key);
  await one.stop();
});

test('several networks: the one that leads out comes first, and the person can take another', async () => {
  const many = {
    ...LOOP, docker0: at('172.17.0.1'), 'VMware Network Adapter VMnet8': at('192.168.80.1'), 'vEthernet (WSL)': at('172.20.0.1'), tailscale0: at('100.80.1.2'), usb0: at('169.254.3.4'),
    eth0: [...at('10.0.0.8'), { address: 'fe80::1', family: 'IPv6', internal: false }], eth1: at('172.16.0.3'), wlan0: at('192.168.1.5'), none: undefined,
  };
  assert.deepEqual(addressesOf(many), ['192.168.1.5', '10.0.0.8', '172.16.0.3']); // As before, when nothing leads out.
  assert.deepEqual(addressesOf(many, '10.0.0.8'), ['10.0.0.8', '192.168.1.5', '172.16.0.3']);
  assert.deepEqual(addressesOf(many, '100.80.1.2'), ['192.168.1.5', '10.0.0.8', '172.16.0.3']); // Everything goes through a tunnel.
  const one = await begin({ network: fakeNetwork(many, '10.0.0.8'), address: undefined });
  assert.equal(hostOf(one.newCode()), '10.0.0.8');
  assert.equal(hostOf(one.newCode(one.addresses()[1])), '192.168.1.5');
  await one.stop();
  // The real computer: its way out is one of its own addresses, or there is none.
  const out = await realNetwork.wayOut();
  assert.ok(out === null || Object.values(networkInterfaces()).flat().some((item) => item.address === out), String(out));
});

test('settings from the environment, for a server without a screen', async () => {
  const home = newHome(), port = await freePort(), names = ['BEEKO_PORT', 'BEEKO_ADDRESS', 'BEEKO_NAME', 'BEEKO_HOME'];
  const old = names.map((name) => [name, process.env[name]]), events = [];
  Object.assign(process.env, { BEEKO_PORT: port, BEEKO_ADDRESS: 'beeko.lan', BEEKO_NAME: 'Kitchen', BEEKO_HOME: join(home, 'data') });
  try {
    const one = await startHub({ onEvent: (event) => events.push(event), network: fakeNetwork({ ...LOOP, eth0: at('192.168.1.5') }) });
    running.add(one);
    assert.deepEqual([one.port, one.folder, one.hub.parts.name], [port, join(home, 'data'), 'Kitchen']);
    assert.ok(one.newCode().link.startsWith(`http://beeko.lan:${port}/#pair=`));
    await until(() => events.length > 1);
    assert.equal(events[0].text, `Beeko is running on Kitchen. Its data stays in ${join(home, 'data')}`);
    assert.match(events[1].text, new RegExp(`reach it at http://beeko\\.lan:${port}\\.`));
    await one.stop();
    for (const wrong of ['x', '0', '70000']) {
      process.env.BEEKO_PORT = wrong;
      await assert.rejects(startHub(), { code: 'port', final: true, message: 'BEEKO_PORT must be a number from 1 to 65535.' });
    }
  } finally { for (const [name, value] of old) if (value === undefined) delete process.env[name]; else process.env[name] = value; }
});

// ---- On a server ----

/** Whether anything answers there. */
const answers = (port, host) => new Promise((resolve) => { const socket = connect({ port, host, timeout: 3000 }, () => { socket.destroy(); resolve(true); }); socket.on('error', () => resolve(false)).on('timeout', () => { socket.destroy(); resolve(false); }); });
const page = (port, host = '127.0.0.1') => fetch(`http://${host}:${port}/alive`).then((response) => response.text(), () => null);
const PUBLIC = '203.0.113.10';

test('a server with a public address: no link holds it, and only the server itself can connect', async () => {
  for (const eth0 of [at(PUBLIC), at('2a01:4f8:1:2::10'), [...at('10.19.0.5'), ...at(PUBLIC)], [...at(PUBLIC), ...at('10.19.0.5')]]) {
    const one = await begin({ address: undefined, network: fakeNetwork({ ...LOOP, eth0, tailscale0: at('100.101.102.103') }, eth0[0].address) }), way = one.way();
    assert.deepEqual([way.mode, way.at, way.listens, one.addresses(), way.vpn], ['none', null, [`127.0.0.1:${one.port}`], [], [{ name: 'tailscale0', address: '100.101.102.103' }]]);
    assert.equal(hostOf(one.newCode()), '127.0.0.1');
    for (const host of [PUBLIC, '2a01:4f8:1:2::10', '[2a01:4f8:1:2::10]', '8.8.8.8', 'example.com']) assert.throws(() => one.newCode(host), /is not a private address/);
    assert.deepEqual([await page(one.port), await answers(one.port, '127.0.0.2')], ['ok', false]);
    await until(() => one.of('log').length === 2);
    assert.match(one.of('log')[1].text, /^To see it right now, no phone or domain is needed\. .*npm run pair.*\n\nTest PC has a public address, .*\n1\. .*BEEKO_URL=https.*\n2\. .*BEEKO_ADDRESS=100\.101\.102\.103\nFound here: tailscale0 has 100\.101\.102\.103\.$/);
    await one.stop();
  }
});

test('a machine that moves into a network with a public address, and back: it closes the door, and a phone that is connected stays', async () => {
  const clock = fakeClock(), network = fakeNetwork({ ...LOOP, wlan0: at('192.168.1.5') }), one = await begin({ clock, network, address: undefined }), mine = await phoneAt(one);
  assert.equal(await answers(one.port, '127.0.0.2'), true); // It listens everywhere.
  network.now = { ...LOOP, wlan0: at(PUBLIC) };
  await clock.advance(10_000);
  await until(() => one.way().mode === 'none' && one.hub.server.listening);
  assert.deepEqual([one.way().at, await answers(one.port, '127.0.0.2'), await page(one.port)], [null, false, 'ok']);
  await until(() => one.of('address').length === 1);
  assert.equal(one.of('address')[0].address, null);
  mine.send({ type: 'getPhones' });
  await mine.until('phones');
  network.now = { ...LOOP, wlan0: at('192.168.7.20') };
  await clock.advance(10_000);
  await until(() => one.way().mode === 'home' && one.hub.server.listening);
  assert.deepEqual([one.way().at, await answers(one.port, '127.0.0.2')], [`http://192.168.7.20:${one.port}`, true]);
  assert.ok(one.events.every((event) => !JSON.stringify(event).includes(PUBLIC)), JSON.stringify(one.events));
  assert.deepEqual(mine.links, ['online']);
  mine.close();
  await one.stop();
  assert.equal(await page(one.port), null);
});
const phoneAt = async (one) => { const mine = phone(await pair(`http://127.0.0.1:${one.port}/#${one.link().split('#')[1]}`, 'Phone')); await mine.until('ready'); return mine; };

test('settings that would be unsafe or cannot work: it does not start, and another try is no use', async () => {
  const names = { 'open.example': [PUBLIC], 'both.example': ['10.0.0.5', PUBLIC], 'six.example': ['2a01:4f8::1'], 'self.example': ['127.0.1.1'] }, network = fakeNetwork({ ...LOOP, eth0: at(PUBLIC) }, null, names);
  for (const [options, says] of [
    [{ address: PUBLIC }, /public address/], [{ address: '2a01:4f8::1' }, /public address/], [{ address: 'http://10.0.0.1' }, /takes only an address/], [{ address: '100.101.102.103:4747' }, /BEEKO_PORT/], [{ address: '169.254.169.254' }, /gives itself/],
    [{ address: 'open.example' }, /^open\.example leads to a public address/], [{ address: 'both.example' }, /public address/], [{ address: 'six.example' }, /public address/], [{ address: 'self.example' }, /only to the server itself/],
    [{ url: 'http://a.example' }, /must begin with https/], [{ url: 'https://a.example/beeko' }, /a host name of its own/], [{ url: 'https://a.example//evil.example' }, /a host name of its own/], [{ url: 'https://a.example', address: '10.0.0.1' }, /both set/],
    [{ url: 'https://a.example', proxy: 'nonsense' }, /^BEEKO_PROXY/], [{ url: 'https://a.example', proxy: '0.0.0.0/0' }, /^BEEKO_PROXY/], [{ listens: 'eth0' }, /^BEEKO_LISTEN/],
  ]) {
    const error = await failed({ network, address: undefined, ...options });
    assert.deepEqual([error.code, error.final, error.running], ['address', true, false], JSON.stringify(options));
    assert.match(error.message, says);
  }
});

test('a private address that is not there yet: it runs and waits, and a phone connects as soon as the address comes', async () => {
  const clock = fakeClock(), names = {}, network = fakeNetwork({ ...LOOP, eth0: at(PUBLIC) }, null, names);
  const one = await begin({ clock, network, address: '10.255.255.1' });
  assert.deepEqual([one.way().at, one.way().waits, one.addresses(), hostOf(one.newCode())], [null, '10.255.255.1', [], '127.0.0.1']);
  await until(() => one.of('log').length === 2);
  assert.equal(one.of('log')[1].text, '10.255.255.1 is not an address of Test PC yet. Beeko waits for it. Is the VPN on?');
  await one.stop();

  // A name that nobody knows yet. Here it leads to another loopback address in the end, because a test cannot give this machine a new one.
  const two = await begin({ clock, network, address: 'atlas.tail1.ts.net' });
  assert.equal(two.way().waits, 'atlas.tail1.ts.net');
  names['atlas.tail1.ts.net'] = [PUBLIC];
  await clock.advance(20_000);
  await until(() => two.of('log').length === 3);
  await pause(100);
  assert.match(two.of('log')[2].text, /leads to a public address/); // Said once, and nothing is opened.
  assert.deepEqual([two.of('log').length, two.way().at, two.way().listens], [3, null, [`127.0.0.1:${two.port}`]]);
  await two.stop();
});

test('a private address: Beeko listens there and on 127.0.0.1, also when its name leads elsewhere later', { skip: process.platform !== 'linux' && 'only Linux has more than one loopback address' }, async () => {
  // 127.0.0.2 plays the VPN.
  const clock = fakeClock(), network = fakeNetwork({ ...LOOP, eth0: at(PUBLIC) }), one = await begin({ clock, network, address: '127.0.0.2' });
  assert.deepEqual(one.way(), { mode: 'address', at: `http://127.0.0.2:${one.port}`, listens: [`127.0.0.1:${one.port}`, `127.0.0.2:${one.port}`], waits: null, vpn: [] });
  assert.deepEqual([await page(one.port), await page(one.port, '127.0.0.2'), await answers(one.port, '127.0.0.3')], ['ok', 'ok', false]);
  const mine = phone(await pair(one.link(), 'Phone'));
  await mine.until('ready');
  mine.close();
  await one.stop();
  assert.deepEqual([await answers(one.port, '127.0.0.1'), await answers(one.port, '127.0.0.2')], [false, false]);

  // Used by another program, but only there: nothing stays open.
  const other = createServer();
  await new Promise((resolve) => other.listen(0, '127.0.0.2', resolve));
  const { port } = other.address(), error = await failed({ port, network, address: '127.0.0.2' });
  assert.deepEqual([error.code, await answers(port, '127.0.0.1')], ['port', false]);
  other.close();
});

test('who may connect: somebody from a public address, or without any, is cut before a byte is read', async () => {
  const one = await begin({ address: undefined, network: fakeNetwork({ ...LOOP, eth0: [...at('192.168.1.5'), ...at('2a02:8:1:2::5'), ...at('fe80::5')] }) });
  /** A made-up connection. It says whether it was cut. */
  const cut = (remoteAddress) => { const socket = Object.assign(new Duplex({ read() {}, write(chunk, encoding, done) { done(); } }), { remoteAddress, setTimeout() {}, setNoDelay() {}, setKeepAlive() {} }); socket.on('error', () => {}); one.hub.server.emit('connection', socket); const { destroyed } = socket; socket.destroy(); return destroyed; };
  for (const stranger of [undefined, '', '::', '%eth0', 'nonsense', '203.0.113.66', '::ffff:203.0.113.66', '2a02:8:1:3::9', '169.254.169.254', '8.8.8.8']) assert.equal(cut(stranger), true, String(stranger));
  for (const near of ['192.168.1.9', '::ffff:192.168.1.9', '2a02:8:1:2::9', 'fe80::9%eth0', '127.0.0.1', '::1']) assert.equal(cut(near), false, near);
  // For real: connections that are gone before the program sees them.
  for (let i = 0; i < 300; i++) { const socket = connect(one.port, '127.0.0.1', () => socket.resetAndDestroy()); socket.on('error', () => {}); }
  await pause(300);
  assert.equal(await page(one.port), 'ok');
  await one.stop();
});

test('in a container: it cannot know the address of its server, listens on all addresses once one is chosen, and lets only private ones in', async () => {
  const network = fakeNetwork({ ...LOOP, eth0: at('172.18.0.2') }), none = await begin({ container: true, listens: 'all', address: undefined, network });
  assert.deepEqual([none.way().mode, none.way().listens], ['none', [`127.0.0.1:${none.port}`]]);
  await none.stop();
  const vpn = await begin({ container: true, listens: 'all', address: '100.101.102.103', network });
  assert.deepEqual([vpn.way().at, vpn.way().listens, vpn.way().waits], [`http://100.101.102.103:${vpn.port}`, [`*:${vpn.port}`], null]);
  await vpn.stop();
  const domain = await begin({ container: true, listens: 'all', address: undefined, url: 'https://beeko.example.test', network });
  assert.deepEqual([domain.way().at, domain.way().listens, domain.newCode().link.split('/#')[0], domain.addresses()], ['https://beeko.example.test', [`*:${domain.port}`], 'https://beeko.example.test', ['beeko.example.test']]);
  await domain.stop();
});
