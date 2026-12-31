// The way in without a screen: where a found code lies, which AI is in use, and which errors need a new code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './still.js';

const { onScreen, shapeOf } = await import('../src/welcome-scan.js');
const { spent } = await import('../src/welcome-hands.js');
const { fieldFor, gapIn, wayOf } = await import('../src/welcome-ai.js');
const { partsOfHost, questionOf, replaceEntry } = await import('../src/welcome-link.js');
const { piecesOf } = await import('../src/chat-follow.js');

const near = (is, want, what) => assert.ok(Math.abs(is - want) < 0.001, `${what} is ${is}, not ${want}`);

test('a wide picture on a tall screen is cut off on the left and the right', () => {
  const [left, middle, right] = onScreen([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }], { width: 1280, height: 720 }, { width: 400, height: 800 });
  near(middle.x, 200, 'the middle'); near(middle.y, 400, 'the middle');
  near(left.y, 0, 'the top'); near(right.y, 800, 'the bottom');
  near(right.x - left.x, 1280 * (800 / 720), 'the width'); near(left.x, -(1280 * (800 / 720) - 400) / 2, 'the left side');
});

test('a tall picture on a wide screen is cut off above and below', () => {
  const [a, b] = onScreen([{ x: 0, y: 0 }, { x: 1, y: 1 }], { width: 500, height: 1000 }, { width: 1000, height: 500 });
  near(a.x, 0, 'the left side'); near(b.x, 1000, 'the right side'); near(a.y, -750, 'the top');
});

test('the blocks lie on the code: its middle, its size and its angle', () => {
  const turned = (angle) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: 100 + 50 * (x * Math.cos(angle) - y * Math.sin(angle)), y: 200 + 50 * (x * Math.sin(angle) + y * Math.cos(angle)) }));
  for (const angle of [0, 0.4, -1.2]) {
    const shape = shapeOf(turned(angle));
    near(shape.x, 100, 'x'); near(shape.y, 200, 'y'); near(shape.size, 100, 'the size'); near(shape.angle, angle, 'the angle');
  }
});

test('a used code needs a new one, a server that is offline or a wrong guess too many does not', () => {
  assert.equal(spent('That code was already used or has run out. Print a new one on the server: sudo beeko pair'), true);
  assert.equal(spent('That server could not prove it made this code. Get a new code and try again.'), true);
  assert.equal(spent('Could not reach your server. Check that it is running and that this phone is on its network or VPN. If this page opens, your reverse proxy does not pass WebSocket on.'), false);
  assert.equal(spent(undefined), false);
});

test('the row of the AI in use', () => {
  assert.equal(wayOf({ baseUrl: 'https://api.deepseek.com' }), 0);
  assert.equal(wayOf({ baseUrl: 'http://localhost:11434', local: true }), 1);
  assert.equal(wayOf({ baseUrl: 'http://192.168.1.20:11434/v1', local: true }), 1);
  assert.equal(wayOf({ baseUrl: 'https://example.com:11434' }), 2, 'somebody else\'s server');
  assert.equal(wayOf({ baseUrl: 'https://api.example.com/v1' }), 2);
});

test('what the server says stands below the field it is about', () => {
  // The first service has no field for its address, so the first of these stands above the button there.
  for (const error of ['Could not reach the AI service. Check the internet connection of your computer.', 'Could not reach the AI at key-model.local. Is its program running there?', 'Could not reach Ollama. Check that it is running.', 'The AI service address must start with https:// unless it runs on your own network.', 'Use only the plain address of the AI service.']) assert.equal(fieldFor(error), 'address', error);
  for (const error of ['Ollama has no model called "key to my address". Download it first with: ollama pull key', 'Enter the name of the model to use.']) assert.equal(fieldFor(error), 'model', error);
  for (const error of ['The AI service did not accept that key.', 'Enter your key for this AI service.', 'That key has spaces or unusual characters in it. Copy it again.']) assert.equal(fieldFor(error), 'key', error);
  for (const error of ['atlas is offline. Try again when it is back.', 'Your server is offline. Try again when it is back.', 'The connection was lost, so this may not have worked. Try again.', 'That did not work on your computer. Try again.', 'The AI service is having problems. Try again shortly.']) assert.equal(fieldFor(error), null, error);
});

test('an AI service without an address or a model is not sent to the server', () => {
  const gap = (values) => gapIn({ baseUrl: 'https://api.example.com', model: 'one', ...values })?.[0] ?? null;
  assert.equal(gap({}), null);
  assert.equal(gap({ key: 'abc' }), null);
  assert.equal(gap({ baseUrl: 'http://192.168.1.20:11434/v1' }), null);
  assert.equal(gap({ baseUrl: '' }), 'address');
  assert.equal(gap({ baseUrl: '', model: '' }), 'address', 'the first empty one');
  assert.equal(gap({ baseUrl: 'https://' }), 'address');
  assert.equal(gap({ baseUrl: 'not an address' }), 'address');
  assert.equal(gap({ baseUrl: 'ftp://example.com' }), 'address');
  assert.equal(gap({ model: ' ' }), 'model');
  assert.equal(gap({ model: 'm'.repeat(300) }), 'model');
  assert.equal(gap({ key: 'k'.repeat(3000) }), 'key');
});

