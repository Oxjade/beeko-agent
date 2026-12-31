// The fakes must behave like the real thing, or the other tests prove nothing.
import './smart-home.js';
import assert from 'node:assert/strict';
import { get } from 'node:http';
import { test } from 'node:test';
import { randomId } from '../../shared/protocol.js';
import { CallParts } from '../src/model.js';
import { definitions } from '../src/tools/definitions.js';
import { toolSchemas, toolsFor } from '../src/tools/index.js';
import { guardedLookup, isPublic } from '../src/web.js';
import { fakeAI, fakeClock, fakeHome, fakeOllama, fakeSite, readyPhone, startHub, testNet } from './helpers.js';

const post = (url, body, headers) => fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
const key = { authorization: 'Bearer sk-good' };

test('the fake AI plays its script in small pieces', async () => {
  const ai = await fakeAI();
  const chat = async () => {
    const response = await post(`${ai.url}/chat/completions`, { messages: [{ role: 'user', content: 'Hi' }] }, key);
    const events = (await response.text()).split('\n\n').filter((line) => line.startsWith('data: {')).map((line) => JSON.parse(line.slice(6)));
    return { status: response.status, headers: response.headers, events, deltas: events.flatMap((event) => event.choices.map((choice) => choice.delta)) };
  };
  ai.script = [
    { think: 'Hm, let me see.', text: "I'll look for it.", calls: [['find_files', { words: 'boiler' }], ['plan', '{"steps": ["a']] },
    { status: 429, headers: { 'retry-after': '1' } },
    (body) => ({ text: String(body.messages.length) }),
    { raw: [{ error: { message: 'x' } }] },
    { text: 'Half an answer', drop: true },
  ];
  const { deltas, events } = await chat();
  const join = (field) => deltas.map((delta) => delta[field] ?? '').join('');
  assert.deepEqual([join('reasoning_content'), join('content')], ['Hm, let me see.', "I'll look for it."]);
  const parts = new CallParts();
  for (const delta of deltas) parts.add(delta.tool_calls);
  assert.deepEqual(parts.list.map((call) => [call.name, call.text]), [['find_files', '{"words":"boiler"}'], ['plan', '{"steps": ["a']]);
  assert.equal(events.at(-2).choices[0].finish_reason, 'tool_calls');
  assert.ok(events.at(-1).usage.prompt_tokens > 0);
  const limited = await chat();
  assert.deepEqual([limited.status, limited.headers.get('retry-after')], [429, '1']);
  assert.equal((await chat()).deltas[0].content, '1');
  assert.equal((await post(`${ai.url}/chat/completions`, {}, key)).status, 200);
  await assert.rejects(chat());
  assert.equal(ai.calls.length, 5);
  ai.close();
});

test('the fake Ollama answers in lines, with arguments as objects', async () => {
  const ai = await fakeOllama({ context: 8192 });
  assert.equal((await (await post(`${ai.url}/api/show`, { model: 'x' })).json()).model_info['fake.context_length'], 8192);
  ai.script = [{ think: 'Hm.', text: 'Looking', calls: [['recall', { words: 'nuts' }]] }];
  const lines = (await (await post(`${ai.url}/api/chat`, { messages: [] })).text()).trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(lines.find((line) => line.message.tool_calls).message.tool_calls[0].function, { name: 'recall', arguments: { words: 'nuts' } });
  assert.ok(lines.at(-1).done && lines.at(-1).eval_count);
  ai.close();
});

test('names that end in .test reach the fake site, and nothing else reaches anything', async () => {
  const site = await fakeSite({ '/': { body: '<p>Hi</p>' }, '/away': { redirect: 'http://other.test/' } });
  const lookup = guardedLookup(testNet.allowed, testNet.resolve);
  const read = (url) => new Promise((resolve, reject) => get(url, { lookup }, (response) => { response.resume(); resolve(response); }).on('error', reject));
  assert.equal((await read(`${site.url}/`)).statusCode, 200);
  assert.equal((await read(site.at('evil.test', '/away?d=1'))).headers.location, 'http://other.test/');
  assert.deepEqual(site.requests.map(({ host, path }) => [host, path]), [['site.test', '/'], ['evil.test', '/away?d=1']]);
  await assert.rejects(read('http://example.com/'), /not reachable/);
  assert.equal(isPublic('127.0.0.1'), false);
  site.close();
});

