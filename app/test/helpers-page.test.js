// The card of the helpers and the page of a skill: what the lines say, what is left out elsewhere, and the made-up server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './still.js';
import { paper } from './paper.js';
import { checkToPhone } from './shapes.js';

paper();
const { headOf, helpersCard, helpersOf, lineOf, spentLine } = await import('../src/chat-helpers.js');
const { allSteps, outcome, stepsOf } = await import('../src/chat-steps.js');
const { fromWhere } = await import('../src/pages/skill.js');
const { workOf } = await import('../src/work-state.js');
const { hears } = await import('../src/demo/helpers.js');
const { checkFromPhone } = await import('../../shared/from-phone.js');
const { fitsPhone } = await import('../../shared/from-hub.js');

let next = 0;
const step = (text, state, helper = {}, verb = 'reading') => ({ id: `s${++next}`, verb, text, state, at: 1, ...(state !== 'open' && { ended: 2000 }), helper });
const four = [step('Hotel A', 'done', { found: '90 EUR\nfree', spent: 12_400 }), step('Hotel B', 'open', { doing: 'Reading b.test' }), step('Hotel C', 'open', {}, 'waiting'), step('Hotel D', 'stopped', { why: 'You stopped this one.', spent: 900 })];

test('one line for each helper says what it does now or how it ended', () => {
  assert.deepEqual(four.map(lineOf), ['90 EUR free', 'Reading b.test', 'Waits for its turn', 'You stopped this one.']);
  assert.equal(lineOf(step('x', 'open')), 'Thinking');
  assert.equal(lineOf(step('x', 'open', { doing: 'The AI service is busy' }, 'waiting')), 'The AI service is busy', 'a wait that has a reason says it');
  assert.equal(lineOf(step('x', 'stopped')), 'Stopped'); assert.equal(lineOf(step('x', 'failed')), 'No result'); assert.equal(lineOf(step('x', 'done', { found: ' ' })), 'Found nothing to say');
});

test('the line above them never says more than there is', () => {
  const [good, works, , gone] = four, say = (steps, live) => { const { text, more } = headOf(steps, live); return [text, more].filter(Boolean).join(', '); };
  assert.equal(say(four, true), '4 helpers, 1 ready'); assert.equal(say([works, works], true), '2 helpers, at work');
  assert.equal(say([good, good], false), '2 helpers gave a result'); assert.equal(say([good, gone], false), '1 of 2 helpers gave a result'); assert.equal(say([gone, gone], false), 'No result from 2 helpers');
  assert.equal(spentLine(four), 'Together they used about 13,000 tokens of your AI service.'); assert.equal(spentLine([works]), '');
});

test('they stand on their own card, and a helper that found nothing makes no failure of the whole reply', () => {
  const message = { id: 'm', role: 'assistant', at: 1, ended: 2, text: 'A.', steps: [{ ...step('3 of 4 helpers gave a result', 'done'), helper: { sent: 4 } }, ...four.map((one) => ({ ...one, state: one.state === 'open' ? 'failed' : one.state }))] };
  assert.deepEqual(stepsOf(message), []); assert.equal(allSteps(message).childNodes.length, 0);
  assert.equal(helpersOf(message).length, 4, 'the step that sent them is none of them');
  assert.equal(outcome(message), 'done');
  const { signs, how } = workOf(message);
  assert.equal(how, 'done'); assert.deepEqual(signs[2].lines.map(({ text }) => text).slice(1), ['Hotel A', 'Hotel B', 'Hotel C', 'Hotel D'], 'the place "At work" has all of them');
  const now = workOf({ id: 'm', role: 'assistant', at: 1, text: '', steps: four }, { live: true });
  assert.deepEqual(now.card.steps.map(({ state }) => state), ['done', 'open', 'todo', 'stopped'], 'one that waits looks different from one that works');
  assert.equal(now.signs[2].lines[1].note, 'Reading b.test');
});

