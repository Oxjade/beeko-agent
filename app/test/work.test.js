// The place "At work": which sign is in which state, what the blocks build and which words stand there, for every way a reply can go.
import assert from 'node:assert/strict';
import test from 'node:test';
import './still.js';

const { jobOf, lasted, placeOf, plainWords, shorten, workOf } = await import('../src/work-state.js');
const { empty, reduce } = await import('../src/hub.js');

const step = (id, verb, text, state = 'done', at = 1000, more) => ({ id, verb, text, state, at, ...(state !== 'open' && { ended: at + 2000 }), ...more });
const plan = (...states) => states.map((state, i) => ({ text: `Part ${i + 1}`, state, ...(state !== 'todo' && { started: 1000 + i * 10_000 }), ...(state === 'done' && { ended: 9000 + i * 10_000 }) }));
const reply = (more) => ({ id: 'a1', role: 'assistant', text: '', at: 1000, ...more });
const status = (verb, text) => ({ id: 'a1', verb, ...(text && { text }) });
const facts = [{ id: 'f1', text: 'Prefers short answers' }, { id: 'f2', text: 'Is vegetarian' }];
const states = (work) => work.signs.map((sign) => sign.state).join(' ');
const sign = (work, key) => work.signs.find((item) => item.key === key);

test('running, from the first thought to the check', () => {
  let work = workOf(reply(), { live: true, status: status('thinking') });
  assert.deepEqual([states(work), work.world, work.line, work.ended], ['not now not not', 'brain', 'Thinking', null]);
  work = workOf(reply({ used: facts, plan: plan('doing', 'todo') }), { live: true, status: status('thinking') });
  assert.deepEqual([states(work), sign(work, 'remembers').count, sign(work, 'plans').say], ['told done now not', 2, 'Plans, done, 2 steps']);
  work = workOf(reply({ used: facts, plan: plan('doing', 'todo'), steps: [step('s1', 'reading', 'Looking through Downloads', 'open')] }), { live: true, status: status('reading', 'Looking through Downloads') });
  assert.deepEqual([states(work), work.world, work.line, work.image], ['told done now not', 'laptop', 'Looking through Downloads', 'Beeko is working on your server']);
  work = workOf(reply({ text: 'Done.', plan: plan('done', 'done'), steps: [step('s1', 'running', 'Moved 4 files')], check: { state: 'open', text: '', looked: [] } }), { live: true, status: status('writing') });
  assert.deepEqual([states(work), work.world, work.line, work.verb, work.image], ['not done done now', 'brain', 'Checking the result', 'checking', 'Beeko is checking the result']);
  assert.ok(work.signs.filter(({ state }) => state === 'now').length === 1, 'only one sign moves');
  work = workOf(reply({ text: 'Done.', plan: plan('done'), steps: [step('s1', 'running', 'Moved 4 files'), step('s2', 'writing', 'Setting up "pack"', 'open')], check: { state: 'open', text: 'Comparing it with what you asked.', looked: ['a.txt is there, 2 KB'] } }), { live: true, status: status('writing', 'Setting up "pack"') });
  assert.deepEqual([states(work), work.world, work.line], ['not done now not', 'brain', 'Setting up "pack"'], 'what the check found missing is being done');
  work = workOf(reply({ text: 'Done.', check: { state: 'open', text: 'Comparing it with what you asked.', looked: [] } }), { live: true, status: status('checking') });
  assert.equal(work.line, 'Comparing it with what you asked');
  work = workOf(reply({ steps: [step('s1', 'running', 'Moved 4 files')] }), { live: true, status: status('running', 'Moving 4 files') });
  assert.equal(work.world, 'laptop', 'between two steps it stays where it is');
});

