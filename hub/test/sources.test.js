// The pages behind an answer: written down by code, so an AI that names a page it never opened, or a price that is not on it, is seen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkToPhone } from '../../app/test/shapes.js';
import { keepPages, priceDoubts, sourcesOf } from '../src/browser/sources.js';
import { fakeAI, fakeSite, readyPhone, startHub } from './helpers.js';

const PAGES = { 'https://fern.example/prices': 'Fern - https://fern.example/prices\n\nCloud 4: 4 GB of memory, 80 GB of disk, USD 4.75 a month, paid by the year.', 'https://www.pebble.example/vps/': 'Pebble - https://www.pebble.example/vps/\n\nP4: 4 GB\n | 5 | 90 | EUR a month. Setup 1.234,50 EUR.' };
/** A run as it is at its end. */
function run(text, { read = Object.keys(PAGES), found = [], said = ['Compare them'], rows = [], job } = {}) {
  const one = { id: 'now', room: 'main', job, message: { text }, said, request: [], written: new Set(), pages: [], parts: { log: { rows: () => rows } } };
  for (const url of read) keepPages(one, [{ url }], PAGES[url] ?? `Page - ${url}\n\nNothing about money.`);
  keepPages(one, found.map(([url, title, text_]) => ({ url, title, text: `${title}\n${text_}`, how: 'found' })), '');
  return one;
}
const short = (sources) => sources.map(({ url, how, doubts }) => [url.replace('https://', ''), how, ...(doubts ? [doubts.join()] : [])]);

test('the pages that the answer names come first, in its order, and then what was read besides', () => {
  const answer = 'Pebble costs 5,90 EUR (https://pebble.example/vps) and Fern is cheaper.';
  assert.deepEqual(sourcesOf(run(answer)), [{ url: 'https://www.pebble.example/vps/', title: 'Pebble', how: 'read' }, { url: 'https://fern.example/prices', title: 'Fern', how: 'also' }]);
  assert.deepEqual(short(sourcesOf(run('Fern is cheaper.'))), [['fern.example/prices', 'read'], ['www.pebble.example/vps/', 'read']], 'An answer that names nothing still shows what was read');
  assert.deepEqual(short(sourcesOf(run('See fern.example/prices, and pebble.example.'))), [['fern.example/prices', 'read'], ['www.pebble.example/vps/', 'read']], 'Named without https');
  assert.deepEqual(sourcesOf(run('Hello.', { read: [] })), []);
  assert.deepEqual(sourcesOf(run('Jellyfin runs at https://media.example/ now.', { read: [] })), [], 'An address is no source when nothing was looked up');
});
test('a page that nobody opened is named as such', () => {
  const found = [['https://north.example/plans?id=2', 'Northbeam', 'From USD 6.40']];
  assert.deepEqual(short(sourcesOf(run('Fern (https://fern.example/prices?utm_source=x), Northbeam USD 6.40 (https://north.example/plans?id=2), Other (https://other.example/a).', { read: ['https://fern.example/prices'], found }))),
    [['fern.example/prices', 'read'], ['north.example/plans?id=2', 'found'], ['other.example/a', 'none']]);
  assert.deepEqual(short(sourcesOf(run('It runs at http://192.168.1.10:8096 and http://atlas.local/. See https://fern.example/prices.', { read: ['https://fern.example/prices'] }))), [['fern.example/prices', 'read']], 'The own network is no source');
  const many = Array.from({ length: 40 }, (_, i) => `https://n${i}.example/`);
  assert.equal(sourcesOf(run(many.join(' '), { read: many })).length, 12);
});
test('a page from an earlier answer of this chat is known, and read again is read', () => {
  const rows = [{ run: 'before', json: { text: PAGES['https://fern.example/prices'], pages: [{ url: 'https://fern.example/prices', title: 'Fern', how: 'read' }] } }];
  assert.deepEqual(sourcesOf(run('USD 4.75, as https://fern.example/prices says.', { read: [], rows })), [{ url: 'https://fern.example/prices', title: 'Fern', how: 'before' }]);
  assert.deepEqual(short(sourcesOf(run('USD 4.75, as https://fern.example/prices says.', { read: ['https://fern.example/prices'], rows }))), [['fern.example/prices', 'read']]);
});