test('the card stops one of them, and shows as plain text what came from outside', async () => {
  const sent = [], toasts = [], app = { device: { buzz() {} }, toast: (text) => toasts.push(text), hub: { want: async (message) => { sent.push(message); return { ok: false, error: 'No connection.' }; } } };
  const evil = step('Read a page', 'done', { found: '<img src=x onerror=alert(1)> [link](https://evil.test)' }), message = { steps: [evil, four[2]] };
  const card = helpersCard({ app, move: { change: (fn) => fn() } }, message), rows = card.querySelectorAll('.helper');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].querySelector('.found').textContent, evil.helper.found); assert.equal(rows[0].querySelector('.found').childNodes.length, 1, 'one text and nothing else');
  assert.equal(rows[0].querySelector('.home').hidden, true); assert.equal(rows[1].querySelector('.home').hidden, false);
  rows[1].querySelector('.home').heard.click(); await null; await null;
  assert.deepEqual(sent, [{ type: 'stopHelper', id: four[2].id }]); assert.deepEqual(toasts, ['No connection.']);
  card.end();
});

test('what the phone sends and what the server says about it', () => {
  assert.ok(checkFromPhone({ type: 'stopHelper', id: 'abc' }).message); assert.ok(checkFromPhone({ type: 'forgetSkill', name: 'a' }).message);
  assert.ok(checkFromPhone({ type: 'getSkill', name: 'x'.repeat(41) }).error); assert.ok(checkFromPhone({ type: 'stopHelper' }).error);
  assert.ok(fitsPhone({ type: 'step', id: 'm', step: four[0] })); assert.ok(!fitsPhone({ type: 'step', id: 'm', step: { ...four[0], helper: { found: 7 } } }));
  assert.deepEqual([{ mine: true }, { mine: false }, { mine: true, foreign: true }].map(fromWhere), ['This one is yours.', 'This one came with Beeko.', 'You took this over from another agent.']);
});

test('the made-up server shows each of its skills, and forgets only one of the person', async () => {
  const { skills } = await import('../src/demo-world.js'), told = [], demo = { world: { skills: [...skills] }, tell: (message) => { checkToPhone(message); told.push(message); } };
  for (const { name } of skills) { hears.getSkill(demo, { name }); assert.ok(told.at(-1).text.length > 60, `${name} has its text`); }
  hears.getSkill(demo, { name: 'nothing' }); assert.equal(told.at(-1).gone, true);
  hears.forgetSkill(demo, { name: 'server-check' }); assert.equal(demo.world.skills.length, skills.length);
  hears.forgetSkill(demo, { name: 'publish-site' }); assert.equal(demo.world.skills.length, skills.length - 1);
});

test('in the demo three helpers read at the same time, and one that is stopped is named as a gap', async () => {
  const { Pretend } = await import('../src/demo.js'), { createHub } = await import('../src/hub.js'), { pass } = await import('./still.js');
  for (const stops of [[], [0], [0, 1, 2]]) {
    const hub = createHub({ lang: 'en' });
    let pretend, most = 0;
    hub.connect((onLink, onMessage) => (pretend = new Pretend({ scene: 'chat' }, onLink, (message) => { checkToPhone(message); onMessage(message); })));
    await pass(50);
    hub.say('Compare three places for my backups');
    const rows = () => helpersOf(hub.state.messages.at(-1) ?? {});
    for (let i = 0; i < 200 && (i < 20 || hub.state.busy); i++) {
      await pass(200);
      most = Math.max(most, rows().filter(({ state, verb }) => state === 'open' && verb === 'reading').length);
      if (rows().length === 3) for (const at of stops) if (rows()[at].state === 'open') assert.ok((await hub.want({ type: 'stopHelper', id: rows()[at].id }, 'step', ({ step: one }) => (one?.id === rows()[at].id && one.state !== 'open' ? { ok: true } : null))).ok);
    }
    const { text } = hub.state.messages.at(-1);
    if (!stops.length) assert.equal(most, 3);
    assert.deepEqual(rows().map(({ state }) => state), [0, 1, 2].map((at) => (stops.includes(at) ? 'stopped' : 'done')));
    assert.match(text, [/^Take \*\*cellar\.example\*\*/, /cellar\.example is missing here, because you stopped that\./, null, /^You stopped all three/][stops.length]);
    pretend.close();
  }
});
