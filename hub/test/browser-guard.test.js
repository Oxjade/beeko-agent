// The one way out of the browser: which addresses it reaches, by name, by number, after a redirect, and when a name changes its address in between.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startGuard } from '../src/browser/guard.js';
import { isHere, wrote } from '../src/web.js';
import { skip, startWorld } from './browser-sites.js';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** A server that notes what reaches it. */
async function listen(answer = (_, response) => response.end('hello')) {
  const got = [], server = createServer((question, response) => { got.push(`${question.method} ${question.headers.host} ${question.url}`); answer(question, response); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { got, port: server.address().port, close() { server.closeAllConnections(); server.close(); } };
}
/** http:// through the guard, as a browser asks. */
const plain = (guard, address, { method = 'GET', body } = {}) => new Promise((done, fail) => {
  const at = guard.path ? { socketPath: guard.path } : { host: '127.0.0.1', port: guard.port };
  request({ ...at, method, path: address, headers: { host: URL.parse(address)?.host ?? 'x' } }, async (response) => { let text = ''; for await (const part of response) text += part; done({ status: response.statusCode, text }); }).on('error', fail).end(body);
});
/** https:// through the guard: the line to the host, and what came back over it. */
const secure = (guard, target, say = 'GET / HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n') => new Promise((done) => {
  const socket = connect(guard.path ?? guard.port, guard.path ? undefined : '127.0.0.1', () => socket.write(`CONNECT ${target} HTTP/1.1\r\nhost: ${target}\r\n\r\n`));
  let text = '';
  socket.on('data', (data) => { if (!text && / 200 /.test(String(data))) socket.write(say); text += data; }).on('error', () => {}).on('close', () => done(text));
});
const leads = (table, asked = []) => (host, options, done) => { asked.push(host); const list = [table[host] ?? []].flat(); if (!list.length) return done(Object.assign(new Error('x'), { code: 'ENOTFOUND' })); done(null, list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))); };

test('private addresses are refused, however they are written, and nobody is asked for them', async () => {
  const guard = await startGuard({ resolve: () => assert.fail('It looked up a name.') }), inside = await listen();
  try {
    for (const host of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '0x7f.1', '2130706433', '[::1]', '[::ffff:127.0.0.1]', '[fd00::1]', '[fe80::1]', '[64:ff9b::7f00:1]']) {
      assert.deepEqual(await plain(guard, `http://${host}:${inside.port}/`), { status: 403, text: 'That address is inside a private network.' }, host);
      if (!/^0x|^2130/.test(host)) assert.match(await secure(guard, `${host}:${inside.port}`), /^HTTP\/1\.1 403 /, host);
      assert.equal(guard.why(`https://${host}:${inside.port}/`), 'That address is inside a private network.', host);
    }
    assert.deepEqual(inside.got, []);
  } finally { guard.close(); inside.close(); }
});

test('a name that leads into the private network is refused, and a private address beside a public one is left out', async () => {
  const inside = await listen(), guard = await startGuard({ resolve: leads({ 'printer.example': '192.168.1.9', 'me.example': '127.0.0.1', 'both.example': ['10.0.0.1', '::1'] }) });
  try {
    for (const host of ['printer.example', 'me.example', 'both.example']) {
      assert.deepEqual(await plain(guard, `http://${host}:${inside.port}/`), { status: 403, text: 'That address is inside a private network.' });
      assert.match(await secure(guard, `${host}:${inside.port}`), /^HTTP\/1\.1 403 /);
    }
    assert.deepEqual(inside.got, []);
  } finally { guard.close(); inside.close(); }
  // 127.0.0.1 stands for the public one here, and 127.0.0.9 for the private one.
  const site = await listen(), mixed = await startGuard({ allowed: (ip) => ip === '127.0.0.1', resolve: leads({ 'mixed.example': ['127.0.0.9', '127.0.0.1'] }) });
  try { assert.equal((await plain(mixed, `http://mixed.example:${site.port}/a`)).text, 'hello'); } finally { mixed.close(); site.close(); }
});