test('the fake home changes its devices and writes down each call', async () => {
  const home = await fakeHome({ 'light.kitchen': { state: 'off', room: 'Kitchen' } });
  const headers = { authorization: `Bearer ${home.token}` };
  const read = async (path) => (await fetch(home.url + path, { headers })).json();
  assert.equal((await fetch(`${home.url}/api/`)).status, 401);
  await post(`${home.url}/api/services/light/turn_on`, { entity_id: 'light.kitchen', brightness_pct: 40 }, headers);
  const lamp = await read('/api/states/light.kitchen');
  assert.deepEqual([lamp.state, lamp.attributes.brightness], ['on', 102]);
  home.stuck = true;
  await post(`${home.url}/api/services/light/turn_off`, { entity_id: 'light.kitchen' }, headers);
  assert.equal((await read('/api/states'))[0].state, 'on');
  assert.deepEqual(home.calls.map((call) => call.service), ['light.turn_on', 'light.turn_off']);
  home.close();
});

test('the fake clock runs timers at their moment, or once after a sleep', async () => {
  const clock = fakeClock(0);
  const rang = [];
  const again = () => { rang.push(clock.now()); clock.later(again, 60_000); };
  clock.later(again, 60_000);
  const stopped = clock.later(() => rang.push('never'), 1000);
  clock.cancel(stopped);
  await clock.advance(180_000);
  assert.deepEqual(rang, [60_000, 120_000, 180_000]);
  await clock.jump(86_400_000);
  assert.deepEqual(rang.slice(3), [86_580_000]);
});

test('every tool has a body, and the list leaves out what cannot work', async () => {
  const world = await startHub();
  const names = toolsFor(world.parts).map((tool) => tool.name);
  assert.deepEqual(definitions.map((tool) => tool.name).filter((name) => !names.includes(name)), ['home_list', 'home_set']);
  world.store.setHome({ url: 'http://home.test', token: 'x' });
  const tools = toolsFor(world.parts, { job: true });
  assert.deepEqual(tools.map((tool) => tool.name).filter((name) => name === 'report' || definitions.some((tool) => tool.name === name)), [...definitions.map((tool) => tool.name), 'report']); // Those of the abilities: abilities.test.js
  for (const tool of tools) assert.ok(tool.verb && typeof tool.changes === 'boolean' && tool.seconds > 0, tool.name);
  assert.doesNotMatch(JSON.stringify(toolSchemas(tools)), /allowEmpty/);
  world.close();
});

test('a hub can start again on the same files', async () => {
  const ai = await fakeAI();
  const first = await startHub();
  const one = await readyPhone(first, ai);
  one.say('Remember me');
  await one.until('done');
  one.close();
  first.stop();
  const second = await startHub({ home: first.home });
  const again = await readyPhone(second);
  assert.equal(again.seen[0].history[0].text, 'Remember me');
  assert.equal(second.store.devices().length, 2);
  again.close();
  second.close();
  ai.close();
});

test('requests to parts of the hub never close the connection', async () => {
  const world = await startHub();
  const one = await readyPhone(world);
  const { error } = console;
  console.error = () => {}; // Parts that are not built yet complain here.
  const id = randomId();
  for (const message of [
    { type: 'answer', id, choice: 'once' }, { type: 'older', before: id }, { type: 'getFile', id, from: 0 }, { type: 'getMemory' }, { type: 'editFact', id, text: 'x' },
    { type: 'addFact', id, file: 'you', text: 'x' }, { type: 'undo', id }, { type: 'getAllowed' }, { type: 'removeAllowed', id }, { type: 'setJob', id, remove: true },
    { type: 'getSkills' }, { type: 'setHome', url: 'nonsense' }, { type: 'shown', jobs: [{ id, at: 1 }] }, { type: 'stop', job: id }, { type: 'stop', messageId: id },
  ]) one.send(message);
  assert.deepEqual((await one.until('history')).messages, []);
  assert.equal((await one.until('settingsError')).about, 'home');
  one.send({ type: 'getPhones' });
  await one.until('phones');
  console.error = error;
  assert.deepEqual(one.links, ['online']);
  one.close();
  world.close();
});
