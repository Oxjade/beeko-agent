// Beeko behind a reverse proxy: pairing, strangers, guessing, foreign pages and what is served. The proxy is a small one from net-helpers.js, without TLS.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket as RawSocket } from 'ws';
import { pair } from '../../shared/connection.js';
import { startHub } from '../src/start.js';
import { Store } from '../src/store.js';
import { fakeAI, fakeClock, fakePlatform, phone, testNet } from './helpers.js';
import { at, fakeNetwork, LOOP, newHome, pause, reverseProxy, until } from './net-helpers.js';

const URL_ = 'https://agent.example.test';
let ai;
const open = new Set();
before(async () => { ai = await fakeAI(); });
after(async () => { ai.close(); for (const one of open) await one.stop(); });

/** Beeko with BEEKO_URL on a server that has only a public address. */
async function begin(options = {}) {
  const home = newHome(), store = new Store(join(home, '.beeko')), log = [];
  mkdirSync(join(home, 'app'));
  writeFileSync(join(home, 'app', 'index.html'), '<h1>App</h1>');
  store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  const beeko = await startHub({ port: 0, url: URL_, address: '', store, home, name: 'atlas', appFolder: join(home, 'app'), net: testNet, platform: fakePlatform(), network: fakeNetwork({ ...LOOP, eth0: at('203.0.113.10') }),
    onEvent: (event) => { if (event.type === 'log') log.push(event.text); }, ...options });
  open.add(beeko);
  return { ...beeko, home, store, log };
}
/** The link as the phone opens it, but over the pretend proxy. */
const through = (proxy, link) => { assert.ok(link.startsWith(`${URL_}/#pair=`), link); return link.replace(URL_, proxy.origin); };
/** A connection as a program makes it, with any headers. */
const raw = (origin, headers = {}) => new Promise((resolve) => {
  const socket = new RawSocket(`${origin.replace('http', 'ws')}/connect`, { headers });
  socket.on('open', () => resolve({ status: 101, socket })).on('unexpected-response', (request, response) => { response.resume(); resolve({ status: response.statusCode }); }).on('error', (error) => resolve({ status: error.message }));
});
/** The whole answer, letter for letter. */
const asked = (port, text) => new Promise((resolve, reject) => { let answer = ''; const socket = connect(port, '127.0.0.1', () => socket.write(text)); socket.on('data', (data) => { answer += data; }).on('close', () => resolve(answer)).on('error', reject); });
const get = async (port, path, host = 'agent.example.test') => { const text = await asked(port, `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`); return { status: Number(text.split(' ')[1]), text }; };

test('pairing and a chat, whether or not the proxy passes the name and the address on', async () => {
  for (const how of [{}, { host: false }, { from: null }, { host: false, from: null }]) {
    const one = await begin(), proxy = await reverseProxy(one.port, how);
    assert.deepEqual([one.way().at, one.way().listens], [URL_, [`127.0.0.1:${one.port}`]]);
    const mine = phone(await pair(through(proxy, one.newCode().link), 'Phone'));
    await mine.until('ready');
    mine.say('Hello?');
    assert.equal((await mine.until('done')).message.text, 'Hello from the fake model.');
    await until(() => one.log.length >= 2);
    assert.equal(one.log[1], `Phones reach it at ${URL_}. It listens on 127.0.0.1:${one.port}.`);
    assert.equal(one.log.filter((text) => /X-Forwarded-For/.test(text)).length, how.from === null ? 1 : 0, JSON.stringify(how));
    mine.close();
    proxy.close();
    await one.stop();
  }
});

test('200 silent strangers from one address keep no phone out', async () => {
  const one = await begin(), stranger = await reverseProxy(one.port, { from: '203.0.113.66' }), other = await reverseProxy(one.port, { from: '198.51.100.7' });
  const silent = (await Promise.all(Array.from({ length: 200 }, () => raw(stranger.origin)))).map((item) => item.socket).filter(Boolean);
  await until(() => silent.filter((socket) => socket.readyState === RawSocket.OPEN).length <= 8);
  assert.equal(silent.length, 200);
  for (const proxy of [other, stranger]) { // From another address, and from the same one.
    const began = performance.now(), mine = phone(await pair(through(proxy, one.newCode().link), 'Phone'));
    await mine.until('ready');
    assert.ok(performance.now() - began < 5000, `${performance.now() - began} ms`);
    mine.close();
  }
  for (const socket of silent) socket.terminate();
  for (const proxy of [stranger, other]) proxy.close();
  await one.stop();
});

