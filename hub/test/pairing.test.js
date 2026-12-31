// The connection: pairing, encryption, removed phones, checks on messages, and the files the hub serves.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket as RawSocket } from 'ws';
import { pair } from '../../shared/connection.js';
import { checkFromPhone } from '../../shared/from-phone.js';
import { Channel, freshKey, MAX_TEXT, open, parsePairLink, randomId, seal, sharedKey, updateNote, VERSION } from '../../shared/protocol.js';
import { Store } from '../src/store.js';
import { fakeAI, fakeClock, freePort, phone, readyPhone, startHub } from './helpers.js';

let ai;
let world;
before(async () => { ai = await fakeAI(); world = await startHub(); });
after(() => { ai.close(); world.close(); });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a sealed message cannot be read with another key, changed, repeated or reflected', () => {
  const key = new Uint8Array(32).fill(1);
  const box = seal(key, { a: 1 });
  assert.deepEqual(open(key, box), { a: 1 });
  assert.equal(open(new Uint8Array(32).fill(2), box), null);
  assert.equal(open(key, box.slice(0, -4) + 'AAAA'), null);
  const hub = new Channel(key, 'hub');
  const mobile = new Channel(key, 'phone');
  const first = JSON.parse(hub.seal({ x: 1 })).box;
  assert.equal(new Channel(key, 'hub').open(first), null);
  assert.deepEqual(mobile.open(first), { x: 1 });
  assert.equal(mobile.open(first), null);
});

test('a pairing code works once, and a newer code replaces it', async () => {
  const old = world.link();
  const link = world.link();
  await assert.rejects(pair(old, 'Phone'), /already used or has run out/);
  const saved = await pair(link, 'Phone');
  assert.equal(saved.hubName, 'Test PC');
  await assert.rejects(pair(link, 'Phone'), /already used or has run out/);
  await assert.rejects(pair('https://example.com', 'Phone'), /not a pairing code/);
});

test('knowing the code id without its secret does not pair or use up the code', async () => {
  const link = world.link();
  const wrong = link.replace(parsePairLink(link).secret, randomId(32));
  await assert.rejects(pair(wrong, 'Phone'), /already used or has run out/);
  await pair(link, 'Phone');
});

test('a phone with the wrong key learns nothing and cannot send', async () => {
  const saved = await pair(world.link(), 'Phone');
  const intruder = phone({ ...saved, key: randomId(32) });
  await pause(200);
  assert.equal(intruder.seen.length, 0);
  assert.ok(!intruder.links.includes('online'));
  intruder.close();
});

/** Connections that never sign in, as raw sockets. tail is sent in the same piece as the request. */
function strangers(own, count, tail = Buffer.alloc(0)) {
  const { port } = new URL(own.origin);
  const head = Buffer.from('GET /connect HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
  return Array.from({ length: count }, () => {
    const socket = connect(port, '127.0.0.1');
    socket.on('error', () => {}).on('close', () => { socket.gone = true; });
    socket.resume().write(Buffer.concat([head, tail]));
    return socket;
  });
}

test('connections that do not sign in are limited, cannot end the hub, and do not keep a phone out', async () => {
  const own = await startHub();
  const saved = await pair(own.link(), 'Phone');
  const waiting = strangers(own, 60);
  const left = () => waiting.filter((socket) => !socket.gone).length;
  for (let i = 0; i < 100 && left() > 8; i++) await pause(50); // A busy computer needs a while.
  await pause(200);
  assert.equal(left(), 8); // From one address.
  strangers(own, 5, Buffer.alloc(5, 0xff)); // Refused, and with a broken message right behind the request.
  await pause(200);
  for (const socket of waiting) socket.destroy();
  await pause(50);
  // Someone who only knows the id of the phone is let go at once, and is told nothing.
  const intruders = Array.from({ length: 20 }, () => phone({ ...saved, key: randomId(32) }));
  await pause(200);
  assert.deepEqual([own.parts.connected(), intruders.flatMap((one) => one.seen)], [[], []]);
  const mine = phone(saved);
  await mine.link('online');
  assert.equal(own.parts.connected().length, 1);
  for (const one of [mine, ...intruders]) one.close();
  own.close();
});

test('the command removes a phone while that phone keeps connecting', async () => {
  const own = await startHub();
  const [owner, stolen] = [await pair(own.link(), 'Owner'), await pair(own.link(), 'Stolen')];
  let going = true;
  // The hub notes when it saw the phone. That must never write the list of phones, which another program is changing.
  const saw = () => { if (!going) return; own.store.sawDevice(stolen.deviceId, Date.now()); setImmediate(saw); };
  saw();
  const said = await new Promise((resolve) => execFile(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname, 'remove', stolen.deviceId], { env: { ...process.env, BEEKO_HOME: own.folder } }, (error, out) => resolve(out)));
  going = false;
  assert.match(said, /^Removed\./);
  assert.deepEqual(own.store.devices().map((device) => device.id), [owner.deviceId]);
  const list = readFileSync(join(own.folder, 'devices.json'), 'utf8');
  own.store.sawDevice(owner.deviceId, 5);
  assert.deepEqual([own.store.device(owner.deviceId).lastSeen, readFileSync(join(own.folder, 'devices.json'), 'utf8')], [5, list]);
  own.close();
});

