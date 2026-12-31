// The rules of the conversation that need no page: the pace of the words, what the steps are called, files and reading aloud.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pass } from './still.js';
import { html, paper } from './paper.js';

paper();
const { wholeWords, writer } = await import('../src/chat-write.js');
const { allSteps, outcome, placeIn, planOf, seen, spentOn, split, stepRow, sum, thingsOf, tookOf, wordOf } = await import('../src/chat-steps.js');
const { askedFor, cutOf, dayOf, lastOf } = await import('../src/chat.js');
const { saidAt } = await import('../src/chat-line.js');
const { kindOf, receive, sizeOf } = await import('../src/files.js');
const { ear, reader } = await import('../src/chat-aloud.js');
await ear();
const { clock, clockOf, when } = await import('../src/parts.js');

test('words are never cut in two', () => {
  const text = 'One twothree four';
  assert.deepEqual([2, 3, 4, 8, 12, 13, 17].map((limit) => text.slice(0, wholeWords(text, 0, limit))), ['', 'One', 'One ', 'One ', 'One twothree', 'One twothree ', 'One twothree ']);
  assert.equal(wholeWords(text, 0, 99, true), text.length);
  assert.equal(wholeWords('a'.repeat(300), 0, 60), 60, 'a very long word is shown in pieces');
  assert.equal(wholeWords('這是一段文字', 0, 3), 3, 'some languages have no spaces');
  assert.equal(wholeWords('😀'.repeat(40), 0, 51), 50, 'a sign of two halves stays whole');
});

test('a burst of text comes out calmly, and the end does not wait', async () => {
  const seen = [], text = 'The internet is fine and the router answers at once. '.repeat(6), write = writer((words, done) => seen.push([words.length, done]));
  write.set(text);
  await pass(50);
  assert.ok(seen.length <= 1);
  await pass(700);
  assert.ok(seen.length > 4 && seen.length < 10, `${seen.length} portions in less than a second`);
  assert.ok(seen.every(([length], i) => !i || length > seen[i - 1][0]), 'it only grows');
  assert.ok(seen.at(-1)[0] < text.length, 'not all at once');
  write.set(text, { final: true });
  await pass(1800);
  assert.deepEqual(seen.at(-1), [text.length, true]);
  assert.equal(write.done, true);
  write.stop();
});

test('the last word is shown when the server pauses, and taken back text goes', async () => {
  const seen = [], write = writer((words) => seen.push(words));
  write.set('Let me see');
  await pass(900);
  assert.equal(seen.at(-1), 'Let me see');
  write.set('');
  assert.equal(seen.at(-1), '');
  assert.equal(write.begun, false);
  write.set('The whole answer, and it is different.', { final: true });
  await pass(900);
  assert.equal(seen.at(-1), 'The whole answer, and it is different.');
  write.set(`${'word '.repeat(2000)}end`);
  assert.ok(seen.at(-1).length > 9000, 'what is far behind is not written out again');
  write.stop();
});

const step = (text, state = 'done', verb = 'reading', at = 1) => ({ id: text, verb, text, state, at });
test('a call is not a text that is sent, and one that failed says so in one sentence', () => {
  assert.deepEqual([wordOf({ verb: 'sending', text: 'Calling Dan' }), wordOf({ verb: 'sending', text: 'Writing to Dan' }), wordOf({ verb: 'reading', text: 'Calling Dan' })], ['Calling', undefined, undefined]);
  assert.equal(sum({ steps: [step('The call to Dan did not work', 'failed')] }).text, 'The call to Dan did not work');
});
test('many steps become one line', () => {
  const said = (...steps) => { const { text, state } = sum({ steps }); return [text, state]; };
  assert.deepEqual(said(step('a'), step('b')), ['2 steps', 'done']);
  assert.deepEqual(said(step('a'), step('b', 'failed')), ['2 steps, 1 did not work', 'part']);
  assert.deepEqual(said(step('a', 'failed'), step('b', 'failed')), ['2 steps did not work', 'failed']);
  assert.deepEqual(said(step('a'), step('b', 'stopped')), ['1 step, then stopped', 'stopped']);
  assert.equal(sum({ steps: [step('Found a file'), step('Sent it')] }).more, 'Found a file, Sent it');
  assert.deepEqual(thingsOf({ steps: [step('Let me look.', 'done', 'thinking'), step('Looked')] }).map((item) => item.text), ['Looked'], 'its own words are not a thing it did');
  const plan = (...states) => states.map((state, i) => ({ text: `step ${i + 1}`, state, started: i * 10 }));
  assert.equal(sum({ plan: plan('done', 'done') }).text, '2 steps');
  assert.deepEqual([sum({ plan: plan('done', 'blocked', 'todo'), status: 'stopped' }).text, sum({ plan: plan('done', 'blocked', 'todo') }).text], ['Stopped at step 2 of 3', '1 of 3 steps done']);
});

