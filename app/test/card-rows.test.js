// The exact text of a card as rows: a mail, an appointment, what a service gets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './still.js';
import { paper } from './paper.js';

paper();
const { factsBox, fieldsBox, letterBox, textBox } = await import('../src/exact.js'), { openSheet } = await import('../src/sheet.js'), { thereSays } = await import('../src/card-sheet.js');
const more = { row: () => { throw new Error('nothing here is typed on the server'); } };
/** [[label, words...], ...] as they stand on the card. */
const rows = ({ box }) => box.childNodes.map((one) => one.childNodes.map((part) => part.textContent));

test('a mail: its head as rows, and the letter as it was written', () => {
  const found = letterBox('To: lena@example.org, max@example.org\nCopy to: ada@example.org\nSubject: Re: Dinner: 7?\nFiles: menu.pdf\n\nHi Lena,\n\nFriday at 7 works.\nAda', more);
  assert.deepEqual(rows(found), [['To', 'lena@example.org, max@example.org'], ['Copy to', 'ada@example.org'], ['Subject', 'Re: Dinner: 7?'], ['Files', 'menu.pdf'], ['Text', 'Hi Lena,\n\nFriday at 7 works.\nAda']]);
  assert.equal(found.left, 0);
});

test('a line in the letter never becomes a row of its head', () => {
  const found = letterBox('To: lena@example.org\nSubject: Hello\n\nHi\n\nTo: somebody@example.org\nSubject: Something else', more);
  assert.deepEqual(rows(found).map(([label]) => label), ['To', 'Subject', 'Text']);
  assert.match(rows(found)[2][1], /To: somebody@example\.org\nSubject: Something else$/);
});

test('a head that code did not write that way is shown letter for letter instead', () => {
  for (const head of ['To: a@example.org\nSubject: Hello\nFiles: a.pdf\nTo: b@example.org', 'To: a@example.org\nTo: b@example.org\nSubject: Hello', 'Subject: Hello\nTo: a@example.org', 'To: a@example.org\nSubject: Hello\nFiles: a.pdf\nWhen: Friday', 'To: a@example.org\nSubject: '])
    assert.equal(letterBox(`${head}\n\nHi`, more), null, head);
});

test('a form: what somebody typed into a field never becomes a row of its own', () => {
  // The server moves each further line of a value in by four spaces, see rowsFor() in hub/src/browser/told.js.
  assert.deepEqual(rows(factsBox('Message: Hello\n    Email: somebody@example.org\n    \n    Role: Owner\nName: Ada Stone', more)), [['Message', 'Hello', 'Email: somebody@example.org', '', 'Role: Owner'], ['Name', 'Ada Stone']]);
  assert.equal(factsBox('    Email: somebody@example.org\nName: Ada', more), null, 'nothing stands above it, so code did not write this');
});

test('a time that code wrote stands on a card in the clock of this phone, and what goes to a website stays as it was typed', async () => {
  const { inClock, inClockOf } = await import('../src/parts.js'), { stepsOf } = await import('../src/chat-steps.js'), how = () => '3:00\u202fPM', here = inClock('15:00').replace(/\s/g, ' ');
  assert.notEqual(here, '15:00', 'this test runs where 15:00 is written in another way');
  const when = 'When: Friday, 25 December, 15:00 to 15:00\nNotes: Bus at 15:00';
  assert.deepEqual(rows(letterBox(when, { ...more, timed: true })), [['When', `Friday, 25 December, ${here} to ${here}`], ['Notes', 'Bus at 15:00']]); assert.equal(letterBox(when, { ...more, timed: true }).notes.size, 0, 'and nothing is marked as odd');
  const parts = letterBox('When: Friday, 25 December, 19:00 to 21:00', { ...more, timed: true }).box.querySelectorAll('.exact-whole').map((one) => one.textContent.replace(/\s/g, ' '));
  assert.deepEqual(parts, [inClock('19:00'), `to ${inClock('21:00')}`].map((one) => one.replace(/\s/g, ' ')), 'a line may end before "to" and never between a number and its AM or PM');
  assert.deepEqual(rows(factsBox('When: 15:00', more)), [['When', '15:00']]);
  assert.equal(inClockOf('You have "Call at 15:00" at that time, 15:00 to 15:00. See https://a.test/15:00 and x15:00.', how), 'You have "Call at 15:00" at that time, 3:00 PM to 3:00 PM. See https://a.test/15:00 and x15:00.');
  const step = (text) => stepsOf({ steps: [{ id: 's', verb: 'writing', state: 'done', text }] })[0].text;
  assert.equal(step('Added "Tea at 15:00", Friday, 25 December, 15:00 to 15:00'), `Added "Tea at 15:00", Friday, 25 December, ${here} to ${here}`); assert.equal(step('Running date -d 15:00'), 'Running date -d 15:00');
});

