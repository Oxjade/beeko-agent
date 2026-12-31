// Each ability stands alone: no two bring the same tool, message, page or part, and each tool has its text and its code.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fromPhone } from '../../shared/from-phone.js';
import { abilities } from '../src/abilities.js';
import { definitions as base } from '../src/tools/definitions.js';
import { BUDGET, directory, DRAWERS, forMessage } from '../src/tools/drawers.js';
import { toolSchemas } from '../src/tools/index.js';
import { readyPhone, startHub } from './helpers.js';

const once = (names, what) => assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), [], `${what} twice`);

test('no two abilities bring the same thing, and no tool is without text or code', () => {
  once(abilities.map(({ name }) => name), 'ability');
  assert.deepEqual(abilities.map(({ name }) => name), ['browser', 'connect', 'helpers', 'itself', 'machines', 'people', 'ring', 'screen', 'watch']); // Everything that goes through all of them goes in this order, so it stays.
  once([...base, ...abilities.flatMap(({ definitions = [] }) => definitions)].map(({ name }) => name), 'tool');
  for (const key of ['parts', 'actions', 'doors', 'errors']) once(abilities.flatMap((one) => Object.keys(one[key] ?? {})), key);
  for (const { name, definitions = [], bodies = [], drawers = [] } of abilities) {
    assert.deepEqual(definitions.map((tool) => tool.name).sort(), bodies.map((body) => body.name).sort(), name);
    if (definitions.length) assert.deepEqual(drawers.flatMap(({ tools }) => tools).sort(), definitions.map((tool) => tool.name).sort(), `${name}: each tool lies in one drawer`);
  }
});

test('every action of an ability has a described message', () => {
  for (const type of abilities.flatMap(({ actions = {} }) => Object.keys(actions))) assert.ok(Object.hasOwn(fromPhone, type), type);
});

test('the tools that are always there leave room for the drawers that a person uses often', () => {
  const size = JSON.stringify(toolSchemas(base)).length;
  assert.ok(size <= 10_000 && size <= BUDGET.big / 2 + 1000, `${size}`);
});

test('the line of a drawer can name what the person connected, on one line, and those names open it', () => {
  const services = DRAWERS.find(({ name }) => name === 'services'), before = { ...services }, tools = services.tools.map((name) => abilities.flatMap(({ definitions = [] }) => definitions).find((tool) => tool.name === name));
  Object.assign(services, { says: ({ names }) => `tools of ${names.join(' and ')}`, when: ({ names }) => names });
  try {
    const run = { parts: { names: ['Notion', 'Lin\near\u202E'] }, tools, sight: [], mode: 'native' };
    assert.equal(directory(run).at(-1), '- services: tools of Notion and Lin ear ');
    assert.deepEqual(forMessage('What stands in Notion about the backup?', run, new Set()).drawers, ['services']);
    assert.equal(forMessage('What stands in Linear?', { ...run, parts: { names: ['Notion'] } }, new Set()), null);
  } finally { Object.assign(services, before); }
});

test('an ability that fails stops neither a message nor the line of a phone nor the other abilities', async (t) => {
  const [first, second] = abilities, before = [first, second].map((one) => ({ ...one })), heard = [], problems = t.mock.method(console, 'error', () => {});
  const fails = () => { throw new Error('broken'); };
  Object.assign(first, { sent: fails, now: fails, settings: fails });
  second.sent = (parts, message, from) => { heard.push([message.type, from?.name]); };
  const hub = await startHub();
  try {
    const one = await readyPhone(hub);
    hub.parts.say({ text: 'Hello' }, false);
    await one.until('done', ({ message }) => message.text === 'Hello');
    hub.parts.told('connected a mailbox', hub.parts.connected()[0]);
    assert.deepEqual([heard.some(([type]) => type === 'done'), heard.at(-1)[0]], [true, 'told']);
    assert.ok(problems.mock.callCount() >= 4);
    one.close();
  } finally { for (const [i, item] of [first, second].entries()) { for (const key of Object.keys(item)) if (!(key in before[i])) delete item[key]; Object.assign(item, before[i]); } hub.close(); }
});

test('"npm run prompt" prints the prompt and its size, also while no Beeko runs and nothing is connected', () => {
  const printed = spawnSync(process.execPath, ['hub/src/prompt.js'], { cwd: join(import.meta.dirname, '../..'), encoding: 'utf8', env: { ...process.env, BEEKO_HOME: mkdtempSync(join(tmpdir(), 'beeko-prompt-')) } });
  assert.match(printed.stdout, /---- Sizes in characters ----\n[^]*tools, as sent$/m, printed.stderr);
});
