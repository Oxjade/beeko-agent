// A connected service that takes the question and says nothing: the others are there at once, it is remembered for a while, and Beeko says it.
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { calendarChange, everywhere, sources } from '../src/connect/tools-calendar.js';
import { REST_MS } from '../src/connect/index.js';
import { realClock } from '../src/server.js';
import { allow, fakeAI, readyPhone, startHub } from './helpers.js';
import { mcp } from './mcp-stand.js';

let ai, world, one, stands = [];
beforeEach(async () => { ai = await fakeAI(); });
afterEach(() => { one?.close(); world?.close(); ai.close(); for (const stand of stands.splice(0)) stand.close(); one = world = null; });
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref());

const until = async (test) => { for (;;) { const { connections } = await one.until('connections'); if (test(connections)) return connections; } };
const results = () => ai.calls.at(-1).body.messages.filter((message) => message.role === 'tool').map((message) => message.content);
/** Says it, taps yes when a card comes, and gives how long it took. */
async function ask(call, card) { const began = performance.now(); ai.script = [{ calls: [call] }, { text: 'Fine.' }]; one.say('Look for hello'); if (card) await allow(one, 'once'); await one.until('done'); return performance.now() - began; }
const use = (tool) => ['connection_use', { tool, input: { words: 'hello' } }];
/** Two services whose tools the person agreed to. */
async function two() {
  let now = Date.now(); const clock = { ...realClock, now: () => now }; world = await startHub({ clock }); one = await readyPhone(world, ai);
  const made = [];
  for (const host of ['good.test', 'mute.test']) {
    const stand = await mcp({ host }); stands.push(stand); made.push(stand);
    one.send({ type: 'setConnection', kind: 'tools', address: stand.url }); const { id } = (await until((all) => all.find(({ name, tools }) => name === host && tools))).find(({ name }) => name === host);
    one.send({ type: 'setConnection', id, accept: true }); await until((all) => all.find((item) => item.id === id).tools.every(({ state }) => state === 'ok')); stand.id = id;
  }
  const [good, mute] = made, { connections } = world.parts;
  return { good, mute, connections, later: (ms) => { now += ms; }, forget: () => { for (const { id } of made) connections.forget(id); } };
}

test('One silent service beside a good one: the good one is used at once, three times', async () => {
  const { good, mute, forget } = await two(); mute.mute = true; forget();
  for (let i = 1; i <= 3; i++) { const ms = await ask(use('good_test/search'), true); assert.ok(ms < 3000, `question ${i} took ${Math.round(ms)} ms`); assert.equal(good.calls.length, i); }
});

test('A look at all services waits a short time once, says who is silent, and does not wait for it again', async () => {
  const { mute, connections, later, forget } = await two(); mute.mute = true; forget();
  const times = []; for (let i = 0; i < 3; i++) { times.push(Math.round(await ask(['connection_find', {}]))); assert.match(results().at(-1), /good_test\/search/); assert.match(results().at(-1), /mute\.test did not answer\./); }
  assert.ok(times[0] < 6000 && times[1] < 1500 && times[2] < 1500, `${times} ms`);
  assert.equal(one.seen.findLast(({ type }) => type === 'connections').connections[1].away, 'mute.test did not answer.', 'the page says it too');
  // It is asked again after a while, and is back without a word from the person.
  mute.mute = false; later(REST_MS + 1); await ask(['connection_find', {}]); assert.match(results().at(-1), /mute_test\/search/); assert.equal(connections.silent.size, 0);
});

test('One that is only slow comes in behind the answer, and its tools are there with the next question', async () => {
  const { mute, connections, forget } = await two(); mute.wait = 5000; forget();
  assert.deepEqual([...new Set((await connections.tools()).map(({ connection }) => connection.name))], ['good.test']); assert.equal(connections.silent.get(mute.id), 'mute.test did not answer.');
  const [item] = await connections.tools(undefined, { only: mute.id }); assert.equal(item.connection.name, 'mute.test', 'who means just this one waits for the question that is still open'); assert.equal(connections.silent.size, 0);
});

test('The silent service itself: its own call hears that it did not answer, no other service is taken for it, and "Try again" asks at once', async () => {
  const { good, mute, forget } = await two(); mute.mute = true; forget(); await ask(['connection_find', {}]);
  const asked = mute.asked.length; one.send({ type: 'setConnection', id: mute.id, look: true });
  await new Promise((done) => setTimeout(done, 500)); assert.ok(mute.asked.length > asked, 'the person does not have to wait until its rest is over');
  await ask(use('mute_test/search')); assert.match(results().at(-1), /Not run\. mute\.test did not answer\. Tell the person\./); assert.equal(good.calls.length, 0);
});

