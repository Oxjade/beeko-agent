// The run loop (section 10.2 of the design) and its requests. The tools here are stand-ins; the real ones have their own tests.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { hideSecrets, outside, printedCall, showable } from '../src/checks.js';
import { estimate, sizes, stamp, toMessages } from '../src/context.js';
import { Log } from '../src/log.js';
import { bodyFor, checkBaseUrl, connectModel, noAnswer } from '../src/model.js';
import { buildPrompt, chatPrompt, ownEdit } from '../src/prompt.js';
import * as computer from '../src/tools/computer.js';
import * as everyday from '../src/tools/everyday.js';
import * as files from '../src/tools/files.js';
import { toolSchemas, toolsFor } from '../src/tools/index.js';
import { allow, effort, fakeAI, fakeClock, fakeOllama, readyPhone, startHub } from './helpers.js';
import { abilities } from '../src/abilities.js';

/** Real time, a hundred times faster, so that waiting before a retry takes no time. */
const quickClock = { now: () => Date.now(), later: (fn, ms) => setTimeout(fn, ms / 100).unref(), cancel: clearTimeout };

// ---- Stand-ins for the tools. ran holds every call that really ran ----

const ran = [];
/** @type {Record<string, (args: any, here: any) => any>} */
let does = {};
const bodies = Object.values({ ...computer, ...everyday, ...files }).filter((item) => item.verb && item.name !== 'plan');
for (const body of bodies) {
  Object.assign(body, {
    title: (args) => `${body.name} ${args.path ?? args.words ?? args.command ?? ''}`.trim(),
    rule: () => ({ level: body.name === 'run_command' ? 'ask' : 'free', card: { about: 'command', title: 'Run a command?' } }),
    run: async (args, here) => {
      ran.push([body.name, args]);
      return await does[body.name]?.(args, here) ?? { ok: true, text: `${body.name} worked`, done: `Did ${body.name}` };
    },
  });
}

/** A hub of its own with one phone. ask(text) sends a message and waits for its answer. */
async function start(script = [], { clock = quickClock, ...options } = {}) {
  ran.length = 0;
  does = {};
  const ai = await fakeAI();
  ai.script = script;
  const world = await startHub({ clock, ...options });
  const one = await readyPhone(world, ai);
  world.store.changeOptions({ zone: 'Europe/London' });
  world.store.changeModel({ context: 128_000 }); // An unknown service at home would get a small one.
  const ask = async (text) => { one.say(text); return (await one.until('done')).message; };
  const sent = (index = -1) => ai.calls.at(index).body;
  const close = () => { one.close(); world.close(); ai.close(); };
  return { ai, world, one, ask, sent, close };
}
const types = (one) => one.seen.map((message) => message.type);
const results = (body) => body.messages.filter((message) => message.role === 'tool').map((message) => message.content);
const find = (words) => ['find_files', { words }];
const rowsOf = (world) => world.log.rows('main');

// ---- The tests of the first version ----

let ai;
let world;
before(async () => { ai = await fakeAI(); world = await startHub({ clock: quickClock }); });
after(() => { ai.close(); world.close(); });
/** The chat as it is on disk. */
function saved() {
  const log = new Log(world.folder);
  const { messages } = log.chat();
  log.close();
  return messages;
}

test('chat streams a reply, saves it, and shows it on the next connection', async () => {
  const one = await readyPhone(world, ai);
  const id = one.say('Hi there');
  one.send({ type: 'send', id, text: 'Hi there' }); // The same message twice is only handled once.
  const { message } = await one.until('done');
  assert.equal(message.text, 'Hello from the fake model.');
  assert.equal(message.status, undefined);
  const sent = ai.calls.at(-1).body.messages;
  assert.equal(sent[0].role, 'system');
  assert.match(sent.at(-1).content, /^\[\w{3} \d+ \w+ \d{4}, \d\d:\d\d, [\w/]+\] Hi there$/);
  assert.equal(saved().filter((item) => item.text === 'Hi there').length, 1);
  const again = await readyPhone(world, ai, 'Second phone');
  const { history } = again.seen[0];
  assert.equal(history.at(-2).text, message.text);
  assert.match(history.at(-1).text, /Second phone/); // The notice about the new phone.
  one.close();
  again.close();
});

test('a reply can be stopped, and a message that waited then starts its own run', async () => {
  const one = await readyPhone(world, ai);
  ai.hold = true;
  one.say('Long story');
  await one.until('delta');
  const id = one.say('Another');
  assert.equal((await one.until('message', ({ message }) => message.id === id)).message.state, 'waiting');
  ai.hold = false;
  one.send({ type: 'stop' });
  const { message } = await one.until('done');
  assert.equal(message.status, 'stopped');
  assert.equal(message.text, 'Hello ');
  assert.deepEqual((await one.until('seen')).ids, [id]);
  assert.equal((await one.until('done')).message.text, 'Hello from the fake model.');
  assert.match(ai.calls.at(-1).body.messages.at(-2).content, /Hello \n\[The person stopped this reply here\.\]/);
  one.close();
});

test('stop still works after Node has cleaned its memory', async () => {
  setFlagsFromString('--expose-gc');
  const clean = runInNewContext('gc'), one = await readyPhone(world, ai);
  ai.hold = true;
  one.say('Long story');
  await one.until('delta');
  for (let i = 0; i < 6; i++) { clean(); await new Promise((done) => setTimeout(done, 30)); }
  ai.hold = false;
  one.send({ type: 'stop' });
  assert.equal((await one.until('done')).message.status, 'stopped');
  one.close();
});

test('AI service problems are explained in plain words', async () => {
  const one = await readyPhone(world, ai);
  for (const [status, words] of [[401, /did not accept your key/], [402, /out of credit/], [429, /too many requests/], [500, /having problems/]]) {
    ai.status = status;
    one.say(`Status ${status}`);
    assert.match((await one.until('done')).message.error, words);
  }
  ai.status = 200;
  ai.cut = true;
  one.say('Cut');
  const { message } = await one.until('done');
  ai.cut = false;
  assert.equal(message.text, 'Hello ');
  assert.match(message.error, /cut off/);
  one.close();
});

test('the AI key is checked, never sent back, and never given to another service', async () => {
  const one = await readyPhone(world, ai);
  one.send({ type: 'setModel', baseUrl: ai.url, model: 'fake', key: 'sk-wrong' });
  assert.match((await one.until('settingsError')).error, /did not accept that key/);
  assert.equal(world.store.model().key, 'sk-good');
  one.send({ type: 'setModel', baseUrl: 'https://evil.example', model: 'fake' });
  assert.match((await one.until('settingsError')).error, /Enter your key/);
  one.send({ type: 'setModel', baseUrl: ai.url, model: 'fake-2' });
  const { baseUrl, model, ready } = (await one.until('settings')).settings;
  assert.deepEqual({ baseUrl, model, ready }, { baseUrl: ai.url, model: 'fake-2', ready: true });
  assert.doesNotMatch(JSON.stringify(one.seen), /sk-good/);
  one.close();
});

