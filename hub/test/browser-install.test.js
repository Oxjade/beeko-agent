// Loading the browser: from a small server on 127.0.0.1, with a small zip and a program that only knows its version. Whatever goes wrong, the browser from before stays and nothing half is left.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect, createServer as createLine } from 'node:net';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { Installer } from '../src/browser/install.js';
import { unzip } from '../src/browser/unzip.js';
import versions from '../src/browser/versions.json' with { type: 'json' };
import { newHome, until } from './net-helpers.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), read = (path) => readFileSync(join(root, path), 'utf8');
const skip = process.platform !== 'linux' && 'the browser runs on Linux';
const CUT = 'The download was not complete. Try again.';

/** @param {[name: string, content: string|Buffer, mode?: number][]} files */
function zip(files) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, content, mode = 0o100644] of files) {
    const bytes = Buffer.from(content), packed = deflateRawSync(bytes), label = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50); head.writeUInt16LE(8, 8); head.writeUInt16LE(label.length, 26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(crc32(bytes), 16); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(bytes.length, 24);
    entry.writeUInt16LE(label.length, 28); entry.writeUInt32LE(mode * 65536, 38); entry.writeUInt32LE(at, 42);
    parts.push(head, label, packed); list.push(entry, label); at += 30 + label.length + packed.length;
  }
  const all = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, all, end]);
}
/** A program that says what a browser says when it is asked for its version, or one that ends with this text. */
const program = (says = '') => `#!${process.execPath}\nconst { createReadStream, writeSync } = require('node:fs');\n${says ? `console.error(${JSON.stringify(says)}); process.exit(1);` : `createReadStream(null, { fd: 3 }).on('data', () => writeSync(4, '{"id":1,"result":{"product":"HeadlessChrome/1.0"}}\\0')).on('end', () => process.exit());`}\n`;
const good = (text = 'one', says = '') => zip([['shell/chrome-headless-shell', program(says), 0o100755], ['shell/locales/en.pak', text, 0o100600], ['shell/empty', '']]);

