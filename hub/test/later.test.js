// The smart home comes with a later version (shared/later.js). While it is switched off, nobody sees or reaches anything of it, and a key that was saved stays where it is.
// Its own tests run with it switched on, see smart-home.js.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import test from 'node:test';
import { HOME_LATER, later } from '../../shared/later.js';
import { checkOrder } from '../src/itself/orders.js';
import { sources } from '../src/itself/sources.js';
import { buildPrompt } from '../src/prompt.js';
import { toolSchemas, toolsFor } from '../src/tools/index.js';
import { fakeAI, readyPhone, startHub } from './helpers.js';

const TOKEN = 'token-of-the-house-4711', WORDS = /home_(list|set)|home assistant|\blights?\b|heating|thermostat|\bblinds?\b|\blocks?\b|(?<!\bin )\bthe home\b(?! (?:folder|screen|lab|network|page|server|directory|town))/i;
const here = (parts, run = {}) => ({ ...parts, signal: new AbortController().signal, run: { said: [], seen: new Set(), seenBefore: new Set(), written: new Set(), links: new Set(), linkReads: new Set(), tools: toolsFor(parts), ...run } });

/** A server on which Home Assistant was connected before. asked: everything that arrives there. */
async function start(t) {
  const asked = [], house = createServer((request, response) => { asked.push(request.url); response.end('[]'); });
  await new Promise((done) => house.listen(0, '127.0.0.1', done));
  const ai = await fakeAI(), world = await startHub(), saved = JSON.stringify({ url: `http://127.0.0.1:${house.address().port}`, token: TOKEN });
  world.store.setHome(null);
  const file = world.store.path('home.json'); writeFileSync(file, saved);
  const one = await readyPhone(world, ai);
  t.after(() => { one.close(); world.close(); ai.close(); house.close(); });
  return { ...world, ai, one, asked, untouched: () => assert.equal(readFileSync(file, 'utf8'), saved) };
}

test('it is switched off in the version that goes out', () => assert.equal(later.smartHome, false));

test('the AI gets no tool for it and no word of it, also in a run by itself and as a helper', async (t) => {
  const { parts, store, untouched } = await start(t);
  for (const job of [false, true]) {
    const tools = toolsFor(parts, { job }), sent = `${JSON.stringify(toolSchemas(tools))}\n${buildPrompt(parts, { tools, job }).text}`;
    assert.deepEqual(tools.filter(({ name, where }) => /^home_/.test(name) || where === 'home').map(({ name }) => name), []);
    for (const line of sent.split(/\n|\\n|(?<=\.) /)) assert.doesNotMatch(line, WORDS);
  }
  for (const { name } of parts.skills.list()) assert.doesNotMatch(parts.skills.read(name).text, /home_(list|set)|home assistant/i, name);
  assert.doesNotMatch(parts.skills.read('morning-brief').text, WORDS);
  assert.ok(!parts.skills.list().some(({ name }) => name === 'restart-router'), 'it needs a smart plug'); assert.match(parts.skills.read('slow-internet').text, /By hand: unplug it/); assert.doesNotMatch(parts.skills.read('slow-internet').text, /restart-router/);
  assert.deepEqual([store.home(), store.secrets().includes(TOKEN)], [null, true], 'the key is still a secret');
  untouched();
});

test('nobody asks the saved Home Assistant, and a phone can neither see, change nor remove it', async (t) => {
  const { parts, one, asked, untouched } = await start(t);
  assert.deepEqual([parts.settings().home, sources(parts).some(({ name }) => name === 'home'), parts.rounds.view().sources.some(({ name }) => name === 'home')], [null, false, false]);
  for (const message of [{ type: 'setHome', url: 'http://127.0.0.1:8123', token: 'x' }, { type: 'setHome', url: '', remove: true }]) {
    one.send(message);
    const answer = await one.until('settingsError', ({ about }) => about === 'home');
    assert.equal(answer.error, HOME_LATER);
  }
  assert.deepEqual(asked, []);
  untouched();
});

