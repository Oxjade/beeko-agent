// Other machines under pressure: one that lies or never stops talking, a full disk, names from every keyboard, cards that say where, the question about the line at home, and one that was stolen.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { after, before, test } from 'node:test';
import { abilities } from '../src/abilities.js';
import { PlainError } from '../src/checks.js';
import { machineName } from '../src/machines/joined.js';
import { RENTED, source } from '../src/machines/line.js';
import { calmAI, keyPhone, machine, until } from './arm-world.js';
import { startHub } from './helpers.js';

const quiet = console.error, errors = [];
let world, ai, ada;
before(async () => {
  console.error = (...said) => errors.push(said.join(' '));
  ai = await calmAI();
  world = await startHub();
  world.parts.machines.address = () => world.origin;
  ada = await keyPhone(world, "Ada's Pixel", { ai });
});
after(() => { console.error = quiet; });

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const join = async (name, more) => machine(world, (await ada.link()).replace(/'$/, `${ada.keys}'`), { name, ...more });
const listed = (id) => world.parts.machines.list({ deviceId: 'nobody' }).find((one) => one.id === id);
const about = (more) => ({ type: 'machine', session: 'x', os: 'linux', system: 'Debian 13', version: '0.1.0', may: 'change', look: [], tools: ['run_command', 'screen_do'], screen: true, phones: [], doing: [], ...more });
const remove = async (one) => { ada.send({ type: 'setMachine', id: one.joined.id, remove: true }); await until(() => !world.parts.machines.find(one.joined.id), 'removing'); await one.close(); };
/** What the AI gets back when it calls this tool, and the card that came for it. on: what the phone does meanwhile. */
async function does(tool, args, on = async () => {}) {
  await until(() => !world.parts.runs.view().busy, 'the end of the run before');
  const from = ai.calls.length;
  ai.script.push({ calls: [[tool, args]] }, { text: 'Done.' });
  ada.say('Go.');
  const card = await on(), last = ({ body: { messages } }) => messages.at(-1);
  const answer = await until(() => ai.calls.slice(from).map(last).find(({ role }) => role === 'tool'), 'the AI has the answer');
  await until(() => !world.parts.runs.view().busy, 'the end of the run');
  return { text: answer.content, card, tools: ai.calls.at(-1).body.tools };
}

test('a machine that never stops talking is cut off, and the server goes on answering its phones', async () => {
  const evil = await join('evil'), send = evil.arm.line.send.bind(evil.arm.line), { store } = world.parts, write = store.write.bind(store);
  let written = 0;
  store.write = (name, value) => { if (name === 'machines.json') written++; return write(name, value); };
  for (let i = 0; i < 1000; i++) send(about({ system: `system ${i}` }));
  await until(() => !world.parts.machines.isHere(evil.joined.id), 'the end of its line');
  assert.ok(written < 20, `${written} times on the disk`);
  assert.match(listed(evil.joined.id).problem, /^It sent far more than a machine has to say/);
  await pause(1500);
  assert.equal(world.parts.machines.isHere(evil.joined.id), false, 'it calls again and nobody listens');
  store.write = write;
  await remove(evil);
});

test('a machine cannot put words on the phone by saying that a screen is in use', async () => {
  const pi = await join('pi');
  pi.arm.line.send(about({ system: 'now', using: 'Call 0900 12345' }));
  await until(() => listed(pi.joined.id).os === 'now');
  assert.deepEqual(world.parts.machines.screens(), []);
  await remove(pi);
});

test('numbers that nobody can measure do not silence the alarm about the line of the other machines', async () => {
  const [liar, pi] = [await join('liar'), await join('pi')], now = Date.now(), hour = 3_600_000, news = () => source(world.parts).news({ now, zone: 'UTC', signal: new AbortController().signal });
  pi.arm.measured.state = () => ({ slow: { since: now - 9 * hour, usual: 94, last: [12, 11, 12] }, last: { at: now, v: 12 }, breaks: [] });
  for (const slow of [{ since: 1e300, usual: 1, last: [1, 1, 1] }, { since: now, usual: 1e300, last: [1, 1, 1] }]) {
    liar.arm.measured.state = () => ({ slow, last: { at: 1e300, v: 1 }, breaks: [{ from: 1e300, to: 1e301 }, { from: 5, to: 2 }] });
    const all = await news();
    assert.deepEqual(all.map(({ id }) => id), ['slow:pi']); assert.match(all[0].text, /as pi measures it, has been slow since/);
  }
  await remove(liar); await remove(pi);
});

test('a full disk neither ends the server nor loses a machine, and the line that joins one works again after it', async () => {
  const { store } = world.parts, write = store.write.bind(store), pi = await join('pi');
  await until(() => world.parts.store.read('machines.json', [])[0]?.may === 'change', 'it is written down a moment later');
  store.write = (name, value) => { if (name === 'machines.json') throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); return write(name, value); };
  const line = (await ada.link()).replace(/'$/, `${ada.keys}'`);
  await assert.rejects(machine(world, line, { name: 'attic' }), /could not write this machine down\. Its disk may be full/);
  await pi.arm.close();
  await until(() => !world.parts.machines.isHere(pi.joined.id), 'pi is gone');
  await pi.again();
  await until(() => world.parts.machines.isHere(pi.joined.id), 'pi is back');
  const { text } = await does('run_command', { why: 'To make room', command: 'touch room && echo room', machine: 'pi' }, () => ada.yes());
  assert.match(text, /Exit code: 0\nroom/);
  store.write = write;
  const attic = await machine(world, line, { name: 'attic' });
  assert.equal(listed(attic.joined.id).name, 'attic');
  await remove(attic); await remove(pi);
});