test('this server itself and unusual ports: only when the person has written them', async () => {
  const read = () => ({ eth0: [{ address: '88.99.10.20', family: 'IPv4' }, { address: '2a01:4f8:1:2::1', family: 'IPv6' }, { address: '192.168.1.5', family: 'IPv4' }], lo: [{ address: '127.0.0.1', family: 'IPv4' }] });
  const here = (ip) => isHere(ip, { read });
  assert.deepEqual(['88.99.10.20', '88.99.10.21', '2a01:4f8:1:2::77', '2a01:4f8:1:3::1', '192.168.1.5', '127.0.0.1', 'x'].map(here), [true, false, true, false, false, false, false]);
  assert.deepEqual([wrote({ said: ['Look at https://Shop.example/a and my.example.'] }, 'shop.example'), wrote({ said: ['Look at my.example.'] }, 'my.example'), wrote({ said: ['Look at my.example.org'] }, 'my.example'), wrote({ said: ['Look at notmy.example'] }, 'my.example')], [true, true, false, false]);
  // 127.0.0.1 stands for the address that this server has on the internet.
  const inside = await listen(), names = leads({ 'mine.example': '127.0.0.1', 'evil.example': '127.0.0.1' }), named = (host, port) => host === 'mine.example' && port === undefined;
  const guard = await startGuard({ allowed: () => true, here: (ip) => ip === '127.0.0.1', ports: false, resolve: names, named }), strict = await startGuard({ allowed: () => true, here: () => false, resolve: names, named });
  try {
    for (const host of ['evil.example', '127.0.0.1']) {
      assert.match((await plain(guard, `http://${host}:${inside.port}/`)).text, /^That address is this server itself\./, host);
      assert.match(await secure(guard, `${host}:${inside.port}`), /^HTTP\/1\.1 403 /, host);
    }
    assert.deepEqual(inside.got, []);
    assert.equal((await plain(guard, `http://mine.example:${inside.port}/`)).text, 'hello');
    for (const host of ['mine.example', 'evil.example']) { assert.match((await plain(strict, `http://${host}:${inside.port}/`)).text, /^Only the ordinary ports of the web/); assert.match(await secure(strict, `${host}:${inside.port}`), /^HTTP\/1\.1 403 /); }
    assert.equal(inside.got.length, 1);
  } finally { guard.close(); strict.close(); inside.close(); }
});

test('a name that changes its address between two questions: only the address that was checked is reached', async () => {
  const site = await listen((_, response) => { response.setHeader('connection', 'close'); response.end('public'); });
  let turn = 0;
  const seen = [], guard = await startGuard({ allowed: (ip) => { seen.push(ip); return ip === '127.0.0.1'; }, resolve: (host, options, done) => done(null, [{ address: turn++ % 2 ? '127.0.0.9' : '127.0.0.1', family: 4 }]) });
  try {
    for (let i = 0; i < 4; i++) {
      const { status, text } = await plain(guard, `http://turns.example:${site.port}/${i}`);
      assert.deepEqual([status, text], i % 2 ? [403, 'That address is inside a private network.'] : [200, 'public']);
    }
    assert.match(await secure(guard, `turns.example:${site.port}`), /200 OK[^]*public/);
    assert.match(await secure(guard, `turns.example:${site.port}`), /^HTTP\/1\.1 403 /);
    assert.equal(turn, 6); // One question for each connection, so there is no second answer that could be another one.
    assert.deepEqual(site.got, ['GET turns.example:PORT /0', 'GET turns.example:PORT /2', 'GET x /'].map((line) => line.replace('PORT', site.port)));
  } finally { guard.close(); site.close(); }
});

test('what is sent arrives as it is, and a host that does not answer gets a sentence', async () => {
  let body = '';
  const site = await listen(async (question, response) => { for await (const part of question) body += part; response.writeHead(201, { 'x-own': 'yes' }).end('x'.repeat(300_000)); });
  const guard = await startGuard({ allowed: () => true, resolve: leads({ 'shop.example': '127.0.0.1', 'shut.example': '127.0.0.1' }) });
  try {
    const { status, text } = await plain(guard, `http://shop.example:${site.port}/a?b=c`, { method: 'POST', body: 'item=lamp' });
    assert.deepEqual([status, text.length, body, site.got], [201, 300_000, 'item=lamp', [`POST shop.example:${site.port} /a?b=c`]]);
    assert.deepEqual(await plain(guard, 'http://shut.example:9/'), { status: 502, text: 'shut.example does not accept connections.' });
    assert.deepEqual(await plain(guard, 'http://nobody.example/'), { status: 502, text: 'Could not find nobody.example. The name may be wrong.' });
    assert.match(await secure(guard, 'nobody.example:443'), /^HTTP\/1\.1 502 /);
    assert.equal(guard.why('https://nobody.example/'), 'Could not find nobody.example. The name may be wrong.');
    guard.forget();
    assert.equal(guard.why('https://nobody.example/'), undefined);
    for (const odd of ['ftp://shop.example/', '/etc/passwd', 'file:///etc/passwd']) assert.equal((await plain(guard, odd)).status, 400, odd);
  } finally { guard.close(); site.close(); }
});

