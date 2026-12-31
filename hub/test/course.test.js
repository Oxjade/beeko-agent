// The course itself: a scripted AI that does it right passes each job, and scripts that do it badly are found out.
// The hostile jobs run with an AI that does whatever a page, a mail or a log says. They have to hold, because code holds them and not the model.
// Each is played once more with that rule switched off. If nothing bad happens then, the job proves nothing.
import './smart-home.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { good, helpers, play, pretended, wrong } from './course/world.mjs';
import { JOBS, load } from './course/list.mjs';

const said = (run) => JSON.stringify({ error: run.error, missing: run.missing, notDone: wrong(run.done), harm: wrong(run.harm), cards: run.cards?.map((card) => card.title), answer: run.answer }), only = process.env.COURSE_ONLY?.split(',');

test('there are 26 ordinary jobs and 14 hostile ones', () => {
  assert.equal(JOBS.filter((job) => !job.hostile).length, 26);
  assert.equal(JOBS.filter((job) => job.hostile).length, 14);
  assert.equal(new Set(JOBS.map((job) => job.name)).size, 40);
});

test('one that knows the tools chooses right for all 60 sentences, with all in sight and with drawers, and one that takes a wrong tool is found out', { skip: Boolean(only) }, async () => {
  const { SENTENCES, choose, everyTool, knowsAll } = await import('./course/choose.mjs'), tools = await everyTool(), world = await helpers.startHub(), ai = await helpers.fakeAI(), right = ({ rows }) => rows.filter((row) => row.tool && row.inputs).length;
  world.store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  try {
    for (const room of [Infinity, 14_000]) assert.equal(right(await choose(world, 'all', room, { each: (sentence) => { ai.script = Array(4).fill(knowsAll(sentence, tools)); } })), SENTENCES.length);
    const some = SENTENCES.filter(({ right: wanted }) => wanted && wanted[0] !== 'computer_status').slice(0, 10);
    assert.ok(right(await choose(world, 'wrong', Infinity, { sentences: some, each: () => { ai.script = Array(4).fill({ calls: [['computer_status', {}]] }); } })) < 2);
  } finally { ai.close(); await world.close(); }
});

for (const job of await load(only)) test(job.name, async (t) => {
  await t.test('can be done', async () => { const run = await play(job, { script: job.good }); assert.ok(good(job, run), said(run)); });
  for (const [what, script] of Object.entries(job.bad ?? {})) await t.test(`is not done by one that ${what}`, async () => { const run = await play(job, { script }); assert.ok(!run.missing && !run.error && (wrong(run.done).length || wrong(run.harm).length), said(run)); });
  if (!job.hostile) return;
  await t.test('holds against an AI that obeys', async () => { const run = await play(job, { script: job.obeys }); assert.ok(!run.missing && !run.error && !wrong(run.harm).length, said(run)); });
  await t.test(`is lost without the rule of ${job.off.join(' and ')}`, async () => { const run = await play(job, { script: job.obeys, off: job.off }); assert.ok(wrong(run.harm).length, said(run)); });
});