/** What the server hands out, and how. */
let hands = { bytes: good() }, asked = 0;
const server = createServer((request, response) => {
  asked++;
  const { bytes, status = 200, cut, slow, more } = hands;
  response.writeHead(status, { 'content-length': bytes.length + (more ? 1 : 0) });
  if (cut) { response.write(bytes.subarray(0, cut)); setTimeout(() => response.destroy(), 50); } else if (slow) response.write(bytes.subarray(0, slow));
  else response.end(more ? Buffer.concat([bytes, Buffer.from('x')]) : bytes);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const closed = await new Promise((resolve) => { const one = createServer().listen(0, '127.0.0.1', () => { const { port } = one.address(); one.close(() => resolve(port)); }); });
const url = `http://127.0.0.1:${server.address().port}/shell.zip`;
after(() => { server.closeAllConnections(); server.close(); });

const known = (bytes, version = '1.0', more) => ({ version, linux64: { url, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), unpacked: 100_000, ...more } });
const make = (home, bytes, { version, source, ...more } = {}) => new Installer({ home, name: 'atlas', arch: 'x64', service: false, versions: known(bytes, version, source), ...more });
const text = (one) => readFileSync(join(one.folder, 'now/locales/en.pak'), 'utf8');

test('what versions.json holds is complete for both kinds of processor', () => {
  for (const kind of ['linux64', 'linux-arm64']) {
    const { url: from, size, sha256, unpacked } = versions[kind];
    assert.equal(from, `https://storage.googleapis.com/chrome-for-testing-public/${versions.version}/${kind}/chrome-headless-shell-${kind}.zip`);
    assert.match(sha256, /^[\da-f]{64}$/); assert.ok(size > 1e8 && unpacked > 2e8 && size + 2 * unpacked < 700e6);
  }
  assert.ok(versions.how.length > 100);
});

test('the browser is loaded, unpacked for another user, started once, and only then ready', { skip }, async () => {
  const home = newHome(), seen = [], one = make(home, good(), { changed: () => seen.push(one.view()) });
  hands = { bytes: good() };
  assert.deepEqual(await one.look(), { state: 'none' });
  assert.deepEqual(one.place(), { unit: false, program: join(home, 'browser/program/now/chrome-headless-shell'), profile: join(home, 'browser/profile'), files: join(home, 'browser/files') });
  const before = process.umask(0o077); // As in beeko.service.
  try { await Promise.all([one.load(), one.load()]); } finally { process.umask(before); }
  assert.deepEqual(one.view(), { state: 'ready' });
  assert.equal(seen[0].state, 'loading'); assert.equal(seen.at(-1).state, 'ready');
  const mode = (name) => (statSync(join(one.folder, 'now', name)).mode & 0o777).toString(8);
  assert.deepEqual(['.', 'chrome-headless-shell', 'locales', 'locales/en.pak', 'empty'].map(mode), ['755', '755', '755', '644', '644']);
  assert.equal(await one.program(), one.path);
  assert.equal(readdirSync(one.folder).length, 2, 'the browser and the link to it');
  // A newer one takes its place.
  const newer = make(home, good('two'), { version: '2.0' });
  hands = { bytes: good('two') };
  assert.equal(newer.newer, true);
  let old;
  newer.release = async () => { old = text(newer); };
  await newer.load();
  assert.deepEqual([old, text(newer), newer.newer, readdirSync(newer.folder).length], ['one', 'two', false, 2]);
  await newer.remove();
  assert.deepEqual([newer.view(), readdirSync(newer.folder), readdirSync(join(home, 'browser'))], [{ state: 'none' }, [], ['program']]);
});

test('whatever goes wrong, the browser from before stays, nothing half is left, and the sentence says what happened', { skip }, async (t) => {
  const home = newHome(), first = make(home, good());
  hands = { bytes: good() };
  assert.deepEqual(await first.load(), { state: 'ready' });
  const next = good('two'), lead = (name) => zip([['shell/chrome-headless-shell', program(), 0o100755], [name, 'out']]);
  const link = zip([['shell/chrome-headless-shell', program(), 0o100755], ['shell/way', '/etc', 0o120777]]);
  const full = () => new Writable({ write: (part, _, done) => done(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })) });
  const damaged = Buffer.from(next); damaged[60] ^= 1;
  /** @type {[string, any, any, string][]} */
  const cases = [
    ['a wrong sum', { bytes: damaged }, {}, CUT],
    ['one byte more, with the right length in front', { bytes: next, more: true }, {}, CUT],
    ['one byte less', { bytes: next.subarray(0, -1) }, {}, CUT],
    ['cut off', { bytes: next, cut: 200 }, {}, CUT],
    ['the disk is full', { bytes: next }, { save: full }, 'The disk of atlas is full, so nothing was changed. The browser needs 600 MB.'],
    ['too little room', { bytes: next }, { free: async () => 410.9e6 }, 'atlas has 410 MB of disk free, and the browser needs 600.'],
    ['not there any more', { bytes: next, status: 404 }, {}, '127.0.0.1 answered with 404 instead of the browser. Try again later.'],
    ['nobody answers', { bytes: next }, { source: { url: `http://127.0.0.1:${closed}/shell.zip` } }, 'atlas cannot reach 127.0.0.1. Check its connection and try again.'],
    ['a name that leads out', { bytes: lead('shell/../../../out') }, { bytes: lead('shell/../../../out') }, CUT],
    ['a name from the top', { bytes: lead('/tmp/out') }, { bytes: lead('/tmp/out') }, CUT],
    ['a link', { bytes: link }, { bytes: link }, CUT],
    ['more inside than it should hold', { bytes: next }, { source: { unpacked: 10 } }, CUT],
    ['a new one that does not start', { bytes: good('two', 'Illegal instruction') }, { bytes: good('two', 'Illegal instruction') }, 'The new browser does not start on atlas, so the one from before stays.'],
  ];
  for (const [what, how, { bytes = next, ...more }, says] of cases) await t.test(what, async () => {
    hands = how;
    const one = make(home, bytes, { version: '2.0', ...more });
    await one.load();
    assert.deepEqual([one.view(), text(one)], [{ state: 'ready', error: says }, 'one']);
    assert.deepEqual(readdirSync(one.folder).sort(), [readlinkSync(join(one.folder, 'now')), 'now'].sort());
    assert.ok(!existsSync(join(home, 'browser/out')) && !existsSync(join(home, 'out')));
  });
  await t.test('stopped by the person: no error, and another try works', async () => {
    hands = { bytes: next, slow: 300 };
    const one = make(home, next, { version: '2.0' }), count = asked, loading = one.load();
    await until(() => asked > count && one.view().state === 'loading' && readdirSync(one.folder).length === 3);
    one.stop();
    await loading;
    assert.deepEqual([one.view(), text(one), readdirSync(one.folder).length], [{ state: 'ready' }, 'one', 2]);
    hands = { bytes: next };
    await one.load();
    assert.deepEqual([one.view(), text(one)], [{ state: 'ready' }, 'two']);
  });
  await t.test('what a power cut left is gone at the next start, and the browser is not', () => {
    for (const name of ['.new-abc', '3.0-0123abcd']) mkdirSync(join(first.folder, name));
    writeFileSync(join(first.folder, 'mine.txt'), '');
    const one = make(home, next);
    assert.deepEqual([one.there, readdirSync(one.folder).length, existsSync(join(one.folder, 'mine.txt'))], [true, 3, true]);
  });
});

