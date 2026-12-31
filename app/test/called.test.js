// What the server is called in a sentence, and what the app knows about it.
import assert from 'node:assert/strict';
import test from 'node:test';
import './still.js';

const { called, guideAt, pairing, short, skillsIn } = await import('../src/called.js');
const { createHub, empty, reduce } = await import('../src/hub.js');
const { default: brand } = await import('../../brand.json', { with: { type: 'json' } });

test('a server is called by its own name, or "your server"', () => {
  assert.equal(called('atlas'), 'atlas');
  assert.equal(called('atlas', { start: true }), 'atlas', 'a name keeps its letters at the start of a sentence too');
  for (const none of ['', '  ', undefined, null]) assert.deepEqual([called(none), called(none, { start: true }), called(none, { whole: true })], ['your server', 'Your server', 'your server']);
});

test('a long name keeps its beginning and its end, and the whole one stays whole', () => {
  const long = 'ubuntu-s-1vcpu-1gb-fra1-01', plain = (text) => text.replaceAll('\u2060', '').replaceAll('\u00A0', ' ');
  assert.equal(short('a'.repeat(24)).length, 24);
  assert.equal(short(long), 'ubuntu-s-1vcpu…-fra1-01');
  assert.equal(plain(called(long)), 'ubuntu-s-1vcpu…-fra1-01');
  assert.equal(plain(called(long, { whole: true })), long);
  const very = 'web-frontend-production-eu-central-1a-node-000000000000017x';
  assert.equal(called(very, { whole: true }), very, 'one that needs two lines may break where it wants');
  assert.deepEqual([called(long, { whole: 'title' }), plain(called('my-first-server-in-berlin', { whole: 'title' })).length], [long, 25], 'a title has bigger letters, so less fits on its line');
  assert.ok(short('🙂'.repeat(40)).startsWith('🙂'.repeat(14) + '…') && !/\p{Surrogate}/u.test(short('🙂'.repeat(40))), 'no letter is cut in two');
  assert.doesNotMatch(called('my home server-2'), / |-(?!\u2060)/, 'a name that fits on one line is not broken');
  assert.doesNotMatch(called(long), /…(?!\u2060)/);
});

test('the server says itself how to get a new code and where it keeps the skills', () => {
  const ready = { type: 'ready', version: 1, hubName: 'atlas', settings: null, history: [], more: false, busy: false, status: null, cards: [], jobs: [], upcoming: [] };
  const old = reduce(empty, ready), box = reduce(empty, { ...ready, pair: 'docker compose exec beeko beeko pair', folder: '/data/.beeko' });
  assert.deepEqual([pairing(brand, old.pair), skillsIn(brand, old.folder)], ['sudo beeko pair', '.beeko/skills'], 'an older server does not say it');
  assert.deepEqual([pairing(brand, box.pair), skillsIn(brand, box.folder)], ['docker compose exec beeko beeko pair', '/data/.beeko/skills']);
  assert.equal(skillsIn(brand, 'C:\\Users\\Ada\\.beeko'), 'C:\\Users\\Ada\\.beeko\\skills');
});
test('the guide is next to the demo of the website, and nobody is sent to code that is not public', () => {
  assert.deepEqual(['/try/', '/beeko/try/index.html'].map((path) => guideAt({ brand, free: false }, path)), ['../guide.html', '../guide.html']);
  assert.deepEqual([guideAt({ brand, free: false }, '/'), guideAt({ brand, free: true }, '/')], [null, brand.repo]);
});

test('the app knows the way to the server and whether it has a screen', () => {
  const ready = { type: 'ready', version: 1, hubName: 'atlas', settings: null, history: [], more: false, busy: false, status: null, cards: [], jobs: [], upcoming: [] };
  assert.deepEqual([empty.https, empty.screen], [false, true]);
  assert.equal(reduce(empty, ready).screen, true, 'an older server does not say it');
  assert.equal(reduce(empty, { ...ready, screen: false }).screen, false);
  const hub = createHub({ lang: 'en' });
  hub.connect(() => ({ send: () => false, wake() {}, close() {} }), { hubName: 'atlas', https: true });
  assert.deepEqual([hub.state.https, hub.state.hubName], [true, 'atlas']);
});

test('what cannot be done while the server is offline names it', async () => {
  const hub = createHub({ lang: 'en' });
  hub.connect(() => ({ send: () => false, wake() {}, close() {} }), { hubName: 'atlas' });
  assert.equal((await hub.loadMemory()).error, 'atlas is offline. Try again when it is back.');
  hub.connect(() => ({ send: () => false, wake() {}, close() {} }));
  assert.equal((await hub.loadMemory()).error, 'Your server is offline. Try again when it is back.');
});