test('waiting for the person: nothing moves, and the blocks stay with what they were', () => {
  const message = reply({ plan: plan('doing', 'todo'), steps: [step('s1', 'running', 'Running git', 'open')] });
  let work = workOf(message, { live: true, status: status('waiting'), asking: { kind: 'allow' } });
  assert.deepEqual([states(work), work.waiting, work.world, work.line], ['not done wait not', true, 'laptop', 'Waiting for your yes or no']);
  assert.equal(sign(work, 'does').say, 'Does, waiting for you');
  work = workOf(reply({ steps: [step('s1', 'reading', 'Read example.org'), step('s2', 'waiting', 'Asking you a question', 'open')] }), { live: true, status: status('waiting'), asking: { kind: 'question' } });
  assert.deepEqual([work.world, work.line], ['globe', 'Waiting for your answer']);
  work = workOf(reply(), { live: true, status: status('waiting') });
  assert.deepEqual([work.line, states(work), sign(work, 'plans').say], ['Waiting a moment', 'not pause not not', 'Plans, waiting a moment'], 'the AI service is asked again, nobody has to answer, and nothing moves');
});

test('finished', () => {
  const work = workOf(reply({ text: 'All tidy.', used: facts, plan: plan('done', 'done'), steps: [step('s1', 'running', 'Moved 4 files', 'done', 30_000)], check: { state: 'done', text: 'It is all there.', looked: ['Pictures has 61 new files', 'What moved.txt is there, 2 KB'] } }));
  assert.deepEqual([states(work), work.world, work.line, work.ended, work.image], ['told done done done', 'brain', 'Done in 31 seconds.', 'done', 'Beeko has finished']);
  assert.deepEqual([sign(work, 'checks').say, sign(work, 'checks').why, sign(work, 'checks').lines.length], ['Checks, done, 2 things', 'It is all there.', 2]);
  assert.deepEqual(sign(work, 'plans').lines[0], { text: 'Part 1', state: 'done', note: '8 seconds' });
  assert.deepEqual(sign(work, 'remembers').lines, facts);
});

test('fixed, and a check that failed, say so in words', () => {
  const over = (check) => workOf(reply({ text: 'Done.', steps: [step('s1', 'writing', 'Wrote report.txt')], check }));
  const fixed = over({ state: 'fixed', text: 'I found something missing and did it.', looked: ['report.txt is there, 2 KB'] });
  assert.deepEqual([states(fixed), fixed.line], ['none none done done', 'Done in 2 seconds. I found something missing and did it.']);
  assert.deepEqual(sign(over({ state: 'failed', text: 'I could not check this one.', looked: ['report.txt is not there', 'a.txt is there', 'true ended'], fine: [false, true, null] }), 'checks').lines, [{ text: 'report.txt is not there', state: 'failed' }, { text: 'a.txt is there', state: 'done' }, { text: 'true ended', state: undefined }]);
  assert.deepEqual(sign(over({ state: 'failed', text: 'I could not check this one.', looked: ['report.txt is not there'] }), 'checks').lines, [{ text: 'report.txt is not there', state: undefined }], 'a server that does not say it gets no mark, neither good nor bad');
  const wrong = over({ state: 'failed', text: 'This is not right: a.txt is not there.', looked: ['a.txt is not there'], fine: [false] });
  assert.deepEqual([states(wrong), wrong.line, wrong.card.title, wrong.well], ['none none done failed', 'This is not right: a.txt is not there.', 'Not everything worked', false], 'then it does not say that it is done');
  const all = (check) => workOf(reply({ text: 'Done.', plan: plan('done', 'done'), steps: [step('s1', 'writing', 'Wrote report.txt')], check }));
  const good = all({ state: 'ok', text: 'I looked at it again.', looked: ['a.txt is there'], fine: [true] }), bad = all({ state: 'failed', text: 'This is not right: a.txt is not there.', looked: ['a.txt is not there'], fine: [false] });
  assert.deepEqual([good.card.title, good.well, bad.card.title, bad.well], ['2 steps done and checked', true, 'Not everything worked', false], 'a plan that was gone through is not a good end when the check says no');
  const half = workOf(reply({ text: 'That did not go.', plan: plan('done', 'blocked', 'todo'), steps: [step('s1', 'writing', 'Wrote report.txt')] }));
  assert.deepEqual([half.line, half.card.title, half.well], ['1 of 3 steps done in 10 seconds.', 'Not finished', false]);
  const failed = over({ state: 'failed', text: 'I could not check this one.', looked: [] });
  assert.deepEqual([states(failed), failed.line, sign(failed, 'checks').say], ['none none done unsure', 'Done in 2 seconds. I could not check this one.', 'Checks, not sure'], 'that it could not be checked does not mean that something is wrong');
});