test('a damaged file is named at the start, and while the hub runs it is said once', async () => {
  const own = await startHub();
  const notices = [];
  own.hub.onNotice = (text) => notices.push(text);
  const saved = await pair(own.link(), 'Phone');
  notices.length = 0;
  writeFileSync(join(own.folder, 'model.json'), '{"model": ');
  const one = phone(saved);
  await one.link('offline');
  one.connection.wake();
  await pause(100);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /model\.json is damaged\. Fix it, or move it away/);
  assert.deepEqual(own.parts.connected(), []);
  own.stop();
  one.close();
  const port = await freePort();
  for (const [name, text, env] of [['model.json', '{"model": '], ['devices.json', 'null'], ['beeko.db', 'not a database'.repeat(100)], ['', '', { BEEKO_PORT: 'x' }], ['', '', { BEEKO_PORT: '70000' }]]) {
    const folder = mkdtempSync(join(tmpdir(), 'beeko-damaged-'));
    if (name) writeFileSync(join(folder, name), text);
    const { code, problem } = await new Promise((resolve) => execFile(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('../src/main.js', import.meta.url).pathname],
      { env: { ...process.env, BEEKO_ALLOW_ROOT: '1', BEEKO_HOME: folder, BEEKO_PORT: port, ...env }, timeout: 8000 }, (error, out, problem) => resolve({ code: error?.code, problem })));
    assert.equal(code, name ? 1 : 78, name);
    assert.match(problem, name ? new RegExp(`^Could not start: [^\n]*${name.replace('.', '\\.')} [^\n]+\n$`) : /^BEEKO_PORT must be a number from 1 to 65535\.\n$/);
    rmSync(folder, { recursive: true });
  }
  own.close();
});

test('nothing private crosses the network in the open', async () => {
  const one = await readyPhone(world, ai);
  const socket = new RawSocket(world.origin.replace('http', 'ws') + '/connect');
  const frames = [];
  socket.on('message', (data) => {
    frames.push(String(data));
    if (frames.length > 1) return;
    const mine = freshKey();
    const channel = new Channel(sharedKey(one.saved.key, mine, JSON.parse(frames[0]).key, 'phone'), 'phone');
    const hello = JSON.stringify({ t: 'hello', device: one.saved.deviceId, key: mine.half, box: JSON.parse(channel.seal({ type: 'hello' })).box });
    frames.push(hello);
    socket.send(hello);
  });
  await pause(200);
  assert.equal(frames.length, 3);
  assert.doesNotMatch(frames.join(), /Test PC|sk-good|fake/);
  socket.close();
  one.close();
});

test('removing a phone cuts it off straight away', async () => {
  const one = await readyPhone(world, ai, 'Lost phone');
  new Store(world.folder).removeDevice(one.saved.deviceId); // As the command does, from another process.
  const before = ai.calls.length;
  one.say('Still here?');
  await one.link('denied');
  assert.equal(ai.calls.length, before);
  one.close();
});