test('"Try again" never says old words again under a message that came by itself', () => {
  const all = [{ id: '1', role: 'user', text: 'Delete the old logs' }, { id: '2', role: 'assistant', text: 'Done.' }, { id: '3', role: 'assistant', from: { job: 'o1', name: 'certificate' }, text: 'I renewed it.' }];
  assert.deepEqual([askedFor(all, all[1]), askedFor(all, all[2]), askedFor(all, { id: 'x' })], ['Delete the old logs', undefined, 'Delete the old logs']);
});

test('that the result was checked belongs to the line, and what it used stands above the steps', () => {
  const plan = ['Look', 'Move'].map((text) => ({ text, state: 'done' })), said = (more) => { const { text, more: next, state } = sum({ steps: [step('a'), step('b')], ...more }); return [text, next, state]; };
  assert.deepEqual(said({ check: { state: 'done', text: 'Fine.', looked: [] } }), ['2 steps, checked', '', 'done']);
  assert.deepEqual(said({ plan, check: { state: 'fixed', text: 'I found something missing and did it.', looked: [] } }), ['2 steps, checked', '', 'done']);
  assert.deepEqual(said({ steps: [step('a')], check: { state: 'done', text: 'Fine.', looked: [] } }), ['1 step, checked', 'a', 'done'], 'what it was is still told');
  assert.deepEqual(said({ plan, check: { state: 'failed', text: 'I could not check this one.', looked: [] } }), ['2 steps', 'I could not check this one.', 'unsure'], 'it is not said to be checked when it is not, and nothing is green');
  const wrong = { state: 'failed', text: 'This is not right: a.txt is not there.', looked: ['a.txt is not there'], fine: [false] };
  assert.deepEqual([said({ plan, check: wrong }), said({ check: wrong })], [['2 steps', wrong.text, 'failed'], ['2 steps', wrong.text, 'failed']], 'no green mark beside a result that is wrong');
  assert.deepEqual(said({ check: { state: 'open', text: 'Looking.', looked: [] } })[0], '2 steps');
  const [first, second] = allSteps({ steps: [step('a'), step('b')], used: [{ id: 'f1', text: '<b>Tea</b>' }] }).childNodes;
  assert.deepEqual([first.className, first.textContent, second.textContent], ['step used', '1 thing you told me comes up here<b>Tea</b>', 'a']);
  assert.equal(allSteps({ used: [{ id: 'f1', text: 'Tea' }] }).textContent, 'Tea', 'the line above it says what this is, so it is not said twice');
});

test('how a reply went is told once, for the chat and the place "At work"', () => {
  const plan = (...states) => states.map((state, i) => ({ text: `step ${i + 1}`, state, started: i * 10 })), ok = { state: 'done', text: 'Fine.', looked: ['x'], fine: [true] };
  const cases = [
    ['done', { steps: [step('a')] }], ['done', {}], ['done', { plan: plan('done', 'done') }],
    ['none', { steps: [step('a', 'failed')] }], ['none', { steps: [step('You said no: a', 'failed'), step('b', 'failed')] }], ['none', { plan: plan('blocked') }],
    ['part', { steps: [step('a'), step('b', 'failed')] }], ['done', { steps: [step('a'), step('b', 'failed')], check: ok }],
    ['left', { plan: plan('done', 'blocked'), steps: [step('a')], check: ok }], ['left', { plan: plan('done', 'todo') }], ['left', { plan: plan('blocked', 'todo'), steps: [step('a')] }],
    ['wrong', { steps: [step('a')], check: { state: 'failed', text: 'x', looked: ['a', 'b'], fine: [null, false] } }], ['look', { steps: [step('a')], check: { state: 'failed', text: 'x', looked: ['a'], fine: [null] } }],
    ['stopped', { status: 'stopped', steps: [step('a')] }], ['error', { error: 'No answer.' }],
    ['look', { steps: [step('a', 'stopped')] }], ['look', { steps: [step('a'), step('b', 'stopped')], check: { state: 'failed', text: 'x', looked: ['b'], fine: [null] } }],
  ];
  for (const [how, message] of cases) assert.equal(outcome(message), how, JSON.stringify(message));
});