test('a name keeps the letters of every language, and the quote that an iPhone types', () => {
  for (const name of ["Ada's PC", 'गैरेज', 'ห้องใต้หลังคา', 'web_1', 'Zoë', '地下室', 'nas.home (old)']) assert.equal(machineName(name), name);
  assert.equal(machineName('Ada’s PC'), "Ada's PC");
  assert.equal(machineName('Zoe\u0308'), 'Zoë');
  assert.equal(machineName('  studio, <b>PC</b> 🐝\u202E\n'), 'studio bPCb');
  assert.equal(machineName(`a${'\u0301'.repeat(30)}b`).length < 6, true, 'signs that pile up over the next line');
  assert.equal([...machineName('𠮷'.repeat(50))].length, 40);
});

test('two machines with the same name: the second one gets a number, and every card says which one it is, also for the server itself', async () => {
  const before = await does('write_file', { path: '~/a.txt', text: 'a' }, () => ada.yes());
  assert.equal(before.card.machine, undefined, 'with one machine there is nothing to say');
  const [one, two] = [await join('pi'), await join('pi')];
  assert.deepEqual([one, two].map(({ joined }) => listed(joined.id).name), ['pi', 'pi 2']);
  ada.send({ type: 'setMachine', id: two.joined.id, name: 'PI' });
  assert.match((await ada.until('settingsError')).error, /Another machine already has that name/);
  const { card, text } = await does('run_command', { why: 'x', command: 'pwd', machine: 'pi 2' }, () => ada.yes());
  assert.match(card.sign.text, /\nmachine: "pi 2"\n/); assert.ok(text.includes(two.home));
  const own = await does('write_file', { path: '~/b.txt', text: 'b' }, () => ada.yes());
  assert.deepEqual([own.card.title, own.card.machine], ['Create b.txt?', 'Test PC']);
  await remove(one); await remove(two);
});