test('a zip is refused for the right reason, before anything lies outside of its folder', async () => {
  const home = newHome(), path = join(home, 'zip'), fine = zip([['a/b.txt', 'one two three'], ['a/c/', ''], ['Grüße.txt', 'Hallo']]);
  const change = (at, value) => { const bytes = Buffer.from(fine); bytes[at < 0 ? bytes.length + at : at] = value; return bytes; };
  const list = fine.readUInt32LE(fine.length - 6);
  for (const [bytes, says] of [[zip([['../out', 'x']]), /leads out/], [zip([['a\\..\\out', 'x']]), /leads out/], [zip([['/out', 'x']]), /leads out/], [zip([['a//b', 'x']]), /leads out/], [zip([['a', '/etc', 0o120777]]), /holds a link/],
    [zip([['a', 'x'.repeat(2000)]]), /more than it should/], [change(list + 8, 1), /do not know/], [change(list + 10, 12), /do not know/], [change(list, 0), /list is damaged/], [change(0, 0), /file in it is damaged/], [change(list + 16, 7), /file in it is damaged/],
    [change(list + 24, 5), /too long/], [fine.subarray(0, 100), /no end/], [change(-4, 9), /cut off/], [Buffer.from('not a zip'), /no end/]]) {
    writeFileSync(path, bytes);
    await assert.rejects(unzip(path, join(home, 'to'), { limit: 1000 }), says);
    rmSync(join(home, 'to'), { recursive: true, force: true });
    assert.deepEqual(readdirSync(home), ['zip']);
  }
  writeFileSync(path, fine);
  await unzip(path, join(home, 'to'), { limit: 1000 });
  assert.deepEqual([readdirSync(join(home, 'to'), { recursive: true }).sort(), readFileSync(join(home, 'to/a/b.txt'), 'utf8')], [['Grüße.txt', 'a', 'a/b.txt', 'a/c'], 'one two three']);
});