test('AI service addresses must be secure unless they are on the home network', () => {
  assert.equal(checkBaseUrl('https://api.deepseek.com/'), 'https://api.deepseek.com');
  assert.equal(checkBaseUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1');
  for (const bad of ['http://api.deepseek.com', 'file:///etc/passwd', 'not an address', '', 'http://10.evil.com', 'https://a:b@c.com', 'a:b@c.com']) assert.throws(() => checkBaseUrl(bad));
});

test('an address without http is completed: http at home, https everywhere else', () => {
  const whole = {
    'homeassistant.local:8123': 'http://homeassistant.local:8123', '192.168.1.20:8123': 'http://192.168.1.20:8123', 'localhost:11434/v1': 'http://localhost:11434/v1', 'homeassistant:8123': 'http://homeassistant:8123',
    ' nas.lan ': 'http://nas.lan', '[::1]:8123': 'http://[::1]:8123', 'api.deepseek.com': 'https://api.deepseek.com', 'my-home.duckdns.org:8123/': 'https://my-home.duckdns.org:8123', '8.8.8.8': 'https://8.8.8.8',
    'http://192.168.1.20:8123': 'http://192.168.1.20:8123', '192.168.1.20.evil.com': 'https://192.168.1.20.evil.com',
  };
  for (const [typed, address] of Object.entries(whole)) assert.equal(checkBaseUrl(typed), address);
});

test('deleting the chat clears it everywhere', async () => {
  const one = await readyPhone(world, ai);
  one.send({ type: 'clear' });
  await one.until('cleared');
  assert.equal(saved().length, 0);
  one.close();
});


// ---- Rounds and tools ----

test('one tool, then an answer: the model gets its call and result back, and the phone sees each step', async () => {
  const { one, ask, sent, world, ai, close } = await start([{ text: "I'll look.", calls: [find('boiler')] }, { text: 'Found it.', usage: { input: 100, cached: 40, output: 5 } }]);
  const message = await ask('Where is the boiler contract?');
  assert.equal(message.text, 'Found it.');
  const { messages } = sent();
  const [{ content, tool_calls: calls }, result] = messages.slice(-2);
  assert.deepEqual([content, calls[0].function], ["I'll look.", { name: 'find_files', arguments: '{"words":"boiler"}' }]);
  assert.deepEqual(result, { role: 'tool', tool_call_id: calls[0].id, content: 'find_files worked' });
  assert.deepEqual(message.steps.map(({ verb, text, state }) => [verb, text, state]), [['thinking', "I'll look.", 'done'], ['searching', 'Did find_files', 'done']]);
  const order = types(one).filter((type) => ['aside', 'step', 'done'].includes(type));
  assert.deepEqual(order, ['aside', 'step', 'step', 'done']);
  assert.equal(message.cost.cached, 40);
  assert.ok(message.cost.input > 100);
  assert.equal(ai.calls.length, 2);
  assert.deepEqual(world.log.states('open:'), []);
  close();
});

test('what Beeko says before it does something comes whole, however long it is', async () => {
  const words = `First I look for the contract. ${'Then I read every page of it, slowly. '.repeat(12)}Now I begin.`;
  const { ask, close } = await start([{ text: words, calls: [find('boiler')] }, { text: 'Found it.' }]);
  assert.equal((await ask('Where is the boiler contract?')).steps[0].text, words);
  close();
});

test('tools that only look run at the same time, and their results keep the order of the calls', async () => {
  const { ask, sent, close } = await start([{ calls: [find('a'), find('b'), find('c')] }, { text: 'Done.' }]);
  let open = 0;
  let most = 0;
  does.find_files = async ({ words }) => {
    most = Math.max(most, ++open);
    await new Promise((resolve) => setTimeout(resolve, { a: 30, b: 20, c: 10 }[words]));
    open--;
    return { ok: true, text: `result ${words}` };
  };
  await ask('Look');
  assert.equal(most, 3);
  assert.deepEqual(results(sent()), ['result a', 'result b', 'result c']);
  close();
});

test('calls run one after the other when one of them changes something', async () => {
  const { ask, close } = await start([{ calls: [find('a'), ['write_file', { path: 'x', text: 'y' }]] }, { text: 'Done.' }]);
  const events = [];
  for (const name of ['find_files', 'write_file']) does[name] = async () => { events.push(`${name} starts`); await new Promise((resolve) => setTimeout(resolve, 10)); events.push(`${name} ends`); };
  await ask('Do it');
  assert.deepEqual(events, ['find_files starts', 'find_files ends', 'write_file starts', 'write_file ends']);
  close();
});

test('calls in odd pieces are put together, with index 0 every time and without ids', async () => {
  const piece = (part, id) => ({ choices: [{ delta: { tool_calls: [{ index: 0, ...(id && { id }), function: part }] } }] });
  const end = { choices: [{ delta: {}, finish_reason: 'stop' }] };
  const { ask, sent, close } = await start([
    { raw: [piece({ name: 'find_files', arguments: '{"wor' }, 'x1'), piece({ arguments: 'ds":"a"}' }), piece({ name: 'find_files', arguments: '{"words":"b"}' }, 'x2'), end] },
    { raw: [piece({ name: 'find_files', arguments: '{"wor' }), piece({ arguments: 'ds":"c"}' }), piece({ name: 'find_files', arguments: '{"words":"d"}' }), end] },
    { text: 'Done.' },
  ]);
  await ask('Look');
  assert.deepEqual(ran.map(([, args]) => args.words), ['a', 'b', 'c', 'd']);
  const ids = sent().messages.flatMap((message) => message.tool_calls ?? []).map((call) => call.id);
  assert.deepEqual(ids.slice(0, 2), ['x1', 'x2']);
  assert.equal(new Set(ids).size, 4);
  close();
});

test('wrong arguments are fixed or explained all at once, and nothing runs', async () => {
  const { ask, sent, close } = await start([
    { calls: [['functions.Read_File', { path: 5, from_line: '3' }], ['read_file', { from_line: 'x', lines: 1.5 }], ['make_coffee', {}], ['read_file', 'not json at all']] },
    { calls: Array.from({ length: 90 }, (_, index) => find(`w${index}`)) },
    { text: 'Done.' },
  ]);
  await ask('Read');
  assert.deepEqual(ran[0], ['read_file', { path: '5', from_line: 3 }]);
  const texts = results(sent());
  assert.equal(texts[1], 'read_file did not run.\n- path: missing. It must be text.\n- from_line: must be a whole number.\n- lines: must be a whole number.');
  assert.match(texts[2], /^There is no tool called make_coffee\. Your tools are: ask_person, /);
  assert.match(texts[3], /one complete JSON object\. You wrote: not json at all/);
  assert.equal(ran.length, 9);
  assert.deepEqual([texts.length, /\n82 more calls were not run: too many calls at once\. Make at most 8\.$/.test(texts.at(-1))], [12, true]); // The others are not kept.
  assert.deepEqual(sent().messages.flatMap((message) => message.tool_calls ?? [])[3].function, { name: 'read_file', arguments: '{}' });
  close();
});

test('a tool that throws or fails gives an error result and the run goes on', async () => {
  const { ask, sent, close } = await start([{ calls: [['write_file', { path: 'a', text: 'b' }]] }, { calls: [['schedule', { action: 'list' }]] }, { calls: [['remember', { action: 'forget' }]] }, { text: 'It failed.' }]);
  const { error } = console;
  console.error = () => {};
  does.write_file = () => { throw new Error('disk on fire'); };
  does.schedule = () => ({ ok: false, text: 'Not saved. Memory is full.' });
  does.remember = () => ({ ok: false, text: 'Exit code: 1', note: 'Part of it may have happened.' });
  assert.equal((await ask('Write')).text, 'It failed.');
  console.error = error;
  assert.match(results(sent())[0], /^write_file failed: disk on fire\nThis did not happen\. If you do not get it done/);
  assert.match(results(sent())[1], /^Not saved\. Memory is full\.\nThis did not happen/);
  assert.equal(results(sent())[2], 'Exit code: 1\nPart of it may have happened.'); // The tool knows better, so nothing is denied.
  close();
});

test('a tool that takes too long is stopped', async () => {
  const { ask, sent, close } = await start([{ calls: [['read_skill', { name: 'x' }]] }, { text: 'Too slow.' }]);
  let aborted = false;
  does.read_skill = (args, { signal }) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); });
  await ask('Read');
  assert.ok(aborted);
  assert.match(results(sent())[0], /^Stopped after 1 seconds, because it took too long\. It only looked, so nothing has changed\./);
  close();
});