test('a change that did not work is never green, and one that worked later is no fault', () => {
  const plan = ['Write a', 'Write b'].map((text) => ({ text, state: 'done' })), at = (text, state, more) => ({ id: text, verb: 'writing', text, state, at: 1, ...more });
  const lost = { plan, steps: [at('Wrote a.txt', 'done'), at('Did not work: Writing b.txt', 'failed')], check: { state: 'failed', text: 'I compared it with what you asked. Writing b.txt did not work.', looked: ['Writing b.txt did not work', 'a.txt is there'], fine: [null, true] } };
  assert.deepEqual([outcome(lost), sum(lost)], ['part', { text: 'Partly done', more: lost.check.text, state: 'part' }], 'even when the plan says that all is done');
  assert.deepEqual([outcome({ ...lost, check: undefined }), sum({ ...lost, check: undefined }).more], ['part', 'Did not work: Writing b.txt']);
  assert.equal(outcome({ ...lost, check: { state: 'fixed', text: 'I found a mistake in my answer and put it right.', looked: ['Writing b.txt did not work'], fine: [null] } }), 'part', 'a better answer is no file');
  const again = { steps: [at('The first try did not work: Writing b.txt', 'failed', { later: true }), at('Wrote b.txt', 'done')], check: { state: 'done', text: 'Fine.', looked: ['b.txt is there'], fine: [true] } };
  assert.deepEqual([outcome(again), sum(again).text, sum(again).state], ['done', '1 step, checked', 'done']);
  assert.deepEqual([outcome({ steps: again.steps }), seen(again.steps[0])], ['done', 'again']);
  assert.equal(outcome({ ...again, steps: again.steps.map(({ later, ...item }) => item) }), 'done', 'an older server says it only with its check');
});

test('there is one count of the seconds, and what the person was asked is no part of it', () => {
  const steps = [{ id: 'a', verb: 'searching', text: 'a', state: 'done', at: 3000, ended: 5000 }, { id: 'b', verb: 'running', text: 'b', state: 'done', at: 5000, ended: 47_000, waited: 40_000 }], plan = [{ text: 'x', state: 'done', started: 2000, ended: 48_000 }];
  assert.deepEqual([spentOn({ at: 1000, plan, steps }), spentOn({ at: 1000, plan, steps, ended: 50_000 }), spentOn({ plan, steps })], [7, 9, 0], 'it begins with the reply, not with the plan');
  assert.deepEqual([tookOf(steps[0], steps), tookOf(steps[1], steps), tookOf(plan[0], steps), tookOf({ at: 1 }, steps)], [2000, 2000, 6000, 0], 'the first one ended when the question came');
});

test('a step that did not work is not the place where Beeko is', () => {
  const plan = (...states) => states.map((state, i) => ({ text: `step ${i + 1}`, state })), at = (live, status, ...states) => placeIn(planOf({ plan: plan(...states), status }, live));
  assert.deepEqual([at(true, null, 'done', 'blocked', 'doing', 'todo'), at(true, null, 'done', 'blocked', 'todo'), at(true, null, 'done', 'done')], [2, 2, 2]);
  assert.deepEqual(planOf({ plan: plan('done', 'blocked', 'todo'), status: 'stopped' }), ['done', 'stopped', 'todo'], 'to stop something is not a failure');
  assert.deepEqual(planOf({ plan: plan('done', 'doing', 'todo'), error: 'No answer.' }), ['done', 'stopped', 'todo'], 'once it is over nothing goes on, and what was cut off did not fail');
  assert.deepEqual([planOf({ plan: plan('done', 'doing') }), planOf({ plan: plan('doing', 'todo') })], [['done', 'unticked'], ['left', 'left']], 'and what nobody ticked off did not fail');
  const done = sum({ plan: plan('done', 'blocked', 'done', 'done'), steps: [step('a')] });
  assert.deepEqual([done.text, done.more, done.state], ['3 of 4 steps done', 'step 2', 'part'], 'and what did not work is named');
});