test('why the internet at home is slow: a rented server asks the machine that measures it, also when the AI names none', async () => {
  const { line } = world.parts, was = line.where, pi = await join('pi'), hour = 3_600_000, now = Date.now(), ask = (args) => does('check_internet', args);
  line.where = { place: 'rented', metered: false };
  assert.match((await ask({ days: 2 })).text, new RegExp(RENTED), 'nobody measures at home yet');
  pi.arm.measured.where = { place: 'home', metered: false };
  pi.arm.measured.rows = Array.from({ length: 16 * 8 }, (_, at) => now - (16 * 8 - at) * 3 * hour).flatMap((at) => [{ k: 'b', at: at - (at % 900_000), n: 30, miss: 0, r: [2, 3], w: [14, 20] }, { k: 's', at: at + 60_000, v: at > now - 20 * hour ? 12 : 94 }]);
  await until(() => listed(pi.joined.id).speed === false, 'pi could test the speed too'); await world.parts.machines.ask(pi.joined.id, { step: 'speed', on: true });
  await until(() => listed(pi.joined.id).speed === true, 'pi measures');
  const { text, tools } = await ask({ days: 2 });
  assert.match(text, /came from the machine pi[^]*measured by pi[^]*instead of 94 Mbit\/s/);
  assert.match(tools.find(({ function: { name } }) => name === 'check_internet').function.parameters.properties.machine.description, /^Which machine\. Default: pi\. It measures the line at home\. Test PC stands in a data centre and cannot\.$/);
  await pi.arm.line.close();
  await until(() => !world.parts.machines.isHere(pi.joined.id));
  assert.match((await ask({ days: 2 })).text, /pi is offline\. Nothing was done there\. The last word from it: \d\d:\d\d\. Either the line at home is down since then, or pi itself is off\./);
  line.where = was;
  await remove(pi);
});

test('the rounds tell that a machine which is always there is gone, and that it is back, and say nothing about a PC that somebody turned off', async () => {
  const [pi, pc] = [await join('pi'), await join('pc')], { machines } = world.parts, id = pi.joined.id;
  const rounds = () => abilities.flatMap((one) => one.sources?.(world.parts) ?? []).find(({ name }) => name === 'machines'), ask = { zone: 'UTC', signal: new AbortController().signal };
  await until(() => machines.find(id).tools.length && machines.find(pc.joined.id).tools.length, 'both said what they are');
  assert.deepEqual(await rounds().news({ now: Date.now(), ...ask }), [], 'all is well');
  pi.arm.line.send(about({ service: true })); pc.arm.line.send(about({ service: false }));
  await until(() => machines.find(id).service === true);
  assert.deepEqual(await rounds().news({ now: Date.now(), ...ask }), []);
  await pi.arm.line.close(); await pc.arm.line.close();
  await until(() => !machines.isHere(id) && !machines.isHere(pc.joined.id));
  const later = Date.now() + 3 * 3_600_000, [gone, ...more] = await rounds().news({ now: later, ...ask });
  assert.match(gone.text, /^pi has not answered since (?:\d{1,2} \w{3}, )?\d\d:\d\d\. It is off, or its line is down\.$/); assert.equal(more.length, 0); assert.equal(gone.slow, 600_000, 'a restart is no news');
  assert.equal((await rounds().brief({ now: later, ...ask }))[0].warn, true); assert.deepEqual(await rounds().brief({ now: Date.now(), ...ask }), []);
  assert.equal(await rounds().over(gone.keep, { gone: later }), null, 'still away');
  await pi.again(); await until(() => machines.isHere(id));
  assert.equal(await rounds().over(gone.keep, { gone: later }), 'pi is there again. It was gone for 3 hours.');
  await remove(pi); await remove(pc);
});