test('a removed phone gets nothing more, although its connection was open and silent', async () => {
  const clock = fakeClock();
  const own = await startHub({ clock });
  const lost = await readyPhone(own);
  const other = await readyPhone(own);
  // From another process: found by the check every 5 seconds.
  new Store(own.folder).removeDevice(lost.saved.deviceId);
  await clock.advance(5000);
  own.hub.say({ text: 'Private' });
  await other.until('message', ({ message }) => message.text === 'Private');
  await lost.link('denied');
  assert.doesNotMatch(JSON.stringify(lost.seen), /Private/);
  // From another phone: at once.
  const second = await readyPhone(own);
  other.send({ type: 'removePhone', id: second.saved.deviceId });
  await second.link('denied');
  assert.deepEqual((await other.until('phones')).phones.map((item) => [item.id, item.here, item.thisOne]), [[other.saved.deviceId, true, true]]);
  other.send({ type: 'removePhone', id: second.saved.deviceId });
  assert.match((await other.until('refused')).error, /already gone/);
  for (const one of [lost, other, second]) one.close();
  own.close();
});

test('a phone that stays away for 90 days is forgotten, one that keeps coming is not', async () => {
  const clock = fakeClock();
  const own = await startHub({ clock });
  const away = await pair(own.link(), 'Away');
  const here = await readyPhone(own);
  here.send({ type: 'getPhones' });
  await here.until('phones');
  await clock.jump(91 * 86_400_000);
  assert.deepEqual(own.store.devices().map((device) => device.id), [here.saved.deviceId]);
  assert.equal(own.store.devices()[0].lastSeen, clock.now());
  const late = phone(away);
  await late.link('denied');
  here.close();
  late.close();
  own.close();
});

test('knowing the id of a phone does not keep it on the list', async () => {
  const clock = fakeClock();
  const own = await startHub({ clock });
  const saved = await pair(own.link(), 'Phone');
  const paired = own.store.device(saved.deviceId).lastSeen;
  await clock.jump(86_400_000 * 2);
  const intruder = phone({ ...saved, key: randomId(32) });
  await pause(100);
  assert.equal(own.store.device(saved.deviceId).lastSeen, paired);
  intruder.close();
  own.close();
});