test('a reply that only used something you told it has a line as well', () => {
  const { text, more, state } = sum({ used: [{ id: 'f1', text: 'Is vegetarian' }] });
  assert.deepEqual([text, more, state], ['1 thing you told me comes up here', 'Is vegetarian', 'told'], 'not that it was used, because nobody can see that');
  assert.equal(sum({ used: [{ id: 'f1', text: 'a' }, { id: 'f2', text: 'b' }] }).text, '2 things you told me come up here');
});

test('a finished answer never says that it failed when nothing did', () => {
  const plan = (...states) => states.map((state, i) => ({ text: `step ${i + 1}`, state, started: i * 10 })), said = (message, how) => { const { text, state } = sum(message, thingsOf(message), how); return [text, state]; };
  const steps = [step('Looked'), step('Moved')], marks = (message, how) => allSteps(message, how).childNodes.map((node) => node.getAttribute('data-state'));
  assert.deepEqual(said({ plan: plan('done', 'done', 'doing'), steps }), ['3 steps', 'unticked'], 'only the last tick is missing');
  assert.deepEqual(said({ plan: plan('done', 'doing', 'todo'), steps }), ['1 of 3 steps done', 'part']);
  assert.deepEqual(marks({ plan: plan('done', 'doing', 'todo') }), ['done', 'left', 'left']);
  assert.deepEqual(marks({ plan: plan('done', 'doing') }), ['done', 'unticked']);
  assert.deepEqual(said({ plan: plan('done', 'doing') }, { live: true }), ['Got to step 2 of 2', 'open']);
  assert.deepEqual(said({ plan: plan('done', 'doing'), error: 'The service is down.' }), ['1 of 2 steps done', 'failed']);
  // Everything was done, and then the AI service or the computer broke off before the plan was ticked.
  const cut = { ended: 90, status: 'error', error: 'I did not get an answer from the AI service. Try again.', steps, plan: [{ text: 'Move', state: 'blocked', started: 0, ended: 90 }, { text: 'Say so', state: 'todo' }] };
  assert.deepEqual([sum(cut), planOf(cut)], [{ text: 'Got to step 1 of 2', more: 'Move', state: 'stopped' }, ['stopped', 'todo']]);
  assert.deepEqual(said({ ...cut, steps: [step('Moved', 'failed')] })[1], 'failed', 'here something really did not work');
  const [right, none] = [{ state: 'done', text: 'I found nothing missing.' }, { state: 'failed', text: 'I could not check this one.' }];
  assert.deepEqual(said({ plan: plan('done', 'doing'), steps, check: right }), ['2 steps, checked', 'done'], 'and the server agrees');
  assert.deepEqual(said({ plan: plan('done', 'done'), steps, cut: true, error: 'Beeko restarted while I was checking my answer.', check: none }), ['2 steps', 'unsure'], 'the answer is there, only its check was cut off');
  // The server closes what is open when a reply ends. Beeko itself says that a step did not work while it goes on.
  const closed = (at) => ({ ended: 90, plan: [{ text: 'a', state: 'done', ended: 20 }, { text: 'b', state: 'blocked', ended: at }] });
  assert.deepEqual([planOf(closed(90)), planOf(closed(50))], [['done', 'unticked'], ['done', 'blocked']]);
  assert.deepEqual([outcome({ ...closed(90), steps }), outcome({ ...closed(50), steps }), outcome({ ...closed(90), steps, status: 'stopped' })], ['done', 'left', 'stopped']);
  const wrong = { state: 'failed', text: 'This is not right.', looked: ['a'], fine: [false] };
  const open = { ...wrong, text: 'This step is not done: b.', looked: [], fine: [] };
  assert.deepEqual([outcome({ ...closed(90), steps, check: wrong }), said({ ...closed(90), steps, check: wrong })], ['wrong', ['1 of 2 steps done', 'failed']]);
  assert.deepEqual([outcome({ ...closed(90), steps, check: open }), sum({ ...closed(90), steps, check: open })], ['left', { text: '1 of 2 steps done', more: open.text, state: 'part' }], 'what the check found counts more than a guess about the tick');
  assert.deepEqual(marks({ plan: plan('done', 'doing', 'todo'), status: 'stopped' }), ['done', 'stopped', 'todo']);
  assert.deepEqual(marks({ plan: plan('done', 'failed') }), ['done', 'failed']);
});

