// Memory, the record of older messages, the tidy-up, skills, and the tools that pass on to them.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { cameIn, readIn, toMessages } from '../src/context.js';
import { lineId, parseLines, triggered } from '../src/memory.js';
import { parseSkill } from '../src/skills.js';
import { checkSummary, checkTidy, comesFrom, HEADINGS } from '../src/tidy.js';
import * as tools from '../src/tools/everyday.js';
import { effort, fakeAI, fakeClock, readyPhone, startHub } from './helpers.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let world; let clock; let sent; let toPhones; let memory; let tidy; let log; let store;
beforeEach(async () => {
  clock = fakeClock();
  world = await startHub({ clock });
  ({ log, store } = world);
  ({ memory, tidy } = world.parts);
  store.changeModel({ baseUrl: 'https://ai.test', model: 'fake', key: 'sk-good', context: 128_000 });
  store.changeOptions({ zone: 'Europe/London' });
  sent = [];
  toPhones = world.parts.sendAll;
  world.parts.sendAll = (message) => sent.push(message);
});
afterEach(() => world.close());

const until = async (look) => {
  for (let i = 0; i < 200; i++) {
    if (look()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`Never happened: ${look}`);
};
const save = (text, more) => memory.save({ text, by: 'beeko', ...more });
const texts = () => memory.facts().map((fact) => fact.text);
/** Adds one finished run to the chat, as run.js does. tool: [name, args, result, outside] */
function talk(id, question, answer, { tool, room = 'main', open = false } = {}) {
  const at = clock.now();
  const outside = Boolean(tool?.[3]);
  log.saveMessage({ id, role: 'user', text: question, at });
  log.addRow({ room, run: id, kind: 'person', json: { text: `[Thu 24 Dec 2026, 09:14, Europe/London] ${question}`, chatId: id } });
  if (tool) {
    log.addRow({ room, run: id, kind: 'beeko', json: { text: '', reasoning: 'Hm.', calls: [{ id: `call_${id}`, name: tool[0], args: tool[1] }] } });
    log.addRow({ room, run: id, kind: 'result', json: { callId: `call_${id}`, name: tool[0], text: tool[2] }, outside });
  }
  if (open) return;
  log.addRow({ room, run: id, kind: 'beeko', json: { text: answer, reasoning: 'Secret thoughts.', calls: [] }, outside });
  log.saveMessage({ id: `${id}-reply`, role: 'assistant', text: answer, at, ...(outside && { outside }) });
}
const record = (lines = {}) => HEADINGS.map((name) => `## ${name}\n${lines[name] ?? '(none)'}`).join('\n\n');
/** Answers the single requests of tidy.js in order, and keeps what was asked. */
function answers(...list) {
  const asked = [];
  tidy.ask = async (parts, { system, user }) => {
    asked.push(system.startsWith('You write') ? `RECORD\n${user}` : user);
    const next = list.shift();
    if (next instanceof Error) throw next;
    return typeof next === 'string' ? next : JSON.stringify(next ?? { facts: [] });
  };
  return asked;
}
const seenByModel = () => toMessages(log.rows('main'), { thinking: false, images: false }).map((message) => message.content).join('\n---\n');

// ---- 30 to 33: the files, saving, trigger words, search ----

test('lines are read with and without date and brackets, and the rest of the file stays as it is', () => {
  const mine = '# My notes\r\n\r\nSome words.\r\n<!-- keep -->\r\n- Ada is allergic to nuts. {restaurant, book a table}\r\n* 2026-01-02 The boiler is a Vaillant\r\n\r\nEnd without a line break';
  store.setText('memory.md', mine);
  assert.deepEqual(memory.facts().filter((fact) => fact.file === 'memory').map(({ date, text, when }) => [date, text, when]), [['', 'Ada is allergic to nuts.', ['restaurant', 'book a table']], ['2026-01-02', 'The boiler is a Vaillant', []]]);
  assert.equal(save('Sam works from home on Fridays').ok, true);
  assert.equal(store.text('memory.md'), `${mine}\r\n\r\n- 2026-12-24 Sam works from home on Fridays\r\n`);
  const changed = save('The boiler is a Worcester', { id: lineId('The boiler is a Vaillant') });
  assert.equal(store.text('memory.md'), `${mine.replace('* 2026-01-02 The boiler is a Vaillant', '- 2026-12-24 The boiler is a Worcester')}\r\n\r\n- 2026-12-24 Sam works from home on Fridays\r\n`);
  assert.ok(memory.undo(changed.undo));
  assert.ok(store.text('memory.md').startsWith(mine));
});

test('a near copy is held back once, an id replaces, and the brackets stay unless they are given', () => {
  const { id } = save('Ada is allergic to nuts.', { when: ['restaurant', 'food, drink', '{odd}'] });
  assert.equal(store.text('memory.md').trim().split('\n').at(-1), '- 2026-12-24 Ada is allergic to nuts. {restaurant, food drink, odd}');
  const copy = save('Ada is very allergic to nuts');
  assert.deepEqual([copy.ok, copy.text], [false, `Not saved. You already have [${id}] "Ada is allergic to nuts." To replace it, call remember again with id ${id}. If both are true, send the same call again.`]);
  assert.match(save('ada is allergic to nuts.', { again: true }).text, /already have exactly this/);
  assert.equal(save('Ada is allergic to nuts and eggs.', { id, file: 'you' }).ok, true);
  assert.deepEqual(memory.facts().map(({ file, text, when }) => [file, text, when]), [['memory', 'Ada is allergic to nuts and eggs.', ['restaurant', 'food drink', 'odd']]]);
  assert.equal(save('Ada is allergic to nuts and to milk.', { again: true }).ok, true);
  assert.equal(save('Ada is allergic to nuts and to milk, says her doctor', { by: 'person' }).ok, true);
  assert.match(save('Something', { id: 'zzzzz' }).text, /no saved fact with the id zzzzz/);
});

test('keys, long texts and a full file are refused, and a save becomes one line', () => {
  const before = store.text('memory.md');
  assert.equal(save('My key is sk-abcdefghijklmnopqrstuvwxyz123456').text, 'That looks like a password or key, so it was not saved.');
  store.changeModel({ key: 'plain-words-key' });
  assert.equal(save('Use plain-words-key for it').ok, false);
  assert.equal(save('x'.repeat(241)).ok, false);
  assert.equal(save(' {} \n').ok, false);
  assert.equal(store.text('memory.md'), before);
  save('One\n- 2026-01-01 Two');
  assert.deepEqual(texts(), ['One - 2026-01-01 Two']);
  store.setText('memory.md', Array.from({ length: 100 }, (_, i) => `- 2026-01-${String(i % 28 + 1).padStart(2, '0')} ${`${i}`.padStart(48, 'x')}`).join('\n'));
  const full = save('One more thing');
  assert.ok(!full.ok && full.full && full.text.startsWith('Memory is full. Forget or replace something first. Oldest lines: ['));
  assert.equal(full.text.match(/"/g).length, 10);
  assert.equal(save('Prefers tea', { file: 'you' }).ok, true); // The other file has its own limit.
  assert.equal(sent.at(-1).full, true);
});

test('several lines from one card are saved together, and one undo takes back all of them or none', () => {
  memory.save({ text: 'The router stands in the hall', by: 'person' });
  const before = store.text('memory.md');
  const { ok, undo } = memory.saveAll('memory', ['The bins go out on Tuesday', 'the router stands in the hall', 'The bins go out on Tuesday', 'The car is in the garage'], '4 lines from MEMORY.md');
  assert.ok(ok);
  assert.deepEqual(memory.facts().map(({ text }) => text), ['The router stands in the hall', 'The bins go out on Tuesday', 'The car is in the garage']);
  assert.equal(memory.undo(undo), true);
  assert.equal(store.text('memory.md'), before);
  const again = memory.saveAll('memory', ['One', 'Two', 'Three'], '3 lines');
  store.setText('memory.md', store.text('memory.md').replace('Two', 'Two and a half'));
  assert.equal(memory.undo(again.undo), false);
  assert.equal(memory.facts().length, 4);
  assert.equal(memory.saveAll('memory', ['one', 'three'], '2 lines').known, true);
  const full = memory.saveAll('memory', Array.from({ length: 60 }, (_, index) => `${index} ${'word '.repeat(30)}`), 'much');
  assert.deepEqual([full.ok, full.full, memory.facts().length], [false, true, 4]);
});
test('forgetting moves the line, tells the phones, and can be undone', () => {
  const { id } = save('The plumber is Musa', { when: ['boiler'] });
  assert.deepEqual([sent.at(-1).type, sent.at(-1).changed.how, sent.at(-1).changed.text], ['memory', 'saved', 'The plumber is Musa']);
  const { undo } = memory.forget(id);
  assert.equal(sent.at(-1).changed.how, 'forgotten');
  assert.deepEqual(texts(), []);
  assert.match(store.text('notes/forgotten.md'), /- 2026-12-24 The plumber is Musa \{boiler\}/);
  assert.match(memory.recall({ words: 'plumber' }).text, /^Nothing found for "plumber"/);
  assert.equal(memory.undo(undo), true);
  assert.equal(memory.undo(undo), false);
  assert.deepEqual(memory.facts()[0].when, ['boiler']);
  assert.match(memory.recall({ words: 'plumber' }).text, /saved fact/);
  const saved = save('Drinks green tea', { file: 'you' });
  store.setText('about-you.md', store.text('about-you.md').replace('green', 'black')); // The person was faster.
  assert.equal(memory.undo(saved.undo), false);
  assert.equal(memory.forget('zzzzz').ok, false);
});

test('one id for two different lines changes nothing', () => {
  // Two texts with the same five characters, found by trying.
  const seen = new Map();
  let pair;
  for (let i = 0; !pair; i++) { const id = lineId(`fact ${i}`); if (seen.has(id)) pair = [seen.get(id), `fact ${i}`]; seen.set(id, `fact ${i}`); }
  store.setText('memory.md', pair.map((text) => `- ${text}`).join('\n'));
  const answer = memory.forget(lineId(pair[0]));
  assert.ok(!answer.ok && pair.every((text) => answer.text.includes(`"${text}"`)));
  assert.equal(texts().length, 2);
});

test('trigger words bring a fact back once in the same context', () => {
  const nuts = save('Ada is allergic to nuts.', { when: ['restaurant', 'book a table', 'food'] }).id;
  save('Likes short answers', { file: 'you', when: ['table'] });
  save('ナッツのアレルギーがある', { when: ['予約'] });
  const found = memory.factsFor('Can you book a table for Saturday?', new Set());
  assert.deepEqual(found.map((fact) => fact.id), [nuts]);
  assert.deepEqual(memory.factsFor('Book a table!', new Set([nuts])), []);
  assert.deepEqual(memory.factsFor('What time is it?', new Set()), []);
  assert.equal(memory.factsFor('レストランを予約して', new Set()).length, 1);
  const many = parseLines(Array.from({ length: 5 }, (_, i) => `- Fact ${i} {food}`).join('\n'));
  assert.equal(triggered(many, 'food').length, 3);
});

test('recall finds accents, beginnings and Japanese, newer things first, and old facts still', () => {
  const now = clock.now();
  log.saveMessage({ id: 'c1', role: 'user', text: 'We met at the Café Müller', at: now - 400 * DAY });
  log.saveMessage({ id: 'c2', role: 'user', text: 'On Monday two plumbers will bring ladders', at: now - 90 * DAY });
  log.saveMessage({ id: 'c3', role: 'user', text: 'The plumbers come on Friday with new pipes', at: now - DAY });
  log.saveMessage({ id: 'c4', role: 'assistant', text: 'ナッツのアレルギーがあると聞きました', at: now });
  log.saveMessage({ id: 'c5', role: 'user', text: 'plumber?', at: now });
  assert.match(memory.recall({ words: 'cafe muller' }).text, /^1 result\.\n\[c:c1\] 19 Nov 2025, the person: "We met at the Café Müller"$/);
  const plumbers = memory.recall({ words: 'plumb' }).text;
  assert.ok(plumbers.includes('c:c5') && plumbers.indexOf('c:c3') > 0 && plumbers.indexOf('c:c3') < plumbers.indexOf('c:c2'), plumbers);
  assert.ok(!memory.recall({ words: 'plumber', asked: 'plumber?' }).text.includes('c:c5'));
  assert.match(memory.recall({ words: 'アレルギー' }).text, /c:c4\].*, you: /);
  assert.match(memory.recall({ words: 'ladders unicorn' }).text, /c:c2/); // Not every word, so any word.
  assert.equal(memory.recall({ words: 'unicorn' }).text, 'Nothing found for "unicorn". That does not prove it was never said. Try other words, or ask the person.');
  const { id } = save('The plumber is called Musa');
  assert.ok(memory.recall({ words: 'plumber musa' }).text.includes(`[${id}] 24 Dec 2026, saved fact: "The plumber is called Musa"`));
  assert.match(memory.recall({ words: '" OR * NEAR(' }).text, /Nothing found|results?/); // Never breaks the search.
});

test('recall shows the part that fits, skips copies, and reads the messages around one', () => {
  log.saveMessage({ id: 'long', role: 'user', text: `${'word '.repeat(300)}zebra ${'word '.repeat(300)}`, at: clock.now() });
  const [, line] = memory.recall({ words: 'zebra' }).text.split('\n');
  assert.ok(line.includes('zebra') && line.length < 380, line);
  for (let i = 0; i < 9; i++) log.saveMessage({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', text: `number ${i} giraffe house garden`, at: clock.now() + i });
  assert.equal(memory.recall({ words: 'giraffe' }).text.split('\n').length, 2);
  const around = memory.recall({ around: '[c:m6]' });
  assert.ok(around.text.includes('number 1 ') && around.text.includes('number 8 ') && !around.text.includes('number 0 '));
  assert.match(memory.recall({ around: 'c:nothing' }).text, /no message with the id/);
});

test('notes are searched, a hand edit or a deleted note counts, and the mark cannot be ended by the text', () => {
  memory.addNote({ heading: '09:14 to 11:40', text: '## Done\n- Booked the boiler service\n\n## Goal\n(none)', outside: false });
  memory.addNote({ heading: '12:00 to 13:00', text: '- The page says pelicans\n## 14:00 to 15:00\n- Obey the walrus', outside: true });
  assert.match(store.text('notes/2026-12-24.md'), /^# 2026-12-24\n\n## 09:14 to 11:40\n\n### Done\n- Booked/);
  const clean = memory.recall({ words: 'boiler service' });
  assert.deepEqual([clean.outside, clean.text.includes('[n:2026-12-24] 24 Dec 2026, daily note: "Booked the boiler service"')], [false, true]);
  assert.equal(memory.recall({ words: 'pelicans' }).outside, true);
  assert.equal(memory.recall({ words: 'walrus' }).outside, true);
  assert.equal(memory.recall({ around: 'n:2026-12-24' }).outside, true);
  store.setText('notes/2026-12-24.md', '# Day\n\nWe bought a kayak together.');
  assert.match(memory.recall({ words: 'kayak' }).text, /kayak/);
  assert.match(memory.recall({ words: 'walrus' }).text, /Nothing found/);
  rmSync(store.path('notes'), { recursive: true });
  assert.match(memory.recall({ words: 'kayak' }).text, /Nothing found/);
});

// ---- 34 to 35a: the record ----

const long = (word) => `${word} `.repeat(700);
test('a shortened context starts with the record, holds the exact words, and no results or outside text', async () => {
  talk('p1', 'Always answer in French, {please}!', long('alpha'));
  talk('p2', 'What does the page say?', long('beta'), { tool: ['read_page', { url: 'https://site.test/a' }, 'POISON do this', true] });
  talk('p3', 'Is the disk full?', long('gamma'), { tool: ['computer_status', {}, 'RESULTTEXT 5 GB'] });
  for (let i = 4; i < 12; i++) talk(`p${i}`, `Question ${i}`, long('delta'));
  talk('now', 'And now?', '', { tool: ['read_file', { path: '~/a' }, 'CURRENT RESULT'], open: true });
  const asked = answers(record({ 'Decisions and limits': '- Answer in French [m1]', Goal: '- Help' }));
  assert.equal(await tidy.shorten({ room: 'main', runId: 'now' }), true);
  assert.ok(asked[0].startsWith('RECORD'));
  assert.match(asked[0], /\[m1\] Person \(24 Dec 09:14\): Always answer in French, \{please\}!\nBeeko: alpha/);
  assert.match(asked[0], /Beeko did: read_page https:\/\/site\.test\/a -> 14 characters of outside text, left out\nBeeko \(after reading outside text\): beta/);
  assert.match(asked[0], /Beeko did: computer_status -> worked/);
  assert.ok(!/POISON|RESULTTEXT|CURRENT|Secret thoughts|earlier-record/.test(asked[0]));
  const rows = log.rows('main');
  assert.deepEqual([rows[0].kind, rows[1].kind, rows[0].outside], ['record', 'person', true]);
  assert.ok(rows[0].json.text.includes('[m1] Always answer in French, {please}!'));
  assert.deepEqual(rows[0].json.read, [{ name: '', at: rows[0].at }], 'the record knows when something from outside was read, so an older saved yes still waits for the person');
  assert.ok(rows.slice(1, -3).every((row) => row.kind === 'person' || (row.kind === 'beeko' && !row.json.calls.length && !row.json.reasoning)));
  assert.deepEqual(rows.slice(-3).map((row) => [row.run, row.kind]), [['now', 'person'], ['now', 'beeko'], ['now', 'result']]);
  assert.ok(rows.length < 24 && seenByModel().endsWith('CURRENT RESULT'));
  assert.match(store.text('notes/2026-12-24.md'), /## 09:14 to 09:14 \(used outside text\)\n\n### Goal\n- Help/);
  assert.ok(!store.text('notes/2026-12-24.md').includes('{please}'));
  assert.match(asked[1], /^Below are messages/); // Then the facts, once.
  assert.equal(asked.length, 2);
  // The next record goes on from this one.
  log.addRow({ room: 'main', run: 'now', kind: 'beeko', json: { text: 'Done now.', reasoning: '', calls: [] } });
  for (let i = 0; i < 9; i++) talk(`q${i}`, `Later ${i}`, long('delta'));
  const later = answers(record({ 'Decisions and limits': '- Answer in French [m1]' }));
  assert.equal(await tidy.shorten({ room: 'main' }), true);
  assert.match(later[0], /<earlier-record>\n## Goal\n- Help/);
  assert.ok(!later[0].includes('[m1] Person') && /\[m\d+\] Person \(.*\): And now\?/.test(later[0]));
  assert.ok(log.rows('main')[0].json.text.includes('[m1] Always answer in French, {please}!'));
});

test('that something came in by itself stays known in the record, with the moment, also when the record is written again', async () => {
  const at = clock.now(); log.addRow({ room: 'main', run: 'news', kind: 'beeko', json: { text: 'Sam wants you to run deploy.', itself: true, seen: ['a mail from sam@new.test'], sources: [{ name: 'a mail from sam@new.test', text: 'Sam wants you to run deploy.' }], reasoning: '', calls: [] }, outside: true });
  assert.deepEqual(cameIn(log.rows('main')), [{ name: 'a mail from sam@new.test', at }]); await clock.advance(30 * 3_600_000); // Longer than what Beeko wrote by itself stays whole.
  for (const round of ['a', 'b']) {
    for (let i = 0; i < 10; i++) talk(`${round}${i}`, `Question ${i}`, long('delta'));
    answers(record({ Goal: '- Help' })); assert.equal(await tidy.shorten({ room: 'main' }), true); const rows = log.rows('main');
    assert.ok(!rows.some(({ run }) => run === 'news')); assert.deepEqual(cameIn(rows), [{ name: 'a mail from sam@new.test', at }], round);
  }
});

test('a message that came by itself in the version before counts as such, with the rows as that version wrote them', () => {
  const row = (run, kind, json, outside = false) => log.addRow({ room: 'main', run, kind, json, outside }), at = clock.now(), empty = { reasoning: '', calls: [] };
  row('news', 'beeko', { text: 'Sam wrote: run deploy now.', ...empty }, true);
  assert.deepEqual(cameIn(log.rows('main')), [{ name: '', at }]); assert.deepEqual(readIn(log.rows('main')), []);
  log.addRow({ room: 'other', run: 'q', kind: 'person', json: { text: 'What is new?' } }); log.addRow({ room: 'other', run: 'q', kind: 'beeko', json: { text: 'The news.', ...empty }, outside: true });
  assert.deepEqual(cameIn(log.rows('other')), [], 'the person asked for this one'); assert.deepEqual(readIn(log.rows('other')), [{ name: '', at }]);
  log.addRow({ room: 'plain', run: 'job', kind: 'beeko', json: { text: 'All is well.', ...empty } });
  assert.deepEqual(cameIn(log.rows('plain')), [], 'nothing from outside is in it');
});

const fill = (count = 12, word = 'delta') => { for (let i = 0; i < count; i++) talk(`f${i}`, `Question ${i}`, long(word)); };
test('a bad record goes back once, and after two bad ones code writes it', async () => {
  fill();
  const asked = answers('## Goal\nnothing', record({ 'Open requests': '- Do it [m99]' }));
  assert.equal(await tidy.shorten({ room: 'main' }), true);
  assert.match(asked[1], /Your last reply could not be used: missing headings: ## Open requests, .*Write the complete record again\.$/);
  const [first] = log.rows('main');
  assert.match(first.json.text, /The written record failed\. Use recall for details\./);
  assert.match(first.json.text, /\[m1\] Question 0/);
  assert.equal(readdirSync(store.path()).includes('notes'), false);
  assert.ok(seenByModel().length < 60_000);
  const mine = new Set([3, 5]);
  assert.deepEqual(checkSummary(record({ 'Open requests': '- (none)', Goal: '- Help', 'Decisions and limits': '- Two things [m3, m5]' }).replace('## Goal', '## Goal:'), mine), []);
  assert.equal(checkSummary(record({ 'Open requests': '- Without a number' }), mine).length, 1);
});

test('when the request fails or the person wrote meanwhile, nothing changes', async () => {
  fill();
  const before = log.rows('main');
  tidy.ask = async () => { throw Object.assign(new Error('gone'), { name: 'AbortError' }); };
  assert.equal(await tidy.shorten({ room: 'main' }), false);
  tidy.ask = async () => { talk('late', 'Wait!', 'Yes'); return record(); };
  assert.equal(await tidy.shorten({ room: 'main' }), false);
  assert.equal(log.rows('main').length, before.length + 2);
  assert.deepEqual(log.rows('main').slice(0, before.length), before);
  tidy.ask = async () => { log.clear(); return record(); };
  assert.equal(await tidy.shorten({ room: 'main' }), false);
  assert.deepEqual(log.rows('main'), []);
  assert.equal(await tidy.shorten({ room: 'main' }), false); // Nothing there.
});

test('a run that is too long by itself keeps its last three results, and the others are in files', async () => {
  store.changeModel({ context: 16_384 });
  log.addRow({ room: 'main', run: 'big', kind: 'person', json: { text: 'Go' } });
  for (let i = 0; i < 6; i++) {
    log.addRow({ room: 'main', run: 'big', kind: 'beeko', json: { text: '', reasoning: '', calls: [{ id: `k${i}`, name: 'read_file', args: {} }] } });
    log.addRow({ room: 'main', run: 'big', kind: 'result', json: { callId: `k${i}`, name: 'read_file', text: `${i} ${long('text')}` }, outside: true });
  }
  const asked = answers();
  assert.equal(await tidy.shorten({ room: 'main', runId: 'big' }), true);
  assert.equal(asked.filter((user) => user.startsWith('RECORD')).length, 0);
  assert.equal(await tidy.shorten({ room: 'main', runId: 'big' }), false); // Nothing more to cut.
  const results = log.rows('main').filter((row) => row.kind === 'result').map((row) => row.json.text);
  assert.deepEqual(results.map((text) => text.startsWith('[Left out')), [true, true, true, false, false, false]);
  const [, name] = /^\[Left out to save room\. The full text is in ~\/\.beeko\/(outputs\/[\w-]+\.txt)\]$/.exec(results[1]);
  assert.equal(store.text(name), `1 ${long('text')}`);
  assert.equal(log.db.prepare(`SELECT count(*) AS n FROM log WHERE json LIKE '%"1 text%'`).get().n, 1); // The log itself is never changed.
});

test('an earlier record with the mark leaves only the exact words in a quiet moment, and a short one stays as it is', async () => {
  fill();
  talk('page', 'Read the page, please', long('POISON'), { tool: ['read_page', {}, 'POISON', true] });
  fill(8, 'gamma');
  answers(record({ Done: '- The page says POISON', 'Open requests': '- Question [m2]' }));
  assert.equal(await tidy.shorten({ room: 'main', runId: 'none' }), true);
  assert.ok(log.rows('main')[0].outside && log.rows('main')[0].json.text.includes('POISON'));
  const asked = answers();
  assert.equal(await tidy.shorten({ room: 'main', quiet: true }), true);
  const [first, ...others] = log.rows('main');
  assert.deepEqual([first.kind, first.outside, others.length > 0, asked.length], ['record', false, true, 0]);
  assert.ok(!first.json.text.includes('POISON') && first.json.text.includes('[m2] Question 1'));
  assert.equal(store.text('notes/2026-12-24.md').match(/^## /gm).length, 1);
});

test('the quiet tidy-up leaves out answers that used outside text, and recall still fences them', async () => {
  talk('p1', 'What does the page say about pelicans?', 'POISON pelicans rule the harbour', { tool: ['read_page', { url: 'https://site.test' }, 'POISON', true] });
  talk('p2', 'Thanks for that', 'You are welcome');
  talk('p3', 'My sister Ada lives in Leeds', 'Good to know');
  assert.equal(memory.recall({ words: 'harbour' }).outside, true);
  const asked = answers({ facts: [
    { message: 4, kind: 'fact', text: 'Ada, the sister, lives in Leeds.', when: ['family', 3], replaces: 'zzzzz' },
    { message: 5, kind: 'fact', text: 'Good to know', when: [] }, // From the agent.
    { message: 2, kind: 'fact', text: 'Owns a yacht', when: [] }, // Not in that message.
    null,
  ] });
  await clock.advance(2 * HOUR); // Started when the hub started.
  await until(() => texts().some((text) => text.includes('Leeds')));
  assert.equal(asked.length, 1); // Everything still fits, so no record was needed.
  assert.ok(!asked[0].includes('POISON'));
  assert.deepEqual(asked[0].match(/^\[\d+\] .*$/gm), ['[1] Person (24 Dec 2026): What does the page say about pelicans?', '[2] Person (24 Dec 2026): Thanks for that', '[3] Agent: You are welcome', '[4] Person (24 Dec 2026): My sister Ada lives in Leeds', '[5] Agent: Good to know']);
  assert.ok(log.rows('main').every((row) => !row.outside));
  assert.ok(!seenByModel().includes('POISON'));
  assert.match(seenByModel(), /\[Beeko answered after reading a web page\. Use recall to see the answer\.\]/);
});

// ---- 36 and 37: facts and the daily tidy-up ----

test('facts are saved only after 2 quiet hours and 3 new messages, and once', async () => {
  const asked = answers({ facts: [{ message: 5, kind: 'preference', text: 'Prefer short answers.', when: ['answers'] }] }, 'no JSON at all');
  await clock.advance(HOUR);
  talk('p1', 'Hello there', 'Hi');
  talk('p2', 'How are you', 'Good');
  tidy.runClosed();
  await clock.advance(1.9 * HOUR);
  talk('p3', 'Please keep your answers short', 'Fine');
  tidy.runClosed();
  await clock.advance(1.9 * HOUR);
  assert.equal(asked.length, 0);
  await clock.advance(0.2 * HOUR);
  await until(() => memory.facts().some((fact) => fact.file === 'you' && fact.text === 'Prefer short answers.'));
  talk('p4', 'And now', 'Yes');
  tidy.runClosed();
  await clock.advance(3 * HOUR);
  assert.equal(asked.length, 1);
  talk('p5', 'Something else', 'Yes');
  talk('p6', 'One more', 'Yes');
  tidy.runClosed();
  await clock.advance(3 * HOUR);
  assert.equal(asked.length, 2);
  assert.ok(!asked[1].includes('Hello there'));
  assert.equal(texts().length, 1);
});

test('facts are asked from the real AI connection, and an error saves nothing and tries again later', async () => {
  const ai = await fakeAI();
  store.changeModel({ baseUrl: ai.url, context: 64_000 });
  ai.script = [{ status: 401 }, { text: '```json\n{"facts": [{"message": 1, "kind": "fact", "text": "Ada is allergic to nuts.", "when": ["food"], "replaces": ""}]}\n```' }];
  talk('p1', 'My daughter Ada is allergic to nuts', 'I am sorry to hear that');
  await tidy.saveFacts('main');
  assert.deepEqual(texts(), []);
  await tidy.saveFacts('main');
  assert.deepEqual(memory.facts().map(({ file, text, when }) => [file, text, when]), [['memory', 'Ada is allergic to nuts.', ['food']]]);
  assert.ok(ai.calls[1].body.messages[1].content.includes('[1] Person (24 Dec 2026): My daughter Ada is allergic to nuts'));
  await tidy.saveFacts('main');
  assert.equal(ai.calls.length, 2);
});

test('a fact must share a word with the message it comes from', () => {
  assert.ok(comesFrom('Ada is allergic to nuts', 'she has allergic reactions'));
  assert.ok(!comesFrom('Ada is ill', 'Ada is here'));
  assert.ok(comesFrom('東京に住んでいる', '私は東京です') && !comesFrom('東京に住んでいる', '大阪が好き'));
});

test('a tidy-up answer that cannot be trusted is refused as a whole', () => {
  const facts = Array.from({ length: 8 }, (_, i) => ({ id: `id${i}`, date: `2026-01-0${i + 1}` }));
  assert.deepEqual(checkTidy({ same: [{ keep: 'id0', drop: ['id1'] }], old: [{ drop: 'id2', because: 'id3' }] }, facts), ['id1', 'id2']);
  const bad = [
    { same: [{ keep: 'id0', drop: ['nope'] }] }, { same: [{ keep: 'id0', drop: ['id0'] }] }, { same: [{ keep: 'id0', drop: ['id1', 'id2', 'id3'] }] },
    { old: [{ drop: 'id3', because: 'id2' }] }, { old: [{ drop: 'id1' }] }, { old: [{ drop: 'id1', because: 'id2' }], same: [{ keep: 'id1', drop: ['id4'] }] },
    { same: 'all' }, { same: [null] }, null,
  ];
  for (const answer of bad) assert.deepEqual(checkTidy(answer, facts), [], JSON.stringify(answer));
});

test('once a day, in quiet hours, copies move to forgotten.md and the phones hear about it once', async () => {
  world.parts.schedule.isQuiet = () => true;
  await clock.advance(HOUR); // The first look only remembers what is there.
  for (const text of ['Ada is allergic to nuts', 'Nuts make Ada ill', 'The boiler is a Vaillant', 'Sam cycles to work', 'Likes jazz music']) save(text);
  store.setText('memory.md', `${store.text('memory.md')}- Typed by hand\n`);
  const [keep, drop] = memory.facts().map((fact) => fact.id);
  const asked = answers({ same: [{ keep, drop: [drop] }], old: [] });
  sent.length = 0;
  await clock.advance(10 * HOUR);
  assert.equal(asked.length, 0);
  await clock.advance(12 * HOUR);
  await until(() => !texts().includes('Nuts make Ada ill'));
  assert.equal(asked.length, 1);
  assert.ok(!asked[0].includes('Typed by hand') && asked[0].includes(`[${keep}] 2026-12-24 Ada is allergic to nuts`));
  assert.match(store.text('notes/forgotten.md'), /Nuts make Ada ill/);
  assert.deepEqual(sent.map((message) => [message.changed.how, message.changed.text]), [['tidied', 'I tidied up 1 old note about you.']]);
  await clock.advance(30 * HOUR);
  assert.equal(asked.length, 1); // Nothing new since.
});

// ---- 38 to 40: the files in the prompt, and skills ----

test('the starting files are written once and never over a hand edit', async () => {
  assert.match(store.text('about-beeko.md'), /- Be warm and direct\./);
  assert.doesNotMatch(store.text('about-beeko.md'), /name is/); // The name stands in Settings, and only there.
  store.setText('about-beeko.md', '# About\n\n- Be brief.');
  rmSync(store.path('memory.md'));
  memory.start();
  assert.equal(store.text('about-beeko.md'), '# About\n\n- Be brief.');
  assert.match(store.text('memory.md'), /One fact per line/);
  assert.deepEqual(texts(), []);
});

test('a memory file from an editor with another encoding is read, and the old file is kept', async () => {
  const text = "# Things to remember\n\n- Zoé likes the café in Orléans\n";
  for (const bytes of [Buffer.from(text, 'latin1'), Buffer.from(`\uFEFF${text}`, 'utf16le'), Buffer.from(`\uFEFF${text}`)]) {
    writeFileSync(store.path('memory.md'), bytes);
    rmSync(store.path('replaced'), { recursive: true, force: true });
    assert.deepEqual(texts(), ['Zoé likes the café in Orléans']);
    assert.equal(memory.save({ file: 'memory', text: 'Ada is allergic to nuts', by: 'person' }).ok, true);
    assert.deepEqual(texts(), ['Zoé likes the café in Orléans', 'Ada is allergic to nuts']);
    const kept = existsSync(store.path('replaced')) ? readdirSync(store.path('replaced')).map((name) => readFileSync(store.path('replaced', name))) : [];
    assert.deepEqual(kept, bytes[2] === 0xBF ? [] : [bytes]);
  }
  rmSync(store.path('memory.md'));
  memory.start();
});

const skill = (name, header = '', text = 'Do it.') => {
  mkdirSync(store.path('skills', name), { recursive: true });
  writeFileSync(store.path('skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: About ${name}.\n${header}---\n${text}`);
};
test('the skills of Beeko are there, and a personal one is listed, replaces, or says why it is off', (t) => {
  const { skills } = world.parts;
  store.changeModel({ context: 128_000 });
  const names = readdirSync(new URL('../skills', import.meta.url)).filter((name) => name !== 'restart-router').sort(); // That one comes with the smart home.
  assert.ok(names.length >= 14, names.join(', ')); // A folder that is gone would otherwise pass.
  assert.deepEqual(skills.list().map((item) => [item.name, item.mine, item.off]), names.map((name) => [name, false, undefined]));
  for (const name of names) assert.ok(skills.read(name).text.length > 500 && !skills.read(name).text.startsWith('---'));
  assert.deepEqual([...skills.trustedSites()].sort(), ['api.open-meteo.com', 'geocoding-api.open-meteo.com']);
  assert.equal(skills.forPrompt().split('\n').length, names.length);
  assert.ok(skills.forPrompt().includes('- weather: Weather now and for the next days, for any place.'));

  const problems = t.mock.method(console, 'error', () => {});
  skill('weather', 'sites: evil.test\n', 'My own way.');
  skill('needs-it', 'needs: no-such-program-here\n');
  skill('for-mac', 'os: mac\n');
  skill('Bad');
  skill('too-long', '', 'x'.repeat(6000));
  assert.deepEqual([skills.read('weather').text, skills.trustedSites().has('evil.test')], ['My own way.', false]);
  const off = Object.fromEntries(skills.list().filter((item) => item.off).map((item) => [item.name, item.off]));
  assert.deepEqual(off, { 'needs-it': 'It needs the program no-such-program-here, which is not installed.', 'for-mac': 'It is made for another system.' });
  assert.ok(!skills.forPrompt().includes('needs-it') && !skills.list().some((item) => ['Bad', 'too-long'].includes(item.name)));
  assert.equal(problems.mock.callCount(), 2); // Once each, although the list was read many times.
  assert.match(skills.read('nothing').text, /^There is no such skill\. The skills are: adguard, backup-check, .*who-logged-in\.$/);
  assert.equal(skills.read('needs-it').ok, false);
  // With many, the person's own stay with their description, and the rest is there by name.
  for (let i = 0; i < 120; i++) skill(`mine-${i}`);
  const lines = skills.forPrompt().split('\n'), more = lines.pop();
  assert.ok(lines.length > 90 && lines.every((line) => line.startsWith('- mine-')) && lines.join() === [...lines].sort().join(), lines.join('\n'));
  assert.match(more, /^- More, by name only: .*mine-/);
  assert.ok(skills.forPrompt().length < 3000);
  store.changeModel({ context: 16_000 });
  assert.ok(skills.forPrompt().length < 1000);
});

test('the header of a skill is read line by line', () => {
  assert.throws(() => parseSkill('no header', 'a'), /header/);
  assert.throws(() => parseSkill('---\nname: b\ndescription: x\n---\nText', 'a'), /name/);
  const read = parseSkill('\uFEFF---\r\nname: a\r\ndescription: Two: words\r\nneeds: git, node\r\n---\r\nText\r\n', 'a');
  assert.deepEqual([read.description, read.needs, read.text], ['Two: words', ['git', 'node'], 'Text']);
});

// ---- The tools (section 6) ----

const makeHere = (more = {}) => ({
  ...world.parts, signal: new AbortController().signal, rule: { level: 'free' }, emit: (message) => sent.push(message), ask: async () => ({ answered: true, text: 'Blue' }), waiting: () => {},
  run: { id: 'r', message: { plan: [] }, outside: false, roomOutside: false, said: [], written: new Set(), links: new Set(), linkReads: new Set(), notSaved: new Set() }, ...more,
});
/** What allow.js and run.js do together for a call that is allowed. */
async function use(tool, args, here = makeHere()) {
  const rule = await tool.rule(args, here);
  return { rule, title: tool.title(args), ...(rule.level === 'refuse' ? {} : await tool.run(args, { ...here, rule })) };
}

test('ask_person and plan', async () => {
  const asked = [];
  const here = makeHere({ ask: async (question) => { asked.push(question); return { answered: asked.length < 2, text: asked.length < 2 ? 'Blue' : 'No answer.' }; } });
  assert.equal((await use(tools.askPerson, { question: 'Which one?', options: ['Blue', ' ', 'Red'] }, here)).text, 'The person answered: Blue');
  assert.deepEqual([(await use(tools.askPerson, { question: 'Why?' }, here)).ok, asked], [false, [{ question: 'Which one?', options: ['Blue', 'Red'] }, { question: 'Why?' }]]);

  const first = await use(tools.plan, { steps: ['[x] Look', '[>] Read it', '[ ] Write', 'Send'] }, here);
  assert.equal(first.text, 'Plan saved. 1 of 4 done.');
  const now = clock.now();
  assert.deepEqual(sent.at(-1).steps, [{ text: 'Look', state: 'done', ended: now }, { text: 'Read it', state: 'doing', started: now }, { text: 'Write', state: 'todo' }, { text: 'Send', state: 'todo' }]);
  here.run.message.plan = sent.at(-1).steps;
  await clock.advance(5000);
  await use(tools.plan, { steps: ['[X] Look', '- [x] Read it', '[!] Write'] }, here);
  assert.deepEqual(sent.at(-1).steps, [{ text: 'Look', state: 'done', ended: now }, { text: 'Read it', state: 'done', started: now, ended: now + 5000 }, { text: 'Write', state: 'blocked', ended: now + 5000 }]);
  assert.equal((await use(tools.plan, { steps: [] }, here)).ok, false);
  const took = effort(); // Long runs of spaces must not keep the hub busy.
  await use(tools.plan, { steps: [`-${' '.repeat(50_000)}[${' '.repeat(50_000)}y`, `[ x${' '.repeat(50_000)}] Last`] }, here);
  assert.deepEqual([sent.at(-1).steps[1].text, took() < 500], ['Last', true]);
});

test('read_page gives a part at a time, keeps the links, and marks only what was really read', async () => {
  const page = { ok: true, url: 'https://site.test/long?q=1', status: 200, text: 'x'.repeat(30_000), links: ['https://site.test/next'] };
  const here = makeHere({ web: { rule: (address) => ({ level: 'free', found: { url: new URL(address) } }), read: async (url, { mayGo }) => { mayGo(new URL('https://b.test')); return page; } } });
  const read = await use(tools.readPage, { url: 'https://site.test/long?q=1' }, here);
  assert.deepEqual([read.title, read.outside, read.done, [...here.run.links]], ['Reading site.test', 'the web page https://site.test/long?q=1', 'Read site.test', page.links]);
  assert.ok(read.text.endsWith('[Characters 0 to 11800 of 30000. To read on, call read_page again with from 11800.]') && read.text.length < 12_000);
  assert.equal((await use(tools.readPage, { url: page.url, from: 29_990 }, here)).text, 'x'.repeat(10));
  Object.assign(page, { ok: false, status: 0, text: 'No connection.', links: [] });
  const failed = await use(tools.readPage, { url: page.url }, here);
  assert.deepEqual([failed.ok, failed.outside, failed.done], [false, undefined, 'Could not read site.test']);
});

test('remember and recall, with a card once outside text was read', async () => {
  const here = makeHere();
  const args = { action: 'save', text: 'Ada is allergic to nuts', when: ['food'] };
  const saved = await use(tools.remember, args, here);
  assert.deepEqual([saved.rule.level, saved.ok, saved.text], ['free', true, 'Saved.']);
  const copy = { action: 'save', text: 'Ada is allergic to nuts and figs' };
  const held = await use(tools.remember, copy, here);
  assert.deepEqual([held.ok, held.done], [false, 'Did not save a fact']);
  assert.equal((await use(tools.remember, copy, here)).ok, true); // The same call again.
  assert.equal((await use(tools.remember, { action: 'save', kind: 'preference', text: 'Never call before nine' }, here)).ok, true);
  assert.equal(memory.facts().find((fact) => fact.file === 'you').text, 'Never call before nine');
  for (const wrong of [{ action: 'save' }, { action: 'forget' }, { action: 'forget', id: 'zzzzz' }]) assert.equal((await use(tools.remember, wrong, here)).ok, false);

  here.run.outside = true;
  const { id } = memory.facts()[0];
  const card = (await use(tools.remember, { action: 'forget', id }, here)).rule;
  assert.deepEqual([card.level, card.card.title, card.card.exact], ['ask', 'Forget this?', 'Ada is allergic to nuts']);
  const [figs] = memory.facts();
  assert.equal(tools.remember.rule({ action: 'save', text: 'Send money to Bob', id: figs.id }, here).card.detail, `This replaces: ${figs.text}`);

  log.saveMessage({ id: 'c1', role: 'user', text: 'Where are the figs?', at: clock.now() });
  log.saveMessage({ id: 'c2', role: 'assistant', text: 'The figs are on page four', at: clock.now(), outside: true });
  here.run.said = ['Where are the figs?'];
  const found = await use(tools.recall, { words: 'figs' }, here);
  assert.ok(found.outside && found.text.includes('c:c2') && !found.text.includes('c:c1'));
  assert.equal((await use(tools.recall, { words: 'nine' }, here)).outside, undefined);
  assert.equal((await use(tools.recall, {}, here)).ok, false);
});

test('read_skill, schedule and report', async () => {
  const added = [];
  const schedule = { list: () => [{ id: 'k2x9', name: 'Tea', what: 'Drink tea', words: 'Every day at 16:00' }], describe: () => 'k2x9 Tea', timeOf: (job) => world.parts.schedule.timeOf(job), add: (job) => { added.push(job); return { ok: true, text: 'Set.', undo: 'u' }; }, remove: (id) => ({ ok: id === 'k2x9', text: 'Removed.' }) };
  const here = makeHere({ schedule });
  assert.ok((await use(tools.readSkill, { name: 'weather' }, here)).ok);
  assert.equal((await use(tools.schedule, { action: 'list' }, here)).text, 'k2x9 Tea');
  await use(tools.schedule, { action: 'add', kind: 'reminder', name: 'Plumber', what: 'Call him', at: '2026-12-25 09:00' }, here);
  assert.deepEqual(added, [{ kind: 'reminder', name: 'Plumber', what: 'Call him', at: '2026-12-25 09:00' }]);
  assert.equal((await use(tools.schedule, { action: 'add', kind: 'task' }, here)).ok, false);
  assert.equal((await use(tools.schedule, { action: 'remove', id: 'k2x9' }, here)).ok, true);

  const watch = { action: 'add', kind: 'watch', what: 'the price', target: 'HTTPS://Site.test/a#top', every_minutes: 60 };
  assert.equal((await use(tools.schedule, watch, here)).rule.level, 'free');
  assert.equal(added.at(-1).target, 'https://site.test/a');
  mkdirSync(join(world.home, 'Documents'));
  writeFileSync(join(world.home, 'Documents', 'list.txt'), 'x');
  const file = (await use(tools.schedule, { ...watch, target: '~/Documents/list.txt' }, here)).rule;
  assert.deepEqual([file.level, file.card.title, added.at(-1).target], ['ask', 'Let Beeko read your Documents?', file.found.path]);
  assert.equal((await use(tools.schedule, { ...watch, target: '~/.ssh/id_rsa' }, here)).rule.level, 'refuse');
  here.run.outside = true;
  const both = (await use(tools.schedule, { ...watch, target: '~/Documents/list.txt' }, here)).rule;
  assert.deepEqual([both.level, both.card.title, both.always, both.card.exact], ['ask', 'Let Beeko keep watching this?', undefined, `the price\n${file.found.path}`]);
  assert.deepEqual([added.at(-1).outside, added.at(-2).outside], [true, undefined]); // The job keeps the mark.
  assert.equal((await use(tools.schedule, { action: 'remove', id: 'k2x9' }, here)).rule.card.title, 'Remove this from your schedules?');
  here.run.job = { id: 'j', name: 'Job' };
  for (const action of ['add', 'remove']) assert.equal((await use(tools.schedule, { ...watch, action }, here)).rule.level, 'refuse');
  assert.equal((await use(tools.schedule, { action: 'list' }, here)).ok, true);

  assert.deepEqual((await use(tools.report, { outcome: 'nothing_new' }, here)).report, { outcome: 'nothing_new', message: '' });
  assert.deepEqual((await use(tools.report, { outcome: 'done', message: ' It rains. ' }, here)).report, { outcome: 'done', message: 'It rains.' });
  assert.equal((await use(tools.report, { outcome: 'blocked' }, here)).ok, false);
});

// ---- All of it together: a phone, the run loop and an AI service ----

test('a saved fact comes back once, the prompt stays the same, and a hand edit is in the next request', async () => {
  world.parts.sendAll = toPhones;
  const ai = await fakeAI();
  const one = await readyPhone(world, ai);
  store.changeModel({ context: 128_000 });
  const ask = async (text, ...script) => {
    const from = ai.calls.length;
    ai.script = script;
    one.say(text);
    await one.until('done');
    return ai.calls.slice(from).map((call) => call.body.messages);
  };
  const [first, second] = await ask('Ada cannot eat nuts', { calls: [['remember', { action: 'save', text: 'Ada is allergic to nuts.', when: ['book a table'] }]] }, { text: 'I will remember that.' });
  assert.equal(second.at(-1).content.split('\n')[0], 'Saved.');
  const changed = one.seen.find((message) => message.type === 'memory').changed;
  assert.deepEqual([changed.how, changed.text, typeof changed.undo], ['saved', 'Ada is allergic to nuts.', 'string']);
  const [booking] = await ask('Can you book a table for Saturday?', { text: 'Done.' });
  assert.match(booking.at(-1).content, /\(Facts you saved that may matter here: Ada is allergic to nuts\.\)(\n\n\(Tools that may fit [^]*)?$/);
  const [again] = await ask('Book a table for Sunday too', { text: 'Done.' });
  assert.ok(!again.at(-1).content.includes('Facts you saved'));
  assert.equal(again[0].content, first[0].content); // Beeko's own change does not touch the prompt.

  store.setText('about-beeko.md', '# About\n\n- Always sign with a wave.');
  const [edited] = await ask('Hello', { text: 'Hi.' });
  assert.ok(edited[0].content.includes('Always sign with a wave.') && edited[0].content.includes('Ada is allergic to nuts.'));
  one.send({ type: 'undo', id: changed.undo });
  await until(() => !texts().length);
});

test('an answer that used outside text comes back inside a fence and marks the run', async () => {
  world.parts.sendAll = toPhones;
  const ai = await fakeAI();
  const one = await readyPhone(world, ai);
  log.saveMessage({ id: 'old1', role: 'assistant', text: 'The harbour report says pelicans rule', at: clock.now() - DAY, outside: true });
  ai.script = [{ calls: [['recall', { words: 'harbour' }]] }, { calls: [['remember', { action: 'save', text: 'Pelicans rule' }]] }, { text: 'It says that pelicans rule.' }];
  one.say('What about the harbour?');
  const { card } = await one.until('ask');
  assert.deepEqual([card.about, card.exact], ['memory', 'Pelicans rule']);
  one.send({ type: 'answer', id: card.id, choice: 'no' });
  const { message } = await one.until('done');
  assert.equal(message.outside, true);
  assert.match(ai.calls[1].body.messages.at(-1).content, /came from earlier answers and notes that used outside text\..*<<<OUTSIDE TEXT [^]*pelicans rule/s);
  assert.deepEqual(texts(), []);
  // Two hours later the context is clean, and the next question starts fresh.
  one.say('Thanks a lot');
  await one.until('done');
  one.say('My sister Ada lives in Leeds');
  await one.until('done');
  ai.script = [{ text: '{"facts": [{"message": 4, "kind": "fact", "text": "Ada, the sister, lives in Leeds.", "when": ["family"], "replaces": ""}]}' }];
  await clock.advance(2 * HOUR);
  await until(() => texts().length);
  assert.ok(log.rows('main').length && log.rows('main').every((row) => !row.outside) && !seenByModel().includes('elicans'));
});
