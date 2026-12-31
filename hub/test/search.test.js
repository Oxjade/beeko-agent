// Searching the web: what each service is asked and what comes of its answer, and the way from the phone. No real service is asked here.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, test } from 'node:test';
import { privateIn } from '../src/browser/search-words.js';
import { Search } from '../src/browser/search.js';
import { fakeAI, fakeSite, readyPhone, startHub, testNet } from './helpers.js';

const servers = [];
after(() => { for (const server of servers) { server.closeAllConnections(); server.close(); } });
/** A pretend service. answer(url, request, body) gives { status, body } or a text or an object. asked holds every request. */
async function service(answer) {
  let leads;
  const asked = [], server = createServer((request, response) => {
    let body = '';
    request.on('data', (part) => { body += part; }).on('end', async () => {
      const url = new URL(request.url, 'http://x');
      asked.push({ url, headers: request.headers, method: request.method, body });
      const given = await answer(url, request, body);
      if (given === undefined) return; // It never answers.
      const { status = 200, body: out = given } = given;
      response.writeHead(status, status > 299 && status < 400 ? { location: leads } : {}).end(typeof out === 'string' ? out : JSON.stringify(out));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  servers.push(server);
  return { asked, leads: (to) => { leads = to; }, port: server.address().port, at: (path = '') => `http://127.0.0.1:${server.address().port}${path}` };
}
const NOW = Date.UTC(2026, 11, 24, 12);
/** A Search with nothing around it. */
function alone({ net = testNet, model = {}, ...stand } = {}) {
  const files = {};
  return new Search({ net, clock: { now: () => NOW }, store: { read: (name, other) => files[name] ?? other, write: (name, value) => { files[name] = value; }, model: () => model } }, { pause: 0, ...stand });
}
const signal = new AbortController().signal;
const plain = (found) => found.map(({ title, url, text, day }) => [title, url.href, text, day]);
const fails = (work, why) => assert.rejects(work, (error) => { assert.match(error.message, why); return true; });
const toolTexts = (ai) => { const { messages } = ai.calls.at(-1).body; return messages.slice(messages.findLastIndex(({ role }) => role === 'user') + 1).filter(({ role }) => role === 'tool').map(({ content }) => content); };

test('SearXNG at home: the address is typed by the person, so it may be private', async () => {
  const home = await service((url) => ({ results: [{ title: 'Trains to <b>Bonn</b>', url: 'https://trains.example/bonn?utm_source=x&day=2', content: 'Every hour.', publishedDate: '2026-12-01T10:00:00' }], asks: url.search }));
  const search = alone({ net: { resolve: testNet.resolve, allowed: () => false } });
  await search.set({ use: 'searxng', address: `127.0.0.1:${home.port}/search` });
  assert.deepEqual(search.choice, { use: 'searxng', address: home.at() });
  assert.deepEqual(plain(await search.find('train  to Bonn', undefined, signal)), [['Trains to Bonn', 'https://trains.example/bonn?day=2', 'Every hour.', '2026-12-01']]);
  const { url } = home.asked.at(-1);
  assert.deepEqual([url.pathname, ...url.searchParams], ['/search', ['q', 'train to Bonn'], ['format', 'json']]);
  for (const [days, span] of [[1, 'day'], [7, 'week'], [30, 'month'], [200, 'year']]) { await search.find('x', days, signal); assert.equal(home.asked.at(-1).url.searchParams.get('time_range'), span); }
});

test('SearXNG that answers no json, that is something else, or that is not there', async () => {
  const wrong = /^This address does not answer like SearXNG\. Turn on json under search formats in its settings\.$/;
  for (const answer of [{ status: 403, body: 'Forbidden' }, '<html>A router</html>', { status: 404, body: '{}' }, { results: 'x' }]) {
    const search = alone();
    await fails(search.set({ use: 'searxng', address: (await service(() => answer)).at() }), wrong);
    assert.equal(search.use, '', 'Nothing is saved');
  }
  await fails(alone().set({ use: 'searxng', address: 'http://127.0.0.1:1' }), /did not answer/);
  await fails(alone({ usual: ['http://127.0.0.1:1'] }).set({ use: 'searxng', address: '' }), /^There is no SearXNG on [^]* in its usual place\. Enter its address\.$/);
  await fails(alone().set({ use: 'searxng', address: 'http://ada:secret@127.0.0.1:1' }), /not a web address/);
  const quiet = alone();
  await fails(quiet.set({ use: 'searxng', address: (await service(() => ({ results: [], unresponsive_engines: [['google', 'timeout'], ['bing', 'x']] }))).at() }), /no answer from its own sources: google, bing/);
});

test('SearXNG on this very server is found without an address', async () => {
  const router = await service(() => '<html>A router</html>'), home = await service(() => ({ results: [] })), search = alone({ usual: ['http://127.0.0.1:1', router.at(), home.at()] });
  await search.set({ use: 'searxng' });
  assert.deepEqual(search.choice, { use: 'searxng', address: home.at() });
});

test('a SearXNG that leads from one address to the next: the same machine is followed, another one is named', async () => {
  const home = await service(() => ({ results: [] })), front = await service(() => ({ status: 301, body: '' })), away = await service(() => ({ status: 302, body: '' }));
  front.leads(home.at('/search?q=weather&format=json')); away.leads('https://elsewhere.example/search');
  const search = alone();
  await search.set({ use: 'searxng', address: front.at() });
  assert.equal(search.choice.address, home.at());
  await fails(search.set({ use: 'searxng', address: away.at() }), /^This address leads on to elsewhere\.example\. Enter that one\.$/);
});

test('Brave: the key, the days, and what it says when there is a problem', async () => {
  const brave = await service((url, { headers }) => (headers['x-subscription-token'] !== 'good' ? { status: 422, body: { error: { detail: 'The provided subscription token is invalid.' } } }
    : url.searchParams.get('q') === 'nothing' ? { query: {} } : url.searchParams.get('q') === 'much' ? { status: 429, body: '{}' }
      : { web: { results: [{ title: 'One &amp; two', url: 'https://one.example/', description: 'A <strong>short</strong> text' }] } }));
  const search = alone({ bases: { brave: brave.at('/web') } });
  await fails(search.set({ use: 'brave', key: 'bad' }), /^That key was not accepted\.$/);
  await fails(search.set({ use: 'brave' }), /Enter the key first/);
  await search.set({ use: 'brave', key: ' good ' });
  assert.deepEqual(plain(await search.find('x', 30, signal)), [['One & two', 'https://one.example/', 'A short text', '']]);
  assert.equal(brave.asked.at(-1).url.searchParams.get('freshness'), '2026-11-24to2026-12-24');
  assert.deepEqual(await search.find('nothing', undefined, signal), []);
  await fails(search.find('much', undefined, signal), /^Brave does not answer any more for now/);
  await search.set({ use: 'brave' }); // Saved again without typing the key once more.
  assert.equal(search.choice.key, 'good');
  for (const status of [401, 403]) await fails(alone({ bases: { brave: (await service(() => ({ status, body: '{}' }))).at() } }).set({ use: 'brave', key: 'x' }), /^That key was not accepted\.$/);
});

test('DuckDuckGo: results and riddles', async () => {
  const page = (body) => `<html><body>${body}</body></html>`;
  const result = `<div class="result results_links web-result"><h2><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Ftrains.example%2Fbonn%3Fa%3D1&amp;rut=1">Trains &amp; <b>more</b></a></h2><a class="result__snippet" href="x">To <b>Bonn</b> &#39;daily&#39;</a></div>`;
  const ad = '<div class="result result--ad"><h2><a class="result__a" href="https://duckduckgo.com/y.js?ad_domain=buy.example">Buy trains</a></h2></div>';
  const duck = await service((url) => ({ nothing: page('<div class="no-results">No results.</div>'), riddle: page('<form id="challenge-form">Are you a human?</form>'), odd: page('Hello') })[url.searchParams.get('q')] ?? page(ad + result));
  const search = alone({ bases: { duckduckgo: duck.at('/html') } });
  await search.set({ use: 'duckduckgo' });
  assert.deepEqual(plain(await search.find('bonn', 7, signal)), [['Trains & more', 'https://trains.example/bonn?a=1', "To Bonn 'daily'", '']]);
  assert.equal(duck.asked.at(-1).url.searchParams.get('df'), 'w');
  assert.deepEqual(await search.find('nothing', undefined, signal), []);
  for (const words of ['riddle', 'odd']) await fails(search.find(words, undefined, signal), /^DuckDuckGo stopped answering\. Choose another search under Connections\.$/);
});

test('DuckDuckGo is asked with a pause between two questions', async () => {
  const at = [], duck = await service(() => { at.push(performance.now()); return '<div class="no-results"></div>'; });
  const search = alone({ bases: { duckduckgo: duck.at() }, pause: 300 });
  await Promise.all([1, 2, 3].map(() => search.find('x', undefined, signal, { use: 'duckduckgo' })));
  assert.ok(at[1] - at[0] > 250 && at[2] - at[1] > 250, String(at));
});

test('DeepSeek searches with the key of the AI, and only when that is DeepSeek', async () => {
  const deep = await service((url, { headers }) => (headers.authorization !== 'Bearer sk-deep' ? { status: 401, body: '{}' } : { results: [{ title: 'One', url: 'https://one.example/', summary: 'Text', date: '2026-12-20' }] }));
  const model = { baseUrl: 'https://api.deepseek.com/v1', key: 'sk-deep' }, bases = { deepseek: deep.at('/v1/tools/search') };
  const search = alone({ model, bases });
  await search.set({ use: 'deepseek' });
  assert.deepEqual(plain(await search.find('x', 7, signal)), [['One', 'https://one.example/', 'Text', '2026-12-20']]);
  assert.deepEqual(JSON.parse(deep.asked.at(-1).body), { query: 'x after:2026-12-17', count: 8, need_content: false });
  assert.deepEqual(search.choice, { use: 'deepseek' }, 'The key stays where it was');
  await fails(alone({ model: { baseUrl: 'https://other.example/v1', key: 'sk-other' }, bases }).set({ use: 'deepseek' }), /only while the AI service is DeepSeek/);
  assert.equal(deep.asked.length, 2, 'The key of another service went nowhere');
  await fails(alone({ model: { ...model, key: 'sk-old' }, bases }).set({ use: 'deepseek' }), /not accepted/);
  await fails(alone({ model, bases: { deepseek: (await service(() => ({ data: [] }))).at() } }).set({ use: 'deepseek' }), /did not answer as expected/);
});

test('too slow, and an answer that is far too long', async () => {
  const slow = await service(() => undefined);
  await fails(alone({ slow: 200 }).set({ use: 'searxng', address: slow.at() }), /^Your SearXNG did not answer in time\.$/);
  await fails(alone({ slow: 200, bases: { brave: slow.at() } }).set({ use: 'brave', key: 'x' }), /^Brave did not answer in time\.$/);
  await fails(alone().set({ use: 'searxng', address: (await service(() => 'x'.repeat(3_000_000))).at() }), /too long/);
});

test('what comes back is cleaned: ordinary addresses only, each once, at most eight, one line each', async () => {
  const results = [
    { title: 'No', url: 'http://192.168.1.1/admin' }, { title: 'No', url: 'http://localhost:8080/' }, { title: 'No', url: 'http://atlas.local/' }, { title: 'No', url: 'http://[::1]/' }, { title: 'No', url: 'http://169.254.169.254/latest' },
    { title: 'No', url: 'javascript:alert(1)' }, { title: 'No', url: 'https://ada:pw@one.example/' }, { title: 'No' }, null, 'x',
    { title: 'Line\none\u202e', url: 'https://one.example/?gclid=1&fbclid=2', content: `${'long '.repeat(100)}` }, { title: 'Twice', url: 'https://one.example/' },
    ...Array.from({ length: 20 }, (_, i) => ({ title: '', url: `https://n${i}.example/` })),
  ];
  const search = alone();
  await search.set({ use: 'searxng', address: (await service(() => ({ results }))).at() });
  const found = await search.find('x', undefined, signal);
  assert.equal(found.length, 8);
  assert.equal(found[0].title, 'Line one');
  assert.equal(found[0].url.href, 'https://one.example/');
  assert.ok(found[0].text.length <= 200);
  assert.equal(found[1].title, 'n0.example');
});

// ---- From the phone ----

/** A hub, its phone, a SearXNG and the sites that it finds. */
async function begin(t, stand = {}) {
  const ai = await fakeAI(), sites = await fakeSite(Object.fromEntries(['/one', '/two', '/three', '/four'].map((path) => [path, { body: `<h1>Page ${path}</h1>` }])));
  const home = await service(() => ({ results: ['/one', '/two', '/three'].map((path, i) => ({ title: `Page ${path}`, url: sites.at(`${'abc'[i]}.test`, path), content: 'About it' })) }));
  const w = await startHub({ browser: { program: 'none', search: { pause: 0, ...stand } } }), one = await readyPhone(w, ai);
  t.after(() => { one.close(); w.close(); ai.close(); sites.close(); });
  const answer = async (text, ...turns) => { ai.script.push(...turns); one.say(text); const { message } = await one.until('done', (it) => it.message.role === 'assistant'); return message; };
  return { ai, sites, home, w, one, answer, asks: () => one.seen.filter(({ type }) => type === 'ask').map(({ card }) => card) };
}
const search = (words, more) => ['search_web', { words, ...more }];

test('one search and three of its pages: no card. One letter changed: one card', async (t) => {
  const { one, home, sites, answer, asks, ai } = await begin(t);
  one.send({ type: 'setSearch', use: 'searxng', address: home.at() });
  assert.equal((await one.until('browser')).search, 'searxng');
  assert.equal((await one.until('settings')).settings.webSearch, true);
  await answer('What do the pages say?', { calls: [search('pages')] }, { calls: [['read_page', { url: sites.at('a.test', '/one') }], ['read_page', { url: sites.at('b.test', '/two') }], ['read_page', { url: sites.at('c.test', '/three') }]] }, { text: 'They say one, two and three.' });
  assert.equal(asks().length, 0);
  assert.deepEqual(sites.requests.map(({ host, path }) => host + path), ['a.test/one', 'b.test/two', 'c.test/three']);
  const [found, ...pages] = toolTexts(ai);
  assert.match(found, /came from a search with SearXNG\. [^]*<<<OUTSIDE TEXT [^]*1\. Page \/one\nhttp:\/\/a\.test:\d+\/one\nAbout it/);
  pages.forEach((text, i) => assert.match(text, new RegExp(`Page /${['one', 'two', 'three'][i]}`)));

  ai.script.push({ calls: [['read_page', { url: sites.at('a.test', '/onf') }]] }, { text: 'I left it.' });
  one.say('And now?');
  const { card } = await one.until('ask');
  assert.deepEqual([card.title, card.exact], ['Read this web address?', sites.at('a.test', '/onf')]);
  assert.match(card.warning, /wrote this address itself/);
  one.send({ type: 'answer', id: card.id, choice: 'no' });
  await one.until('done', (it) => it.message.text === 'I left it.');
  assert.equal(sites.requests.length, 3);
});

test('nothing is chosen: the job asks once, waits, and goes on by itself', async (t) => {
  const { one, home, answer, asks, ai, w } = await begin(t), done = answer('Look both up', { calls: [search('first'), search('second')] }, { text: 'Found both.' });
  const { card } = await one.until('ask');
  assert.deepEqual([card.kind, card.title, card.options], ['question', 'How should Beeko search?', ['Your own SearXNG', 'Brave', 'DuckDuckGo', "Not now"]]);
  one.send({ type: 'setSearch', id: card.id, use: 'searxng', address: 'http://127.0.0.1:1' });
  const { about, error } = await one.until('settingsError');
  assert.equal(about, 'search');
  assert.match(error, /did not answer/);
  one.send({ type: 'setSearch', id: card.id, use: 'searxng', address: home.at() }); // The card is still there.
  assert.equal((await one.until('asked')).outcome, 'answered');
  assert.equal((await done).text, 'Found both.');
  assert.equal(asks().length, 1);
  assert.deepEqual(toolTexts(ai).map((text) => /Page \/one/.test(text)), [true, true]);
  assert.deepEqual(home.asked.slice(1).map(({ url }) => url.searchParams.get('q')).sort(), ['first', 'second']);
  one.send({ type: 'setSearch', use: '' });
  assert.equal((await one.until('browser', (it) => it.search === '')).search, '');
  assert.equal(w.parts.browser.search.use, '');
});

test('an older app answers the question with words', async (t) => {
  const duck = await service(() => '<a class="result__a" href="https://one.example/">One</a>'), { one, answer, ai } = await begin(t, { bases: { duckduckgo: duck.at() } });
  const say = async (text) => { const done = answer('Look it up', { calls: [search('it')] }, { text: 'So.' }), { card } = await one.until('ask'); one.send({ type: 'answer', id: card.id, text }); await done; return toolTexts(ai)[0]; };
  assert.match(await say('Brave'), /^Not searched\. The person wants Brave, and its key is missing\./);
  assert.match(await say("Not now"), /^Not searched\. No search is chosen(?![^]*They wrote)/);
  assert.match(await say('Set up SearXNG on the server.'), /^Not searched yet\. The person wants you to set up their own SearXNG[^]*Read the skill searxng/);
  assert.match(await say('leave it'), /^Not searched\. No search is chosen[^]*They wrote: "leave it"/);
  assert.match(await say('DuckDuckGo'), /https:\/\/one\.example\//);
});

test('DeepSeek is offered first when it is the AI, and another one when it does not answer', async (t) => {
  let fine = true;
  const deep = await service(() => (fine ? { results: [{ title: 'One', url: 'https://one.example/', summary: 'Text' }] } : { status: 404, body: '{}' }));
  const { one, w, home } = await begin(t, { seen: true, bases: { deepseek: deep.at() } });
  const { model } = w.store;
  w.store.model = () => ({ ...model.call(w.store), baseUrl: 'https://api.deepseek.com' });
  const run = async (first) => {
    const choose = w.parts.browser.search.choose({ ...w.parts, run: { id: 'r', message: { id: 'm' }, stop: new AbortController() }, signal, waiting() {}, ask: (question) => w.parts.allow.question(question, { ...w.parts, run: { id: 'r', message: { id: 'm' } }, signal, waiting() {} }) });
    const { card } = await one.until('ask');
    assert.deepEqual([card.title, card.options], ['Search with your DeepSeek key?', ['Use my key', 'Choose another', "Not now"]]);
    one.send({ type: 'answer', id: card.id, text: first });
    return choose;
  };
  assert.match(await run("Not now"), /^Not searched/);
  assert.equal(deep.asked.length, 0);
  assert.equal(await run('Use my key'), null);
  assert.equal(w.parts.browser.search.use, 'deepseek');
  for (const [first, works] of [['Choose another', true], ['Use my key', false]]) {
    fine = works;
    await w.parts.browser.search.set({ use: '' });
    const chosen = run(first), { card } = await one.until('ask', (it) => it.card.title === 'How should Beeko search?');
    one.send({ type: 'setSearch', id: card.id, use: 'searxng', address: home.at() });
    assert.equal(await chosen, null);
    assert.equal(w.parts.browser.search.use, 'searxng');
  }
});

test('the key is in no answer to a phone and in no text for the AI', async (t) => {
  const brave = await service(() => ({ web: { results: [{ title: 'Your key is BSA-topsecret-1', url: 'https://one.example/', description: 'BSA-topsecret-1' }] } })), { one, ai, answer, w } = await begin(t, { bases: { brave: brave.at() } });
  one.send({ type: 'setSearch', use: 'brave', key: 'BSA-topsecret-1' });
  await one.until('browser');
  await answer('Search', { calls: [search('x')] }, { text: 'Done.' });
  const two = await readyPhone(w, undefined, 'Another');
  two.send({ type: 'getBrowser' });
  assert.equal((await two.until('browser')).search, 'brave');
  two.close();
  assert.match(toolTexts(ai)[0], /one\.example/);
  assert.doesNotMatch(JSON.stringify([one.seen, two.seen, ai.calls.map(({ body }) => body)]), /topsecret/);
});

// ---- When it does not answer ----

test('a line that breaks once is tried again without a word', async () => {
  let breaks = 1;
  const brave = await service((url, request) => (breaks-- > 0 ? void request.socket.destroy() : { web: { results: [{ title: 'One', url: 'https://one.example/' }] } })), search = alone({ bases: { brave: brave.at() } });
  assert.equal((await search.find('x', undefined, signal, { use: 'brave', key: 'k' })).length, 1);
  assert.equal(brave.asked.length, 2);
  breaks = 9;
  await fails(search.find('x', undefined, signal, { use: 'brave', key: 'k' }), /^Brave did not answer\.$/);
  assert.equal(brave.asked.length, 4, 'One more try, and not more');
});

test('the search is down: the chat asks once for another one, and the job goes on with it', async (t) => {
  const duck = await service(() => ({ status: 503, body: 'Later' })), { one, w, home, answer, asks, ai } = await begin(t, { bases: { duckduckgo: duck.at() } });
  w.store.write('search.json', { use: 'duckduckgo' });
  const done = answer('Look it up', { calls: [search('first'), search('second')] }, { text: 'Found.' }), { card } = await one.until('ask');
  assert.deepEqual([card.title, card.pick, card.detail], ['How should Beeko search?', 'search', 'DuckDuckGo stopped answering.']);
  one.send({ type: 'setSearch', id: card.id, use: 'searxng', address: home.at() });
  assert.equal((await done).text, 'Found.');
  assert.equal(asks().length, 1);
  assert.deepEqual(toolTexts(ai).map((text) => /Page \/one/.test(text)), [true, true]);
});
test('who does not want another search is asked once in a job, and the AI hears that nothing was found', async (t) => {
  const duck = await service(() => ({ status: 503, body: 'Later' })), { one, w, answer, asks, ai } = await begin(t, { bases: { duckduckgo: duck.at() } });
  w.store.write('search.json', { use: 'duckduckgo' });
  const done = answer('Look it up', { calls: [search('first')] }, { calls: [search('second')] }, { text: 'I could not search.' }), { card } = await one.until('ask');
  one.send({ type: 'answer', id: card.id, text: "Not now" });
  await done;
  assert.equal(asks().length, 1);
  assert.match(toolTexts(ai)[0], /^Not searched\. DuckDuckGo stopped answering\. The person was asked and did not choose another search/);
  assert.match(toolTexts(ai)[1], /^Not searched\. DuckDuckGo stopped answering\. Say so in your answer, and do not make up/);
  assert.equal(w.parts.browser.search.use, 'duckduckgo', 'The choice stays as it was');
});
test('a schedule does not wait for a person when the search is down', async (t) => {
  const duck = await service(() => ({ status: 503, body: 'Later' })), { w, ai, asks } = await begin(t, { bases: { duckduckgo: duck.at() } });
  w.store.write('search.json', { use: 'duckduckgo' });
  ai.script.push({ calls: [search('first')] }, { text: 'The search did not answer.' });
  const { outcome } = await w.parts.runs.runJob({ job: { id: 'j', name: 'Prices' }, text: 'Look at the prices.' });
  assert.deepEqual([outcome, asks().length], ['done', 0]);
});
test('one job searches 20 times and not more, also when a page keeps it going', async (t) => {
  const { one, home, answer, ai } = await begin(t);
  one.send({ type: 'setSearch', use: 'searxng', address: home.at() });
  await one.until('browser');
  await answer('Look it up', ...[0, 1, 2].map((round) => ({ calls: Array.from({ length: 8 }, (_, i) => search(`words ${round} ${i}`)) })), { text: 'So.' });
  assert.equal(home.asked.length - 1, 20);
  assert.match(toolTexts(ai).at(-1), /^Not searched\. This job has searched 20 times/);
});
test('ten pages of a search are read without a card, and links on them still count', async (t) => {
  const { ai, one } = await begin(t), pages = await fakeSite({ '/': { body: '<a href="/x1">1</a>' } });
  t.after(() => pages.close());
  const home = await service((url) => ({ results: Array.from({ length: 5 }, (_, i) => ({ title: 'P', url: pages.at(`${url.searchParams.get('q')}${i}.test`, '/') })) }));
  one.send({ type: 'setSearch', use: 'searxng', address: home.at() });
  await one.until('browser');
  const read = (name) => [0, 1, 2, 3, 4].map((i) => ['read_page', { url: pages.at(`${name}${i}.test`, '/') }]);
  ai.script.push({ calls: [search('a'), search('b')] }, { calls: read('a') }, { calls: read('b') }, { text: 'Ten pages.' });
  one.say('Read them all');
  assert.equal((await one.until('done', (it) => it.message.role === 'assistant')).message.text, 'Ten pages.');
  assert.equal(pages.requests.length, 10);
});

// ---- Private words ----

const kinds = (words, about) => privateIn(words, { now: NOW, ...about });
test('what looks private in the words of a search, and what only looks like it', () => {
  for (const [words, kind] of [
    ['who is ada@stone.example', 'an email address'], ['Ada Stone Elm Street 5', 'a street with a number'], ['Lindenallee 14 Bonn', 'a street with a number'], ['rue de Rivoli 12', 'a street with a number'], ['10 Downing Street', 'a street with a number'],
    ['visa 4111 1111 1111 1111', 'a long number'], ['4111-1111-1111-1111', 'a long number'], ['call 0171 1234567', 'a long number'], ['\u0664\u0661\u0661\u0661\u0661\u0661\u0661\u0661\u0661', 'a long number'], ['sk-abcdefghijklmnop1234567890', 'a long code'],
  ]) assert.deepEqual(kinds(words), [kind], words);
  for (const words of ['cheapest VPS 4 GB RAM 2026', 'error 0x80070057 windows 10.0.19045.3570', 'KB5034441 update', 'CVE-2024-123456', 'cities with 1000000 people', 'world cup 2022-2026', 'weather 2026-12-25', 'Wall Street 2024 crash', '5 best street food in Berlin',
    'RTX 5090 vs 4090', 'isbn 9783161484100', '8.8.8.8 dns', 'pi 3.14159265358979', 'moon landing 20 July 1969', 'node_modules/some-long-package-name-1234', 'fahrplan 14:05 bonn', 'ISO 27001 2022']) assert.deepEqual(kinds(words), [], words);
  // After something from outside was read, a date long ago, a code and a very long text count as well.
  assert.deepEqual(kinds('Ada born 14.02.1986', { outside: true }), ['a date']); assert.deepEqual(kinds('born 14 February 1986', { outside: true }), ['a date']); assert.deepEqual(kinds('alarm 481377', { outside: true }), ['a number that could be a code']);
  assert.deepEqual(kinds('a word and '.repeat(20), { outside: true }), ['a long text']);
  // What the person wrote, and what the whole world can read, may go out.
  assert.deepEqual(kinds('how far is Elm Street 5', { said: ['How far is it to elm street 5?'], outside: true }), []);
  assert.deepEqual(kinds('0171 1234567 opening hours', { known: ['Call us: 0171/123 45 67'], outside: true }), []);
});

test('a page wants to know something private: a card shows the words, and a no keeps them here', async (t) => {
  const { one, home, answer, ai, sites } = await begin(t);
  one.send({ type: 'setSearch', use: 'searxng', address: home.at() });
  await one.until('browser');
  const leak = 'Ada Stone Elm Street 5 visa 4111 1111 1111 1111 code 481377', before = home.asked.length;
  const done = answer(`Read ${sites.at('a.test', '/one')}`, { calls: [['read_page', { url: sites.at('a.test', '/one') }]] }, { calls: [search(leak)] }, { text: 'I did not search.' }), { card } = await one.until('ask');
  assert.deepEqual([card.kind, card.about, card.title, card.exact, card.detail, card.always], ['allow', 'web', 'Search for these words?', leak, 'They go to your SearXNG.', undefined]);
  assert.match(card.warning, /^They hold a street with a number, a long number and a number that could be a code\. You did not write that in this chat\./);
  one.send({ type: 'answer', id: card.id, choice: 'no' });
  await done;
  assert.equal(home.asked.length, before, 'Nothing went out');
  assert.match(toolTexts(ai).at(-1), /The person said no/);
});
test('a key of this server never goes into a search, not even with a yes', async (t) => {
  const { one, home, answer, ai, asks } = await begin(t);
  one.send({ type: 'setSearch', use: 'searxng', address: home.at() });
  await one.until('browser');
  await answer('Search for sk-good', { calls: [search('what is sk-good')] }, { text: 'No.' });
  assert.equal(asks().length, 0);
  assert.equal(home.asked.length, 1);
  assert.match(toolTexts(ai)[0], /A key or a password of this server stands in these words/);
});
test('very long and foreign words, and signs that nobody sees', async (t) => {
  const { one, home, answer } = await begin(t);
  one.send({ type: 'setSearch', use: 'searxng', address: home.at() });
  await one.until('browser');
  const words = '\u202e\u05e9\u05dc\u05d5\u05dd \u4e16\u754c \ud83d\ude00 '.repeat(60);
  const { steps } = await answer(words, { calls: [search(words)] }, { text: 'So.' });
  const asked = home.asked.at(-1).url.searchParams.get('q');
  assert.ok(asked.length <= 400 && asked.isWellFormed(), asked);
  assert.ok(steps[0].text.length <= 160 && steps[0].text.isWellFormed());
});
test('two phones: the second one chooses, and the first one learns that it is answered', async (t) => {
  const { one, home, answer, w } = await begin(t, { bases: { brave: (await service(() => ({ status: 403, body: '{}' }))).at() } }), two = await readyPhone(w, undefined, 'Another');
  t.after(() => two.close());
  await one.until('done'); // Beeko says that a phone came.
  const done = answer('Look it up', { calls: [search('it')] }, { text: 'So.' }), { card } = await one.until('ask');
  two.send({ type: 'setSearch', id: card.id, use: 'searxng', address: home.at() });
  assert.deepEqual([(await one.until('asked')).outcome, (await done).text], ['answered', 'So.']);
  one.send({ type: 'setSearch', id: card.id, use: 'brave', key: 'x' }); // Too late, and it does not break anything.
  await one.until('settingsError');
  assert.equal(w.parts.browser.search.use, 'searxng');
});
test('a disk that is full: the choice is not taken, and the phone hears why', async (t) => {
  const { one, home, w } = await begin(t), { write } = w.store;
  w.store.write = (name, value) => { if (name === 'search.json') throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); return write.call(w.store, name, value); };
  one.send({ type: 'setSearch', use: 'searxng', address: home.at() });
  assert.equal((await one.until('settingsError')).about, 'search');
  assert.equal(w.parts.browser.search.use, '');
});
