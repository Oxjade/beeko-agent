// Several helpers as the person sees them: each at work, one stopped, one that hangs, a lost connection, results that do not agree, and all of them stopped. Then the page of a skill.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIMITS } from '../../src/checks.js';
import { fakeSite } from '../helpers.js';

export const about = 'helpers seen one by one, stopped one by one, hanging, not agreeing, and a skill read, used and forgotten';
export const options = { phone: { viewport: { width: 390, height: 844 } } };
const before = { ...LIMITS };

export default async function helpers(t) {
  const { page, ai, hub } = t;
  page.setDefaultTimeout(40_000);
  hub.store.changeModel({ context: 128_000, many: true });
  const wide = async (what) => { if (!process.env.SHOTS) return; await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(900); await t.shot(`${what}-wide`); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(700); };
  const isHelper = (body) => body.messages[0].content.startsWith('You are a helper'), results = (body) => body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content), partOf = (body) => body.messages[1].content;
  const team = page.locator('.helpers').last(), row = (words) => team.locator('.helper').filter({ hasText: words }), head = team.locator('.did');
  const chief = [];
  const play = (first, helper, ...then) => { chief.splice(0, 9, first, ...then); ai.script = Array(80).fill((body) => { if (isHelper(body)) return helper(partOf(body), results(body)); const next = chief.shift() ?? { text: 'OK' }; return typeof next === 'function' ? next(body) : next; }); };
  await t.pair();

  // Five parts, three at a time. Each has a line, and says what it does.
  const names = { anker: '90', birke: '70', cap: '95', dune: '80', esche: '60' };
  const site = await fakeSite(Object.fromEntries(Object.entries(names).map(([name, price]) => [`/${name}`, { body: `<title>${name}</title><main><p>Double room ${price} EUR a night.</p></main>` }])));
  const parts = Object.keys(names).map((name) => `Find the price of the hotel ${name} for Saturday on ${site.url}/${name}`);
  play({ text: 'I will let five helpers look.', calls: [['helpers', { parts }]] }, (part, read) => {
    const name = /hotel (\w+)/.exec(part)[1];
    if (!read.length) return { first: 900, calls: [['read_page', { url: `${site.url}/${name}` }]], usage: { input: 4000, output: 60 } };
    if (name === 'birke') return { hold: true };
    return { first: name === 'anker' ? 300 : 6000, text: `${names[name]} EUR a night for a double room, tax included.\nFree on Saturday. ${site.url}/${name}`, usage: { input: 6000, output: 90 } };
  }, { first: 1500, text: 'Take Cap: 95 EUR. I left out Birke, because you stopped that one.' });
  await t.say(`Compare these hotels: ${Object.keys(names).map((name) => `${site.url}/${name}`).join(' ')}`);
  await row('birke').and(page.locator('[data-state=works]')).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await team.locator('.helper').count(), 5);
  await t.shot('at-work');
  await row('anker').and(page.locator('[data-state=done]')).waitFor();
  await page.waitForTimeout(400);
  await t.shot('one-ready');
  assert.match(await head.textContent(), /5 helpers\d ready/);

  // What one found is read while the others work.
  await row('anker').locator('.its-words').tap();
  await row('anker').locator('.found').waitFor();
  assert.match(await row('anker').locator('.found').textContent(), /^90 EUR a night/);
  await page.waitForTimeout(500);
  await t.shot('read-one');
  await wide('read-one');
  await row('anker').locator('.its-words').tap();

  // One goes home. The others go on.
  const box = await row('birke').locator('.home').boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44, 'large enough for a finger');
  await row('birke').locator('.home').tap();
  await row('birke').and(page.locator('[data-state=stopped]')).waitFor();
  assert.match(await row('birke').textContent(), /You stopped this one\./);
  await page.waitForTimeout(500);
  await t.shot('stopped-one');

  // The connection goes and comes back in the middle.
  t.away(); await page.waitForTimeout(1500); t.back();
  await t.text('Take Cap: 95 EUR.', { exact: false }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  assert.match(await head.textContent(), /^4 of 5 helpers gave a result$/);
  await t.shot('answer');
  await head.tap();
  await row('cap').locator('.its-words').tap();
  await page.waitForTimeout(700);
  assert.match(await team.locator('.spent').textContent(), /^Together they used about \d\d,000 tokens of your AI service\.$/);
  await t.shot('opened');

  // Two that do not agree, one that hangs. The one that hangs is closed by the clock, and the row says why.
  Object.assign(LIMITS, { helperMs: 4000, helperLastMs: 2000 });
  play({ calls: [['helpers', { parts: ['What does the shop say about the price of the lamp', 'What does the catalogue say about the price of the lamp', 'What does the slow page say'] }]] },
    (part) => (part.includes('slow') ? { hold: true } : { first: 700, text: part.includes('shop') ? 'The shop says 10 EUR.' : 'The catalogue says 90 EUR.' }),
    (body) => ({ text: /When two of them do not agree/.test(results(body).at(-1)) ? 'They do not agree: the shop says 10 EUR, the catalogue says 90 EUR. The slow page did not answer in time.' : 'It costs 10 EUR.' }));
  await t.say('What does the lamp cost?');
  await t.text('They do not agree: the shop says 10 EUR', { exact: false }).waitFor({ timeout: 60_000 });
  Object.assign(LIMITS, before);
  await page.waitForTimeout(1200);
  await head.tap();
  await page.waitForTimeout(700);
  assert.match(await row('slow page').textContent(), /This took longer than 1 minute\./);
  await t.shot('do-not-agree');

  // Stop ends all of them, and none of the rows goes on moving.
  play({ calls: [['helpers', { parts: ['Look at the first', 'Look at the second', 'Look at the third', 'Look at the fourth'] }]] }, () => ({ hold: true }));
  await t.say('Look at these four');
  await row('Look at the third').and(page.locator('[data-state=works]')).waitFor();
  await page.waitForTimeout(1200); // A tap right after sending is taken for the second half of a double tap.
  await t.shot('four-at-work');
  await t.button('Stop').click();
  await t.text('You stopped this reply.').waitFor();
  await page.waitForTimeout(900);
  assert.equal(await team.locator('[data-state=works], [data-state=todo]').count(), 0);
  assert.equal(await t.text('Sending 4 helpers').count(), 0, 'the card of the helpers says it, and nothing says it twice');
  await t.shot('all-stopped');

  // The page of a skill: read, used, forgotten, and brought back in time.
  const folder = (name) => join(hub.folder, 'skills', name, 'SKILL.md');
  hub.parts.skills.keep('split-a-list', '---\nname: split-a-list\ndescription: Use it when a long list has to go into files.\n---\n1. Read the list and count its lines.\n2. Write each part into a file of its own.\n3. Count the files.\n');
  hub.parts.skills.keep('water-plants', '---\nname: water-plants\ndescription: Keep the plants alive.\norigin: elsewhere\n---\n1. Look at each plant.\n2. Water it when the soil is dry.\u200b\u200b\n');
  await t.button('Menu').click(); await t.at('menu');
  await t.here.getByRole('button', { name: 'Skills' }).click(); await t.at('skills');
  await page.waitForTimeout(700);
  assert.match(await t.here.locator('.row-line').first().textContent(), /Split a list/, 'the own ones come first');
  await t.shot('skills');
  await wide('skills');
  await t.here.getByRole('button', { name: /^Water plants/ }).tap(); await t.at('skill');
  await t.text('Look at each plant.', { exact: false }).waitFor();
  await t.text('Somebody else wrote this.', { exact: false }).waitFor();
  await t.text('Look closely.', { exact: false }).waitFor(); // The signs that nobody sees are marked.
  await page.waitForTimeout(700);
  await t.shot('taken-over');
  await page.goBack(); await t.at('skills');
  await t.here.getByRole('button', { name: /^Split a list/ }).tap(); await t.at('skill');
  await t.text('Count the files.', { exact: false }).waitFor();
  await page.waitForTimeout(700);
  assert.equal(await t.here.locator('.exact').evaluate((box) => new Set([...box.querySelectorAll('.exact-line')].map((line) => Math.round(line.getBoundingClientRect().top))).size), 3, 'each line of the text is a line');
  await t.shot('skill');
  await wide('skill');
  assert.deepEqual(await t.covered(), []);
  await t.button('Delete skill').tap(); await t.at('skills');
  await page.locator('.toast:not(.gone) button', { hasText: 'Undo' }).last().tap();
  await t.here.getByRole('button', { name: /^Split a list/ }).waitFor();
  assert.ok(existsSync(folder('split-a-list')));
  await t.here.getByRole('button', { name: /^Split a list/ }).tap(); await t.at('skill');
  await t.button('Delete skill').tap(); await t.at('skills');
  await page.waitForTimeout(500);
  await t.shot('forgotten');
  while (existsSync(folder('split-a-list'))) await page.waitForTimeout(200);
  assert.equal(await t.here.getByRole('button', { name: /^Split a list/ }).count(), 0);
  // "You could say": the words go into the field, and nothing is sent.
  await t.here.getByRole('button', { name: /I come from OpenClaw/ }).tap(); await t.at('chat');
  assert.equal(await t.field('Message').inputValue(), 'I come from OpenClaw. Take over my memory and my skills');
  await page.waitForTimeout(500);
  await t.shot('from-openclaw');
  assert.match(readFileSync(folder('water-plants'), 'utf8'), /origin: elsewhere/);
  site.close();
}
