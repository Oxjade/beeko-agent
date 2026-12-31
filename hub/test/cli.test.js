// The command beeko and the program itself, as real processes: pairing over SSH, phones, other users, broken answers and what the log holds.
import assert from 'node:assert/strict';
import { chmodSync, chownSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pair } from '../../shared/connection.js';
import { openControl } from '../src/control.js';
import { startHub } from '../src/start.js';
import { Store } from '../src/store.js';
import { fakeClock, fakePlatform, freePort, phone, testNet } from './helpers.js';
import { at, CLI, fakeNetwork, LOOP, MAIN, newHome, pause, runs, starts, until } from './net-helpers.js';

const skip = process.platform === 'win32' && 'Windows has no such sockets';
const root = process.getuid?.() === 0;
const running = new Set();
after(async () => { for (const one of running) await one.stop(); });
const LINK = /https?:\/\/\S+#pair=[\w-]+\.[\w-]+/;

/** Beeko as a service starts it: no terminal. */
async function service(env = {}) {
  const home = newHome(), folder = join(home, 'data'), all = { HOME: home, BEEKO_HOME: folder, BEEKO_PORT: await freePort(), BEEKO_ADDRESS: '127.0.0.1', BEEKO_NAME: 'atlas', ...env };
  const one = starts(MAIN, all);
  await one.says(/To connect a phone|Choose one way|waits for it/);
  return { ...one, folder, env: all, beeko: (...args) => runs([...CLI, ...args], all), waits: (...args) => starts([...CLI, ...args], all) };
}
/** Beeko inside this test, with its socket. */
async function here(options = {}) {
  const home = newHome(), store = new Store(join(home, 'data'));
  let control;
  const beeko = await startHub({ port: 0, address: '127.0.0.1', store, home, name: 'atlas', net: testNet, platform: fakePlatform(), network: fakeNetwork({ ...LOOP, eth0: at('203.0.113.10') }), onEvent: (event) => control?.event(event), ...options });
  running.add(beeko);
  control = await openControl(beeko);
  const env = { HOME: home, BEEKO_HOME: beeko.folder };
  return { ...beeko, control, store, home, path: join(beeko.folder, 'control.sock'), beeko: (...args) => runs([...CLI, ...args], env), waits: (...args) => starts([...CLI, ...args], env), stop: async () => { control.close(); await beeko.stop(); } };
}

