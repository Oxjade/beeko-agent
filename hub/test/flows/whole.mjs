// What a person does in the first days, one after the other: a file, a longer task, a schedule, something to remember, being removed, and the demo.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pair } from '../../../shared/connection.js';
import { phone } from '../helpers.js';

export const about = 'file, plan, schedule and memory by asking, phone removed elsewhere, demo, talking in the demo';

const NOTES = 'Rent 900\nFood 310\n', OK = { text: 'OK' }; // What the AI says when it compares what it did with the question.

export default async function whole(t) {
  const { page, ai, hub } = t;
  page.setDefaultTimeout(40_000);
  mkdirSync(join(hub.home, 'Documents'), { recursive: true });
  writeFileSync(join(hub.home, 'Documents', 'budget.txt'), NOTES);
  await t.pair();
  /** The answer stands before the check is over. */
  const over = () => t.button('Stop').waitFor({ state: 'detached' });

  // ---- A file: nothing leaves the server before the yes, and then it is the same file ----
  ai.script.push({ calls: [['send_file', { path: '~/Documents/budget.txt' }]] }, { text: 'There it is.' });
  await t.say('Send me my budget');
  await t.at('sheet');
  await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
  assert.equal(await page.locator('.file-card').count(), 0);
  assert.deepEqual(await t.covered(), []);
  await t.button('Send').tap();
  await t.at('chat');
  await t.button('Get budget.txt', { exact: false }).tap();
  await t.button('Share').waitFor();
  const [saved] = await Promise.all([page.waitForEvent('download'), t.button('Share').tap()]);
  assert.equal(saved.suggestedFilename(), 'budget.txt');
  assert.equal(readFileSync(await saved.path(), 'utf8'), NOTES);
  await page.locator('.toast', { hasText: 'Saved with your downloads.' }).waitFor();
  await t.shot('file');

  // ---- A plan: the steps stand in the chat and move on ----
  const steps = (...signs) => ['Look at the folder', 'Sort the files', 'Write down what moved'].map((text, i) => `[${signs[i]}] ${text}`);
  let goOn; const waits = new Promise((ok) => { goOn = ok; });
  hub.platform.run = async () => { await waits; return { code: 0, output: '', ended: 'done' }; };
  ai.script.push({ calls: [['plan', { steps: steps('x', '>', ' ') }], ['run_command', { why: 'Sort the files', command: 'sort-files' }]] }, { calls: [['plan', { steps: steps('x', 'x', 'x') }]] }, { text: 'All **sorted**.' }, OK);
  await t.say('Tidy my folder');
  await t.at('sheet');
  await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
  await t.button('Run').tap();
  await t.at('chat');
  await t.here.locator('.bk-steps [aria-current=step]', { hasText: 'Sort the files' }).waitFor();
  await t.shot('plan');
  goOn();
  await t.text('All sorted.').waitFor();
  await over();

  // ---- A schedule and a fact, both by asking. The pages have them. ----
  ai.script.push({ calls: [['schedule', { action: 'add', kind: 'reminder', name: 'Call Mum', what: 'Call Mum', at: '18:00', days: ['sun'] }]] }, { text: 'I will remind you.' }, OK);
  await t.say('Remind me every Sunday at six to call Mum');
  await t.text('I will remind you.').waitFor();
  await over();
  ai.script.push({ calls: [['remember', { action: 'save', text: 'Drinks tea and no coffee', kind: 'preference', when: ['tea', 'coffee'] }]] }, { text: 'I will keep that in mind.' });
  await t.say('I like tea and no coffee');
  await t.text('I will keep that in mind.').waitFor();
  assert.equal(hub.parts.schedule.list().length, 1);
  const open = async (name, place) => { await t.button('Menu').tap(); await t.at('menu'); await page.waitForTimeout(600); await t.button(name).tap(); await t.at(place); };
  await open('Schedules', 'schedules');
  await t.text('Call Mum').first().waitFor();
  await t.shot('schedules');
  await t.button('Back').tap();
  await t.at('chat');
  await open('Memory', 'memory');
  await t.text('Drinks tea and no coffee').waitFor();
  await t.shot('memory');

  // ---- Another phone removes this one: it says so, and forgets the server ----
  const other = phone(await pair(t.link(), 'Kitchen tablet'));
  await other.until('ready');
  other.send({ type: 'removePhone', id: hub.store.devices()[0].id });
  await t.at('welcome');
  await t.text('This phone was removed on Test PC.', { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('beeko:hub')), null);
  assert.equal(hub.store.devices().length, 1);
  await t.shot('removed');
  other.close();

  // ---- The demo: chat, a card and talking, and nothing of it reaches the server ----
  const asked = ai.calls.length;
  await t.button('Try the demo').tap();
  await t.at('home');
  assert.equal(await t.here.locator('.again').isVisible(), false, 'a greeting that nobody has answered is no conversation to go on with');
  await t.button('Server status').tap();
  await t.at('chat');
  await t.text('Show me the server status', { exact: true }).waitFor();
  await t.text('1 failed service', { exact: false }).waitFor();
  await t.button('Talk', { exact: false }).last().tap();
  await page.locator('.voice-layer').waitFor();
  await t.text('How is my server doing?').first().waitFor();
  await t.text('Atlas needs attention.', { exact: false }).first().waitFor();
  await t.shot('demo-talk');
  await page.locator('.voice-layer').getByRole('button', { name: 'End', exact: true }).tap();
  await page.waitForFunction(() => !document.querySelector('.voice-layer'));
  assert.equal(ai.calls.length, asked, 'the demo asks no AI service');
  await t.button('Menu').tap();
  await t.at('menu');
  await t.text('Made-up server').waitFor();
  await page.waitForTimeout(600);
  await t.button('Connect my server').tap();
  await t.at('welcome');
  await t.shot('demo-left');
}