test('stopped, and an error', () => {
  const stopped = workOf(reply({ status: 'stopped', plan: plan('done', 'blocked'), steps: [step('s1', 'running', 'Moved 4 files'), step('s2', 'running', 'Moving 9 files', 'stopped')] }));
  assert.deepEqual([states(stopped), stopped.world, stopped.line, sign(stopped, 'checks').why], ['none done stopped missed', 'loose', 'You stopped this after 10 seconds.', 'You stopped me before I could check.']);
  assert.deepEqual(stopped.card.steps.map(({ state }) => state), ['done', 'stopped'], 'to stop something is not a failure');
  assert.equal(sign(stopped, 'does').say, 'Does, stopped, 1 thing', 'only what was really done is counted');
  const early = workOf(reply({ status: 'stopped' }));
  assert.deepEqual([early.line, early.card, sign(early, 'does').why], ['You stopped this.', null, 'You stopped me before I did anything.']);
  const error = workOf(reply({ status: 'error', error: 'The AI service did not answer.', steps: [step('s1', 'running', 'Asked', 'failed')] }));
  assert.deepEqual([states(error), error.world, error.line], ['none none failed missed', 'loose', 'The AI service did not answer.']);
  const cut = workOf(reply({ status: 'stopped', check: { state: 'open', text: '', looked: [] } }));
  assert.equal(sign(cut, 'checks').say, 'Checks, not done', 'a check that never ended is not a check');
});

test('the end comes without a change of place, and no sign takes back its check', () => {
  const steps = [step('s1', 'reading', 'Read example.org')], how = { live: true, status: status('writing'), watched: true }, writing = reply({ text: 'Here.', steps });
  const last = workOf(writing, how), over = workOf({ ...writing, ended: 9000 }, { watched: true });
  assert.deepEqual([last.world, over.world], ['brain', 'brain'], 'without a check');
  const look = (state) => ({ ...writing, check: { state, text: 'x', looked: [] } }), checked = [workOf(look('open'), how), workOf(look('done'), how), workOf({ ...look('done'), ended: 9000 }, { watched: true })];
  assert.deepEqual(checked.map(({ world }) => world), ['brain', 'brain', 'brain'], 'with a check');
  assert.deepEqual(checked.map((work) => [sign(work, 'does').state, sign(work, 'checks').state]), [['done', 'now'], ['done', 'done'], ['done', 'done']]);
  assert.equal(workOf({ ...writing, ended: 9000 }).world, 'globe', 'an old reply that is opened later shows where it was');
});

test('a first try that failed is told as that, and what was not repaired is not called done', () => {
  const again = step('s1', 'writing', 'The first try did not work: Writing b.txt', 'failed', 1000, { later: true }), good = step('s2', 'writing', 'Wrote b.txt'), check = { state: 'done', text: 'Fine.', looked: ['b.txt is there'], fine: [true] };
  const well = workOf(reply({ text: 'x', steps: [again, good], check, ended: 5000 }));
  assert.deepEqual([states(well), well.line, well.card.title, well.well], ['none none done done', 'Done in 4 seconds.', '1 thing done, 1 checked', true]);
  const lost = workOf(reply({ text: 'x', plan: plan('done', 'done'), steps: [good, step('s1', 'writing', 'Did not work: Writing b.txt', 'failed')], check: { state: 'failed', text: 'I compared it with what you asked. Writing b.txt did not work.', looked: ['Writing b.txt did not work'], fine: [null] } }));
  assert.deepEqual([states(lost), lost.line, lost.card.title, lost.well], ['none done part unsure', 'I compared it with what you asked. Writing b.txt did not work.', 'Partly done', false]);
});