test('there is one clock, and it is the one of the phone', () => {
  const at = (hour, minute) => new Date(2026, 4, 5, hour, minute).getTime(), both = (lang) => [at(0, 5), at(18, 30)].map(clockOf(lang));
  assert.deepEqual(both('en-GB'), ['00:05', '18:30']);
  assert.deepEqual(both('de-DE'), ['00:05', '18:30']);
  assert.deepEqual(both('en-US'), ['12:05\u00A0AM', '6:30\u00A0PM']);
  assert.equal(clock(at(18, 30)), clockOf()(at(18, 30)));
  assert.equal(when(at(18, 30), { now: at(20, 0) }), `Today ${clock(at(18, 30))}`);
});

test('the times a schedule writes stand as the clock of the phone shows them', () => {
  const from = { job: 'j1', name: 'Tea' }, said = (text, more = { from }) => saidAt({ text, ...more }, clockOf('en-US'));
  assert.equal(said('All fine at 09:15.\n\nThis is what you will get at 08:00.'), 'All fine at 09:15.\n\nThis is what you will get at 8:00\u00A0AM.', 'the words of the answer stay as they are');
  assert.equal(said('Nothing.\n\nIt runs again at 18:30.'), 'Nothing.\n\nIt runs again at 6:30\u00A0PM.');
  assert.equal(said('Reminder from Mon 4 May, 14:00, late because Beeko was not running: Tea'), 'Reminder from Mon 4 May, 2:00\u00A0PM, late because Beeko was not running: Tea');
  assert.equal(said('It runs again at 18:30.', {}), 'It runs again at 18:30.', 'what the AI writes is not touched');
});

test('while Beeko works the last steps stand on their own', () => {
  const list = (n, open = true) => Array.from({ length: n }, (_, i) => step(`s${i}`, open && i === n - 1 ? 'open' : 'done'));
  assert.deepEqual(split(list(1), { answering: false }), { covered: 0, said: [], rows: [] }, 'the open one is told beside the status word');
  assert.equal(split(list(5), { answering: false }).rows.length, 4);
  const many = split(list(8), { answering: false });
  assert.deepEqual([many.covered, many.rows.length], [4, 3]);
  assert.deepEqual(split(list(3, false), { answering: true }), { covered: 3, said: [], rows: [] });
  assert.deepEqual(split(list(1, false), { answering: true }), { covered: 1, said: [], rows: [] }, 'one step has a line too, because behind it stands how it was done');
  assert.equal(split(list(4, false), { answering: false, covered: 3 }).rows.length, 1, 'what was put away stays away');
});

test('what Beeko says before it does something is never lost', () => {
  const say = (text) => step(text, 'done', 'thinking'), names = (some) => some.map(({ text }) => text);
  const seen = (list, how) => { const { said, rows } = split(list, { answering: false, ...how }); return [names(said), names(rows)]; };
  const all = [say('I look at your notes first.'), step('Read notes.txt'), say('There are two. Now I ask the bank page.'), step('Read a page')];
  assert.deepEqual(seen([all[0], { ...all[1], state: 'open' }]), [[], ['I look at your notes first.']], 'while the first step is still going');
  assert.deepEqual(seen(all.slice(0, 3)), [[], names(all.slice(0, 3))]);
  assert.deepEqual(seen(all, { answering: true }), [names([all[0], all[2]]), []], 'the things are in one line, the words stay');
  assert.deepEqual(seen(all.slice(0, 2), { answering: true }), [['I look at your notes first.'], []], 'also when it was only one thing');
  const many = Array.from({ length: 6 }, (_, i) => [say(`Words ${i}`), step(`Thing ${i}`)]).flat();
  assert.deepEqual(names(split(many, { answering: true }).said), ['Words 3', 'Words 4', 'Words 5'], 'the last three');
  const opened = allSteps({ steps: many }).childNodes;
  assert.deepEqual([opened.length, opened[0].textContent, opened[1].textContent], [12, 'Words 0', 'Thing 0'], 'and all of them once the line is opened, in order');
});

test('a screen reader does not say twice that something did not work', () => {
  const words = (text, state) => stepRow(step(text, state)).textContent;
  assert.equal(words('You said no to: Run a command', 'failed'), 'You said no to: Run a command');
  assert.equal(words('Did not work: Read a page', 'failed'), 'Did not work: Read a page');
  assert.equal(words('Read a page', 'failed'), 'Read a page, this did not work');
  assert.equal(words('Read a page', 'done'), 'Read a page');
});

