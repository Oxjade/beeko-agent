// Searching from the phone to an answer with its sources: choosing a search, a wrong key, comparing prices, opening a source.
// The AI, the search services and the websites are pretend. The sites answer on an address of their own, so that their names stand there without a port.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { isPublic } from '../../src/web.js';

export const about = 'searching the web: choosing a search, a comparison with its sources, a search that is down';

const NET = `127.${100 + (process.pid % 100)}.${Math.floor(process.pid / 100) % 250}.7`;
const net = {
  resolve: (host, options, done) => (/\.(test|example)$/.test(host) ? done(null, [{ address: NET, family: 4 }]) : done(Object.assign(new Error(`${host} is not there`), { code: 'ENOTFOUND' }))),
  allowed: (ip) => ip === NET || isPublic(ip), plain: true,
};
export const options = { hub: { net, browser: { program: 'none', search: { pause: 0, usual: ['http://127.0.0.1:1'] } } }, phone: { viewport: { width: Number(process.env.WIDE) || 390, height: Number(process.env.HIGH) || 844 } } };

const PRICES = { 'fernhost.example': ['Fernhost', 'Cloud 4', '4.75', '2 processors, 4 GB memory, 40 GB disk. Billed by the year.'], 'pebblecloud.example': ['Pebble Cloud', 'P4', '5.90', '2 processors, 4 GB memory, 80 GB disk. Leave each month.'], 'northbeam.example': ['Northbeam', 'Beam M', '6.40', '3 processors, 4 GB memory, 60 GB disk. Leave each month.'] };
async function serve(host, port, answer) {
  const asked = [], server = createServer((request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`); asked.push({ url, headers: request.headers });
    const { status = 200, body, type = 'text/html' } = answer(url, request) ?? { status: 404, body: 'Not found' };
    response.writeHead(status, { 'content-type': type }).end(body);
  });
  await new Promise((done, fail) => server.once('error', fail).listen(port, host, done));
  return { asked, port: server.address().port, close() { server.closeAllConnections(); server.close(); } };
}

const PRIVATE = 'Ada Stone, Elm Street 5, visa 4111 1111 1111 1111';

export default async function search(t) {
  const { page, ai, hub, here } = t, sites = await serve(NET, 80, (url) => {
    const [name, plan, price, more] = PRICES[url.hostname] ?? [];
    return name && { body: `<title>${name}, prices</title><main><h1>${name}</h1><h2>${plan}</h2><p>USD ${price} a month. ${more}</p></main>` };
  });
  let down = false;
  const home = await serve('127.0.0.1', 0, () => (down ? { status: 200, type: 'application/json', body: JSON.stringify({ results: [], unresponsive_engines: [['google', 'too many requests'], ['bing', 'timeout']] }) }
    : { type: 'application/json', body: JSON.stringify({ results: Object.entries(PRICES).map(([host, [name, , price]]) => ({ title: `${name}: virtual servers`, url: `http://${host}/prices`, content: `Servers from USD ${price}.` })) }) }));
  const brave = await serve(NET, 0, (url, { headers }) => (headers['x-subscription-token'] === 'good-key' ? { type: 'application/json', body: '{"web":{"results":[]}}' } : { status: 401, type: 'application/json', body: '{}' }));
  const at = (host) => `http://${host}/prices`, find = (words) => ({ calls: [['search_web', { words }]], text: 'I look for prices now.' }), read = { calls: Object.keys(PRICES).map((host) => ['read_page', { url: at(host) }]) };
  const answer = `The three cheapest with 4 GB of memory, per month:\n\n- Fernhost Cloud 4: USD 4.75, only by the year (${at('fernhost.example')})\n- Pebble Cloud P4: USD 5.90 (${at('pebblecloud.example')})\n- Northbeam Beam M: USD 6.40 (${at('northbeam.example')})\n\nPebble Cloud is the cheapest that you can leave each month.`;
  const cards = [], outcomes = [], pause = (ms) => page.waitForTimeout(ms), asked = () => home.asked.map(({ url }) => url.searchParams.get('q'));
  hub.hub.onSent = (message) => { if (message.type === 'ask') cards.push(message.card); if (message.type === 'asked') outcomes.push(message.outcome); };
  const radio = (name) => here.getByRole('radio', { name }), title = (words) => here.getByRole('heading', { name: words }), quiet = () => page.waitForFunction(() => !document.querySelector('.place.sheet, .sheet:not([inert])'));
  const answered = async (words) => { await here.getByText(words, { exact: false }).last().waitFor(); await here.locator('.acts').last().waitFor(); };
  try {
    await t.pair();
    await page.evaluate(() => { window.opened = []; window.open = (url) => { window.opened.push(url); return null; }; });

    // ---- Nothing is chosen yet: one sheet, every way with its sentence, and no as an answer ----
    ai.script.push(find('cheapest VPS 4 GB memory price'), read, { text: answer, every: 15 });
    await t.say('Compare the three cheapest VPS with 4 GB, with the source of each price.');
    await title('How should Beeko search?').waitFor();
    for (const words of ['Free. You run it yourself and enter its address.', 'Needs an account at Brave.', 'Free, and nothing to set up. It may stop answering when you search a lot.']) await here.getByText(words, { exact: false }).waitFor();
    assert.equal(await here.getByLabel('Another answer').count(), 0);
    assert.equal(await t.button("Not now").count(), 1);
    if (options.phone.viewport.height > 800) assert.equal(await page.evaluate(() => document.querySelector('.asking .card-matter').matches('.scroll, .more-down')), false, 'all of it stands there without scrolling');
    assert.equal(asked().length, 0, 'nothing went anywhere before the choice');
    await pause(1500); await t.shot('choose');
    await radio('Your own SearXNG').check({ force: true });
    await t.button('Let Beeko set it up').waitFor(); await pause(700); await t.shot('choose-searxng');

    // ---- No address, a wrong one, and then the right one. The work goes on by itself ----
    await t.button('Check and save').click();
    await here.getByText('There is no SearXNG on Test PC in its usual place. Enter its address.').waitFor();
    await t.field('Address of your SearXNG').fill('127.0.0.1:9');
    await pause(1500); await t.button('Check and save').click();
    await here.getByText('127.0.0.1 did not answer.').waitFor();
    await pause(700); await t.shot('choose-wrong');
    await t.field('Address of your SearXNG').fill(`127.0.0.1:${home.port}`);
    await pause(1500); await t.button('Check and save').click();
    await page.getByText('Beeko searches with your own SearXNG now.').first().waitFor();
    assert.equal(await here.getByText('Answered on another phone.').count(), 0, 'it was this phone');
    await answered('Pebble Cloud is the cheapest');
    assert.equal(cards.length, 1);
    assert.deepEqual(asked(), ['weather', 'cheapest VPS 4 GB memory price']);

    // ---- The answer with its sources, and one of them opened ----
    const line = here.locator('.itself .did').last();
    assert.match(await line.innerText(), /^3 sources/);
    await pause(1800); await t.shot('answer');
    await line.click(); await pause(900); await t.shot('sources');
    const rows = here.locator('.sources').last().locator('li');
    assert.deepEqual((await rows.allInnerTexts()).map((text) => text.split('\n').filter(Boolean)), Object.entries(PRICES).map(([host, [name]]) => [`${name}, prices`, `${host}/prices`]));
    await rows.nth(1).locator('a').click();
    assert.deepEqual(await page.evaluate(() => window.opened), [at('pebblecloud.example')]);

    // ---- An AI that names a wrong price, and a page that it never opened ----
    const wrong = answer.replace('USD 6.40', 'USD 5.40').replace(at('fernhost.example'), 'http://tinyhost.example/deals');
    ai.script.push(find('VPS 4 GB prices'), read, { text: wrong }, { text: 'OK' });
    await t.say('Look once more, please.');
    await here.getByText('3 sources, 2 to check').waitFor();
    await here.getByText('look at this yourself: USD 5.40 does not stand on northbeam.example.', { exact: false }).first().waitFor();
    await here.locator('.itself .did').last().click(); await pause(1200);
    await here.locator('.sources').last().getByText('USD 5.40 does not stand on this page.').waitFor();
    await here.locator('.sources').last().getByText('I did not open this page.').waitFor();
    await here.locator('.sources').last().scrollIntoViewIfNeeded(); await t.shot('sources-doubt');
    await here.locator('.sources').last().locator('li').first().locator('a').click(); // Nobody opened that one, so its address is shown first.
    await title('Open tinyhost.example?').waitFor(); await pause(600); await t.button("Cancel").click(); await quiet();
    assert.equal((await page.evaluate(() => window.opened)).length, 1);

    // ---- Private words: a card shows them, and a no keeps them here ----
    const before = asked().length;
    ai.script.push({ calls: [['search_web', { words: PRIVATE }]] }, { text: 'I did not search for that.' });
    await t.say('Is there anything new?');
    await title('Search for these words?').waitFor();
    await here.getByText(PRIVATE).last().waitFor(); await here.getByText('They go to your SearXNG.').waitFor();
    await here.getByText('They hold a street with a number and a long number. You did not write that in this chat.', { exact: false }).waitFor();
    await pause(1500); await t.shot('private');
    await t.button("Deny").click();
    await t.button('Skip').click();
    await answered('I did not search for that.');
    assert.equal(asked().length, before, 'nothing of it went out');

    // ---- The search is down: it is asked once, and the same one tried again goes on ----
    down = true;
    ai.script.push(find('prices again'), { text: 'The prices are the same.' });
    await quiet(); await t.say('And now?');
    await title('How should Beeko search?').waitFor();
    await here.getByText('Your SearXNG got no answer from its own sources: google, bing.').waitFor();
    assert.equal(await radio('Your own SearXNG').isChecked(), true);
    await pause(1500); await t.shot('down');
    down = false;
    await t.button('Check and save').click();
    await answered('The prices are the same.');
    down = true;
    ai.script.push(find('prices once more'), { text: 'The search did not answer, so I have nothing new.' });
    await quiet(); await t.say('Once more?');
    await title('How should Beeko search?').waitFor(); await pause(1500);
    await t.button("Not now").click();
    await answered('The search did not answer, so I have nothing new.');
    assert.equal(ai.script.length, 0);

    // ---- Opened again, the app still knows where the answers came from ----
    await page.reload(); await t.at('chat');
    await here.getByText('3 sources, 2 to check').waitFor();

    // ---- Another search under Connections: a key that is wrong, and one that is right ----
    hub.parts.browser.search.bases = { brave: `http://${NET}:${brave.port}/web` };
    await t.button('Menu').click(); await t.button('Connections').click(); await t.at('connections');
    await here.getByRole('button', { name: /^Search/ }).click();
    await title('How should Beeko search?').waitFor(); await t.button('Stop searching').waitFor();
    assert.equal(await radio('Your own SearXNG').isChecked(), true);
    await radio('Brave').check({ force: true });
    await t.field('Key from Brave').fill('bad-key'); await t.button('Check and save').click();
    await here.getByText('That key was not accepted.').waitFor(); await pause(700); await t.shot('key-wrong');
    await t.field('Key from Brave').fill('good-key'); await t.button('Check and save').click();
    await page.getByText('Beeko searches with Brave now.').first().waitFor(); await pause(900); await t.shot('connections');
    await here.getByRole('button', { name: /^Search.*Brave/ }).waitFor();
    assert.deepEqual(brave.asked.map(({ headers }) => headers['x-subscription-token']), ['bad-key', 'good-key']);
  } finally { sites.close(); home.close(); brave.close(); }
}