test('the part of a name that says whose it is', () => {
  const parts = (host) => { const { front, main, port } = partsOfHost(host); return [front, main, port]; };
  assert.deepEqual(parts('192.168.1.20:4242'), ['', '192.168.1.20', ':4242']);
  assert.deepEqual(parts('[fe80::1]:4242'), ['', '[fe80::1]', ':4242']);
  assert.deepEqual(parts('studio-pc'), ['', 'studio-pc', '']);
  assert.deepEqual(parts('home.example.com'), ['home.', 'example.com', '']);
  assert.deepEqual(parts('192.168.1.20.evil.example:443'), ['192.168.1.20.', 'evil.example', ':443']);
  assert.deepEqual(parts('bank.example.co.uk'), ['bank.', 'example.co.uk', '']);
  assert.deepEqual(parts('test-pc.abc.tk'), ['test-pc.', 'abc.tk', ''], 'a short name is no shared ending');
  assert.deepEqual(parts('test-pc.local.xyz.to:4242'), ['test-pc.local.', 'xyz.to', ':4242']);
});

test('in the question about a link the owner of the site stands out, wherever it is', () => {
  const all = (address) => Object.values(piecesOf(address));
  assert.deepEqual(all('https://www.paypal.com.login.evil.test/signin?a=1'), ['https://', 'www.paypal.com.login.', 'evil.test', '/signin?a=1']);
  assert.deepEqual(all('https://evil.test@paypal.com@evil.test/'), ['https://evil.test@paypal.com@', '', 'evil.test', '/'], 'what stands before the last @ is no site');
  assert.deepEqual(all(new URL('https://paypal.com@evil.test/x@y').href), ['https://paypal.com@', '', 'evil.test', '/x@y']);
  assert.deepEqual(all('http://192.168.1.1:8080/reboot'), ['http://', '', '192.168.1.1', ':8080/reboot']);
});

test('what is asked before a link connects this phone', () => {
  const own = { origin: 'http://192.168.1.20:4242', online: true }, here = { own, name: 'atlas' };
  const other = questionOf('http://192.168.1.66:4242/#x', here);
  assert.deepEqual([other.title, other.yes, other.where.main], ['Connect to this server?', 'Connect', '192.168.1.66']);
  assert.match(other.text, / atlas will no longer be connected\.$/);
  assert.match(questionOf('http://192.168.1.66:4242/#x', { own, name: '' }).text, / Your server will no longer be connected\.$/, 'one without a name');
  assert.doesNotMatch(questionOf('http://192.168.1.66:4242/#x').text, /no longer/, 'none yet');
  assert.match(questionOf('http://192.168.1.66:4242/#x', { own, name: 'ubuntu-s-1vcpu-1gb-fra1-01' }).text.replaceAll('\u2060', ''), / ubuntu-s-1vcpu-1gb-fra1-01 will no longer/, 'every letter of it, because it is about which one');
  const same = questionOf('http://192.168.1.20:4242', here);
  assert.deepEqual([same.title, same.yes, same.where], ['This phone is already connected to atlas.', 'Connect again', undefined]);
  assert.doesNotMatch(same.text, /no longer/);
  const silent = questionOf('http://192.168.1.20:4242', { own: { ...own, online: false }, name: 'atlas' });
  assert.match(silent.text, /^This is the address of atlas, which is offline right now\./);
  assert.deepEqual([silent.yes, silent.where.main], ['Connect', '192.168.1.20'], 'another server can have this address by now, so it is shown');
  assert.equal(questionOf('http://192.168.1.20:9999', here).yes, 'Connect', 'another door of the same server is another address');
  assert.match(questionOf('http://192.168.1.66:4242', { demo: true }).text, /The demo ends/);
  assert.equal(questionOf('http://192.168.1.66:4242', { ...here, page: true }).yes, 'Open');
  assert.match(questionOf('https://xn--pple-43d.com', here).note, /another alphabet/);
});

test('a name that nobody can check, or that leads nowhere, is not even asked', () => {
  assert.match(questionOf(`http://192.168.1.20.${'a'.repeat(50)}.${'b'.repeat(50)}.evil.example:4242`).error, /too long to check/);
  for (const bad of ['', 'nonsense', undefined, null]) assert.match(questionOf(bad).error, /does not lead to a server/);
});

test('after connecting again this phone stands only once in the list, under its own name', async () => {
  const asked = [], hub = { state: { phones: [{ id: 'old', name: 'Red phone' }, { id: 'new', name: 'Phone' }] }, loadPhones: async () => ({ ok: true }), removePhone: async (id) => { asked.push(['remove', id]); return { ok: true }; }, renamePhone: async (id, name) => { asked.push(['name', id, name]); return { ok: true }; } };
  await replaceEntry(hub, 'old', 'new');
  assert.deepEqual(asked.splice(0), [['remove', 'old'], ['name', 'new', 'Red phone']]);
  await replaceEntry(hub, 'gone', 'new'); // Another server, or it was removed there.
  await replaceEntry(hub, null, 'new');
  await replaceEntry(hub, 'new', 'new');
  assert.deepEqual(asked, []);
});