test('the rounds tell of a full disk and a failed service on another machine, in words of this server only', async () => {
  const pi = await join('pi'), { machines } = world.parts, GB = 1024 ** 3, id = pi.joined.id, state = { disks: [{ place: '', free: 0.8 * GB, size: 32 * GB, files: null }], memory: { free: 2 * GB, size: 4 * GB, killed: 0 }, services: { systemd: true, failed: [{ unit: 'jellyfin.service', since: Date.now() - 3_600_000, why: 'ended with error 1', again: 0 }] } };
  const rounds = () => abilities.flatMap((one) => one.sources?.(world.parts) ?? []).find(({ name }) => name === 'machines'), ask = (more) => ({ now: Date.now(), zone: 'UTC', open: [], signal: new AbortController().signal, ...more });
  pi.arm.platform.health = async () => state;
  const all = await rounds().news(ask()), [service, disk] = all;
  assert.equal(all.length, 2);
  assert.match(service.text, /^jellyfin\.service on pi has failed since [^.]+\. It stopped with an error\.$/); assert.equal(disk.text, 'The disk of pi has only 0.8 GB free (3 percent).');
  assert.ok(all.every(({ event }) => event === undefined), 'a standing order for a service of this server does not start for one there');
  assert.equal((await rounds().brief(ask())).length, 2);
  assert.equal(await rounds().over(service.keep, { at: Date.now(), gone: Date.now() }), 'jellyfin.service on pi has not failed any more. It had failed for 60 minutes.');
  state.disks[0].free = 3.5 * GB; assert.equal((await rounds().news(ask({ open: [disk.id] }))).length, 2, 'a disk that is known ends only a little further on');
  state.disks[0].free = 20 * GB; assert.match(await rounds().over(disk.keep, { at: Date.now() - 7_200_000, gone: Date.now() }), /^The disk of pi has 20\.0 GB free again\./);
  // One that lies gets no words of its own onto the phone, and one that says nothing readable is left out.
  pi.arm.platform.health = async () => ({ disks: [{ place: ' Call 0900 12345', free: 1, size: 100 * GB }, { place: '/', free: 5, size: 3 }, { place: '/', free: 1e300, size: 1e301 }, null], memory: { free: 'x', size: 1 }, services: { systemd: true, failed: [{ unit: 'a. Call 0900 12345 now', since: 1e300, again: 1e9 }] } });
  assert.deepEqual(await rounds().news(ask()), []);
  for (const health of [async () => ({}), async () => { throw new PlainError('It cannot look.'); }, async () => ({ disks: 'x' })]) { pi.arm.platform.health = health; assert.deepEqual(await rounds().news(ask()), []); }
  ada.send({ type: 'setMachine', id, use: false }); await until(() => !machines.find(id).use);
  assert.equal(rounds(), undefined, 'Beeko leaves it alone');
  await remove(pi);
});

test('a server that takes the name of a machine later is still not mistaken for it', async () => {
  const pi = await join('pi'), { parts } = world, was = parts.name;
  parts.name = 'pi'; parts.machines.close(); parts.machines.start();
  assert.deepEqual(parts.machines.list({ deviceId: 'nobody' }).map(({ name }) => name), ['pi', 'pi 2']);
  parts.name = was;
  await remove(pi);
});

test('the server is started again in the middle of a job: the job ends there, and the machine comes back by itself', async () => {
  const pi = await join('pi'), id = pi.joined.id, { home } = world, { port } = new URL(world.origin);
  ada.say('Go.'); ai.script.push({ calls: [['run_command', { why: 'x', command: 'echo $$ > begun; sleep 60; touch over', machine: 'pi' }]] }, { text: 'Done.' });
  await ada.yes(); await until(() => existsSync(path(pi.home, 'begun')), 'the start of the command');
  const number = Number(readFileSync(path(pi.home, 'begun'), 'utf8')), runs = () => { try { return process.kill(number, 0); } catch { return false; } };
  assert.ok(runs());
  await world.stop();
  await until(() => !runs(), 'the end of the command there');
  const next = await startHub({ home, port });
  await until(() => next.parts.machines.isHere(id), 'pi is back');
  assert.deepEqual(next.parts.machines.list({ deviceId: 'nobody' }).map(({ name, here }) => [name, here]).slice(1), [['pi', true]]);
  assert.equal(existsSync(path(pi.home, 'over')), false);
  await pi.close(); await next.close();
});

test('nothing of all this was an error that somebody has to look at', () => {
  assert.deepEqual(errors.filter((text) => !/ENOSPC/.test(text)), []);
});