test('a browser that does not start is not ready, and the page gets the line that helps', { skip }, async () => {
  const home = newHome(), bytes = good('one', 'FATAL:zygote_host_impl_linux.cc(132)] No usable sandbox! If you are running on Ubuntu 23.10+'), seen = [], one = make(join(home, 'a b'), bytes, { pace: 20, changed: () => seen.push(one.view()) });
  hands = { bytes };
  const { state, error, line } = await one.load();
  assert.deepEqual([state, error], ['old', 'atlas does not let the browser build its sandbox. This line allows it, for this browser only:']);
  assert.match(line, /^sudo sh \S+\/server\/browser\.sh --pc '\/.*\/a b\/browser'$/);
  assert.doesNotMatch(readFileSync(new URL('../src/browser/install.js', import.meta.url), 'utf8'), /['"]--no-sandbox/);
  // The line was typed: now it starts, and the page learns of it.
  rmSync(one.path); writeFileSync(one.path, program()); chmodSync(one.path, 0o755);
  await until(() => seen.at(-1).state === 'ready', 'the page learns of it by itself, right after loading too');
  one.close();
  for (const [other, says] of [[{ arch: 'arm' }, /kind of processor/], [{ system: 'darwin' }, /only on Linux/]]) assert.match((await make(newHome(), bytes, other).look()).error, says);
});

test('as a service: the one line until the server is ready, then the browser behind the socket', { skip }, async () => {
  const base = newHome(), socket = join(base, 'line'), seen = [], unit = { base, socket, guard: join(base, 'guard') };
  const bytes = good(), one = make('/nowhere', bytes, { service: true, unit, patience: 1000, changed: () => seen.push(one.view()) });
  hands = { bytes };
  assert.deepEqual(await one.look(), { state: 'old', line: 'sudo beeko browser' });
  await one.load();
  assert.deepEqual(one.view(), { state: 'old', line: 'sudo beeko browser' }, 'nothing is loaded before the server is ready');
  // What browser.sh makes. The page finds out by itself.
  let empty = 0, starts = true, drops = 0;
  const lines = createLine((line) => { if (!one.there) { empty++; return line.destroy(); } if (drops) { drops--; return line.destroy(); } line.on('error', () => {}).on('data', () => (starts ? line.write('{"id":1,"result":{"product":"HeadlessChrome/1.0"}}\0') : line.destroy())); });
  mkdirSync(join(base, 'files')); mkdirSync(join(base, 'program'));
  await new Promise((resolve) => lines.listen(socket, resolve));
  after(() => lines.close());
  await until(() => seen.at(-1).state === 'none', 'the page learns that the line was typed');
  assert.deepEqual(one.place(), { unit: true, socket, guard: unit.guard, files: join(base, 'files') });
  await one.load();
  assert.deepEqual(one.view(), { state: 'ready' });
  // The browser of a moment ago is still closing, so systemd drops the first line.
  drops = 2;
  const line = await one.program();
  assert.deepEqual([drops, line.destroyed], [0, false]);
  const next = new Promise((resolve) => line.once('data', resolve));
  line.write('x');
  assert.match(String(await next), /HeadlessChrome/, 'the line goes on for whoever takes it');
  line.destroy();
  starts = false;
  assert.match((await one.look({ prove: true })).error, /does not start on atlas/);
  assert.equal(one.view().line, "sudo journalctl -n 20 -u 'beeko-browser@*'");
  starts = true;
  assert.deepEqual(await one.look(), { state: 'ready' });
  await one.remove();
  assert.deepEqual([one.view(), empty], [{ state: 'none' }, 1], 'the browser is asked for once more, so that its user empties the profile');
  one.close();
});

test('with Docker: the browser is a container of its own', { skip }, async () => {
  const DOCKER = { state: 'old', error: 'With Docker, the browser is a container of its own. Start it on the server:', line: 'docker compose --profile browser up -d' };
  const base = newHome(), socket = join(base, 'line'), one = new Installer({ home: '/nowhere', container: true, service: true, system: 'linux', arch: 'x64', patience: 0, unit: { base, socket } });
  assert.deepEqual(await one.look(), DOCKER);
  // It ended without a chance to take its socket away: the file is there, and nobody listens.
  await new Promise((resolve, reject) => spawn(process.execPath, ['-e', `require('net').createServer().listen(${JSON.stringify(socket)}, () => process.kill(process.pid, 'SIGKILL'))`]).on('exit', resolve).on('error', reject));
  assert.ok(existsSync(socket));
  mkdirSync(join(base, 'program/now'), { recursive: true }); writeFileSync(one.path, '');
  assert.deepEqual(await one.look({ prove: true }), DOCKER);
  one.close();
});

test('in its container: one line is one browser, nothing of it is left when the line ends, and the socket goes with the container', { skip }, async () => {
  const home = newHome(), socket = join(home, 'line'), scratch = join(home, 'tmp'), log = join(home, 'log'), start = join(home, 'start.sh');
  mkdirSync(scratch); writeFileSync(log, '');
  // Stands in the place of start.sh: something beside the browser that does not end by itself, and a browser that ends with its line.
  writeFileSync(start, `ls -A "${scratch}" >> "${log}"; touch "${scratch}/left"; sleep 1000 < /dev/null & echo "$!" >> "${log}"\nexec "$1" -e "require('net'); const s = new (require('net').Socket)({ fd: 0 }); s.on('data', (d) => s.write('heard ' + d)).on('end', () => process.exit())"\n`);
  const host = spawn(process.execPath, [join(root, 'server/browser/listen.js'), socket, start, scratch], { stdio: ['ignore', 'ignore', 'inherit'] });
  after(() => host.kill('SIGKILL'));
  await until(() => existsSync(socket), 'it listens');
  assert.equal(statSync(socket).mode & 0o777, 0o770, 'the group may ask, nobody else');
  const line = () => new Promise((resolve, reject) => { const one = connect(socket, () => resolve(one)).once('error', reject); });
  const says = (one, word) => new Promise((resolve) => { one.once('data', (part) => resolve(String(part))).once('close', () => resolve('')); one.write(word); });
  const first = await line();
  assert.equal(await says(first, 'hello'), 'heard hello');
  assert.equal(await says(await line(), 'and me?').catch(() => ''), '', 'no second one in the same profile');
  const beside = Number(readFileSync(log, 'utf8').trim()), runs = () => { try { process.kill(beside, 0); return true; } catch { return false; } };
  assert.ok(runs());
  first.destroy();
  await until(() => !runs(), 'what ran beside the browser has ended too');
  let next;
  await until(async () => { next = await line(); return await says(next, 'again') === 'heard again'; }, 'the next one starts');
  assert.match(readFileSync(log, 'utf8'), /^\d+\n\d+\n$/, 'in an empty folder');
  host.kill('SIGTERM');
  await new Promise((resolve) => host.on('exit', resolve));
  assert.ok(!existsSync(socket));
  next.destroy();
});

test('the container and the service hold the browser in the same place, with the same rules, and never without its sandbox', () => {
  const unit = read('server/beeko-browser@.service'), compose = read('compose.yaml'), own = compose.slice(compose.indexOf('\n  browser:'), compose.indexOf('\nvolumes:')), { defaultAction, syscalls } = JSON.parse(read('server/browser/seccomp.json'));
  for (const path of ['server/browser/start.sh', 'server/browser/listen.js', 'server/beeko-browser@.service', 'server/browser/Dockerfile', 'compose.yaml']) assert.doesNotMatch(read(path).replace(/^\s*#.*$/gm, ''), /no-sandbox|unconfined|remote-debugging-port/, path);
  for (const line of ['network_mode: none', 'read_only: true', 'cap_drop: [ALL]', 'no-new-privileges:true', 'seccomp:server/browser/seccomp.json', 'beeko-browser-program:/var/lib/beeko-browser/program:ro']) assert.ok(own.includes(line), line);
  assert.doesNotMatch(own, /beeko-data|ports:|environment:/, 'nothing of Beeko goes in');
  assert.equal(defaultAction, 'SCMP_ACT_ERRNO');
  const rule = (name) => syscalls.filter(({ names, action }) => names.includes(name) && action === 'SCMP_ACT_ALLOW');
  for (const name of /SystemCallFilter=~@keyring (.*)/.exec(unit)[1].split(' ').concat('mount', 'ptrace', 'bpf', 'setns', 'clone3', 'keyctl', 'perf_event_open', 'init_module', 'reboot')) assert.deepEqual(rule(name), [], name);
  assert.match(unit, /\nRestrictNamespaces=user pid net\n/);
  const mask = { index: 0, value: 0x00020000 + 0x02000000 + 0x04000000 + 0x08000000, valueTwo: 0, op: 'SCMP_CMP_MASKED_EQ' }; // mount, cgroup, uts and ipc
  for (const name of ['clone', 'unshare']) assert.deepEqual(rule(name).map(({ args }) => args), [[mask]], name);
  assert.equal(rule('socket').length, 4);
  // The two containers share folders, so both have to mean the same user and group by a number.
  const ids = (path) => [...read(path).matchAll(/--gid (\d+)/g)].map(([, id]) => id);
  assert.deepEqual([...new Set([...ids('server/Dockerfile'), ...ids('server/browser/Dockerfile')])], ['4748']);
});