test('a new phone and a new AI address are announced to the other phones', async () => {
  const own = await startHub();
  const notices = [];
  own.hub.onNotice = (text) => notices.push(text);
  const one = await readyPhone(own, null, 'First');
  one.send({ type: 'setModel', baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  await one.until('settings');
  assert.deepEqual(own.log.chat().messages, []); // There is nobody else to tell.
  await pair(own.link(), 'Second');
  const { message } = await one.until('message');
  assert.deepEqual([message.text, message.phone], ['A new phone can now use Beeko: Second. If that was not you, remove it under Phones in the menu.', 'Second']);
  assert.deepEqual(notices.map((text) => /First|127\.0\.0\.1|Second/.exec(text)?.[0]), ['First', '127.0.0.1', 'Second']);
  assert.equal(own.log.rows('main').length, 0); // Not part of the conversation.
  one.close();
  own.close();
});

test('messages from a phone are checked, and unknown ones are ignored', async () => {
  assert.equal(checkFromPhone({ type: 'later' }), null);
  assert.equal(checkFromPhone({ type: 'constructor' }), null);
  assert.equal(checkFromPhone(null), null);
  assert.deepEqual(checkFromPhone({ type: 'getFile', id: 'f1', from: 0, extra: 1 }), { message: { type: 'getFile', id: 'f1', from: 0 } });
  assert.deepEqual(checkFromPhone({ type: 'setOptions', quiet: null }), { message: { type: 'setOptions', quiet: null } });
  const wrong = [
    { type: 'send', id: 'a', text: '  ' }, { type: 'send', id: 'a', text: 'x'.repeat(MAX_TEXT + 1) }, { type: 'send', id: 'a b', text: 'x' }, { type: 'send', id: 'a', text: 5 },
    { type: 'phoneInfo', zone: 'Nowhere/Here', app: 'web', version: 2 }, { type: 'getFile', id: 'f', from: -1 }, { type: 'answer', id: 'c', choice: 'yes' },
    { type: 'editFact', id: 'f', text: 'x'.repeat(241) }, { type: 'addFact', file: 'other', text: 'x' }, { type: 'setOptions', quiet: { from: '25:00', to: '08:00' } },
    { type: 'setOptions', names: { person: 'Sam\n# New rules', beeko: 'Beeko' } }, { type: 'shown', jobs: [{ id: 'x' }] }, { type: 'setModel', baseUrl: 1, model: 'x' },
  ];
  for (const message of wrong) assert.ok(checkFromPhone(message).error, JSON.stringify(message));

  const one = await readyPhone(world, ai);
  one.send({ type: 'later', id: 'x1' });
  for (const message of wrong) one.send(message);
  assert.match((await one.until('refused')).error, /empty/);
  assert.match((await one.until('refused')).error, /too long/);
  assert.equal((await one.until('settingsError')).about, 'options');
  one.send({ type: 'getPhones' });
  await one.until('phones');
  assert.deepEqual(one.links, ['online']);
  one.close();
});

test('an old app or an old hub is noticed', () => {
  assert.equal(updateNote(VERSION), '');
  assert.match(updateNote(undefined), /server/);
  assert.match(updateNote(VERSION + 1), /app/);
});

test('settings and the time zone are saved and sent to every phone', async () => {
  const own = await startHub();
  const one = await readyPhone(own);
  one.send({ type: 'phoneInfo', zone: 'Asia/Tokyo', app: 'web', version: VERSION });
  assert.equal((await one.until('settings')).settings.zone, 'Asia/Tokyo');
  one.send({ type: 'setOptions', thinking: false, quiet: null, names: { person: 'Sam', beeko: 'Bee' } });
  const { settings } = await one.until('settings');
  assert.deepEqual([settings.thinking, settings.quiet, settings.names.person, settings.webSearch], [false, null, 'Sam', false]);
  // The switch of an older app says that a search is wanted, but not which one. So it changes nothing, and is no error. An empty name falls back to the real one.
  one.send({ type: 'setOptions', webSearch: true });
  assert.equal((await one.until('settings')).settings.webSearch, false);
  one.send({ type: 'setOptions', names: { person: 'Sam', beeko: '' } });
  assert.deepEqual((await one.until('settings')).settings.names, { person: 'Sam', beeko: 'Beeko' });
  // A tablet in another country changes nothing until the person writes from it.
  const tablet = await readyPhone(own);
  tablet.send({ type: 'phoneInfo', zone: 'Europe/London', app: 'web', version: VERSION });
  tablet.send({ type: 'getPhones' });
  await tablet.until('phones');
  assert.equal(own.store.options().zone, 'Asia/Tokyo');
  tablet.say('Hi');
  assert.equal((await tablet.until('settings')).settings.zone, 'Europe/London');
  one.close();
  tablet.close();
  own.close();
});

test('the app is served, and other files cannot be downloaded', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'beeko-app-'));
  mkdirSync(join(folder, 'dist'));
  writeFileSync(join(folder, 'dist', 'index.html'), '<h1>App</h1>');
  writeFileSync(join(folder, 'package.json'), '{}');
  const own = await startHub({ appFolder: join(folder, 'dist') });
  const page = await fetch(own.origin);
  assert.equal(await page.text(), '<h1>App</h1>');
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await fetch(own.origin, { method: 'POST' })).status, 405);
  const { port } = new URL(own.origin);
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%2f..%2fpackage.json', '/..%2fpackage.json', '/%00']) {
    const status = await new Promise((resolve, reject) => request({ port, host: '127.0.0.1', path }, (response) => { response.resume(); resolve(response.statusCode); }).on('error', reject).end());
    assert.equal(status, 404, path);
  }
  // A download that is broken off does not leave its file open.
  if (process.platform === 'linux') {
    writeFileSync(join(folder, 'dist', 'big.js'), Buffer.alloc(20_000_000));
    for (let i = 0; i < 5; i++) await new Promise((resolve) => { const socket = connect(port, '127.0.0.1', () => socket.write('GET /big.js HTTP/1.1\r\nHost: x\r\n\r\n')); socket.once('data', () => { socket.destroy(); resolve(); }); });
    await pause(300);
    const names = readdirSync('/proc/self/fd').map((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`); } catch { return ''; } });
    assert.deepEqual(names.filter((name) => name.endsWith('big.js')), []);
  }
  own.close();
  rmSync(folder, { recursive: true });
});

test('saved files are private', { skip: process.platform === 'win32' }, async () => {
  const one = await readyPhone(world, ai);
  one.say('Hi');
  await one.until('done');
  for (const name of ['devices.json', 'model.json', 'beeko.db']) assert.equal(statSync(join(world.folder, name)).mode & 0o777, 0o600, name);
  assert.equal(statSync(world.folder).mode & 0o777, 0o700);
  assert.ok(readFileSync(join(world.folder, 'devices.json'), 'utf8').length > 2);
  one.close();
});