test('a tool that ends because of its time limit says that, and not "This operation was aborted"', async () => {
  const { ask, sent, close } = await start([{ calls: [['read_skill', { name: 'x' }], ['write_file', { path: '~/a', text: 'a' }]] }, { text: 'Too slow.' }]), error = console.error, logged = []; console.error = (...words) => logged.push(words.join(' '));
  does.read_skill = does.write_file = (args, { signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
  await ask('Read'); console.error = error;
  assert.match(results(sent())[0], /^Stopped after 1 seconds, because it took too long\. It only looked, so nothing has changed\. Ask for less at once/); assert.match(results(sent())[1], /^Stopped after \d+ seconds, because it took too long\. Part of it may have happened\. Check the current state/);
  assert.doesNotMatch(JSON.stringify(sent()), /aborted/); assert.deepEqual(logged, []); close();
});

test('results are cleaned, cut, saved whole and fenced, in that order', async () => {
  const { ask, sent, one, world, close } = await start([{ calls: [['read_file', { path: 'big.txt' }]] }, { text: 'Read it.' }, { text: 'Next.' }, { text: 'It is on https://two.test/b' }, { text: 'Here again: [the offer](https://evil.test/c?n=1).' }]);
  let read;
  does.read_file = (args, { run }) => {
    read = run.read.set('big.txt', { whole: true });
    return { ok: true, text: `sk-good\n${'line of text\n'.repeat(3000)}end`, outside: 'the file big.txt' };
  };
  const message = await ask('Read big.txt');
  const [text] = results(sent());
  assert.match(text, /^The text below came from the file big\.txt\.[^]*<<<OUTSIDE TEXT \w+>>>\n\[hidden\]\n[^]*characters left out[^]*end\n<<<END OUTSIDE TEXT \w+>>>\nThe full text is saved\. To read more, call read_file with path ~\/\.beeko\/outputs\/[\w-]+\.txt and from_line\.$/);
  assert.ok(text.length < 13_000);
  const [name] = readdirSync(join(world.folder, 'outputs'));
  assert.equal(readFileSync(join(world.folder, 'outputs', name), 'utf8').length, '[hidden]\n'.length + 39_000 + 3);
  assert.equal(read.size, 0); // It was not seen whole, so write_file must not replace it.
  assert.equal(message.outside, true);
  assert.deepEqual(rowsOf(world).map((row) => [row.kind, row.outside]), [['person', false], ['beeko', false], ['result', true], ['beeko', true]]);
  const next = await ask('And now?');
  assert.equal(next.outside, undefined); // The mark of the run is gone; the mark of the context is in its rows.
  assert.equal((await ask('Where is https://two.test/b ?')).outside, undefined, 'the person wrote this address');
  assert.equal((await ask('Give me the link again')).outside, true, 'an address that may come from the file asks before it opens, also in a later reply');
  one.close();
  close();
});

test('the results of one round share the room', async () => {
  const { ask, sent, close } = await start([{ calls: Array.from({ length: 8 }, (_, index) => ['read_file', { path: `${index}` }]) }, { text: 'Read.' }]);
  does.read_file = ({ path }) => ({ ok: true, text: path === '0' ? 'short' : 'x'.repeat(11_000) });
  await ask('Read all');
  const sizesOf = results(sent()).map((text) => text.length);
  assert.equal(sizesOf[0], 5);
  assert.ok(sizesOf.reduce((sum, size) => sum + size) < 51_000);
  assert.ok(sizesOf[1] > 6000);
  close();
});

// ---- What is sent ----

test('each request begins with exactly the request before it, also in the next message', async () => {
  const { ask, ai, close } = await start([
    ...Array.from({ length: 5 }, (_, index) => ({ think: 'Hm.', text: `Step ${index}.`, calls: [find(`word ${index}`)] })), { text: 'All done.' },
    { calls: [find('more')] }, { text: 'Here.' },
  ]);
  await ask('Look for six things');
  await ask('One more');
  const bodies = ai.calls.map((call) => call.body);
  assert.equal(bodies.length, 8);
  for (const [index, body] of bodies.slice(1).entries()) {
    const old = bodies[index];
    const text = JSON.stringify(old.messages).slice(0, -1);
    assert.equal(JSON.stringify(body.messages).slice(0, text.length), text, `request ${index + 2}`);
    assert.equal(JSON.stringify(body.tools), JSON.stringify(old.tools));
  }
  close();
});

test('only the last message of the person may grow, after a reply that was not kept', async () => {
  const { ask, ai, close } = await start([{ text: '' }, { text: 'Hello.' }, { text: 'Bye.' }]);
  await ask('Hi');
  await ask('Bye');
  const [first, second, third] = ai.calls.map((call) => call.body.messages);
  assert.ok(second.at(-1).content.startsWith(`${first.at(-1).content}\n\nYour last turn ended`));
  assert.deepEqual(third.slice(0, second.length), second);
  close();
});

test('the time is in the message, and the system prompt stays the same the next day', async () => {
  const clock = fakeClock();
  const { ask, sent, close } = await start([], { clock });
  await ask('Hi');
  const before = sent().messages;
  assert.equal(before.at(-1).content, '[Thu 24 Dec 2026, 09:14, Europe/London] Hi');
  await clock.jump(86_400_000);
  await ask('Hi again');
  assert.match(sent().messages.at(-1).content, /^\[Fri 25 Dec 2026, /);
  assert.equal(sent().messages[0].content, before[0].content);
  assert.doesNotMatch(before[0].content, /2026/);
  close();
});

test('DeepSeek gets its reasoning back on every assistant message, others never, and the phone never sees it', async () => {
  const script = () => [{ think: 'Secret plan.', calls: [find('a')] }, { text: 'Done.' }, { text: 'Hi.' }];
  const { fetch } = globalThis;
  for (const deepSeek of [true, false]) {
    const { ai, world, one, ask, close } = await start(script());
    if (deepSeek) {
      world.store.changeModel({ baseUrl: 'https://api.deepseek.com' });
      globalThis.fetch = (url, options) => fetch(String(url).replace('https://api.deepseek.com', ai.url), options);
    }
    await ask('Go');
    await ask('Hello');
    globalThis.fetch = fetch;
    const { body } = ai.calls.at(-1);
    const answers = body.messages.filter((message) => message.role === 'assistant');
    assert.deepEqual(answers.map((message) => message.reasoning_content), deepSeek ? ['Secret plan.', ''] : [undefined, undefined]);
    assert.deepEqual([body.thinking, body.reasoning_effort], deepSeek ? [{ type: 'enabled' }, 'high'] : [undefined, undefined]);
    assert.doesNotMatch(JSON.stringify(one.seen), /Secret plan/);
    close();
  }
  const config = { baseUrl: 'https://api.deepseek.com', model: 'x', key: '', images: true, context: 0, cannot: {} };
  const off = bodyFor(config, { messages: [{ role: 'assistant', content: 'Hi', reasoning_content: 'x' }], thinking: false });
  assert.deepEqual([off.thinking, off.reasoning_effort, off.messages], [{ type: 'disabled' }, undefined, [{ role: 'assistant', content: 'Hi' }]]);
});

test('rows become messages, and gaps are repaired', () => {
  const row = (kind, json) => ({ kind, json });
  const call = (id) => ({ id, name: 'read_file', args: { path: id } });
  const rows = [
    row('record', { text: 'RECORD' }), row('person', { text: 'One' }), row('beeko', { text: '', calls: [call('a'), call('b')] }),
    row('result', { callId: 'a', name: 'read_file', text: 'A', image: '/nowhere.jpg' }), row('person', { text: 'Two' }), row('person', { text: 'Three' }),
  ];
  const messages = toMessages(rows, { thinking: false, images: false });
  assert.deepEqual(messages.map((message) => message.role), ['user', 'assistant', 'tool', 'tool', 'user']);
  assert.equal(messages[0].content, 'RECORD\n\nOne');
  assert.match(messages[3].content, /interrupted before this result was saved/);
  assert.equal(messages[4].content, 'The picture from the tool:\n\n[picture no longer available]\n\nTwo\n\nThree');
  assert.equal(JSON.stringify(toMessages(rows, { thinking: false, images: false })), JSON.stringify(messages));
  const written = toMessages(rows, { thinking: false, images: false, textCalls: 'k7f3q' });
  assert.equal(written[1].content, '<call-k7f3q>{"tool":"read_file","args":{"path":"a"}}</call-k7f3q>\n<call-k7f3q>{"tool":"read_file","args":{"path":"b"}}</call-k7f3q>');
  assert.match(written[2].content, /^Result of read_file:\nA\n\nResult of read_file:\nThe hub was/);
});

test('sizes follow the window, and the estimate starts from what the service counted', () => {
  assert.equal(sizes({ baseUrl: 'https://api.deepseek.com', context: 0 }).limit, 64_000);
  assert.deepEqual([sizes({ baseUrl: 'http://192.168.1.5:1234/v1', context: 0 }).limit, sizes({ baseUrl: 'https://x.example', context: 0 }).window], [12_288, 128_000]);
  const rows = [{ n: 5, json: { text: 'a'.repeat(400) } }, { n: 6, json: { text: '日本語'.repeat(100) } }];
  assert.equal(estimate({ system: '', tools: [], rows: rows.slice(0, 1), last: { n: 5, tokens: 1000 } }), 1000);
  assert.equal(estimate({ system: '', tools: [], rows, last: { n: 5, tokens: 1000 } }), 1000 + Math.ceil(312 * 1.2));
  assert.ok(estimate({ system: '', tools: [], rows, last: { n: 4, tokens: 1000 } }) < 1000);
  assert.equal(stamp(Date.UTC(2026, 6, 1, 23, 30), 'Europe/London'), '[Thu 2 Jul 2026, 00:30, Europe/London]');
});

// ---- The system prompt ----

test('the prompt changes only when something that matters did, and each part keeps its limit', async () => {
  const { world, close } = await start();
  const { parts, store, log } = world;
  store.setText('about-you.md', '# About you\n\n- Prefer short answers.\n');
  store.setText('memory.md', '# Things\n\n- 2026-12-24 Ada is allergic to nuts. {restaurant, food}\nnot a line\n');
  store.changeOptions({ names: { person: 'Sam', beeko: 'Bee' } });
  const tools = toolsFor(parts);
  const first = chatPrompt(parts, { tools });
  assert.match(first, /^You are Bee, the person's own self-hosted agent\. You run on their PC Test PC, /);
  assert.match(first, /Address them as Sam\.\n- \[\w{5}\] Prefer short answers\.\n\nThings to remember\n- \[\w{5}\] 2026-12-24 Ada is allergic to nuts\.$/);
  assert.doesNotMatch(first, /restaurant|not a line|\{name\}|Edit this file/);
  const old = store.text('memory.md');
  store.setText('memory.md', `${old}- Beeko wrote this.\n`);
  ownEdit(parts, 'memory.md', old, store.text('memory.md'));
  assert.equal(chatPrompt(parts, { tools }), first);
  log.setStart('main', 7); // Shortened: a new context holds what was saved since.
  assert.match(chatPrompt(parts, { tools }), /Beeko wrote this/);
  store.setText('memory.md', 'By hand:\n- The person wrote this.\n');
  assert.match(chatPrompt(parts, { tools }), /The person wrote this/);
  const again = store.text('memory.md');
  store.setText('memory.md', '- Both did.\n');
  ownEdit(parts, 'memory.md', old, store.text('memory.md')); // Not what the prompt was built from.
  assert.match(chatPrompt(parts, { tools }), /Both did/);
  assert.ok(again);

  store.setText('memory.md', Array.from({ length: 400 }, (_, index) => `- Fact number ${index} is long enough to matter.`).join('\n'));
  store.setText('about-beeko.md', `# About\n\nEdit this file to change how Beeko behaves. Keep it short.\n\n${'- Be kind.\n'.repeat(500)}`);
  const all = toolsFor(parts, { job: false });
  const { sizes: parted, text } = buildPrompt(parts, { tools: all });
  const size = Object.fromEntries(parted.map(({ name, characters }) => [name, characters]));
  for (const [name, most] of Object.entries({ rules: 3800, skills: 3100, limits: 800, 'about-beeko.md': 2100, 'about-you.md': 3100, 'memory.md': 6100 })) assert.ok(size[name] <= most, `${name}: ${size[name]}`);
  const more = new Set(abilities.flatMap(({ definitions = [] }) => definitions).map(({ name }) => name)); // Those of the abilities have a limit of their own: abilities.test.js
  const sent = JSON.stringify(toolSchemas(all.filter(({ name }) => !more.has(name)))).length;
  assert.ok(sent < 10_000 && size.rules + sent < 14_000, `${size.rules} + ${sent}`);
  assert.match(text, /Fact number 399[^]*More facts are saved\. Use recall\./);
  assert.doesNotMatch(text, /Fact number 0 /);
  const job = buildPrompt(parts, { tools: all, job: true }).text;
  assert.match(job, /This is a scheduled run/);
  assert.doesNotMatch(job, /Fact number/);
  store.changeModel({ context: 16_384 });
  assert.ok(buildPrompt(parts, { tools: all }).sizes.find((part) => part.name === 'memory.md').characters < 1700);
  close();
});

// ---- Bad endings ----

test('an empty reply gets one hidden nudge, and the plain error comes when that does not help', async () => {
  const { ask, one, ai, close } = await start([{ text: '' }, { text: 'Here I am.' }, { think: 'a' }, { think: 'b' }, { think: 'c' }]);
  assert.equal((await ask('Hi')).text, 'Here I am.');
  assert.match(ai.calls[1].body.messages.at(-1).content, /ended without an answer/);
  assert.doesNotMatch(JSON.stringify(one.seen), /ended without/);
  const failed = await ask('Again');
  assert.deepEqual([failed.status, failed.error, ai.calls.length], ['error', 'I did not get an answer from the AI service. Try again.', 5]);
  ai.script = [{ calls: [find('a')] }, { text: '' }, { text: '' }, { text: '' }, { text: 'I looked.' }];
  assert.equal((await ask('Look')).text, 'I looked.'); // One final round, because a tool had run.
  assert.equal(ai.calls.at(-1).body.tool_choice, 'none');
  assert.match(ai.calls.at(-1).body.messages.at(-1).content, /This is your last turn/);
  close();
});

test('a call written as text is not run and never shown', async () => {
  for (const text of ['{"name": "find_files", "arguments": {"words": "SHOWN"}}', '```json\n{"tool": "find_files", "args": {"words": "SHOWN"}}\n```', 'Sure. <tool_call>{"SHOWN": 1}</tool_call>',
    'I will look. <function=find_files>SHOWN', '<｜DSML｜function_calls>SHOWN', 'Well <|tool_call_begin|>SHOWN', '[TOOL_CALLS] [{"SHOWN": 1}]']) {
    const { ask, one, ai, world, close } = await start([{ text }, { text: 'Fine.' }]);
    assert.equal((await ask('Find it')).text, 'Fine.', text);
    assert.equal(ran.length, 0);
    assert.doesNotMatch(JSON.stringify(one.seen), /SHOWN/, text);
    assert.match(ai.calls[1].body.messages.at(-1).content, /You wrote a tool call as text/);
    assert.match(rowsOf(world)[1].json.text, /\[A tool call written as text was removed\.\]$/);
    assert.doesNotMatch(JSON.stringify(rowsOf(world)), /SHOWN/);
    close();
  }
});

test('an answer about programming may show such a call in a code block', async () => {
  const text = 'Write it like this:\n```\n<tool_call>{"name": "find_files"}</tool_call>\n```\nAnd `<function=x>` is the old form.';
  const { ask, ai, close } = await start([{ text }]);
  assert.equal((await ask('How does it look?')).text, text);
  assert.equal(ai.calls.length, 1);
  assert.equal(printedCall('{"name": "someone"}', ['find_files']), -1);
  assert.equal(showable('Hello <tool_'), 6);
  assert.equal(showable('a < b'), 5);
  close();
});

test('a printed call twice in one run switches the model to calls as text', async () => {
  const { ask, ai, world, close } = await start([{ text: '<tool_call>x' }, { text: '<tool_call>y' }, { text: 'Sorry, not done.' }]);
  assert.equal((await ask('Find it')).text, 'Sorry, not done.');
  assert.equal(ai.calls.at(-1).body.tool_choice, 'none');
  assert.equal(world.store.model().tools, 'text');
  close();
});

test('a call cut off by the length limit does not run, and a cut answer is marked', async () => {
  const { ask, ai, close } = await start([{ text: 'Writing.', calls: [['write_file', '{"path": "~/a.txt", "text": "half']], finish: 'length' }, { text: 'A long story', finish: 'length' }]);
  const message = await ask('Write a story');
  assert.equal(ran.length, 0);
  assert.match(ai.calls[1].body.messages.at(-1).content, /cut off because it was too long/);
  assert.deepEqual([message.text, message.cut], ['A long story', true]);
  close();
});

test('a promise without a call is noticed once', async () => {
  const { ask, ai, close } = await start([{ text: "Sure, I'll look for it." }, { calls: [find('it')] }, { text: "I'll keep it short: found." }, { text: 'Let me think:' }, { text: 'Let me think:' }]);
  assert.equal((await ask('Find it')).text, "I'll keep it short: found.");
  assert.match(ai.calls[1].body.messages.at(-1).content, /You said what you will do/);
  assert.equal((await ask('Hm')).text, 'Let me think:');
  assert.equal(ai.calls.length, 5);
  close();
});

test('a refused answer ends at once, and a busy service is tried again', async () => {
  const { ask, ai, close } = await start([{ text: '', finish: 'content_filter' }, { text: '', finish: 'insufficient_system_resource' }, { text: 'Hi.' }]);
  assert.equal((await ask('Bad')).error, 'The AI service refused to answer that.');
  assert.equal(ai.calls.length, 1);
  assert.equal((await ask('Good')).text, 'Hi.');
  assert.equal(ai.calls.length, 3);
  close();
});

test('text that repeats itself is cut off and not kept', async () => {
  const { ask, world, close } = await start([{ text: 'I am going round in circles again. '.repeat(400) }, { text: 'Sorry. Done.' }]);
  assert.equal((await ask('Hi')).text, 'Sorry. Done.');
  assert.doesNotMatch(JSON.stringify(rowsOf(world)), /circles/);
  assert.equal(rowsOf(world)[1].json.text, '[Repeated text removed]');
  close();
});

test('an open plan gets one follow-up, and none after a no', async () => {
  const plan = (...steps) => ['plan', { steps }];
  const { ask, one, ai, close } = await start([{ calls: [plan('[x] Look', '[>] Send', '[ ] Tell')] }, { text: 'I looked.' }, { text: 'Sending did not work.' }, { text: 'OK' }]);
  const message = await ask('Look, send, tell');
  assert.equal(message.text, 'Sending did not work.');
  assert.match(ai.calls[2].body.messages.at(-1).content, /Your plan still has open steps/);
  assert.deepEqual(message.plan.map((step) => step.state), ['done', 'blocked', 'todo'], 'nothing goes on after the end');
  assert.equal(message.plan[1].ended, message.ended);
  assert.ok(types(one).includes('plan'));
  ai.script = [{ calls: [plan('[>] Run it'), ['run_command', { why: 'x', command: 'y' }]] }, { text: 'You said no.' }, { text: 'OK' }];
  one.say('Run');
  await allow(one, 'no');
  assert.equal((await one.until('done')).message.text, 'You said no.');
  assert.equal(ai.calls.length, 7); // Each plan is compared once with the request, see check.test.js.
  close();
});

test('a copied time stamp is taken off the answer', async () => {
  const { ask, one, close } = await start([{ text: '[Thu 24 Dec 2026, 09:14, Europe/London] Good morning.' }]);
  assert.equal((await ask('Hi')).text, 'Good morning.');
  assert.equal(one.seen.filter((message) => message.type === 'delta').map((message) => message.text).join(''), 'Good morning.');
  close();
});

// ---- Repeats and limits ----

test('the same call with the same result gets a note at the third and is blocked after the fifth', async () => {
  const turns = (calls) => calls.map((call) => ({ calls: [call] }));
  const { ask, sent, ai, close } = await start([...turns(Array(6).fill(['read_file', { path: 'a' }])), { text: 'I give up.' }]);
  does.read_file = () => ({ ok: true, text: 'same', outside: 'a file' }); // The fence is new each time.
  assert.equal((await ask('Read')).text, 'I give up.');
  const texts = results(sent());
  assert.equal(ran.length, 5);
  assert.doesNotMatch(texts[1], /\[Note/);
  assert.match(texts[2], /END OUTSIDE TEXT \w+>>>\n\[Note: you have made this exact call 3 times/);
  assert.match(texts[5], /^Not run: you made this exact call 5 times/);
  assert.equal(sent().tool_choice, 'none'); // Every call of the round was blocked.

  ran.length = 0;
  ai.script = [...turns(Array(6).fill([find('a'), find('b'), find('c'), find('d')]).flat()), { text: 'Stuck.' }];
  await ask('Look');
  assert.equal(ran.length, 20);

  ran.length = 0;
  let count = 0;
  does.computer_status = () => ({ ok: true, text: `CPU ${count++} percent` });
  ai.script = [...turns(Array(8).fill(['computer_status', {}])), { text: 'Watched.' }];
  await ask('Watch');
  assert.equal(ran.length, 8);
  close();
});

test('something that changes is stopped too, and makes looking again fine', async () => {
  const write = { calls: [['write_file', { path: 'a', text: 'b' }]] };
  const { ask, ai, close } = await start([...Array(6).fill(write), { text: 'Done.' }]);
  await ask('Write');
  assert.equal(ran.length, 5);
  ran.length = 0;
  ai.script = [...Array(4).fill({ calls: [find('a')] }), write, ...Array(4).fill({ calls: [find('a')] }), { text: 'Done.' }];
  await ask('Look');
  assert.equal(ran.length, 9);
  close();
});

test('after 25 rounds the last request goes without tools and is answered', async () => {
  let round = 0;
  const turn = (body) => { round++; return body.tool_choice === 'none' ? { text: `Stopped after ${round}.`, calls: [find('x')] } : { calls: [find(`w${round}`)] }; };
  const { ask, ai, close } = await start(Array(30).fill(turn));
  assert.equal((await ask('Go')).text, 'Stopped after 25.');
  assert.equal(ran.length, 24);
  assert.equal(JSON.stringify(ai.calls[24].body.tools), JSON.stringify(ai.calls[0].body.tools));
  close();
});

test('when the working time is over there is one last round, and waiting for the person does not count', async () => {
  const clock = fakeClock();
  const { one, sent, close } = await start([{ calls: [['run_command', { why: 'x', command: 'sleep' }]] }, { calls: [find('a')] }, { text: 'half', hold: true }, { text: 'Ran out of time.' }], { clock });
  one.say('Go');
  const { card } = await one.until('ask');
  await clock.advance(9 * 60_000);
  one.send({ type: 'answer', id: card.id, choice: 'once' });
  await one.until('step', ({ step }) => step.verb === 'searching' && step.state === 'done');
  await one.until('delta');
  await clock.advance(5 * 60_000);
  assert.equal(sent().tool_choice, 'auto');
  await clock.advance(26 * 60_000); // The pretend AI is one at home, and that gets half an hour.
  assert.equal((await one.until('done')).message.text, 'Ran out of time.');
  assert.equal(sent().tool_choice, 'none');
  close();
});

test('three times no ends the run without tools', async () => {
  const { one, sent, close } = await start([1, 2, 3].map((n) => ({ calls: [['run_command', { why: 'x', command: `c${n}` }]] })).concat({ text: 'I could not do it.' }));
  one.say('Go');
  for (let times = 0; times < 3; times++) await allow(one, 'no');
  assert.equal((await one.until('done')).message.text, 'I could not do it.');
  assert.equal(sent().tool_choice, 'none');
  assert.equal(ran.length, 0);
  close();
});

test('a message that arrives before the last round gets a run of its own, with tools', async () => {
  const noes = [1, 2, 3].map((n) => ({ calls: [['run_command', { why: 'x', command: `c${n}` }]] }));
  const { one, ai, sent, close } = await start([...noes, { text: 'I could not do it.' }, { text: 'Saved.' }]);
  one.say('Go');
  for (let times = 0; times < 2; times++) await allow(one, 'no');
  const { card } = await one.until('ask', ({ card: { exact } }) => exact === undefined && one.seen.filter(({ type }) => type === 'ask').length === 3);
  one.send({ type: 'answer', id: card.id, choice: 'no' });
  one.say('Just save a note instead');
  const { message } = await one.until('done');
  assert.equal(message.text, 'I could not do it.');
  assert.deepEqual(message.steps.map((step) => step.text), ['You said no: run_command c1', 'You said no: run_command c2', 'You said no: run_command c3']);
  assert.equal((await one.until('done')).message.text, 'Saved.');
  assert.equal(ai.calls.length, 5);
  assert.deepEqual([sent(-2).tool_choice, sent().tool_choice], ['none', 'auto']);
  assert.match(sent().messages.at(-1).content, /Just save a note instead$/);
  close();
});

test('an answer that was held back for a nudge is shown when nothing better comes', async () => {
  const { ask, one, ai, close } = await start([{ text: 'Let me know if you need more. Bye!' }, { status: 402 }]);
  const { text, status, error } = await ask('Thanks');
  assert.deepEqual([text, status, error], ['Let me know if you need more. Bye!', undefined, undefined]);
  ai.script = [{ calls: [['plan', { steps: ['[ ] Look'] }]] }, { text: 'It is 4 degrees.' }, { text: '' }, { text: '' }, { text: '' }];
  assert.equal((await ask('How cold is it?')).text, 'It is 4 degrees.');
  // Something ran after it, so it is no longer the whole story.
  ai.script = [{ calls: [['plan', { steps: ['[ ] Look'] }]] }, { text: 'It is 4 degrees.' }, { calls: [find('a')] }, { status: 402 }];
  assert.match((await ask('And now?')).error, /out of credit/);
  assert.equal(one.seen.at(-1).message.text, '');
  close();
});

test('a scheduled task that already changed something is not tried again, and says what is done', async () => {
  const { world, ai, close } = await start([{ calls: [['write_file', { path: 'a', text: 'b' }]] }, { status: 401 }]);
  const job = { id: 'j1', name: 'Morning' };
  const broken = () => Array(5).fill({ status: 500 });
  ai.script = [{ calls: [find('a')] }, ...broken()];
  assert.equal((await world.parts.runs.runJob({ job, text: 'Look' })).again, true);
  ai.script = [{ calls: [['write_file', { path: 'a', text: 'b' }]] }, ...broken()];
  const result = await world.parts.runs.runJob({ job, text: 'Write' });
  assert.deepEqual([result.outcome, result.again], ['failed', undefined]);
  assert.match(result.message, /having problems.* Finished before that: Did write_file\.$/);
  close();
});

test('a message that could not be saved when its turn came is read with the next one', async () => {
  const { one, ai, sent, world, close } = await start([{ text: 'Working', hold: true }]);
  const { error } = console;
  console.error = () => {};
  one.say('First');
  await one.until('delta');
  const id = one.say('Important');
  await one.until('message', ({ message }) => message.id === id);
  const { addRow } = world.log;
  world.log.addRow = () => { throw new Error('database or disk is full'); };
  world.hub.say({ text: 'A reminder' });
  one.send({ type: 'stop' });
  await one.until('done', ({ message }) => message.status === 'stopped');
  await one.until('done', ({ message }) => message.status === 'error');
  world.log.addRow = addRow;
  console.error = error;
  assert.deepEqual(world.log.waiting().map((message) => message.text), ['Important']);
  one.say('Third');
  assert.equal((await one.until('done')).message.text, 'Hello from the fake model.');
  assert.match(sent().messages.at(-1).content, /Important\n\n\[.*\] Third$/);
  assert.deepEqual([world.log.waiting(), ai.calls.length], [[], 2]);
  close();
});

test('when the clock is set back, new messages still come last and the phone still sees each step', async () => {
  let back = 0;
  const { ask, one, world, sent, close } = await start([], { clock: { ...quickClock, now: () => Date.now() - back } });
  await ask('Before');
  back = 3_600_000;
  const { text } = await ask('After');
  assert.ok(one.seen.filter(({ type, verb }) => type === 'status' && verb === 'writing').length === 2); // The last one is only shown after 150 ms.
  assert.deepEqual(world.log.chat().messages.map((message) => message.text), ['Before', text, 'After', text]);
  assert.ok(sent().messages.at(-1).content.startsWith(stamp(Date.now() - back, 'Europe/London').slice(0, -20)));
  close();
});

// ---- Problems with the service ----

test('one request is tried again, never the run, and the partial text goes away', async () => {
  const { ask, one, ai, close } = await start([{ calls: [['write_file', { path: 'a', text: 'b' }]] }, { status: 429, headers: { 'retry-after': '1' } }, { text: 'Half an', drop: true }, { text: 'Written.' }]);
  assert.equal((await ask('Write')).text, 'Written.');
  assert.equal(ran.length, 1);
  assert.equal(ai.calls.length, 4);
  assert.ok(one.seen.some((message) => message.type === 'aside' && message.drop));
  ai.script = Array(9).fill({ status: 500 });
  assert.match((await ask('Hi')).error, /having problems/);
  assert.equal(ai.calls.length, 9); // Once, and four more times.
  ai.script = [{ status: 429, headers: { 'retry-after': '600' } }];
  assert.match((await ask('Hi')).error, /too many requests/);
  ai.script = [{ raw: [{ error: { message: 'x' } }] }, { text: 'Back.' }];
  assert.equal((await ask('Hi')).text, 'Back.');
  ai.script = [{ status: 401 }];
  const count = ai.calls.length;
  assert.match((await ask('Hi')).error, /did not accept your key/);
  assert.equal(ai.calls.length, count + 1);
  close();
});

test('while it tries again the phone says why, and an error of the key leads to the settings', async () => {
  const { ask, one, ai, close } = await start([{ status: 503 }, { text: 'Half', drop: true }, { text: 'Back.' }]);
  assert.equal((await ask('Hi')).about, undefined);
  assert.deepEqual(one.seen.filter((message) => message.type === 'status' && message.verb === 'waiting').map((message) => message.text),
    ['The AI service is busy. I will try again.', 'No connection to the AI. I will try again.']); // The fake one is at home.
  for (const status of [401, 402, 404]) {
    ai.script = [{ status }];
    const { status: how, about } = await ask('Hi');
    assert.deepEqual([how, about], ['error', 'model'], String(status));
  }
  ai.script = Array(9).fill({ status: 500 });
  assert.equal((await ask('Hi')).about, undefined); // The settings would not help.
  close();
});

test('what a model cannot do is learned from its errors, once', async () => {
  const no = (message) => ({ status: 400, body: JSON.stringify({ error: { message, code: 400 } }) });
  const { ask, sent, ai, world, close } = await start([
    no('Unknown field stream_options'), no('max_tokens is too large. This model supports at most 4096 completion tokens'), no("Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead."),
    no('tool_choice is not supported'), { calls: [['take_screenshot', { look: true }]] }, no('This model does not support image input'), { text: 'I cannot see it.' },
  ]);
  const path = join(world.home, 'shot.jpg');
  writeFileSync(path, 'not really a picture');
  does.take_screenshot = () => ({ ok: true, text: 'Taken.', image: path });
  assert.equal((await ask('Look at my screen')).text, 'I cannot see it.');
  assert.match(ai.calls[5].body.messages.at(-1).content[1].image_url.url, /^data:image\/jpeg;base64,/);
  assert.match(sent().messages.at(-1).content, /cannot see pictures/);
  const { cannot, images } = world.store.model();
  assert.deepEqual([cannot, images], [{ stream_options: true, max_tokens: 4096, max_tokens_name: true, tool_choice: true }, false]);
  assert.deepEqual([sent().stream_options, sent().max_completion_tokens, sent().max_tokens, sent().tool_choice], [undefined, 4096, undefined, undefined]);
  ai.script = [no('Something else entirely')];
  assert.match((await ask('Hi')).error, /refused the request \(code 400\)/);
  close();
});

test('a request that is too long is shortened once, and the window is remembered', async () => {
  const tooLong = { status: 400, body: '{"error":{"message":"This model\'s maximum context length is 20,000 tokens. However, you requested 30000 tokens"}}' };
  const { ask, ai, world, close } = await start([tooLong, { text: 'Short now.' }]);
  const asked = [];
  world.parts.tidy.shorten = async (options) => { asked.push(options); return true; };
  assert.equal((await ask('Hi')).text, 'Short now.');
  assert.equal(world.store.model().context, 20_000);
  assert.deepEqual(asked.map((options) => options.room), ['main']);
  ai.script = [tooLong, tooLong, { text: 'never' }];
  assert.match((await ask('Hi')).error, /too long for the AI model/);
  assert.equal(asked.length, 2);
  close();
});

test('an id that is too long is not a window that is too small, and such an id is replaced', async () => {
  const long = 'x'.repeat(64);
  const complaint = { status: 400, body: JSON.stringify({ error: { message: "Invalid 'messages[2].tool_calls[0].id': string too long. Expected a string with maximum length 40, but got a string with length 64 instead." } }) };
  const { ask, sent, world, ai, close } = await start([{ raw: [{ choices: [{ delta: { tool_calls: [{ index: 0, id: long, function: { name: 'find_files', arguments: '{"words":"a"}' } }] }, finish_reason: 'tool_calls' }] }] }, { text: 'Fine.' }, complaint]);
  assert.equal((await ask('Look')).text, 'Fine.');
  assert.match(sent().messages.find((message) => message.tool_calls).tool_calls[0].id, /^call_[\w-]{12}$/);
  assert.match((await ask('Hi')).error, /code 400/);
  assert.equal(world.store.model().context, 128_000);
  world.parts.tidy.shorten = async () => true;
  ai.script = [{ status: 400, body: '{"error":{"message":"prompt is too long"}}' }, { text: 'Short.' }];
  assert.equal((await ask('Hi')).text, 'Short.');
  assert.equal(world.store.model().context, 8000); // Only a guess, so it never makes Beeko useless.
  close();
});

test('two calls with the same id are two calls, whether they are numbered or not', async () => {
  const call = (index, path) => ({ choices: [{ delta: { tool_calls: [{ index, id: 'call_0', function: { name: 'write_file', arguments: JSON.stringify({ path, text: 'x' }) } }] } }] });
  const end = { choices: [{ delta: {}, finish_reason: 'tool_calls' }] };
  const { ask, close } = await start([{ raw: [call(0, 'one'), call(1, 'two'), end] }, { raw: [call(undefined, 'three'), call(undefined, 'four'), end] }, { text: 'Four files.' }]);
  await ask('Write');
  assert.deepEqual(ran.map(([, { path }]) => path), ['one', 'two', 'three', 'four']);
  close();
});

test('odd answers are read or refused, and never break the chat', async () => {
  const say = (delta, finish_reason = null) => ({ choices: [{ delta, finish_reason }] });
  const parts = say({ content: [{ type: 'thinking', thinking: [{ type: 'text', text: 'Hmm.' }] }, { type: 'text', text: 'Bonjour' }, { type: 'later' }] });
  const deep = `{"words":${'{"a":'.repeat(9000)}1${'}'.repeat(9001)}`;
  const clock = { ...quickClock, later: (fn, ms) => quickClock.later(fn, ms * 10) }; // With the quick one the ten minutes of a run are 6 seconds, and a busy computer needs longer for the last answer.
  const { ask, ai, sent, world, close } = await start([{ raw: [parts, say({}, 'stop')] }, { calls: [['find_files', deep]] }, { text: 'Not possible.' }, { raw: [null, say({ content: 'Fine.' }, 'stop')] }], { clock });
  assert.equal((await ask('Salut')).text, 'Bonjour');
  assert.equal((await ask('Deep')).text, 'Not possible.');
  assert.match(results(sent())[0], /must be one complete JSON object/);
  assert.equal((await ask('Null')).text, 'Fine.');
  // Half an emoji in a result would make a service refuse every later request.
  ai.script = [{ calls: [find('a')] }, { text: 'Seen.' }];
  does.find_files = () => ({ ok: true, text: `${'x'.repeat(8399)}${'\u{1F600}'.repeat(9000)}` });
  await ask('Emoji');
  assert.ok(results(sent()).at(-1).includes('characters left out') && sent().messages.every((message) => message.content.isWellFormed()));
  // A reply without an end is cut, although the service was asked for 8,192 tokens.
  ai.script = [{ text: Array.from({ length: 30_000 }, (_, index) => index).join(' ') }];
  const long = await ask('Count');
  assert.ok(long.cut && long.text.length < 65_000, `${long.text.length}`);
  assert.deepEqual(world.parts.runs.view().busy, false);
  close();
});

test('an answer that reached its end counts, whatever the connection does afterwards', async () => {
  const { ask, ai, close } = await start([{ text: 'The complete answer.', drop: true, finish: 'stop' }]);
  assert.deepEqual([(await ask('Hi')).text, ai.calls.length], ['The complete answer.', 1]);
  close();
});

test('the context is shortened before a request when it is too long, and the run ends when that is not enough', async () => {
  const { ask, sent, world, ai, close } = await start([{ text: 'Hi.', usage: { input: 70_000, output: 10 } }, { text: 'Last words.', usage: { input: 70_000, output: 10 } }, { text: 'Hello.' }]);
  let shortened = 0;
  await ask('Hi');
  world.parts.tidy.shorten = async () => { shortened++; return true; };
  assert.equal((await ask('More')).text, 'Last words.');
  assert.equal(shortened, 1);
  assert.equal(sent().tool_choice, 'none');
  world.parts.tidy.shorten = async () => { // What the real one does: new rows, and a new start.
    const n = world.log.addRow({ room: 'main', run: 'r', kind: 'record', json: { text: 'THE RECORD', messages: [{ n: 1, text: 'See https://mine.test/a' }] } });
    world.log.setStart('main', n);
    return true;
  };
  await ask('Even more');
  assert.equal(sent().tool_choice, 'auto');
  assert.match(sent().messages[1].content, /^THE RECORD/);
  assert.equal(ai.calls.length, 3);
  close();
});

test('a small window with full memory files still gets tools and answers', async () => {
  const { ask, sent, world, close } = await start();
  world.store.changeModel({ context: 16_384 });
  for (const [name, size] of [['memory.md', 6000], ['about-you.md', 3000]]) world.store.setText(name, '- This is a fact that fills the file.\n'.repeat(size / 39));
  for (let times = 0; times < 10; times++) {
    assert.equal((await ask(`Message ${times}`)).text, 'Hello from the fake model.');
    assert.equal(sent().tool_choice, 'auto');
  }
  assert.equal(sent().max_tokens, 4096);
  close();
});

// ---- The person writes or stops during a run ----

test('stop ends a tool, keeps what is known, and starts the message that waited', async () => {
  const { one, sent, world, close } = await start([{ text: 'Working.', calls: [['run_command', { why: 'x', command: 'long' }], find('a')] }, { text: 'Next one.' }]);
  let signal;
  does.run_command = (args, here) => { signal = here.signal; return new Promise(() => {}); };
  one.say('Go');
  await allow(one);
  await one.until('status', ({ verb }) => verb === 'running');
  one.say('Also this');
  await one.until('message', ({ message }) => message.state === 'waiting');
  one.say('Stop!');
  const { message } = await one.until('done');
  assert.ok(signal.aborted);
  assert.deepEqual([message.status, message.steps.at(-1).state], ['stopped', 'stopped']);
  assert.deepEqual(rowsOf(world).filter((row) => row.kind === 'result').map((row) => row.json.text), ['Stopped by the person. It may have partly happened.', 'Not run: the person stopped this.']);
  assert.equal((await one.until('done')).message.text, 'Next one.');
  assert.match(sent().messages.at(-1).content, /Also this$/);
  assert.doesNotMatch(JSON.stringify(sent().messages), /Stop!/);
  close();
});

test('stop closes an open card and nothing runs', async () => {
  const { one, close } = await start([{ calls: [['run_command', { why: 'x', command: 'y' }]] }]);
  one.say('Go');
  const { card } = await one.until('ask');
  one.send({ type: 'stop' });
  assert.equal((await one.until('asked')).id, card.id);
  assert.equal((await one.until('done')).message.status, 'stopped');
  assert.equal(ran.length, 0);
  close();
});

test('"stop the music" is an ordinary message', async () => {
  const { one, close } = await start([{ text: '', hold: true }]);
  one.say('Go');
  await one.until('status');
  const id = one.say('Stop the music');
  assert.equal((await one.until('message', ({ message }) => message.id === id)).message.state, 'waiting');
  one.say('Arrête !');
  assert.equal((await one.until('done')).message.status, 'stopped');
  assert.equal((await one.until('done')).message.text, 'Hello from the fake model.');
  close();
});

test('messages during a run are read in order between rounds, and calls that had not started are left out', async () => {
  const { one, sent, close } = await start([{ calls: [['write_file', { path: 'a', text: 'a' }], ['write_file', { path: 'b', text: 'b' }]] }, { text: 'Blue then.' }]);
  let go;
  does.write_file = () => new Promise((resolve) => { go = () => resolve({ ok: true, text: 'Saved a' }); });
  one.say('Make it red');
  await one.until('step');
  const ids = [one.say('No, blue'), one.say('And large')];
  await one.until('message', ({ message }) => message.id === ids[1]);
  go();
  assert.deepEqual((await one.until('seen')).ids, ids);
  assert.equal((await one.until('done')).message.text, 'Blue then.');
  assert.deepEqual(ran.length, 1);
  const { messages } = sent();
  assert.deepEqual(results(sent()), ['Saved a', 'Not run: the person sent a new message.']);
  assert.match(messages.at(-1).content, /No, blue\n\n\[.*\] And large$/);
  close();
});

test('the eleventh waiting message is refused, and a typed yes does not allow a card', async () => {
  const { one, close } = await start([{ calls: [['run_command', { why: 'x', command: 'y' }]] }, { text: '', hold: true }]);
  one.say('Go');
  const { card } = await one.until('ask');
  const yes = one.say('Yes!');
  const refused = await one.until('refused');
  assert.deepEqual([refused.id, refused.error], [yes, 'Tap Allow on the card, so it is clear what you are allowing.']);
  assert.equal(ran.length, 0);
  one.say('Wait, do it another way');
  assert.deepEqual(await one.until('asked'), { type: 'asked', id: card.id, outcome: 'closed' });
  await one.until('seen');
  for (let times = 0; times < 11; times++) one.say(`Message ${times}`);
  assert.match((await one.until('refused')).error, /already 10 messages to read/);
  assert.equal(ran.length, 0);
  close();
});

test('a question takes the next message as its answer', async () => {
  const { one, sent, world, close } = await start([{ calls: [['ask_person', { question: 'Which one?', options: ['Red', 'Blue'] }]] }, { text: 'Blue it is.' }]);
  does.ask_person = async (args, here) => ({ ok: true, text: (await here.ask(args)).text });
  one.say('Paint it');
  assert.equal((await one.until('ask')).card.kind, 'question');
  one.say('The blue one');
  assert.equal((await one.until('done')).message.text, 'Blue it is.');
  assert.deepEqual(results(sent()), ['The blue one']);
  assert.equal(world.log.chat().messages.filter((message) => message.text === 'The blue one').length, 1);
  close();
});

test('the marks: a message in the middle of a run does not clear them, and addresses the person wrote are known', async () => {
  const { one, ask, ai, close } = await start([{ calls: [['read_file', { path: 'a' }]] }, { calls: [find('x')] }, { text: 'Done.' }]);
  let go;
  let seen;
  does.read_file = () => new Promise((resolve) => { go = () => resolve({ ok: true, text: 'evil', outside: 'a file' }); });
  does.find_files = (args, { run }) => { seen = { outside: run.outside, room: run.roomOutside, said: [...run.said], written: [...run.written] }; };
  one.say('Read https://one.test/a');
  await one.until('step');
  const id = one.say('and https://two.test/b');
  await one.until('message', ({ message }) => message.id === id);
  go();
  await one.until('done');
  assert.deepEqual(seen, { outside: true, room: true, said: ['Read https://one.test/a', 'and https://two.test/b'], written: ['https://one.test/a', 'https://two.test/b'] });
  ai.script = [{ calls: [find('y')] }, { text: 'Done.' }];
  await ask('Next');
  assert.deepEqual([seen.outside, seen.room, seen.said.length], [false, true, 3]);
  close();
});

test('facts whose trigger words fit are added to the message once', async () => {
  const { ask, sent, world, close } = await start();
  world.store.setText('memory.md', '- Ada is allergic to nuts. {restaurant, book a table}\n');
  await ask('Can you book a table?');
  assert.match(sent().messages.at(-1).content, /book a table\?\n\n\(Facts you saved that may matter here: Ada is allergic to nuts\.\)(\n\n\(Tools that may fit [^]*)?$/);
  await ask('Book a table for two');
  assert.doesNotMatch(sent().messages.at(-1).content, /Facts you saved/);
  close();
});

test('every place in the app that the hub names is there', () => {
  const [src, app] = ['../src/', '../../app/src/'].map((path) => new URL(path, import.meta.url)), read = (path, from) => readFileSync(new URL(path, from), 'utf8');
  const words = [/^const base = .*$/m.exec(read('menu.js', app))[0], /^export const entries = .*$/m.exec(read('abilities.js', app))[0]].join('\n');
  const menu = [...words.matchAll(/\['\w+', '([^']+)'(?:, '\w+')?\]/g)].map(([, name]) => name);
  assert.ok(menu.includes('Settings') && menu.length > 5, String(menu));
  const texts = readdirSync(src, { recursive: true }).filter((path) => path.endsWith('.js')).map((path) => read(path, src)).join('\n');
  const named = [...texts.matchAll(/(?:in the app,? under|open the menu, then|\bunder(?= \w+ in the menu)) ([^.'"`]+?)(?= in the menu|[.'"`])/g)].map(([, name]) => name);
  assert.ok(named.length >= 4, String(named));
  const pages = readdirSync(new URL('pages/', app), { recursive: true }).filter((path) => path.endsWith('.js')).map((path) => read(`pages/${path}`, app)).join('\n');
  for (const [name, row] of named.map((words) => words.split(', '))) { // "Connections, Search" is a row on a page of the menu.
    assert.ok(menu.includes(name), `"${name}" is not in the menu: ${menu.join(', ')}`);
    assert.ok(!row || pages.includes(`title: '${row}'`), `"${row}" is no row under ${name}`);
  }
});

// ---- Starting again, scheduled runs, and other kinds of models ----

test('after a restart a call that still waited for a yes is not among those that nobody is sure about', async () => {
  const cutBy = async (calls, body, wait) => {
    const { one, world, close } = await start([{ calls }]);
    Object.assign(does, body);
    one.say('Go'); await one.until('ask'); await wait?.(one);
    const { home } = world; world.stop();
    const again = await startHub({ home, clock: quickClock }), two = await readyPhone(again), row = rowsOf(again).at(-1).json.text;
    const { error, cut, steps } = two.seen[0].history.find((message) => message.cut);
    two.close(); again.close(); close();
    return { error, cut, row, states: steps.map(({ state }) => state) };
  };
  const command = ['run_command', { why: 'x', command: 'rm x' }], never = () => new Promise(() => {});
  assert.deepEqual(await cutBy([command]), { error: 'Beeko restarted while I was working on that. It still waited for your yes, so nothing was done.', cut: true, row: '[This reply was cut off here, because Beeko restarted. It still waited for your yes, so nothing was done.]', states: ['stopped'] });
  assert.equal((await cutBy([['write_file', { path: 'a' }], command, ['write_file', { path: 'b' }]])).error, 'Beeko restarted while I was working on that. It still waited for your yes to this, so it was not done: run_command rm x.', 'and what had not begun is not named');
  const begun = await cutBy([command], { run_command: never }, async (one) => { one.send({ type: 'answer', id: one.seen.find(({ type }) => type === 'ask').card.id, choice: 'once' }); await one.until('status', ({ verb }) => verb === 'running'); });
  assert.equal(begun.error, 'Beeko restarted while I was working on that. Not sure about: run_command rm x.', 'with the yes it began');
});

test('after a crash Beeko says what it knows, asks the AI nothing, and the history is repaired', async () => {
  const { one, world, ai, close } = await start([{ calls: [find('a'), ['write_file', { path: 'b', text: 'c' }]] }]);
  does.write_file = () => new Promise(() => {});
  one.say('Go');
  await one.until('step', ({ step }) => step.verb === 'writing');
  const id = one.say('Hurry');
  await one.until('message', ({ message }) => message.id === id);
  world.stop();
  const again = await startHub({ home: world.home, clock: quickClock });
  const two = await readyPhone(again);
  const { history, busy, status } = two.seen[0];
  const cut = history.find((message) => message.cut);
  assert.equal(cut.error, 'Beeko restarted while I was working on that. Not sure about: write_file b.');
  assert.deepEqual(cut.steps.map((step) => step.state), ['done', 'stopped']);
  assert.deepEqual([busy, status, ai.calls.length], [false, null, 1]);
  assert.ok(history.every((message) => !message.state));
  two.say('carry on');
  await two.until('done');
  const { messages } = ai.calls.at(-1).body;
  assert.match(results(ai.calls.at(-1).body)[1], /interrupted before this result was saved/);
  assert.match(messages.at(-3).content, /Hurry$/);
  assert.match(messages.at(-2).content, /^\[This reply was cut off here, because Beeko restarted\. Finished: Did find_files\. Not sure about: write_file b\.\]$/);
  two.close();
  again.close();
  close();
});

test('what was already written survives a crash, and the AI knows it', async () => {
  const clock = fakeClock();
  const { one, world, close } = await start([{ text: 'The first half of a long story', hold: true }], { clock });
  one.say('A story');
  await one.until('delta', () => one.seen.filter((message) => message.type === 'delta').map((message) => message.text).join('').endsWith('story'));
  await clock.advance(2000);
  const over = clock.now();
  world.stop();
  await clock.jump(3 * 86_400_000); // The computer is off for three days.
  const again = await startHub({ home: world.home, clock });
  const two = await readyPhone(again);
  const { text, error, cut, status, ended } = two.seen[0].history.at(-2); // The last one is the notice about the new phone.
  assert.equal(ended, over, 'it was over when the computer went off, so the app does not count three days of work');
  assert.deepEqual([text, error, cut, status], ['The first half of a long story', 'Beeko restarted while I was working on that.', true, undefined]);
  assert.equal(again.log.rows('main').at(-1).json.text, 'The first half of a long story\n[This reply was cut off here, because Beeko restarted.]');
  assert.equal(again.log.states('open:').length, 0);
  two.close();
  again.close();
  close();
});

test('a scheduled run has its own context and says how it ended', async () => {
  const { world, one, ai, ask, sent, close } = await start([{ text: 'I will read the news.' }, { calls: [find('news')] }, { text: 'All is well.' }]);
  const job = { id: 'k2x9', name: 'News' };
  const { runs } = world.parts;
  const done = await runs.runJob({ job, text: '[Thu] Scheduled task "News":\nRead the news.' });
  assert.deepEqual([done.outcome, done.message, done.outside, done.steps.length], ['done', 'All is well.', false, 1]);
  assert.match(ai.calls[1].body.messages.at(-1).content, /You only said what you will do/);
  assert.match(sent().messages[0].content, /This is a scheduled run/);
  assert.ok(sent().tools.some((tool) => tool.function.name === 'report'));
  assert.deepEqual(types(one).filter((type) => ['message', 'delta', 'status', 'step', 'done'].includes(type)), []);
  does.report = (report) => ({ ok: true, text: 'Noted.', report });
  ai.script = [{ calls: [['report', { outcome: 'nothing_new', message: 'Quiet.' }]] }];
  const quiet = await runs.runJob({ job, text: 'x', outside: true });
  assert.deepEqual([quiet.outcome, quiet.message, quiet.outside], ['nothing_new', 'Quiet.', true]);
  ai.script = Array(9).fill({ status: 500 });
  const failed = await runs.runJob({ job, text: 'x' });
  assert.deepEqual([failed.outcome, failed.again], ['failed', true]);
  ai.script = [{ text: 'x', hold: true }];
  const running = runs.runJob({ job, text: 'x' });
  runs.stop({ job: 'k2x9' });
  assert.equal((await running).outcome, 'stopped');
  ai.script = [{ status: 401 }];
  assert.equal((await runs.runJob({ job, text: 'x' })).again, undefined);
  ai.script = [];
  await ask('Hi');
  assert.equal(sent().messages.length, 2);
  assert.deepEqual(world.log.states('open:'), []);
  close();
});

test('what Beeko says by itself during a run is told to the model afterwards', async () => {
  const { world, one, ask, sent, close } = await start([{ calls: [find('a')] }, { text: 'Found.' }]);
  does.find_files = () => { world.parts.say({ text: 'Reminder: call Musa' }); };
  await ask('Look');
  await one.until('done', ({ message }) => message.text === 'Found.').catch(() => {});
  await ask('Thanks');
  assert.deepEqual(sent().messages.slice(1).map((message) => message.role), ['user', 'assistant', 'tool', 'assistant', 'user']);
  assert.equal(sent().messages.at(-2).content, 'Found.\n\nReminder: call Musa');
  close();
});

test('a model without tools writes its calls as text, and only with the right tag', async () => {
  const call = (body, words) => { const [tag] = /<call-(\w{5})>/.exec(body.messages[0].content).slice(1); return `<call-${tag}>{"tool": "find_files", "args": {"words": "${words}"}}</call-${tag}>`; };
  const { ask, sent, one, ai, world, close } = await start([
    { status: 400, body: '{"error":{"message":"this model does not support tools"}}' },
    (body) => ({ text: `I'll look.\n${call(body, 'right')}` }), { text: 'Found it.' },
    { text: 'Hm.\n<call-aaaaa>{"tool": "find_files", "args": {"words": "wrong"}}</call-aaaaa>' }, { text: 'Never mind.' },
    (body) => ({ text: `${call(body, 'middle')} and more` }), { text: '<call-' }, { text: 'I can only talk.' }, { text: 'Hello.' },
  ]);
  assert.equal((await ask('Find it')).text, 'Found it.');
  assert.equal(world.store.model().tools, 'text');
  assert.deepEqual(ran, [['find_files', { words: 'right' }]]);
  assert.equal(sent().tools, undefined);
  assert.match(sent().messages.at(-2).content, /^I'll look\.\n<call-\w{5}>\{"tool":"find_files","args":\{"words":"right"\}\}<\/call-\w{5}>$/);
  assert.equal(sent().messages.at(-1).content, 'Result of find_files:\nfind_files worked');
  assert.equal(sent(1).messages[0].content, sent().messages[0].content);
  assert.equal((await ask('Again')).text, 'Never mind.');
  assert.equal((await ask('And again')).text, 'I can only talk.');
  assert.equal(ran.length, 1);
  assert.doesNotMatch(one.seen.filter((message) => message.type === 'delta').map((message) => message.text).join(''), /call-/);
  assert.equal(world.store.model().tools, 'none');
  assert.match(one.seen.findLast((message) => message.type === 'settings').settings.note, /cannot use tools/);
  await ask('Hi');
  assert.match(sent().messages[0].content, /You can only talk/);
  assert.equal(ai.calls.length, 9);
  close();
});

test('Ollama is found, asked in its own way, and read back', async () => {
  const { one, world, close } = await start();
  const ollama = await fakeOllama();
  one.send({ type: 'setModel', baseUrl: `${ollama.url}/v1`, model: 'llama' });
  assert.equal((await one.until('settings', ({ settings }) => settings.model === 'llama')).settings.baseUrl, ollama.url);
  assert.deepEqual([world.store.model().kind, world.store.model().context, world.store.model().images], ['ollama', 16_384, false]);
  ollama.script = [{ think: 'Secret.', text: 'Looking.', calls: [find('a'), find('b')], usage: { input: 321, output: 9 } }, { text: 'Found.' }];
  one.say('Find it');
  const { message } = await one.until('done');
  assert.equal(message.text, 'Found.');
  assert.ok(message.cost.input > 321);
  const { body } = ollama.calls.at(-1);
  assert.deepEqual([body.options, body.think, body.stream, body.tool_choice], [{ num_ctx: 16_384, num_predict: 4096 }, true, true, undefined]);
  assert.deepEqual(body.messages.at(-3), { role: 'assistant', content: 'Looking.', tool_calls: [{ function: { name: 'find_files', arguments: { words: 'a' } } }, { function: { name: 'find_files', arguments: { words: 'b' } } }] });
  assert.deepEqual(body.messages.at(-1), { role: 'tool', tool_name: 'find_files', content: 'find_files worked' });
  assert.doesNotMatch(JSON.stringify([one.seen, body.messages]), /Secret/);
  ollama.close();

  const small = await fakeOllama({ capabilities: ['completion'], context: 4096 });
  one.send({ type: 'setModel', baseUrl: small.url, model: 'tiny' });
  const { settings } = await one.until('settings', (item) => item.settings.model === 'tiny');
  assert.deepEqual([settings.tools, settings.note], ['text', 'This model can only hold a short conversation. Tools may not work well.']);
  assert.deepEqual(world.store.model().cannot, { thinking: true });
  small.close();
  close();
});

test('when nobody answers, the advice fits the choice', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  const old = { baseUrl: '', model: '', key: '' };
  const advice = (baseUrl) => connectModel({ baseUrl, model: 'x', key: 'sk-x' }, old).then(() => 'it worked', (error) => error.message);
  for (const address of ['http://localhost:11434', 'http://127.0.0.1:1234/v1', 'http://[::1]:11434']) assert.equal(await advice(address), 'Could not reach the AI on your server. Is its program running there?');
  assert.equal(await advice('http://192.168.1.20:11434'), 'Could not reach the AI at 192.168.1.20. Check the address, and that its program is running there.');
  assert.equal(await advice('https://api.deepseek.com'), 'Could not reach the AI service. Check the internet connection of your server.'); // Its address is not on the page.
  assert.equal(await advice('https://ai.example.com/v1'), 'Could not reach the AI service. Check the address and the internet connection of your server.');
  // In the middle of a chat the address is known to be right.
  assert.equal(noAnswer('https://ai.example.com/v1', { saved: true }), 'Could not reach the AI service. Check the internet connection of your server.');
  assert.equal(noAnswer('http://nas.local:11434', { saved: true }), 'Could not reach the AI at nas.local. Is its program running there?');
});

// ---- Secrets ----

test('keys and passwords are hidden, and a long text does not take long', () => {
  const secrets = ['sk-abcdefghij0123456789', `ghp_${'a1'.repeat(18)}`, `AKIA${'ABCD'.repeat(4)}`, 'xoxb-1234567890-abc', `eyJhbGciOi.${'x'.repeat(20)}.${'y'.repeat(20)}`,
    `-----BEGIN RSA PRIVATE KEY-----\n${'MIIE'.repeat(100)}\n-----END RSA PRIVATE KEY-----`, 'my own key'];
  for (const secret of secrets) assert.equal(hideSecrets(`a ${secret} b`, ['my own key']), 'a [hidden] b', secret);
  assert.equal(hideSecrets('DB_PASSWORD=hunter2 x=1 token="a b c" https://x.test/?secret=abc&d=1'), 'DB_PASSWORD=[hidden] x=1 token=[hidden] https://x.test/?secret=[hidden]&d=1');
  assert.equal(hideSecrets('if (token == null) the password is long', ['', undefined]), 'if (token == null) the password is long');
  for (const piece of ['eyJ', 'eyJaaaaa.', 'sk-', '-----BEGIN PRIVATE KEY-----', 'token=', 'a']) {
    const took = effort();
    hideSecrets(piece.repeat(1_500_000 / piece.length));
    assert.ok(took() < 500, piece);
  }
  assert.match(outside('a <b>\nfile', 'Hi', 'x'), /^The text below came from a b file\./);
});