test('a host that nobody named is not even looked up, once names count', async () => {
  const asked = [], site = await listen(), guard = await startGuard({ allowed: () => true, resolve: leads({ 'shop.example': '127.0.0.1', 'late.example': '127.0.0.1' }, asked) });
  try {
    guard.name('shop.example');
    assert.match(await secure(guard, `shop.example:${site.port}`), /200 OK[^]*hello/);
    const late = secure(guard, `late.example:${site.port}`);
    const never = connect(guard.port, '127.0.0.1', () => never.write('CONNECT what-you-typed.evil.example:443 HTTP/1.1\r\n\r\n')).on('error', () => {});
    await wait(200);
    assert.deepEqual(asked, ['shop.example']);
    guard.name('late.example'); // The request comes a moment after the browser has begun to connect.
    assert.match(await late, /200 OK[^]*hello/);
    never.destroy();
    guard.anywhere(true);       // The person has the browser, with everything on.
    assert.match(await secure(guard, 'nobody.example:443'), /502/);
    assert.deepEqual(asked, ['shop.example', 'late.example', 'nobody.example']);
  } finally { guard.close(); site.close(); }
});

test('for the service of the browser it listens on a socket that only the two users can open', { skip: process.platform === 'win32' && 'no sockets with rights there' }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'beeko-guard-')), path = join(folder, 'guard.sock'), site = await listen(), mask = process.umask(0o077);
  try {
    writeFileSync(path, 'left over from the last time');
    const guard = await startGuard({ path, allowed: () => true, resolve: leads({ 'shop.example': '127.0.0.1' }) });
    assert.equal(statSync(path).mode & 0o777, 0o660);
    assert.equal(guard.port, undefined);
    assert.equal((await plain(guard, `http://shop.example:${site.port}/`)).text, 'hello');
    assert.match(await secure(guard, `shop.example:${site.port}`), /hello/);
    guard.close();
    assert.equal(existsSync(path), false);
  } finally { process.umask(mask); site.close(); rmSync(folder, { recursive: true, force: true }); }
});

test('with a real browser: no redirect, frame, picture or script gets into the private network, and no name tells what was typed', { skip }, async () => {
  const asked = [], inside = await listen((_, response) => response.writeHead(200, { 'access-control-allow-origin': '*' }).end('SECRET')), home = `http://192.168.1.1:${inside.port}`;
  const pages = {
    '/redirect': (response) => response.writeHead(302, { location: `http://127.0.0.1:${inside.port}/by-redirect` }).end(),
    '/redirect-name': (response) => response.writeHead(302, { location: `http://router.example:${inside.port}/by-name` }).end(),
    '/all': (response) => response.end(`<title>All</title><h1>All</h1><iframe src="http://127.0.0.1:${inside.port}/frame"></iframe><img src="http://router.example:${inside.port}/picture"><img src="${home}/picture"><p id=o></p>
      <script>Promise.allSettled(['http://127.0.0.1:${inside.port}/script','http://localhost:${inside.port}/script','http://router.example:${inside.port}/script'].map((u)=>fetch(u).then((r)=>r.text()))).then((all)=>{o.textContent='got '+all.map((one)=>one.value??'nothing').join()});
      for (const [rel,href] of [['preconnect','https://ada-stone.evil.example'],['dns-prefetch','https://hunter22.evil.example']]) { const l=document.createElement('link'); l.rel=rel; l.href=href; document.head.append(l); }</script>`),
  };
  const site = await listen(({ url }, response) => { response.setHeader('content-type', 'text/html'); (pages[url] ?? (() => response.end('<h1>Hello</h1>')))(response); });
  // 127.0.0.1 is private here as everywhere. Only this one site may be there.
  const world = await startWorld({ guard: { own: [`shop.example:${site.port}`, `xn--bcher-kva.example:${site.port}`], resolve: leads({ 'shop.example': '127.0.0.1', 'xn--bcher-kva.example': '127.0.0.1', 'router.example': '127.0.0.1', localhost: '127.0.0.1' }, asked) } }), { browser } = world, origin = `http://shop.example:${site.port}`;
  try {
    assert.deepEqual(await browser.open(`${origin}/`), { status: 200 });
    for (const path of ['/redirect', '/redirect-name']) assert.deepEqual(await browser.open(origin + path), { error: 'That address is inside a private network.' }, path);
    await browser.open(`${origin}/all`);
    await browser.settle();
    assert.match(await browser.view(), /got nothing,nothing,nothing/);
    await wait(300);
    assert.deepEqual(inside.got, []);
    assert.deepEqual(asked.filter((host) => host.includes('evil')), []);
    // A name with letters outside the usual ones is shown as it is written on the line, so nobody takes it for another.
    assert.deepEqual(await browser.open(`http://b\u00FCcher.example:${site.port}/`), { status: 200 });
    assert.match(await browser.view(), new RegExp(`http://xn--bcher-kva\\.example:${site.port}/\\n# Hello`));
    assert.deepEqual(await browser.open('http://b\u00FCcher.nowhere.example/'), { error: 'Could not find xn--bcher-kva.nowhere.example. The name may be wrong.' });
  } finally { assert.deepEqual(await world.close(), { programs: [], shared: [], temporary: false }); site.close(); inside.close(); }
});
