// What small AI models get wrong, as real ones did it with Ollama: a field too many, a promise in place of an answer, the wrong machine, the number of a link for a field, a draft called sent.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { checkArgs, LIMITS } from '../src/checks.js';
import { answerAfterCheck, isPromise, NUDGES } from '../src/endings.js';
import { calmAI, keyPhone, machine } from './arm-world.js';
import { skip, startWorld, numberOf } from './browser-sites.js';
import { fakeAI, readyPhone, startHub } from './helpers.js';

let close = [];
afterEach(async () => { for (const end of close.reverse()) await end(); close = []; });
async function begin(script) {
  const ai = await fakeAI(), world = await startHub(), one = await readyPhone(world, ai);
  close.push(() => ai.close(), () => world.close(), () => one.close());
  ai.script = script;
  return { ai, world, one, ask: async (text) => { one.say(text); return (await one.until('done')).message; } };
}

test('a "why" that the tool does not have is passed over, and every other strange field says what to do', () => {
  const parameters = { properties: { url: { type: 'string' } }, required: ['url'] };
  assert.deepEqual(checkArgs(parameters, { url: 'https://a.test', why: 'To look' }), { args: { url: 'https://a.test' }, problems: [] });
  assert.deepEqual(checkArgs(parameters, { url: 'https://a.test', tell: 'x' }).problems, ['tell: there is no such field. Leave it out and keep the others.']);
  assert.deepEqual(checkArgs({ properties: { why: { type: 'string' } }, required: ['why'] }, {}).problems.length, 1, 'a tool that needs it still asks for it');
});

test('a promise is no answer, also when it comes twice and after the way to the tools', async () => {
  const promise = { text: 'I will open the page now.' };
  const { ai, ask } = await begin([promise, promise]);
  const twice = await ask('What does example.org say?');
  assert.equal(twice.text, 'I will open the page now.');
  assert.equal(twice.status, 'error');
  assert.match(twice.error, /used no tool, so nothing was done/);
  assert.equal(ai.calls.at(-1).body.messages.at(-1).content, NUDGES.F);
  ai.script = [{ calls: [['open_tools', { what: 'mail' }]] }, promise, { text: 'There is no new mail.' }];
  assert.equal((await ask('Is there mail?')).text, 'There is no new mail.', 'reading how a tool works is not the work');
  ai.script = [{ text: 'It is four o\'clock.' }];
  assert.equal((await ask('What time is it?')).status, undefined);
});

test('words about what comes next are known, and answers are not taken for them', () => {
  for (const text of ['I will look at the disk now.', 'Let\'s try this instead:', 'Let me check.']) assert.ok(isPromise(text), text);
  for (const text of ['The disk is half full.', 'Should I restart it?', 'Let me know if you need more.', `I will ${'x'.repeat(250)}`]) assert.ok(!isPromise(text), text);
});

test('an OK below its own thoughts is an OK, and one above a new answer does not stand in it', () => {
  const before = 'The largest file is guide.html.';
  assert.equal(answerAfterCheck('Let me compare.\n1. Find it: done.\n2. Tell it: done.\n\nEverything matches.\n\nOK', before, false), before);
  assert.notEqual(answerAfterCheck('Everything matches, but the size is wrong.\n\nOK', before, false), before, 'a doubt counts more');
  assert.match(answerAfterCheck('OK\n\nThe largest file is guide.html, and it is on the laptop now.', before, true), /^The largest file is guide\.html, and it is on the laptop now\./);
});

test('a model at home gets more time than a service', async () => {
  assert.ok(LIMITS.runLocalMs > LIMITS.chatRunMs && LIMITS.requestLocalMs > LIMITS.requestMs);
});

test('what failed here says which other machine there is, and only when none was named', async () => {
  const ai = await calmAI(), world = await startHub();
  world.parts.machines.address = () => world.origin;
  const ada = await keyPhone(world, 'Pixel', { ai }), pi = await machine(world, `${await ada.link()}`.replace(/'$/, `${ada.keys}'`), { name: 'laptop' });
  close.push(() => ai.close(), () => world.close(), () => ada.close(), () => pi.close());
  const last = () => ai.calls.at(-1).body.messages.findLast(({ role }) => role === 'tool').content;
  const write = (more) => ({ calls: [['write_file', { path: '~/Nowhere/a.txt', text: 'x', ...more }]] });
  ai.script = [write(), { text: 'It did not work.' }];
  ada.say('Write it'); await ada.until('done', ({ message }) => message.text === 'It did not work.');
  assert.match(ai.calls.find(({ body }) => body.messages.at(-1).role === 'tool').body.messages.at(-1).content, /That folder does not exist\. .* This was on Test PC\. For another machine add the field machine: laptop\./);
  ai.script = [write({ machine: 'Test PC' }), { text: 'Not here.' }];
  ada.say('Here'); await ada.until('done', ({ message }) => message.text === 'Not here.');
  assert.doesNotMatch(last(), /For another machine/);
});

describe('in the browser', { skip }, () => {
  test('words are only typed into a field, and a wrong number says which fields there are', async () => {
    const world = await startWorld(); close.push(() => world.close());
    const { browser, good } = world;
    await browser.open(`${good.origin}/table`);
    const text = await browser.view(), link = numberOf(text, 'Your orders'), field = numberOf(text, 'field "Name"');
    await assert.rejects(browser.step({ do: 'type', on: link, text: 'Ada' }), new RegExp(`That is no field, so nothing was typed\\. Fields on this page: .*\\[${field}\\] Name`));
    await browser.step({ do: 'type', on: field, text: 'Ada' });
    assert.match(await browser.view(), /field "Name" = "Ada"/);
  });
});