test('Calendars: one that is silent holds up neither the calendar that is meant nor the next look', async (t) => {
  const real = setTimeout, flush = () => new Promise((done) => real(done, 300)); t.mock.timers.enable({ apis: ['setTimeout'] });
  const all = [{ id: 'a', name: 'Mute', may: 'send', config: {} }, { id: 'b', name: 'Good', may: 'send', config: {} }], rests = new Set(), calendars = [{ name: 'Home', address: 'http://x/home/', write: true }];
  const connections = { all: () => all, rest: (id) => rests.add(id), awake: (list) => { const some = list.filter(({ id }) => !rests.has(id)); return some.length ? some : list; }, trouble() {}, line: async ({ id }) => (id === 'a' ? { places: () => new Promise(() => {}) } : { places: async () => ({ calendars, me: [] }), events: async () => Object.assign([], { missing: [] }) }) };
  const here = { connections, store: { options: () => ({ zone: 'UTC' }) }, clock: { now: () => Date.parse('2027-01-01T08:00:00Z') }, signal: AbortSignal.timeout(60_000), run: { said: [] } };
  /** What came of it after so much time. */
  const after = async (ms, work) => { const going = work.then((value) => ({ value }), (error) => ({ error: error.message })); await flush(); t.mock.timers.tick(ms); return Promise.race([going, flush().then(() => 'still waiting')]); };
  const ask = (more) => calendarChange.rule({ action: 'add', title: 'Tea', start: '2027-01-02T10:00', end: '2027-01-02T11:00', ...more }, here);
  // The one that is meant waits for the silent one once, and never again.
  const named = async () => { const going = ask({ calendar: 'Home' }); for (let i = 0; i < 40 && await Promise.race([going.then(() => false), flush().then(() => true)]); i++) t.mock.timers.tick(1000); return (await going).card.title; };
  assert.match(await named(), /^Add "Tea"/); assert.deepEqual([...rests], ['a']);
  assert.deepEqual(await after(0, ask({})), { error: 'Mute did not answer.' }); // Without a name the first one is meant, and Beeko does not quietly take another.
  const look = () => everywhere(connections, async (line) => { await line.places(); return [1]; }), some = { value: { found: [1], missing: ['Mute'] } };
  assert.deepEqual(await after(0, look()), some, 'it is left alone for a while'); rests.clear();
  assert.equal(await after(14_000, look()), 'still waiting'); assert.deepEqual(await after(15_000, look()), some);
});

test('Calendars in the rounds: news of the good one come while the other is silent, and what is back is not taken for new', async (t) => {
  const real = setTimeout, flush = () => new Promise((done) => real(done, 100)); t.mock.timers.enable({ apis: ['setTimeout'] });
  const all = [{ id: 'a', name: 'Mute', may: 'send', config: {} }, { id: 'b', name: 'Good', may: 'send', config: {} }], state = {}, now = Date.parse('2027-01-01T08:00:00Z'); let mute = false, mark = 1; const rests = new Set();
  const invitation = (uid) => ({ uid, title: uid, organizer: 'tom@example.org', host: 'Tom', people: [{ address: 'me@example.org', says: 'needs-action' }], start: new Date(now + 3_600_000), end: new Date(now + 7_200_000), notes: '' }), has = { a: [invitation('Old')], b: [] };
  const line = async ({ id }) => { const say = (value) => (mute && id === 'a' ? new Promise(() => {}) : Promise.resolve(value)); return { marks: () => say(`${id} ${mark}`), places: () => say({ calendars: [], me: ['me@example.org'] }), events: () => say(Object.assign([...has[id]], { missing: [], broken: 0 })) }; };
  const connections = { all: () => all, one: (id) => all.find((one) => one.id === id), awake: (list) => { const some = list.filter(({ id }) => !rests.has(id)); return some.length ? some : list; }, rest: (id) => rests.add(id), trouble() {}, line }, log = { state: (name, none) => state[name] ?? none, setState: (name, value) => { state[name] = value; } }, [source] = sources({ connections, log });
  const news = async () => { const going = source.news({ now, zone: 'UTC', signal: AbortSignal.timeout(60_000) }); for (let i = 0; i < 29 && await Promise.race([going.then(() => false, () => false), flush().then(() => true)]); i++) t.mock.timers.tick(1000); return (await Promise.race([going, flush().then(() => [{ text: 'nothing within the 30 seconds of a round' }])])).map(({ text }) => text.slice(0, 40)); };
  assert.deepEqual(await news(), []); mute = true; mark = 2; has.b.push(invitation('Fresh'));
  assert.deepEqual(await news(), ['Tom (tom@example.org) invites you to "Fr']); mute = false; mark = 3; rests.clear();
  assert.equal((await news()).length, 1);
});