test('pairing over SSH while the service runs: the command names the phone, and phones, remove and status work', { skip }, async () => {
  const one = await service(), waiting = one.waits('pair');
  const [link] = await waiting.says(LINK);
  assert.match(waiting.all(), /Scan this with your phone's camera\. Your phone must be in the same network or VPN\.\n\n[\s█▀▄]+\nThis code works once and lasts 10 minutes\. Anyone who scans it can use Beeko on atlas\.\n/);
  const mine = phone(await pair(link, 'iPhone'));
  assert.equal(await waiting.ended, 0);
  assert.match(waiting.all(), /\nConnected: iPhone\.\n$/);
  await mine.until('ready');
  const { out } = await one.beeko('phones'), [, id] = /^(\S+) {2}iPhone {2}paired \d{4}-\d\d-\d\d \d\d:\d\d {2}connected now\n\nTo remove one: npm run remove -- <id>\n$/.exec(out);
  assert.equal(id, mine.saved.deviceId);

  const status = await one.beeko('status');
  assert.deepEqual([status.code, status.out.split('\n').slice(1)], [0, [`Phones reach it at http://127.0.0.1:${one.env.BEEKO_PORT}. It listens on 127.0.0.1:${one.env.BEEKO_PORT}.`, 'Phones: 1 paired, 1 connected now.', 'AI service: none yet. Choose one in the app.', `Data: ${one.folder}`, '']]);
  assert.match(status.out, /^Beeko [\d.]+ has been running on atlas since \d{4}-/);
  const facts = JSON.parse((await one.beeko('status', '--json')).out);
  assert.deepEqual([facts.name, facts.way.mode, facts.phones, facts.container], ['atlas', 'address', { paired: 1, connected: 1 }, false]);
  assert.doesNotMatch(JSON.stringify(facts), /pair=|"key"/);
  assert.deepEqual(await one.beeko('status', '--quiet'), { code: 0, out: '', problem: '' });

  assert.deepEqual([(await one.beeko('remove', 'nobody')).problem, (await one.beeko('remove', id.slice(0, 3))).code], ['No paired phone has that id.\n', 1]);
  assert.deepEqual(await one.beeko('remove', id.slice(0, 4)), { code: 0, out: 'Removed. iPhone can no longer use Beeko.\n', problem: '' });
  await mine.link('denied');
  assert.match((await one.beeko('phones')).out, /^No phones are paired yet\. To pair one: npm run pair\n$/);
  mine.close();

  assert.equal(await one.end(), 0);
  assert.doesNotMatch(one.all(), /pair=|█/); // Others can read a log.
  assert.match(one.all(), /\nTo connect a phone: npm run pair\n/);
  for (const job of ['status', 'pair', 'phones']) if (job !== 'phones') assert.deepEqual(await one.beeko(job), { code: 3, out: '', problem: 'Beeko is not running. Start it first: npm start\n' });
  assert.deepEqual(await one.beeko('status', '--quiet'), { code: 3, out: '', problem: '' });
});

test('what the AI gets: the command shows it with the settings of the service, and changes nothing', { skip }, async () => {
  const one = await service({ BEEKO_SERVICE: 'beeko', BEEKO_MAY: 'restart lab-web.service' });
  writeFileSync(join(one.folder, 'memory.md'), '- 2026-12-24 The wiki\u001b[2J uses port 8080. {wiki}\n');
  const files = readdirSync(one.folder), { code, out } = await one.beeko('prompt');
  assert.equal(code, 0);
  for (const part of [/^You are Beeko, .* You run on their \w+ atlas,/, /You are not root.*systemctl restart lab-web\.service/, /The wiki.* uses port 8080/, /"name": "run_command"/, /\n *\d+ {2}tools, as sent\n$/]) assert.match(out, part);
  assert.doesNotMatch(out.replaceAll('\n', ''), /\p{C}/u);
  assert.deepEqual(readdirSync(one.folder), files);
  assert.equal(await one.end(), 0);
  assert.match((await one.beeko('prompt')).problem, /^Beeko is not running\./);
});

test('a code ends with the command, with a newer code, with its time and with Beeko', { skip }, async () => {
  const clock = fakeClock(), one = await here({ clock });
  const stopped = one.waits('pair'), [first] = await stopped.says(LINK);
  await stopped.end('SIGINT');
  await until(() => pair(first, 'Late').then(() => { throw new Error('It still works.'); }, (error) => /already used/.test(error.message)));

  const old = one.waits('pair');
  await old.says(LINK);
  const link = (await one.beeko('pair', '--link')).out.trim();
  assert.equal(await old.ended, 1);
  assert.match(old.all(), /Another code was made, so this one no longer works\.\n$/);
  await pause(200);
  assert.ok((await pair(link, 'By link')).key); // It outlives its command.

  const late = one.waits('pair');
  await late.says(LINK);
  await clock.advance(10 * 60_000);
  assert.equal(await late.ended, 1);
  assert.match(late.all(), /The code has run out\. For a new one: npm run pair\n$/);

  const last = one.waits('pair');
  await last.says(LINK);
  one.control.event({ type: 'code' }); // Somebody pressed Enter in the terminal of Beeko.
  assert.equal(await last.ended, 1);
  // The phone that is paired already hears of each code.
  assert.equal(one.hub.parts.log.chat().messages.filter((message) => message.text === 'A pairing code was made on atlas.').length, 2);
  await one.stop();
});

test('a server without a safe way: it can be seen over a line with ssh at once, and how phones get there stands in the status', { skip }, async () => {
  const one = await here({ address: undefined });
  const { code, out } = await one.beeko('pair', '--link');
  assert.equal(code, 0); assert.match(out, /^http:\/\/127\.0\.0\.1:\d+\/#pair=\S+\n$/, 'the link leads only to this server itself');
  const { out: is } = await one.beeko('status');
  assert.match(is, /has a public address.*\n1\. .*BEEKO_URL=.*\n2\. .*BEEKO_ADDRESS=/);
  await one.stop();
});

test('another user of the server gets nothing, and root leaves no files behind', { skip: skip || (!root && 'only root can play another user') }, async () => {
  // Beeko runs as nobody here, and its code lies where nobody can read it.
  const home = newHome(), code = join(home, 'code'), from = fileURLToPath(new URL('../..', import.meta.url)), folder = join(home, 'data'), port = await freePort();
  mkdirSync(join(code, 'hub'), { recursive: true });
  for (const part of ['shared', 'brand.json', 'package.json', 'hub/src', 'hub/skills', 'hub/package.json', ...['ws', 'tweetnacl', 'qrcode-terminal'].map((name) => `node_modules/${name}`)]) cpSync(join(from, part), join(code, part), { recursive: true });
  mkdirSync(folder);
  chownSync(folder, 65534, 65534);
  chmodSync(home, 0o755);
  const as = (user, ...args) => ['setpriv', '--reuid', user, '--regid', user, '--clear-groups', process.execPath, '--disable-warning=ExperimentalWarning', join(code, 'hub', 'src', args[0]), ...args.slice(1)];
  const env = { HOME: home, BEEKO_HOME: folder, BEEKO_PORT: port, BEEKO_ADDRESS: '127.0.0.1', BEEKO_NAME: 'atlas', BEEKO_SERVICE: 'beeko', BEEKO_ALLOW_ROOT: '' };
  const one = starts(as('65534', 'main.js'), env);
  await one.says(/To connect a phone: sudo beeko pair\n/);
  for (const mode of [0o700, 0o711]) { // Also when the folder was opened by mistake.
    chmodSync(folder, mode);
    for (const args of [['pair'], ['pair', '--link'], ['phones'], ['remove', 'abcd'], ['status']]) {
      const { code, out, problem } = await runs(as('4711', 'cli.js', ...args), env);
      assert.deepEqual([code, out, problem], [1, '', `Beeko runs as the user beeko. Try: sudo beeko ${args.join(' ')}\n`]);
    }
  }
  const link = (await runs([...CLI, 'pair', '--link'], env)).out.trim();
  assert.match(link, LINK);
  const { deviceId } = await pair(link, 'iPhone');
  assert.match((await runs([...CLI, 'phones'], env)).out, /iPhone/);
  assert.equal((await runs([...CLI, 'remove', deviceId], env)).code, 0);
  assert.equal(await one.end(), 0);
  assert.equal((await runs([...CLI, 'phones'], env)).problem, 'Beeko is not running. Start it first: sudo systemctl start beeko\n');
  assert.deepEqual(readdirSync(folder).filter((name) => statSync(join(folder, name)).uid !== 65534), []);
});

test('names from a phone, and answers of something that is not Beeko, cannot do anything to a terminal', { skip }, async () => {
  const one = await here(), saved = await pair((await one.beeko('pair', '--link')).out.trim(), 'iPhone');
  one.store.renameDevice(saved.deviceId, '\u001b]0;x\u0007\u001b[2J\u009b31mEvil\u202e\nroot');
  for (const args of [['phones'], ['status', '--json'], ['remove', saved.deviceId]]) assert.doesNotMatch((await one.beeko(...args)).out.replaceAll('\n', ''), /\p{C}/u);
  await one.stop();

  const folder = join(newHome(), 'data'), path = join(folder, 'control.sock');
  mkdirSync(folder);
  const ask = (answer, ...args) => new Promise((resolve) => {
    const server = createServer((socket) => { socket.on('error', () => {}).resume(); answer(socket); }).listen(path, async () => { const began = Date.now(), result = await runs([...CLI, ...args], { BEEKO_HOME: folder }); server.close(); rmSync(path, { force: true }); resolve({ ...result, ms: Date.now() - began }); });
  });
  for (const [answer, args] of [
    [(socket) => { const more = () => { while (!socket.destroyed && socket.write('x'.repeat(100_000))); }; socket.on('drain', more); more(); }, ['status']],
    [() => {}, ['status']], [() => {}, ['pair']], [(socket) => socket.end(), ['phones']], [(socket) => socket.end('\u001b[2J no json\n'), ['status']], [(socket) => socket.end('{"ok":true}\n'), ['status']], [(socket) => socket.end('null\n'), ['pair']],
    [(socket) => socket.end(`{"ok":true,"way":{"mode":"url","at":"\\u001b[2J","listens":[]},"phones":{},"since":0}\n`), ['status']],
  ]) {
    const { code, out, problem, ms } = await ask(answer, ...args);
    assert.doesNotMatch((out + problem).replaceAll('\n', ''), /\p{C}/u);
    assert.doesNotMatch(problem, /\n\s+at /); // Said in a sentence.
    if (!out) assert.ok(code === 1 && problem.length > 10, problem);
    assert.ok(ms < 15_000, `${ms} ms`); // It waits for 5 seconds.
  }
});

test('requests that are broken, too long, or too many: Beeko lives, and the command works', { skip }, async () => {
  const one = await here();
  const ask = (text) => new Promise((resolve) => { let answer = ''; const socket = connect(one.path, () => socket.write(text)); socket.on('data', (data) => { answer += data; }).on('error', () => {}).on('close', () => resolve(answer.trim())); });
  assert.deepEqual(await Promise.all(['no json\n', '"x"\n', 'null\n', '{"do":"constructor"}\n', '{"do":"__proto__"}\n', '{"do":["status"]}x\n', 'x'.repeat(5000), `{"do":"status","x":"${'x'.repeat(5000)}"}\n`].map(ask)).then((all) => all.map((text) => JSON.parse(text).ok)), Array(8).fill(false));
  assert.equal(JSON.parse(await ask('{"do":"remove"}\n')).why, 'unknown');
  assert.equal(JSON.parse(await ask('{"do":"remove","id":{"length":99}}\n')).why, 'unknown');
  const began = Date.now();
  assert.equal(await ask('{"do":"sta'), ''); // Cut after 5 seconds.
  assert.ok(Date.now() - began < 12_000);
  await Promise.all(Array.from({ length: 50 }, () => ask('{"do":"status"}\n')));
  assert.equal((await one.beeko('status')).code, 0);
  await one.stop();
});

test('what a crash left behind does not matter, and a second copy leaves the socket of the first alone', { skip }, async () => {
  const one = await service();
  assert.equal(statSync(join(one.folder, 'control.sock')).mode & 0o777, 0o600);
  const second = await runs(MAIN, { ...one.env, BEEKO_PORT: await freePort() });
  assert.deepEqual([second.code, /already running on atlas/.test(second.problem)], [1, true]);
  assert.equal((await one.beeko('status')).code, 0);
  await one.end('SIGKILL');
  assert.ok(existsSync(join(one.folder, 'control.sock')));
  assert.equal((await one.beeko('status')).code, 3);
  assert.match((await one.beeko('phones')).out, /No phones are paired yet/); // The same user can still look at the files.
  const next = starts(MAIN, one.env);
  await next.says(/To connect a phone/);
  assert.equal((await one.beeko('status')).code, 0);
  await next.end('SIGKILL');
  rmSync(join(one.folder, 'control.sock'));
  writeFileSync(join(one.folder, 'control.sock'), 'a file');
  const last = starts(MAIN, one.env);
  await last.says(/To connect a phone/);
  assert.equal((await one.beeko('status')).code, 0);
  await last.end();
  // A path that is too long for a socket: Beeko runs without one, and says so.
  const long = await service({ BEEKO_HOME: join(newHome(), 'x'.repeat(100)) });
  await long.says(/The command beeko cannot reach this copy, because the path of its data folder is too long/);
  await long.end();
});

test('in a terminal the code is printed, and Enter makes a new one', { skip: skip || (!existsSync('/usr/bin/script') && 'there is no script to play a terminal') }, async () => {
  const home = newHome(), port = await freePort();
  const one = starts(['script', '-qec', MAIN.map((part) => `'${part}'`).join(' '), '/dev/null'], { HOME: home, BEEKO_HOME: join(home, 'data'), BEEKO_PORT: port, BEEKO_ADDRESS: '127.0.0.1', BEEKO_NAME: 'atlas' });
  await one.says(/Press Enter/);
  const lines = () => one.all().replaceAll('\r', ''), first = LINK.exec(lines())[0];
  assert.match(lines(), /Beeko is running on atlas\. Its data stays in .*data\n\nScan this with your phone's camera\./);
  assert.doesNotMatch(lines(), /To connect a phone|Phones reach it/);
  one.program.stdin.write('\n');
  const second = await until(() => { const all = lines().match(new RegExp(LINK, 'g')); return all.length > 1 && all.at(-1) !== first && all.at(-1); });
  await assert.rejects(pair(first, 'Old'), /already used/);
  const mine = phone(await pair(second, 'Pocket'));
  await one.says(/A new phone can now use Beeko: Pocket\./);
  mine.close();
  await one.end();
});

test('starting as root or with a wrong setting ends with 78, so that a service does not try again', { skip }, async () => {
  const home = newHome(), port = await freePort(), env = { HOME: home, BEEKO_HOME: join(home, 'data'), BEEKO_PORT: port };
  if (root) for (const program of [MAIN, [...CLI, 'start']]) {
    const { code, out, problem } = await runs(program, { ...env, BEEKO_ALLOW_ROOT: '' });
    assert.deepEqual([code, out], [78, '']);
    assert.match(problem, /^Beeko does not run as root, .* sudo sh server\/install\.sh\n$/);
    assert.ok(!existsSync(env.BEEKO_HOME));
  }
  for (const [wrong, says] of [[{ BEEKO_URL: 'http://a.example' }, /^BEEKO_URL must begin/], [{ BEEKO_ADDRESS: '203.0.113.10' }, /^BEEKO_ADDRESS is a public/], [{ BEEKO_URL: 'https://a.example', BEEKO_PROXY: 'x' }, /^BEEKO_PROXY/], [{ BEEKO_PORT: '0' }, /^BEEKO_PORT/]]) {
    for (const program of [MAIN, [...CLI, 'check']]) {
      const { code, problem } = await runs(program, { ...env, ...wrong });
      assert.equal(code, 78);
      assert.match(problem, says);
      assert.equal(problem.trim().split('\n').length, 1);
    }
  }
  assert.ok(!existsSync(join(home, 'data')));
  assert.deepEqual(await runs([...CLI, 'check'], { ...env, BEEKO_URL: 'https://a.example' }), { code: 0, out: 'The settings are fine. Phones will reach Beeko at https://a.example\n', problem: '' });
  assert.deepEqual(await runs([...CLI, 'browser'], env), { code: 1, out: '', problem: 'Beeko does not run as a service here. Load the browser from your phone: Connections, then Browser.\n' });
  assert.deepEqual([(await runs([...CLI, 'nonsense'])).code, (await runs([...CLI, '--help'])).code, (await runs([...CLI, 'constructor'])).code], [1, 0, 1]);
});

test('systemd hears that Beeko is ready only once the port answers', { skip: skip || (!existsSync('/usr/bin/systemd-notify') && 'systemd-notify is not here') }, async () => {
  // A small program in place of systemd-notify, because Node.js cannot open the kind of socket that systemd listens on.
  const home = newHome(), port = await freePort(), bin = join(home, 'bin'), said = join(home, 'said');
  mkdirSync(bin);
  writeFileSync(join(bin, 'systemd-notify'), `#!/bin/sh\n{ printf '%s\\n' "$@"; '${process.execPath}' -e 'fetch("http://127.0.0.1:${port}/alive").then((r) => r.text()).then(console.log, () => console.log("nothing"))'; echo end; } > '${said}'\n`, { mode: 0o755 });
  const one = starts(MAIN, { HOME: home, BEEKO_HOME: join(home, 'data'), BEEKO_PORT: port, BEEKO_ADDRESS: '127.0.0.1', NOTIFY_SOCKET: '/nowhere', PATH: `${bin}:${process.env.PATH}` });
  await until(() => existsSync(said) && /end\n$/.test(readFileSync(said, 'utf8')));
  assert.deepEqual(readFileSync(said, 'utf8').split('\n').slice(0, 4), ['--ready', `--status=Phones reach it at http://127.0.0.1:${port}. It listens on 127.0.0.1:${port}.`, 'ok', 'end']);
  await one.end();
});