test('a stranger who changes the header each time is still one, and one who comes without the proxy gets nothing from it', async () => {
  const one = await begin(), proxy = await reverseProxy(one.port, { from: '203.0.113.66' });
  const all = await Promise.all(Array.from({ length: 30 }, (none, i) => raw(proxy.origin, { 'X-Forwarded-For': `10.0.${i}.1, 198.51.100.${i}` })));
  await until(() => all.filter(({ socket }) => socket.readyState === RawSocket.OPEN).length <= 8);
  await pause(200);
  assert.equal(all.filter(({ socket }) => socket.readyState === RawSocket.OPEN).length, 8);
  for (const { socket } of all) socket.terminate();
  proxy.close();
  await one.stop();
});

test('ten wrong codes: that address waits, a phone that is known does not, and it ends by itself', async () => {
  const clock = fakeClock(), one = await begin({ clock }), proxy = await reverseProxy(one.port, { from: '203.0.113.66' }), other = await reverseProxy(one.port, { from: '198.51.100.7' });
  const saved = await pair(through(proxy, one.newCode().link), 'Phone');
  const wrong = () => through(proxy, one.newCode().link.replace(/pair=[\w-]+/, 'pair=nobody'));
  for (let i = 0; i < 10; i++) await assert.rejects(pair(wrong(), 'Guess'), /already used or has run out/);
  await assert.rejects(pair(through(proxy, one.newCode().link), 'Right'), /^Error: Too many wrong codes came from this network\. Try again in 10 minutes\.$/);
  const known = phone(saved);
  await known.until('ready');
  assert.ok((await pair(through(other, one.newCode().link), 'Elsewhere')).key);
  await until(() => one.log.some((text) => /^Refused/.test(text)));
  assert.deepEqual(one.log.filter((text) => /Refused|nobody|pair=/.test(text)), ['Refused 203.0.113.66: 10 wrong pairing codes.']);
  await clock.advance(10 * 60_000);
  assert.ok((await pair(through(proxy, one.newCode().link), 'Later')).key);
  known.close();
  for (const each of [proxy, other]) each.close();
  await one.stop();
});

test('a phone that this server does not know tries again and again, and still a new code works from there', async () => {
  const one = await begin(), proxy = await reverseProxy(one.port), saved = await pair(through(proxy, one.newCode().link), 'Phone');
  for (let i = 0; i < 15; i++) { const lost = phone({ ...saved, deviceId: 'somebodyelse' }); await lost.link('offline'); assert.equal(lost.whys.at(-1), 'unknown'); lost.close(); }
  assert.ok((await pair(through(proxy, one.newCode().link), 'Again')).key);
  proxy.close();
  await one.stop();
});

test('pages of others: neither their scripts nor their names get in', async () => {
  const one = await begin(), kept = await reverseProxy(one.port), changed = await reverseProxy(one.port, { host: false });
  for (const proxy of [kept, changed]) for (const origin of ['https://evil.example', 'null', `http://127.0.0.1:${one.port}`, 'http://127.0.0.1:4747', `${URL_}.evil.example`, `${URL_}:8443`, 'http://agent.example.test']) {
    assert.equal((await raw(proxy.origin, { Origin: origin, Host: 'agent.example.test' })).status, 403, origin);
  }
  for (const proxy of [kept, changed]) {
    const { status, socket } = await raw(proxy.origin, { Origin: URL_, Host: 'agent.example.test' });
    assert.equal(status, 101);
    socket.terminate();
  }
  assert.equal((await raw(kept.origin, { Host: 'evil.example' })).status, 403);
  const page = await get(one.port, '/', 'evil.example');
  assert.deepEqual([page.status, /<h1>|<script|evil/.test(page.text)], [421, false]);
  assert.match(page.text, /Beeko does not answer to this name\.<p>If it is yours, set BEEKO_URL to it, with https:\/\/ in front, and restart Beeko\./);
  for (const proxy of [kept, changed]) proxy.close();
  await one.stop();
});

test('what is served: the app, one word for whoever watches it, and nothing else', async () => {
  const one = await begin();
  const page = await get(one.port, '/', '127.0.0.1:4747'), policy = /content-security-policy: (.*)/i.exec(page.text)[1];
  assert.equal(page.status, 200);
  assert.match(policy, /connect-src 'self' wss:\/\/agent\.example\.test;/); // Not what the Host header says.
  const alive = await get(one.port, '/alive');
  assert.deepEqual([alive.status, alive.text.split('\r\n\r\n')[1].includes('ok'), /atlas|0\.1\.0|beeko/i.test(alive.text)], [200, true, false]);
  for (const path of ['/beeko/', '/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '//evil.example/x', '/connect', '/alive/x', '/index.html/..%2f..%2fetc']) {
    const { status, text } = await get(one.port, path);
    assert.ok([400, 404].includes(status), `${path}: ${status}`);
    assert.doesNotMatch(text, /^location:/im);
  }
  await one.stop();
});