test('who asks for the lights hears that they come later, and a tool that the AI makes up does nothing', async (t) => {
  const { ai, one, asked, parts } = await start(t);
  const ask = async (text, ...script) => { const from = ai.calls.length; ai.script = script; one.say(text); await one.until('done'); return ai.calls.slice(from).map(({ body }) => JSON.stringify(body.messages)); };
  const [first, second] = await ask('Turn off the lights', { calls: [['home_set', { device: 'light.hall', action: 'off' }]] }, { text: 'That comes later.' });
  assert.ok(first.includes(HOME_LATER) && first.includes('say plainly that it comes later'), first.slice(-900));
  assert.match(second, /There is no tool called home_set/);
  const again = (await ask('And the lamp in the hall?', { text: 'Later too.' })).at(-1);
  assert.equal(again.split(HOME_LATER).length, 2, 'said once in a chat, and it still stands there');
  assert.deepEqual([asked, parts.allow.cards()], [[], []]);
});

test('an ordinary message hears nothing of it', async (t) => {
  const { ai, one } = await start(t);
  for (const text of ['How full is the disk?', 'Restart nginx', 'Which plugins of the wiki are old?', 'Which containers are down?', 'What is in my calendar today?', 'Why is the internet at home so slow?']) {
    ai.script = [{ text: 'Fine.' }]; one.say(text); await one.until('done');
  }
  assert.ok(ai.calls.length >= 6, 'the AI was asked each time');
  assert.equal(JSON.stringify(ai.calls.map(({ body }) => body)).includes(HOME_LATER), false);
});

test('no standing order waits for it or may do it, also none from before', async (t) => {
  const { parts, store } = await start(t), order = { name: 'pump', what: 'Turn it on.' }, problems = async (args) => (await checkOrder({ ...order, ...args }, here(parts))).problems.join('\n');
  assert.ok((await problems({ on: 'device', target: 'switch.pump' })).includes(HOME_LATER));
  for (const row of ['home switch.pump on', 'turn on the lights', 'unlock the front door', 'close the blinds']) assert.ok((await problems({ on: 'service', target: 'nginx.service', may: [row] })).includes(HOME_LATER), row);
  assert.doesNotMatch(await problems({ on: 'service', target: 'nginx.service', may: ['nonsense'] }), /home DEVICE/);
  assert.equal(await problems({ on: 'service', target: 'nginx.service', may: ['run cat /srv/door.log'] }), '', 'a command may have such a word in it');
  // One that was set up while it was switched on: its deed for the home does not count, and its page says why it does not start.
  const act = { kind: 'home', device: 'switch.pump', action: 'on' }, unit = { kind: 'unit', unit: 'nginx.service', action: 'restart' };
  const { made } = await checkOrder({ ...order, on: 'service', target: 'nginx.service', may: ['restart nginx.service'] }, here(parts));
  assert.deepEqual(made.order.rights.map((one) => one.act), [unit]);
  Object.assign(made.order, { on: 'device', target: 'switch.pump', rights: [{ act, says: 'Turn on switch.pump', did: 'Turned on switch.pump', how: 'home_set' }, ...made.order.rights] });
  const { id } = parts.orders.add(made), job = parts.schedule.orders().find((one) => one.id === id), lines = parts.orders.lines(job);
  assert.deepEqual([lines.may, lines.when], [['Restart nginx.service'], `When switch.pump changes. It does not start now. ${HOME_LATER}`]);
  assert.doesNotMatch(parts.orders.message(job, Date.now()).text, /home_set/);
  const run = { job: { id }, seen: new Set() };
  assert.deepEqual([parts.orders.may(run, { ...act, level: 'ask' }), parts.orders.may(run, { ...unit, level: 'serious' })], [false, true]);
  // The same for what was always allowed.
  const entry = (kind) => ({ id: kind, kind, key: kind, label: kind, at: Date.now(), lastUsed: Date.now() }); store.setAllowed([entry('home'), entry('command')]);
  assert.deepEqual([parts.allow.list().map(({ kind }) => kind), store.allowed().length], [['command'], 2]);
});

test('every skill that came with Beeko can still be read', async (t) => {
  const { parts } = await start(t);
  for (const name of readdirSync(new URL('../skills', import.meta.url)).filter((one) => one !== 'restart-router')) assert.ok(parts.skills.whole(name)?.text.length > 200, name);
});