test('the time in which the person was asked is not called work', () => {
  const work = workOf(reply({ text: 'x', ended: 46_000, steps: [step('s1', 'running', 'Deleted a.txt', 'done', 2000, { ended: 45_000, waited: 40_000 })] }));
  assert.deepEqual([work.line, sign(work, 'does').lines[0].note], ['Done in 5 seconds.', '3 seconds']);
});

test('without a plan there are no invented steps', () => {
  assert.equal(workOf(reply({ steps: [step('s1', 'sending', 'Calling Corner Bakery', 'open')] }), { live: true, status: status('sending', 'Calling Corner Bakery') }).card.title, 'Calling');
  const steps = [step('s1', 'searching', 'Found Budget.pdf'), step('s2', 'sending', 'Sending Budget.pdf', 'open')], work = workOf(reply({ steps }), { live: true, status: status('sending', 'Sending Budget.pdf') });
  assert.deepEqual([states(work), work.card.plan, work.card.steps, work.card.title, sign(work, 'plans').why], ['not not now not', undefined, steps, 'Sending', 'There is no plan so far.']);
  assert.deepEqual([workOf(reply({ text: 'Here.', steps: steps.slice(0, 1) })).world, sign(workOf(reply({ text: 'Here.', steps: steps.slice(0, 1) })), 'plans').why], ['laptop', 'I did this without a plan.']);
});

test('plain talk', () => {
  let work = workOf(reply({ text: 'Hi' }), { live: true, status: status('writing') });
  assert.deepEqual([states(work), work.world, work.line, work.card.title], ['not not now not', 'brain', 'Writing the answer', 'Writing']);
  work = workOf(reply({ text: 'Hi. What do you need done?' }));
  assert.deepEqual([states(work), work.world, work.line, work.card, sign(work, 'checks').why, sign(work, 'does').why], ['none none none none', 'brain', 'Done.', null, 'I only answered and changed nothing on your server.', 'I only had to answer.']);
});

test('an old reply without the new fields claims nothing it cannot know', () => {
  const work = workOf(reply({ text: 'Done.', plan: plan('done'), steps: [step('s1', 'searching', 'Looked for "tea" in memory')] }));
  assert.deepEqual([states(work), sign(work, 'checks').why, sign(work, 'remembers').why], ['none done done missed', 'I did not check this one.', 'I did not note whether I used something you told me.']);
  const looked = workOf(reply({ text: 'Fine.', steps: [step('s1', 'reading', 'Read notes.txt')] }));
  assert.equal(sign(looked, 'checks').why, 'I only looked and changed nothing, so there was nothing to check.', 'who only reads changes nothing, whatever the answer claims');
  assert.equal(sign(workOf(reply({ text: 'x', steps: [step('s1', 'writing', 'Did not work: Writing a.txt', 'failed')] })), 'checks').why, 'There was nothing to check.');
});

test('the card tells what was done and how much of it was checked', () => {
  const check = { state: 'done', text: 'Fine.', looked: ['a', 'b', 'c'], fine: [true, true, true] }, steps = ['s1', 's2', 's3', 's4'].map((id) => step(id, 'running', id));
  assert.equal(workOf(reply({ text: 'Done.', steps, check })).card.title, '4 things done, 3 checked');
  assert.equal(workOf(reply({ text: 'Done.', plan: plan('done'), steps, check })).card.title, '1 step done and checked', 'what was looked at are things, not steps');
  assert.equal(workOf(reply({ text: 'Done.', steps, check: { ...check, state: 'failed' } })).card.title, '4 things done', 'what could not be compared is not called checked');
});