test('a text to somebody: from the phone of the person with its receiver, from a number of its own also with the sender and what it costs', () => {
  assert.deepEqual(rows(textBox('To: Mia, +49 1712 345 678, Germany\n\nHi Mia, tea at 4?', more)), [['To', 'Mia, +49 1712 345 678, Germany'], ['Text', 'Hi Mia, tea at 4?']]);
  const found = textBox("To: Dan, +1 212 555 0143, United States\nFrom: +1 212 555 0199, Beeko's number\nCosts: The price is not known.\n\nHi\n\nTo: Mia", more);
  assert.deepEqual(rows(found).map(([label]) => label), ['To', 'From', 'Costs', 'Text']);
  assert.equal(rows(found).at(-1)[1], 'Hi\n\nTo: Mia');
  for (const head of ['To: Dan\nTo: Mia', 'From: +1 212 555 0199\nTo: Dan', 'To: Dan\nCosts: Nothing', 'To: Dan\nSubject: Hello']) assert.equal(textBox(`${head}\n\nHi`, more), null, head);
  assert.equal(textBox('Reminder: bring the cake', more), null, 'words without a head are never a row');
});

test('a long letter shows its beginning and says how much is missing, and all of it afterwards', () => {
  const words = 'The roof was looked at on Tuesday. '.repeat(60).trim(), text = `To: a@example.org\nSubject: Roof\n\n${words}`;
  const short = letterBox(text, { ...more, all: false }), shown = rows(short).at(-1)[1];
  assert.ok(words.startsWith(shown) && shown.length > 600);
  assert.equal(short.left, words.length - shown.length);
  assert.equal(rows(letterBox(text, { ...more, all: true })).at(-1)[1], words);
});

test('what stands out in a letter is marked, also in the part that is not shown yet', () => {
  assert.ok(letterBox('To: a@example.org\nSubject: Hi\n\nAll\u200b good', more).notes.has('unseen'));
  assert.ok(letterBox(`To: a@example.org\nSubject: Hi\n\n${'word '.repeat(500)}\u202e`, { ...more, all: false }).notes.has('turns'));
});

test('without a letter there are only rows: an appointment, and mails that move', () => {
  assert.deepEqual(rows(letterBox('When: Friday, 19:00 to 21:00\nWhere: Olive Tree', more)), [['When', 'Friday, 19:00 to 21:00'], ['Where', 'Olive Tree']]);
  assert.equal(letterBox('2026-12-24 19:00\nto 21:00', more), null);
});

test('what a service gets: one row for each field, and a second line of a value stays in it', () => {
  assert.deepEqual(rows(fieldsBox('title: Buy flowers\ntext: Roses\n    title: not a field\n"odd: name": 3', {})), [['title', 'Buy flowers'], ['text', 'Roses\ntitle: not a field'], ['"odd: name"', '3']]);
  assert.equal(fieldsBox('title: Buy flowers\nsomething else', {}), null);
  assert.deepEqual(rows(fieldsBox('who:\n  - name: Ada\n    age: 36\n  - "to: x"\nnote: ', {})), [['who', '- name: Ada\n  age: 36\n- "to: x"'], ['note', '']], 'fields inside of fields keep their lines, and none becomes a row of its own');
  const long = `text: ${'word '.repeat(200)}`;
  assert.equal(fieldsBox(long, { all: false }), null, 'it begins as a long text like any other');
  assert.equal(rows(fieldsBox(long, { all: true }))[0][0], 'text');
});

test('the picture of a window can be opened large: a sheet takes several kinds', () => {
  const places = { lay: () => ({}), touch() {}, take() {} };
  for (const [kind, classes] of [['large-picture is-window', 'sheet large-picture is-window'], ['large-picture', 'sheet large-picture'], ['', 'sheet']]) assert.equal(openSheet({ places }, { label: 'A picture', kind }).el.className, classes);
});

test('a command on another machine: each file that it starts stands on the card whole, and a sign in a path that only looks like another is marked', () => {
  const files = [{ path: '~/Beeko/tidy.sh', text: '#!/bin/sh\n# Not used any more:\nmv ../a ../b\n' }, { path: '~/Beeko/empty.sh', text: '' }], { facts, files: shown, notes } = thereSays({ facts: ['Working directory: ~/Beeko'], files });
  assert.deepEqual(facts.map((one) => one.textContent), ['Working directory: ~/Beeko']); assert.equal(notes.size, 0);
  assert.deepEqual(shown.filter(Boolean).map((one) => one.textContent), ['This starts a file that Beeko wrote: ~/Beeko/tidy.sh', '1#!/bin/sh2# Not used any more:3mv ../a ../b4\u200b', 'This starts a file that Beeko wrote: ~/Beeko/empty.sh', 'The file is empty.'], 'each line has its number, so a line end never reads like a space');
  const long = `#!/bin/sh\n${'# This only looks.\n'.repeat(60)}rm -r ~\n`; assert.match(thereSays({ files: [{ path: './a', text: long }] }).files.filter(Boolean).map((one) => one.textContent).join(), /rm -r ~.*characters on 6\d lines/, 'nothing is left out of a long one');
  // A long dash is a usual sign in a sentence. In a path it could pass for a minus.
  for (const said of [thereSays({ facts: ['Working directory: ~/a\u2013b'] }), thereSays({ files: [{ path: '~/a\u2013b', text: 'df' }] })]) { assert.deepEqual([...said.notes], ['odd']); assert.equal([...said.facts, ...said.files].filter(Boolean)[0].querySelectorAll('.exact-odd').length, 1); }
  assert.deepEqual([thereSays({}).facts, thereSays({}).files, thereSays({}).notes.size], [[], [], 0]);
});
