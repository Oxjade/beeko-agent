// What is read aloud: how far each sentence reaches in the answer, and that nothing in an answer can hold the phone up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fit, leans, toSpeech } from '../src/aloud.js';
import { forEar } from '../../shared/say.js';
import { LINES } from '../../shared/lines.js';
import { MAX } from '../../shared/protocol.js';

const parts = (text, { sentences, ends }) => sentences.map((one, i) => [one, text.slice(i ? ends[i - 1] : 0, ends[i])]);

test('every sentence says how far it reaches in the text that was written', () => {
  const text = 'The backup is done. I copied **214 files** to `web-01`.\n\nNothing was lost, see [the log](https://example.org/log). Shall I repeat it every night?';
  const said = toSpeech(text, true);
  assert.deepEqual(said.sentences, ['The backup is done.', 'I copied 214 files to `web-01`.', 'Nothing was lost, see the log.', LINES.link, 'Shall I repeat it every night?']);
  assert.equal(said.ends.length, 5);
  assert.deepEqual(parts(text, said).map(([, from]) => from.trim()), ['The backup is done.', 'I copied **214 files** to `web-01`.', 'Nothing was lost, see [the log](https://example.org/log).', '', 'Shall I repeat it every night?']);
  assert.equal(said.ends.at(-1), text.length);
});

test('code, tables and long lists reach as far as what is skipped', () => {
  const text = 'Run this:\n\n```sh\nnpm ci\n```\n\nThen it works.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- one\n- two\n- three\n- four\n- five\n\nThat was all.';
  const said = toSpeech(text, true), by = Object.fromEntries(parts(text, said));
  assert.equal(said.sentences.length, said.ends.length);
  assert.deepEqual(said.ends, [...said.ends].sort((a, b) => a - b), 'never backwards');
  assert.match(by[LINES.command], /```sh\nnpm ci\n```/);
  assert.equal(by['Then it works.'].trim(), 'Then it works.');
  assert.match(by['That was all.'], /That was all\.$/);
});

test('while an answer grows, the ends belong to the part that was given', () => {
  const text = 'The first sentence is here. The second one follows it. And the third one ends it.';
  let from = 0, rest = '', so; const all = [];
  for (let i = 0; i <= text.length; i += 7) {
    const last = i + 7 > text.length, part = text.slice(from, last ? undefined : i), said = toSpeech(part, last, so);
    for (const [k, one] of said.sentences.entries()) all.push([one, from + said.ends[k]]);
    rest = said.rest; so = said.so; from += part.length - rest.length;
  }
  assert.deepEqual(all, [['The first sentence is here.', 27], ['The second one follows it.', 54], ['And the third one ends it.', 81]]);
});

test('a sentence without an end and without a comma is cut between two words that do not lean on each other', () => {
  const text = 'the old computer in the hall runs the web server and the mail for your brother and the small program that he wrote himself rewrites the file with the settings of the router every morning after the backup has ended while nobody looks at it and the lights go on ';
  const cuts = []; for (let more = 0; more < 40; more++) { const { sentences } = toSpeech(`${'So '.repeat(more % 7)}${text.slice(more)}${text}`, false); cuts.push(...sentences); }
  assert.ok(cuts.length > 30, `${cuts.length}`);
  for (const one of cuts) { assert.match(one, /[^.!?],$/, 'it goes on, so it does not sound like an end'); assert.ok(!leans(one.replace(/,$/, '')), one.slice(-40)); }
  assert.deepEqual(['on the', 'for your', 'because', 'Look at', 'in der', 'para el'].map(leans), Array(6).fill(true)); assert.deepEqual(['the server', 'it is done', 'two hundred times'].map(leans), [false, false, false]);
});
test('a long number and a long line are named, not read', () => {
  const said = (text) => toSpeech(text, true).sentences.join(' ');
  assert.equal(said(`The hash is ${'a1b2'.repeat(60)} and that is it.`), 'The hash is a long line and that is it.');
  assert.equal(said(`Pi is 3.${'1415926535'.repeat(5)}, about.`), 'Pi is a long number, about.');
  assert.equal(said(`Your number is ${'4'.repeat(40)}.`), `Your number is ${'4'.repeat(40)}.`, 'forty digits are still read');
  assert.equal(said(`Your number is ${'4'.repeat(41)}.`), 'Your number is a long number.');
  assert.equal(said(`It is ${'x'.repeat(200)} and fine.`).includes('long line'), false);
  assert.equal(said(`${'x'.repeat(201)} is not.`), 'A long line is not.');
  assert.match(said('今日は晴れです'.repeat(40) + '。'), /^今日は晴れです今日は/, 'a language without spaces is not a long line');
  assert.match(forEar(said(`See https://example.org/${'a'.repeat(300)} now.`)).say, /the link in the chat/, 'an address is said the way every address is');
});

test('what was shortened still says where it ends', () => {
  const text = `The key is ${'9f'.repeat(150)}. Keep it. Bye now.`, said = toSpeech(text, true);
  assert.deepEqual(said.ends.map((to) => text.slice(0, to).split(' ').at(-1)), [`${'9f'.repeat(150)}.`, 'it.', 'now.']);
});

test('nothing in an answer holds the phone up', () => {
  const n = 20000, fill = (one) => one.repeat(Math.ceil(n / one.length)).slice(0, n);
  const worst = { time: 0, what: '' };
  for (const one of ['[', '`', '`a', '<', 'https://', '.', '. ', 'a. ', 'A. ', '- ', '-\n', '- a\n', ' ', '\n', '1. ', '*', '** ', '_a ', 'a', 'a ', '7', '7 ', '[a](', '[a](b) ', '|', '|a|\n', ',', '晴', '```\n', '(', '"', '> ', '# ', 'www.', '&', '~', '1.'])
    for (const last of [false, true]) {
      const from = process.cpuUsage(), { sentences, ends } = toSpeech(fill(one), last), time = process.cpuUsage(from).user / 1000;
      assert.equal(sentences.length, ends.length, one);
      if (time > worst.time) Object.assign(worst, { time, what: one });
    }
  assert.ok(worst.time < 100, `${JSON.stringify(worst.what)} takes ${worst.time.toFixed(0)} ms`);
});

test('more than a voice takes at once is cut at a word, and the person hears where the rest is', () => {
  assert.equal(fit('Short.'), 'Short.');
  const long = fit(`${'every single word counts, '.repeat(40)}`);
  assert.ok(long.length <= MAX.say, `${long.length}`);
  assert.ok(long.endsWith(`every single word. ${LINES.rest}`), long.slice(-60));
  assert.ok(fit('晴'.repeat(2000)).length <= MAX.say);
  assert.equal(fit('a'.repeat(MAX.say)).length, MAX.say);
});