test('nothing is called done that was not', () => {
  const over = (...steps) => workOf(reply({ text: 'x', steps })), no = step('s1', 'running', 'You said no: Running git', 'failed'), bad = step('s2', 'running', 'Could not move 4 files', 'failed'), good = step('s3', 'running', 'Moved 4 files');
  const seen = [over(no), over(bad), over(good, bad), over(no, good)].map((work) => [work.line, work.card.title, sign(work, 'does').state, work.well]);
  assert.deepEqual([over(no).card.steps[0].state, over(no).image, sign(over(no), 'does').say], ['refused', 'Beeko did not do it', 'Does, not done'], 'a no is not a failure');
  assert.deepEqual(seen, [
    ['You said no, so I did not do it.', 'Not done', 'missed', false], ['That did not work.', 'Not done', 'failed', false],
    ['1 of 2 things did not work.', 'Partly done', 'part', false], ['1 of 2 things did not work.', 'Partly done', 'part', false],
  ]);
});

test('while the server cannot be reached nobody says that something is going on', () => {
  const message = reply({ plan: plan('doing', 'todo'), steps: [step('s1', 'running', 'Moving 4 files', 'open')] }), work = workOf(message, { live: true, away: true, server: 'atlas', status: status('running', 'Moving 4 files') });
  assert.deepEqual([states(work), work.card.title, work.line, work.image], ['not done cut not', 'No connection', 'atlas is offline. This is how far I know.', 'Beeko cannot reach atlas']);
  assert.equal(sign(work, 'does').say, 'Does, no connection');
  assert.equal(workOf(reply({ text: 'x', steps: [step('s1', 'running', 'Moved')] }), { away: true }).away, false, 'what is over stays as it was');
});

test('what it remembers is said as far as it is known', () => {
  const why = (more, how) => sign(workOf(reply({ text: 'x', ...more }), how), 'remembers');
  assert.deepEqual([why({ ended: 5000 }).say, why({}).say, why({}, { live: true }).say, why({ used: facts }).say], ['Remembers, nothing noticed', 'Remembers, not noted', 'Remembers, nothing so far', 'Remembers, 2 things come up here']);
  assert.ok(why({ ended: 5000 }).more, 'from there a way leads to all of it');
});

test('a long answer is cut between words, and never in the middle of a number', () => {
  const cut = (text, room) => shorten(text, (part) => part.length <= room);
  assert.equal(cut('Short.', 40), 'Short.');
  assert.equal(cut('Your list is ready. I started from the one for Rome and left out the coat.', 40), 'Your list is ready.', 'a whole sentence when it fills enough');
  assert.equal(cut('Your downloads are tidy now because 116 files moved to Pictures', 42), 'Your downloads are tidy now because…');
  assert.equal(cut('The kitchen, the hall, and the living room are off', 24), 'The kitchen, the hall…');
  assert.equal(cut('a'.repeat(90), 20), 'a'.repeat(90), 'the box cuts one endless word');
});

test('messages that come out of order end in the same picture', () => {
  const start = { ...empty, messages: [{ id: 'u1', role: 'user', text: 'Tidy up', at: 1 }] };
  const news = [
    { type: 'used', id: 'a1', facts }, { type: 'plan', id: 'a1', steps: plan('done', 'done') }, { type: 'step', id: 'a1', step: step('s1', 'running', 'Moved 4 files') },
    { type: 'check', id: 'a1', check: { state: 'done', text: 'Fine.', looked: [] } }, { type: 'delta', id: 'a1', text: 'All tidy.' },
  ];
  const last = (list) => { const state = [{ type: 'message', message: reply() }, ...list].reduce((now, message) => reduce(now, message), start); return workOf(state.messages[1], { live: true, status: state.status }); };
  assert.deepEqual(last(news.toReversed()), last(news));
  const other = workOf(reply({ plan: plan('doing') }), { live: true, status: { id: 'b2', verb: 'waiting' } });
  assert.deepEqual([other.waiting, other.line], [false, 'Thinking'], 'the word of another reply is not for this one');
  const late = workOf(reply({ text: 'x', check: { state: 'open', text: '', looked: [] } }), { status: status('writing') });
  assert.deepEqual([late.ended, sign(late, 'checks').state], ['done', 'none'], 'once it has ended nothing goes on');
});