test('an answer that was cut off can be carried on until somebody has asked for the rest', () => {
  const [q, cut, more, next] = [{ id: 'q', role: 'user', text: 'Tidy up' }, { id: 'cut', role: 'assistant', text: 'I beg', cut: true }, { id: 'm', role: 'user', text: 'And the lights?' }, { id: 'n', role: 'assistant', text: 'They are off.' }];
  assert.equal(cutOf([q, cut]), 'cut');
  assert.equal(cutOf([q, cut, more, next]), 'cut', 'something written while the server was away does not take the button away');
  assert.equal(cutOf([q, cut, { id: 'c', role: 'user', text: 'Continue with this: Tidy up' }]), null);
  assert.equal(cutOf([q, cut, next, { ...cut, id: 'cut2' }]), 'cut2', 'the last one');
  assert.equal(cutOf([q, { ...cut, status: 'stopped' }]), null, 'the person stopped it');
  assert.equal(cutOf([q, next]), null);
});

test('opened, every step stands below its part of the plan', () => {
  const list = allSteps({ plan: [{ text: 'Look', state: 'done', started: 1 }, { text: 'Move', state: 'blocked', started: 10 }], steps: [step('Looked', 'done', 'reading', 2), step('Moved', 'failed', 'running', 12)] });
  assert.deepEqual(list.childNodes.map((node) => [node.className, node.querySelector('span').textContent]), [['step', 'Look'], ['step inner', 'Looked'], ['step', 'Move, this did not work'], ['step inner', 'Moved, this did not work']]);
});

test('the time stands above a message only after a break', () => {
  const now = new Date(2026, 4, 6, 15, 0).getTime(), hour = 3_600_000;
  assert.equal(dayOf({ at: now }, null, now), '');
  assert.match(dayOf({ at: now - 5 * hour }, null, now), /^Today /);
  assert.equal(dayOf({ at: now }, { at: now - hour }, now), '');
  assert.match(dayOf({ at: now - 20 * hour }, { at: now - 30 * hour }, now), /^Yesterday /);
  assert.equal(lastOf([{ id: 'a', role: 'assistant' }]), 'a');
  assert.equal(lastOf([{ id: 'a', role: 'assistant' }, { id: 'b', role: 'user' }]), null);
});

test('a file comes in parts, and is kept', async () => {
  assert.deepEqual([sizeOf(12), sizeOf(461_000), sizeOf(999_700), sizeOf(2_340_000), sizeOf(3.2e9)], ['12 bytes', '461 KB', '1.0 MB', '2.3 MB', '3.2 GB']);
  assert.deepEqual([{ name: 'a.pdf', type: 'application/pdf' }, { name: 'a.bmp', type: 'image/bmp' }, { name: 'a.xyz', type: 'application/octet-stream' }, { name: 'plain' }].map(kindOf), ['PDF', 'Picture', 'XYZ file', 'File']);
  const bytes = Uint8Array.from({ length: 10 }, (_, i) => i), asked = [], app = { hub: { part: async (id, from) => { asked.push(from); return { ok: true, bytes: bytes.subarray(from, from + 4), last: from + 4 >= 10 }; } } };
  const seen = [], file = { id: 'f1', name: 'a', size: 10 };
  assert.deepEqual(await receive(app, file, (v) => seen.push(v)), bytes);
  assert.deepEqual([asked, seen], [[0, 4, 8], [0.4, 0.8, 1]]);
  await receive(app, file);
  assert.equal(asked.length, 3, 'it is not fetched twice');
  await assert.rejects(receive({ hub: { part: async () => ({ ok: false, error: 'This file was moved or changed.' }) } }, { id: 'f2', size: 5 }), /moved or changed/);
  assert.equal((await receive({ hub: { part: async () => ({ ok: true, bytes: bytes.subarray(0, 3), last: true }) } }, { id: 'f3', size: 9 })).length, 3, 'a file that shrank has no empty end');
  // Parts that make no sense end it with a sentence, and never go on for ever or ask for all memory.
  const from = (parts) => { let asked = 0; return { hub: { part: async () => { if (asked++ > 20) throw new Error('it goes on for ever'); return { ok: true, bytes: new Uint8Array(parts), last: false }; } } }; };
  await assert.rejects(receive(from(0), { id: 'f4', size: 9 }), /did not arrive whole/);
  await assert.rejects(receive(from(8), { id: 'f5', size: 9 }), /did not arrive whole/, 'more than it should be');
  for (const [i, size] of [-1, 1.5, NaN, undefined, 9e15].entries()) await assert.rejects(receive(from(1), { id: `s${i}`, size }), /did not arrive whole/, `size ${size}`);
});

