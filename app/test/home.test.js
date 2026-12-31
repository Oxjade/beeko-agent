// The first screen, and what it says while the server is away.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pass } from './still.js';
import { paper } from './paper.js';

paper();
const { fitWords } = await import('../src/dom.js');
const { sentences: always } = await import('../src/home.js'), { ownChips, sentences: own } = await import('../src/home-own.js'), sentences = { ...always, ...own };
const { suggestions } = await import('../src/screens.js');
const { createAway, reach, reasonOf } = await import('../src/away.js');
const { createHub } = await import('../src/hub.js');

test('the suggestions are short names of jobs, the most important one first', () => {
  assert.deepEqual(suggestions.map(([, words]) => words), ['Server status', 'Failed services', 'Disk space', 'Containers', 'Network diagnostics', 'Certificates', 'Update packages']);
  for (const words of Object.keys(sentences)) assert.ok([...suggestions, ...ownChips(connected('mail', 'calendar'))].some(([, chip]) => chip === words), words);
});

const connected = (...kinds) => ({ abilities: ['connect', 'itself'], last: { connections: { connections: kinds.map((kind) => (typeof kind === 'string' ? { kind } : kind)) } } }), named = (state) => ownChips(state).map(([, words]) => words);
test('what is connected comes before the jobs of the server', () => {
  assert.deepEqual(named(connected('mail', 'calendar', 'tools')), ['What matters in my mail?', 'My day', 'Morning brief']);
  assert.deepEqual([named(connected('calendar')), named(connected('tools')), named({ abilities: ['connect'], last: {} })], [['My day', 'Morning brief'], [], []]);
  assert.deepEqual(named(connected({ kind: 'mail', problem: 'The password was not accepted.' })), [], 'what cannot be reached offers nothing');
  assert.deepEqual(named({ ...connected('mail'), abilities: ['connect'] }), ['What matters in my mail?']);
});

test('a line ends after a whole word, or stays empty', () => {
  const line = (room) => ({ textContent: '', clientWidth: room, get scrollWidth() { return this.textContent.length; } }), fit = (room, ...more) => { const one = line(room); fitWords(one, 'Tested the network, then DNS', ...more); return one.textContent; };
  assert.deepEqual([40, 25, 20, 9, 3].map((room) => fit(room)), ['Tested the network, then DNS', 'Tested the network, then…', 'Tested the network…', 'Tested…', '']);
  assert.deepEqual([20, 13].map((room) => fit(room, 3)), ['Tested the network…', ''], 'fewer than three words say nothing');
});

test('the reason names the server, and what to look at fits the way to it', () => {
  const at = { hubName: 'atlas', https: false, why: null }, own = { hubName: '', https: true, why: null };
  assert.equal(reasonOf(at), 'atlas is offline. Check that it is running and that this phone is on its network or VPN.');
  assert.equal(reasonOf(own), 'Your server is offline. Check that it is running and that this phone has internet.');
  assert.equal(reasonOf({ ...at, why: 'something new' }), reasonOf(at));
  assert.equal(reasonOf({ ...at, why: 'old computer' }), 'Beeko on atlas is too old for this app. Update it there.');
  assert.equal(reasonOf({ ...own, why: 'old app' }), 'This app is too old for Beeko on your server. Update the app.');
  assert.match(reasonOf({ ...at, why: 'unknown' }), /^Another server answers at this address\..*on atlas, scan a new code\.$/);
  assert.deepEqual([reach.during(at), reach.back(own)], ['atlas went offline. The rest appears here when it is back.', 'Your server is back online.']);
});

test('a server that is gone is said after a moment, not at once', async () => {
  const hub = createHub(), away = createAway(hub), said = [];
  away.follow((yes) => said.push(yes));
  let link;
  hub.connect((onLink) => { link = onLink; return { send: () => false, wake() {}, close() {} }; });
  await pass(6500); assert.equal(away.now, false, 'the first try takes a while');
  await pass(1000); assert.equal(away.now, true);
  link('offline'); link('connecting');
  assert.equal(away.now, true, 'one more try changes nothing');
  link('denied'); assert.equal(away.now, false, 'that is told in another way');
  link('offline'); await pass(1500); assert.equal(away.now, false);
  link('connecting'); await pass(1000); assert.equal(away.now, false, 'while it tries again there is a little more time');
  link('offline'); assert.equal(away.now, true);
  assert.deepEqual(said, [false, true, false, true]);
});