const doubts = (text, more) => priceDoubts(run(text, more));
const F = '(https://fern.example/prices)', P = '(https://pebble.example/vps)';
test('a price that does not stand on the page beside it is seen, in a list, a table and a sentence', () => {
  assert.deepEqual(doubts(`- Fern: USD 3.75 ${F}\n- Pebble: EUR 5.90 ${P}`), ['USD 3.75 does not stand on fern.example']);
  assert.deepEqual(doubts(`| Name | Price | Source |\n|---|---|---|\n| Fern | $4.75 | ${F} |\n| Pebble | €5.09 | ${P} |`), ['€5.09 does not stand on pebble.example']);
  assert.deepEqual(doubts(`Fern costs 4.75 dollars. ${F}\n\nPebble costs 6 euros. ${P}`), ['6 euros does not stand on pebble.example']);
  assert.deepEqual(doubts(`1. **Fern**\n   Price: USD 9.99\n   Source: https://fern.example/prices\n2. **Pebble**\n   Price: 5,90 €\n   Source: https://pebble.example/vps`), ['USD 9.99 does not stand on fern.example']);
  assert.deepEqual(sourcesOf(run(`Fern: USD 3.75 ${F}`, { read: ['https://fern.example/prices'] }))[0].doubts, ['USD 3.75']);
});
test('prices that are right in another spelling, counted, rounded in words or said by the person are no doubt', () => {
  for (const text of [`USD 4.75 ${F}`, `4,75 $ ${F}`, `US$4.75 ${F}`, `5,90 € ${P}`, `EUR 5.90 ${P}`, `setup 1,234.50 euros ${P}`, `1 234,50 € ${P}`, `USD 57 a year ${F}`, `about USD 5 ${F}`, `less than 10 dollars ${F}`, `80 GB, version 24.04, 99.90 % ${F}`,
    `Fern USD 4.75 ${F}, Pebble EUR 5.90 ${P}, so 1.15 dollars less`]) assert.deepEqual(doubts(text), [], text);
  assert.deepEqual(doubts(`It stays under your USD 20 ${F}`, { said: ['At most 20 dollars'] }), []);
  assert.deepEqual(doubts('Fern costs USD 9.99.'), [], 'Without a page beside it nobody can tell');
});
test('a price and its tax that stand beside each other on the page may be added up, two far ones may not', () => {
  const cap = run(`Cap costs 95 EUR with tax ${F}`), far = run(`Cap costs 95 EUR ${F}`);
  keepPages(cap, [{ url: 'https://fern.example/prices' }], 'Double room 84 EUR a night plus 11 EUR tax.');
  keepPages(far, [{ url: 'https://fern.example/prices' }], `Double room 84 EUR.${' More about the house.'.repeat(20)} Breakfast 11 EUR.`);
  assert.deepEqual([priceDoubts(cap), priceDoubts(far)], [[], ['95 EUR does not stand on fern.example']]);
});
test('a page that is made to be slow does not hold up the end of an answer', () => {
  const nasty = `${'1.'.repeat(80_000)} ${'9 '.repeat(50_000)} ${'$1 '.repeat(45_000)}`, one = run(`USD 3.75 ${F} ${'a.b/'.repeat(5000)} ${'| '.repeat(3000)}`, { read: ['https://fern.example/prices'] });
  keepPages(one, [{ url: 'https://fern.example/prices' }], nasty);
  const from = performance.now(); sourcesOf(one); priceDoubts(one);
  assert.ok(performance.now() - from < 3000, `${performance.now() - from} ms`);
});

// ---- From the phone ----

test('an AI that names a wrong price is asked once, and what stays wrong is written on the phone', async (t) => {
  const ai = await fakeAI(), sites = await fakeSite({ '/prices': { body: '<title>Fern</title><p>4 GB for USD 4.75</p>' } }), w = await startHub(), one = await readyPhone(w, ai);
  t.after(() => { one.close(); w.close(); ai.close(); sites.close(); });
  const url = sites.at('fern.test', '/prices'), ask = async (...turns) => { ai.script.push({ calls: [['read_page', { url }]] }, ...turns); one.say(`What does it cost? ${url}`); const { message } = await one.until('done', (it) => it.message.role === 'assistant'); checkToPhone({ type: 'done', message }); return message; };
  const right = await ask({ text: `It costs USD 3.75 (${url}).` }, { text: `CHANGED\nIt costs USD 4.75 (${url}).` });
  assert.match(JSON.stringify(ai.calls.at(-1).body.messages.at(-1)), /USD 3\.75 does not stand on fern\.test/);
  assert.deepEqual([right.text, right.check.text, right.sources], [`It costs USD 4.75 (${url}).`, 'I found a mistake in my answer and put it right.', [{ url, title: 'Fern', how: 'read' }]]);
  const wrong = await ask({ text: `It costs USD 3.75 (${url}).` }, { text: 'OK' });
  assert.equal(wrong.check.state, 'failed');
  assert.match(wrong.check.text, /look at this yourself: USD 3\.75 does not stand on fern\.test/);
  assert.deepEqual(wrong.sources, [{ url, title: 'Fern', how: 'read', doubts: ['USD 3.75'] }]);
  const calls = ai.calls.length, fine = await ask({ text: `It costs USD 4.75 (${url}).` });
  assert.deepEqual([fine.check, ai.calls.length - calls], [undefined, 2], 'Without a doubt nothing is asked again');
});
test('what a helper has read counts for the answer, and a schedule brings its sources into the chat', async (t) => {
  const ai = await fakeAI(), sites = await fakeSite({ '/prices': { body: '<title>Fern</title><p>4 GB for USD 4.75</p>' } }), w = await startHub(), one = await readyPhone(w, ai);
  t.after(() => { one.close(); w.close(); ai.close(); sites.close(); });
  const url = sites.at('fern.test', '/prices');
  ai.script.push({ calls: [['read_page', { url }]] }, { text: `USD 4.75 (${url})` });
  w.parts.schedule.add({ kind: 'task', name: 'Prices', what: `Look at ${url}`, at: '09:00', days: ['weekdays'] });
  one.send({ type: 'setJob', id: w.parts.schedule.list()[0].id, runNow: true });
  assert.deepEqual((await one.until('done', (it) => it.message.from)).message.sources, [{ url, title: 'Fern', how: 'read' }]);

  /** The helper that has the page reads it, the other one has nothing to do. */
  const helps = ({ messages }) => {
    const asked = messages.findLast(({ role }) => role === 'user').content, done = messages.at(-1).role === 'tool';
    if (/before this is closed/.test(asked)) return { text: 'OK' };
    if (/Compare both/.test(asked)) return done ? { text: `Fern costs USD 3.75 (${url}).` } : { calls: [['helpers', { parts: [`Read ${url}`, 'Say good morning'] }]] };
    return /good morning/.test(asked) ? { text: 'Good morning.' } : done ? { text: 'The price is on the page.' } : { calls: [['read_page', { url }]] };
  };
  ai.script.push(...Array(9).fill(helps));
  one.say(`Compare both ${url}`);
  assert.deepEqual((await one.until('done', (it) => it.message.role === 'assistant' && !it.message.from)).message.sources, [{ url, title: 'Fern', how: 'read', doubts: ['USD 3.75'] }]);
});