function voice(prefs = {}) {
  const said = [], ends = [], told = [];
  const app = { hub: { state: { link: 'online' }, hear: () => () => {}, follow: () => () => {} }, talk: { active: false, stop() { this.active = false; } }, prefs: { get: (name) => ({ aloud: true, speed: 1, ...prefs })[name] }, device: { canSpeak: true, speak(text, { onend }) { said.push(text); ends.push(onend); return () => onend(true); } } };
  return { said, told, app, next: () => ends.shift()(false), read: reader(app, { onread: (id, on) => told.push([id, on]) }) };
}
test('a reply is read while it is written, one sentence after the other', () => {
  const { said, told, next, read } = voice();
  read.hear({ id: 'a', text: 'Found it. It is in ' }, false);
  assert.deepEqual(said, ['Found it.']);
  read.hear({ id: 'a', text: 'Found it. It is in **Documents**. Here it' }, false);
  assert.deepEqual(said, ['Found it.'], 'the first sentence is still being said');
  next();
  read.hear({ id: 'a', text: 'Found it. It is in **Documents**. Here it comes' }, true);
  next(); next();
  assert.deepEqual(said, ['Found it.', 'It is in Documents.', 'Here it comes.']);
  assert.deepEqual(told, [['a', true], ['a', false]]);
});
test('a reply is read once, also when a check follows, and what the check changed is read as well', () => {
  const one = voice(), same = { id: 'a', text: 'Two are on the list. That is all.' };
  one.read.hear({ id: 'a', text: 'Two are on the list. That is' }, false);
  one.read.hear(same, true); // The check has begun.
  one.next(); one.next();
  one.read.hear(same, true);
  assert.deepEqual([one.said, one.told], [['Two are on the list.', 'That is all.'], [['a', true], ['a', false]]]);
  one.read.hear({ id: 'a', text: 'Three are on the list. That is all.' }, true);
  assert.deepEqual([one.said.at(-1), one.said.length], ['Three are on the list.', 3], 'after it had ended');
  const two = voice();
  two.read.hear(same, true);
  two.read.hear({ id: 'a', text: 'Two are on the list. That is all. I sent it.' }, true);
  two.next(); two.next(); two.next();
  assert.deepEqual(two.said, ['Two are on the list.', 'That is all.', 'I sent it.'], 'and while it was still being read');
  two.read.toggle(same);
  assert.equal(two.said.at(-1), 'Two are on the list.', 'asked for again it begins again');
});
test('of the brief of the morning only its one sentence is read', () => {
  const one = voice(), brief = { day: 'Thursday', lines: [{ text: '1 mail needs an answer' }], spoken: 'One mail needs an answer.' };
  one.read.hear({ id: 'b', text: 'Good morning. Thursday, 24 December. 1 mail needs an answer', brief }, true);
  one.next();
  assert.deepEqual([one.said, one.told.at(-1)], [['One mail needs an answer.'], ['b', false]]);
  one.read.toggle({ id: 'c', text: 'Good morning.', brief: { day: 'Thursday', lines: [] } });
  assert.equal(one.said.at(-1), 'Good morning.', 'one without a sentence is read as it is');
});
test('reading aloud stops at a tap, and stays off when it should', () => {
  const one = voice();
  one.read.hear({ id: 'a', text: 'First. Second. Third.' }, false);
  one.read.toggle({ id: 'a', text: 'First. Second. Third.' });
  one.read.hear({ id: 'a', text: 'First. Second. Third. Fourth.' }, true);
  assert.deepEqual(one.said, ['First. Second.'], 'a very short first sentence takes the next one with it, when that is there');
  one.read.toggle({ id: 'b', text: 'Again.' });
  assert.deepEqual([one.said.at(-1), one.told.at(-1)], ['Again.', ['b', true]]);
  const off = voice({ aloud: false });
  off.read.hear({ id: 'a', text: 'Hello.' }, true);
  const talking = voice();
  talking.app.talk.active = true;
  talking.read.hear({ id: 'a', text: 'Hello.' }, true);
  assert.deepEqual([off.said, talking.said], [[], []], 'the spoken conversation has its own voice');
  talking.read.toggle({ id: 'a', text: 'Hello.' });
  assert.deepEqual([talking.said, talking.app.talk.active], [['Hello.'], false], 'asked for by hand, it ends the conversation first');
});