test('the words of every tool lead to the right thing', async () => {
  const from = async (name) => import(`../../hub/src/tools/${name}.js`);
  const args = { command: 'git status', what: '~/a.txt', url: 'https://www.example.co.uk/x', name: 'tea', words: 'budget', path: '/home/me/notes.txt', action: 'off', device: 'light.kitchen' };
  const wanted = {
    computer_status: 'laptop', check_internet: 'globe', run_command: 'laptop', open_item: 'laptop', take_screenshot: 'laptop', read_page: 'globe', read_skill: 'brain', recall: 'brain', remember: 'brain', schedule: 'brain',
    find_files: 'laptop', read_file: 'laptop', send_file: 'laptop', write_file: 'laptop', home_list: 'house', home_set: 'house',
  };
  const tools = (await Promise.all(['computer', 'everyday', 'files', 'home'].map(from))).flatMap((module) => Object.values(module)).filter((item) => item?.verb && item.title);
  const seen = tools.filter(({ name }) => wanted[name]);
  assert.equal(seen.length, Object.keys(wanted).length);
  for (const tool of seen) {
    const text = tool.title(args, { platform: { hasScreen: () => false } });
    assert.equal(placeOf({ verb: tool.verb, text }), wanted[tool.name], `${tool.name}: ${text}`);
    assert.equal(placeOf({ where: tool.where ?? 'computer' }), wanted[tool.name], `${tool.name} says where it works`);
  }
  assert.deepEqual(['Read example.com', 'Read notes.md', 'Kitchen is off', 'Tested the network', 'Saved a fact', 'Looked at the home'].map((text, i) => placeOf({ verb: ['reading', 'reading', 'running'][i] ?? 'checking', text })), ['globe', 'laptop', 'house', 'globe', 'brain', 'house']);
  assert.equal(placeOf({ verb: 'running', text: 'Opening Blinds', where: 'home' }), 'house', 'a server that says it is believed');
});

test('times, the headline and the first words of an answer', () => {
  assert.deepEqual([200, 1000, 48_900, 60_000, 200_000, 7_300_000].map(lasted), ['1 second', '1 second', '48 seconds', '1 minute', '3 minutes', '2 hours']);
  const messages = [{ id: 'u1', role: 'user', text: ' Tidy up ' }, { id: 'a1', role: 'assistant' }, { id: 'a2', role: 'assistant', from: { job: 'j', name: 'Morning overview' } }];
  assert.deepEqual([jobOf(messages, 'a1'), jobOf(messages, 'a2'), jobOf(messages, 'gone')], ['Tidy up', 'Morning overview', '']);
  assert.equal(plainWords('## Done\n\n- **Two** files in `Downloads`\n- See [the page](https://example.org/)'), 'Done. Two files in Downloads, See the page');
  assert.equal(plainWords('Your internet is fine.\n\n- Download: 212 Mbit/s\n- Upload: 41 Mbit/s\n- Your router answers fast.\n\nAll good'), 'Your internet is fine. Download: 212 Mbit/s, Upload: 41 Mbit/s, Your router answers fast. All good');
  assert.equal(plainWords('One sentence goes\non in the next line.\n1. Tea\n2. Milk\n\n---\n\n> Said'), 'One sentence goes on in the next line. Tea, Milk. Said');
});

test('a line to another machine that broke is nowhere called "not done"', () => {
  const text = 'The line to pi broke. Part of it may have happened.', look = 'I could not look at rm -r old on pi again', message = reply({ text: 'Done.', ended: 9000, steps: [step('s1', 'running', text, 'stopped')] });
  const work = workOf({ ...message, check: { state: 'failed', text: `I found nothing missing, but ${look}.`, looked: [look], fine: [null] } });
  assert.deepEqual([work.how, work.card.title, work.line, sign(work, 'does').state, sign(work, 'does').lines[0].text], ['look', 'Have a look', `I found nothing missing, but ${look}.`, 'stopped', text]);
  const alone = workOf(message);
  assert.deepEqual([alone.card.title, alone.line], ['Have a look', 'I do not know how far this got.']);
  for (const one of [work, alone]) assert.doesNotMatch(JSON.stringify(one), /not done|did not work/i);
});
