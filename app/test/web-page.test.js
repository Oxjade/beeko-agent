// The browser of the server on the phone, and the rows about the web: their words, which picture is drawn, what a keyboard did, and the made-up server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pass } from './still.js';
import { paper } from './paper.js';
import { checkToPhone } from './shapes.js';
import { examples } from './examples/web.js';
import { checkFromPhone } from '../../shared/from-phone.js';

paper();
const { addressOf, framing, keyOf, lettersOf, partsOf, pictures, saysOf, sizing } = await import('../src/live.js');
const { browserSays, openSays, sitesSay } = await import('../src/pages/parts/web.js');
const { searchesFor, searchName, SEARCHES } = await import('../src/search-ways.js');
const { giveBack } = await import('../src/live-back.js');
const { lineOf } = await import('../src/at-browser.js');
const { hears, stories } = await import('../src/demo/web.js');
const { Pretend } = await import('../src/demo.js');
const { createHub } = await import('../src/hub.js');

// ---- The rows ----

test('each state of the browser says what is true, and what can be done now', () => {
  const says = (more) => { const { text, does, line, part, error } = browserSays({ state: 'none', search: '', sites: [], ...more }, 'atlas'); return [text, does, line ?? part ?? error]; };
  assert.deepEqual(says({}), ['Not installed', 'install', undefined]);
  assert.deepEqual(says({ error: 'atlas has 380 MB of memory free, and the browser needs 600.', small: true }), ['Not installed. Not enough memory is free now.', 'room', 'atlas has 380 MB of memory free, and the browser needs 600.'], 'said before 120 MB are loaded, and nothing offers what would only fail');
  assert.deepEqual(says({ error: 'The download was not complete. Try again.' }), ['Not installed. Loading it did not work.', 'install', 'The download was not complete. Try again.']);
  assert.deepEqual(says({ state: 'loading', have: 42, of: 120 }), ['Loading, 42 of 120 MB', 'stop', 0.35]);
  assert.deepEqual(says({ state: 'loading' }), ['Loading', 'stop', 0], 'before the first number');
  assert.deepEqual(says({ state: 'ready' }), ['Ready', 'remove', undefined]);
  assert.deepEqual(says({ state: 'ready', newer: true }), ['Ready', 'update', undefined]);
  assert.deepEqual(says({ state: 'old', line: 'sudo beeko browser' }), ['One line is missing on atlas.', 'copy', 'sudo beeko browser']);
  assert.deepEqual(says({ state: 'old', error: 'With Docker, the browser is a container of its own. Start it on the server:', line: 'docker compose --profile browser up -d' }), ['With Docker, the browser is a container of its own. Start it on the server.', 'copy', 'docker compose --profile browser up -d']);
  assert.deepEqual(says({ state: 'old', error: 'It does not start on atlas. This line shows why:', line: 'docker compose logs --tail 20 browser' }), ['It does not start on atlas. This line shows why.', 'read', 'docker compose logs --tail 20 browser'], 'a line that repairs nothing');
  const small = 'atlas has 380 MB of memory free, and the browser needs 600. Searching and reading still work.';
  assert.deepEqual(says({ state: 'old', error: small }), [small, 'look', undefined]);
});

test('every example of the server fits, and each one has words', () => {
  for (const message of examples) {
    checkToPhone(message);
    if (message.type === 'browser') assert.ok(browserSays(message, 'atlas').text);
  }
});

test('the row that leads back is there only while something is open', () => {
  assert.equal(openSays(undefined), null);
  assert.equal(openSays({ state: 'closed' }), null);
  assert.deepEqual(openSays({ state: 'asks', site: 'shop.example', why: 'Sign in, please.' }), { title: 'The browser waits for you', text: 'Sign in, please. The page is shop.example.' });
  assert.equal(openSays({ state: 'open', site: 'shop.example' }).text, 'shop.example. Beeko has it back after 5 minutes.');
  assert.deepEqual(openSays({ state: 'open', site: 'shop.example', by: "Ada's Pixel" }), { title: 'The browser is open', text: "Ada's Pixel has it.", away: true });
  assert.deepEqual(openSays({ state: 'works', site: 'shop.example' }), { title: 'Beeko is on a website', text: 'shop.example. You can look on and take over.' });
});

test('the line in the chat says who has the browser, and stays as long as that is so', () => {
  const says = (live) => { const { title, text, go = '' } = lineOf(live, 'Beeko') ?? {}; return [title, text, go]; };
  for (const live of [undefined, { state: 'closed', why: 'Beeko has it back.' }]) assert.equal(lineOf(live, 'Beeko'), null);
  assert.deepEqual(says({ state: 'works', site: 'shop.example', why: 'Fills in the form' }), ['Beeko is on shop.example', 'Fills in the form', 'Watch']);
  assert.deepEqual(says({ state: 'asks', site: 'shop.example', why: 'Sign in, please.' }), ['The browser waits for you at shop.example', 'Sign in, please.', 'Open']);
  assert.deepEqual(says({ state: 'open', site: 'shop.example' }), ['You have the browser at shop.example', 'Beeko waits until you give it back.', 'Open']);
  assert.deepEqual(says({ state: 'open', site: 'shop.example', by: "Ada's Pixel" }), ["Ada's Pixel has the browser", 'shop.example', '']);
});

test('the group about the web prints no "false", and each line for the server has its button', async () => {
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };
  Object.getPrototypeOf(globalThis.document.createElement('i')).closest ??= () => null; // Nothing scrolls here.
  const { rows } = await import('../src/pages/parts/web.js');
  const state = { last: { browser: { type: 'browser', state: 'old', line: 'sudo beeko browser', search: '', sites: ['shop.example'] } }, link: 'online', cards: [] }, heard = [];
  const hub = { state, tell: () => true, change: async () => ({ ok: true }), follow(pick, fn) { let was = pick(state); heard.push(() => { const now = pick(state); if (now !== was) fn(was = now); }); fn(was); return () => {}; } };
  const [whole] = rows({ hub, name: 'Beeko', called: () => 'atlas', device: {}, go() {}, toast() {}, announce() {} }, { keep() {} });
  const words = () => whole.textContent, tell = (browser) => { state.last = { ...state.last, browser: { ...state.last.browser, ...browser } }; heard.forEach((look) => look()); };
  assert.doesNotMatch(words(), /false|null|undefined/);
  assert.match(words(), /sudo beeko browserCopy/);
  tell({ line: 'docker compose logs --tail 20 browser', error: 'It does not start.' });
  assert.match(words(), /--tail 20 browserCopyLook again/, 'the other kind of line has the button too');
  tell({ sites: ['shop.example', 'mail.example'] });
  assert.doesNotMatch(words(), /false/);
});

test('after a new sign-in the person says whether it lasts, and nothing is given back before that', () => {
  const sent = [], toasts = [], shown = [], send = (message) => { sent.push(message); return true; };
  const app = { name: 'Beeko', toast: (text) => toasts.push(text), sheet: (given) => { const sheet = { given, close(why) { this.why = why; } }; shown.push(sheet); return sheet; } };
  assert.equal(giveBack(app, { state: 'open', site: 'shop.example' }, send), undefined);
  assert.deepEqual([sent.splice(0), shown.length], [[{ type: 'browserBack' }], 0], 'nobody signed in, so nothing is asked');
  for (const [i, stay] of [[1, true], [2, false]]) {
    const sheet = giveBack(app, { state: 'open', site: 'shop.example', signs: 'shop.example' }, send);
    assert.deepEqual([sheet.given.title, sent.length], ['Stay signed in at shop.example?', 0]);
    sheet.given.children[i].heard.click?.({}) ?? sheet.given.children[i].onclick?.({});
    assert.deepEqual([sent.splice(0), sheet.why], [[{ type: 'browserBack', stay }], 'done']);
    assert.ok(checkFromPhone({ type: 'browserBack', stay })?.message);
  }
  assert.deepEqual(toasts.splice(0), ['Beeko stays signed in at shop.example.', 'Beeko signs out at shop.example when the browser closes.']);
  giveBack(app, { signs: 'shop.example' }, () => false).given.children[1].heard.click?.({});
  assert.deepEqual(toasts, [], 'without a line nothing was given back, so nothing is said');
});

test('DeepSeek is offered only to somebody who thinks with it', () => {
  const names = (...of) => searchesFor(...of).map(([value]) => value);
  assert.deepEqual(names({ baseUrl: 'https://api.deepseek.com/v1' }), ['duckduckgo', 'deepseek', 'searxng', 'brave']);
  for (const baseUrl of ['http://127.0.0.1:11434/v1', 'https://api.deepseek.com.evil.example', '', undefined]) assert.deepEqual(names({ baseUrl }), ['duckduckgo', 'searxng', 'brave'], String(baseUrl));
  assert.deepEqual(names({ baseUrl: 'http://127.0.0.1:11434/v1' }, 'deepseek')[1], 'deepseek', 'the one that is in use is always there');
  for (const [value, name] of SEARCHES) { assert.equal(searchName(value), name); assert.ok(checkFromPhone({ type: 'setSearch', use: value })?.message, value); }
  assert.deepEqual([searchName(''), searchName('tavily')], ['Not set up', 'Tavily']);
});
test('the sites of a long list', () => { assert.deepEqual([sitesSay([]), sitesSay(['a.example']), sitesSay(['a.example', 'b.example', 'c.example'])], ['', 'a.example', 'a.example and 2 more']); });

// ---- The address ----

test('the whole name of the site is shown, and it is the one that the browser is really at', () => {
  const of = (address, site) => { const { name, rest, lock } = addressOf({ address, site }); return [name, rest, lock]; };
  assert.deepEqual(of('https://shop.example/login?next=/orders#a'), ['shop.example', '/login?next=/orders#a', true]);
  assert.deepEqual(of('https://shop.example/'), ['shop.example', '', true]);
  assert.deepEqual(of('http://shop.example:8080/basket'), ['shop.example:8080', '/basket', false], 'another port is another program');
  assert.deepEqual(of('https://paypal.com@evil.example/paypal.com'), ['evil.example', '/paypal.com', true], 'what stands before the @ is no site');
  assert.deepEqual(of('https://shоp.example/'), ['xn--shp-ted.example', '', true], 'a letter that only looks like an o');
  assert.deepEqual(of('data:text/html,https://shop.example'), ['data:', 'text/html,https://shop.example', false]);
  assert.deepEqual(of(undefined, 'shop.example'), ['shop.example', '', null], 'without an address nobody knows whether the line is encrypted');
  assert.deepEqual(of(undefined, undefined), ['', '', null]);
});

// ---- The states of the page ----

test('each state of the page has its words, and only a free picture has none', () => {
  const base = { online: true, live: null, error: '', shown: false, server: 'atlas', start: 'atlas', name: 'Beeko' }, says = (more) => { const { kind, title, text } = saysOf({ ...base, ...more }) ?? {}; return [kind, title, text].filter(Boolean); };
  const open = { state: 'open', site: 'shop.example' };
  assert.deepEqual(says({}), ['opening', 'Opening the browser on atlas.']);
  assert.deepEqual(says({ live: open }), ['opening', 'Opening the browser on atlas.'], 'until the first picture is there');
  assert.deepEqual(says({ live: open, shown: true }), []);
  assert.deepEqual(says({ live: open, shown: true, online: false }), ['away', 'atlas is offline.', 'The browser waits 5 minutes.']);
  assert.deepEqual(says({ live: { ...open, by: "Ada's Pixel" } }), ['other', 'Open on another phone.', "Ada's Pixel has it."]);
  assert.deepEqual(says({ live: { state: 'closed', why: 'Beeko has it back, because nothing happened for 5 minutes.' }, shown: true }), ['closed', 'Beeko has it back, because nothing happened for 5 minutes.']);
  assert.deepEqual(says({ live: { state: 'closed' } }), ['closed', 'Beeko has the browser back.']);
  assert.deepEqual(says({ error: 'Nothing waits for you in the browser.' }), ['refused', 'Nothing waits for you in the browser.']);
  // Beeko uses it, and the person looks on.
  const watch = (more) => says({ watching: true, live: { ...open, state: 'works' }, ...more });
  assert.deepEqual([watch(), watch({ shown: true })], [['opening', 'Opening the browser on atlas.'], []]);
  assert.deepEqual(watch({ shown: true, live: { state: 'works', hidden: true } }), ['hidden', 'No picture of this page.', 'Something that you typed yourself is on it.']);
  assert.deepEqual(watch({ shown: true, live: { state: 'asks', why: 'Sign in, please.' } }), ['waits', 'The browser waits for you.', 'Sign in, please.']);
  assert.deepEqual(watch({ live: { state: 'closed' } }), ['closed', 'Beeko is done with the browser.']);
  assert.deepEqual(watch({ online: false }), ['away', 'atlas is offline.'], 'nothing waits then');
});

test('the picture of a whole page fills the height of the phone, and goes to where Beeko touched it', () => {
  const page = { width: 1280, height: 900 }, phone = { width: 390, height: 560 }, middle = framing(phone, page);
  assert.deepEqual([Math.round(middle.width), Math.round(middle.height), middle.x, Math.round(middle.y)], [796, 560, middle.side, 0], 'where a page begins');
  const left = framing(phone, page, { x: 40, y: 80 }), right = framing(phone, page, { x: 1200, y: 80 });
  assert.deepEqual([left.x, right.x], [left.side, -right.side], 'never past the edge of the page');
  assert.ok(Math.abs(framing(phone, page, { x: 700, y: 80 }).x + 60 * middle.size) < 0.01);
  const wide = framing({ width: 900, height: 560 }, page, { x: 40, y: 80 });
  assert.deepEqual([Math.round(wide.width), wide.x], [796, 0], 'on a computer all of it is there');
  assert.ok(framing({ width: 390, height: 1200 }, page).width < 2.2 * 390);
});

test('the page keeps its size while the keyboard is there, and gets a new one when the phone is turned', () => {
  const took = { width: 390, height: 640 };
  assert.equal(sizing(took, { width: 390, height: 300, typing: true }), 'pan');
  assert.equal(sizing(took, { width: 390, height: 640, typing: false }), 'pan');
  assert.equal(sizing(took, { width: 390, height: 600, typing: false }), 'take');
  assert.equal(sizing(took, { width: 576, height: 374, typing: true }), 'take');
});

// ---- Pictures ----

/** Pictures whose unpacking takes as long as the test says. */
function bench() {
  const drawn = [], seen = [], open = new Map();
  const all = pictures({ unpack: (data) => new Promise((ok, no) => open.set(data, { ok: () => ok({ data, close() {} }), no: () => no(new Error('no picture')) })), draw: ({ data }) => drawn.push(data), seen: (n) => seen.push(n) });
  return { all, drawn, seen, put: (n, data = `p${n}`) => all.take({ n, data }), done: async (data, how = 'ok') => { open.get(data)[how](); for (let i = 0; i < 5; i++) await null; } };
}
test('a picture that comes late is not drawn over a newer one, and is answered all the same', async () => {
  const { drawn, seen, put, done } = bench();
  put(1); await done('p1');
  put(2); put(3);
  await done('p3'); await done('p2');
  assert.deepEqual(drawn, ['p1', 'p3']);
  assert.deepEqual(seen, [1, 3, 2], 'or the server would wait for it');
});
test('a broken picture is answered too, so the next one comes', async () => {
  const { drawn, seen, put, done } = bench();
  put(1); await done('p1', 'no'); put(2); await done('p2');
  assert.deepEqual([drawn, seen], [['p2'], [1, 2]]);
});
test('a new row of pictures begins at 1, and the rest of the old one is not drawn over it', async () => {
  const { drawn, put, done } = bench();
  put(1); await done('p1'); put(2); await done('p2'); put(3, 'old');
  put(1, 'new'); await done('new'); await done('old');
  assert.deepEqual(drawn, ['p1', 'p2', 'new']);
});
test('nothing is drawn after the page was left', async () => {
  const { all, drawn, seen, put, done } = bench();
  put(1); all.end(); await done('p1');
  assert.deepEqual([drawn, seen], [[], []]);
});

// ---- Letters ----

test('what a keyboard did is told letter by letter', () => {
  const of = (before, now) => lettersOf(`\u200b${before}`, now).map(({ text, key }) => text ?? key), keep = '\u200b';
  assert.deepEqual(of('', `${keep}a`), ['a']);
  assert.deepEqual(of('', `${keep}hé😀`), ['h', 'é', '😀']);
  assert.deepEqual(of('', ''), ['Backspace'], 'the keyboard took the one thing that stands in the empty field');
  assert.deepEqual(of('hel', `${keep}held`), ['d'], 'only what is new');
  assert.deepEqual(of('teh', `${keep}the`), ['Backspace', 'Backspace', 'h', 'e'], 'a word that the keyboard has corrected');
  assert.deepEqual(of('hello', `${keep}help`), ['Backspace', 'Backspace', 'p']);
  for (const deed of lettersOf('ab', 'ax')) assert.ok(checkFromPhone({ type: 'browserDo', ...deed })?.message);
});
test('a long paste comes in parts that the server takes, and no letter is cut', () => {
  const parts = partsOf(`${'x'.repeat(1999)}😀${'y'.repeat(2500)}`);
  assert.deepEqual(parts.map(({ text }) => text.length), [1999, 2000, 502]);
  for (const part of parts) assert.ok(checkFromPhone({ type: 'browserDo', ...part })?.message);
  assert.deepEqual(partsOf('a\r\nb'), [{ do: 'text', text: 'a\nb' }]);
  assert.deepEqual(partsOf(''), []);
});
test('keys go to the page, and the ones of the phone stay', () => {
  const of = (key, more) => keyOf({ key, ...more });
  for (const key of ['Backspace', 'Enter', 'Tab', 'ArrowDown']) { assert.equal(of(key), key); assert.ok(checkFromPhone({ type: 'browserDo', do: 'key', key })?.message); }
  assert.equal(of('Tab', { shiftKey: true }), null, 'the way out of the field');
  assert.equal(of('Enter', { isComposing: true }), null, 'it ends the word of the keyboard');
  for (const key of ['a', 'F5', 'Escape', 'Unidentified']) assert.equal(of(key), null);
  assert.equal(of('ArrowLeft', { altKey: true }), null);
});

// ---- The made-up server ----

/** A made-up server around the file of the demo. */
function made({ empty } = {}) {
  const got = [], world = { facts: empty ? [] : [{}] };
  const demo = { world, at: () => new Date(2026, 5, 10, 9).getTime(), tell(message) { checkToPhone(message); got.push(message); } };
  return { got, demo, say: (message) => { const { message: good } = checkFromPhone(message); assert.ok(good, JSON.stringify(message)); hears[message.type](demo, good); }, last: (type) => got.findLast((message) => message.type === type) };
}
test('demo: a server that was just set up loads its browser, and says so in numbers', async () => {
  const { say, last, got } = made({ empty: true });
  say({ type: 'getBrowser' });
  assert.deepEqual([last('browser').state, last('browser').search], ['none', '']);
  say({ type: 'setBrowser', install: true });
  await pass(1200);
  assert.equal(last('browser').state, 'loading');
  assert.match(browserSays(last('browser'), 'atlas').text, /^Loading, \d+ of 120 MB$/);
  say({ type: 'setBrowser', stop: true });
  await pass(1000);
  assert.equal(last('browser').state, 'none');
  say({ type: 'setBrowser', install: true });
  await pass(12_000);
  assert.equal(last('browser').state, 'ready');
  const have = got.filter(({ state, have }) => state === 'loading' && have).map(({ have }) => have);
  assert.ok(have.length > 5);
  say({ type: 'setBrowser', remove: true });
  assert.equal(last('browser').state, 'none');
});
test('demo: a search is saved, and an address that is none is refused', async () => {
  const { say, last } = made();
  say({ type: 'setSearch', use: 'searxng', address: 'searx' });
  await pass(1500);
  assert.deepEqual([last('settingsError').about, last('settingsError').error], ['search', 'This address does not answer like SearXNG. Turn on json under search formats in its settings.']);
  say({ type: 'setSearch', use: 'searxng', address: 'http://192.168.1.20:8080' });
  await pass(1500);
  assert.equal(last('browser').search, 'searxng');
  say({ type: 'setBrowser', signOut: '*' });
  assert.deepEqual(last('browser').sites, []);
});
test('demo: nobody opens the browser out of nowhere', () => {
  const { say, last } = made();
  say({ type: 'browserTake', width: 390, height: 640 });
  assert.equal(last('settingsError').error, 'Nothing waits for you in the browser.');
});
test('demo: each story is found by what a person may say, and a reminder about it is none of them', () => {
  const which = (words) => stories.findIndex(([fits]) => fits.test(words));
  assert.equal(which('Find me a VPS with 4 GB of memory and tell me the price'), 0);
  assert.equal(which('Rent a small server for me'), 0);
  assert.equal(which('Book a table for two at the Olive Tree on Friday'), 3);
  assert.equal(which('Sign in at the garden shop and show me my last order'), 4);
  assert.equal(which('Open the contact form of my provider'), 1);
  assert.equal(which('Get me the bill for November from my provider'), 2);
  for (const words of ['Remind me to book a table', 'Check every Monday what a VPS costs', 'Server status', 'Disk space', 'Update packages']) assert.equal(which(words), -1, words);
});

/** Says something to the whole demo and answers its cards, until it is done. act: what the person does once the browser waits for them. */
async function tell(words, { choice = 'once', act } = {}) {
  const hub = createHub({ lang: 'en' }), cards = [], live = [];
  let pretend;
  hub.connect((onLink, onMessage) => (pretend = new Pretend({ scene: 'chat' }, onLink, (message) => { checkToPhone(message); if (message.type === 'browserLive') live.push(message); onMessage(message); })));
  await pass(50);
  hub.say(words);
  let acted = false;
  for (let i = 0; i < 300; i++) {
    await pass(200);
    const [card] = hub.state.cards;
    if (card) { cards.push(card); await hub.answer(card.id, { choice }); }
    if (live.at(-1)?.state === 'asks' && !acted) { acted = true; act?.(hub); }
    if (i > 3 && !hub.state.busy && !hub.state.cards.length) break;
  }
  const { text, status, sources } = hub.state.messages.at(-1);
  pretend.close();
  return { cards, live, text, status, sources, browser: hub.state.last.browser };
}
test('demo: three offers for a server, without a question, and it says that they are made up', async () => {
  const { cards, text, sources } = await tell('Find me a VPS with 4 GB of memory and compare the price');
  assert.equal(cards.length, 0);
  assert.match(text, /on the page of the company\.[^]*This is a demo: the three companies and their prices are made up\./);
  assert.deepEqual(sources.map(({ url, how }) => [url, how]), ['fernhost', 'pebblecloud', 'northbeam'].map((name) => [`https://${name}.example/prices`, 'read']));
});
test('demo: one card with every entry before a form is sent, and a no sends nothing', async () => {
  const { cards, text } = await tell('Book a table for two at the Olive Tree on Friday');
  assert.deepEqual([cards.length, cards[0].about, cards[0].title], [1, 'browser', 'Fill in and press "Book the table" on olivetree.example?']);
  assert.deepEqual(cards[0].exact.split('\n').map((line) => line.split(': ')[0]), ['Day', 'Time', 'Guests', 'Name']);
  assert.match(text, /This is a demo: the restaurant is made up, and nothing was booked\./);
  assert.match((await tell('Book a table for two at the Olive Tree on Friday', { choice: 'no' })).text, /nothing was sent/);
});
test('demo: the person signs in on the drawn page and gives it back', async () => {
  const act = async (hub) => {
    const deed = (more) => hub.tell({ type: 'browserDo', ...more });
    hub.tell({ type: 'browserTake', width: 390, height: 640 });
    await pass(1200);
    deed({ do: 'tap', x: 200, y: 210 });
    for (const text of 'ada@example.org') deed({ do: 'text', text });
    deed({ do: 'key', key: 'Tab' });
    for (const text of 'secret') deed({ do: 'text', text });
    deed({ do: 'key', key: 'Enter' });
    await pass(400);
    hub.tell({ type: 'browserBack' });
  };
  const { cards, live, text, browser } = await tell('Sign in at the garden shop and show me my last order', { act });
  assert.equal(cards[0].title, 'Take over the browser at greenleaf.example?');
  assert.deepEqual(live.map(({ state, field, address = '' }) => [state, field, address.replace('https://greenleaf.example', '')]), [
    ['asks', undefined, '/login?next=orders'], ['open', 'none', '/login?next=orders'], ['open', 'email', '/login?next=orders'], ['open', 'password', '/login?next=orders'], ['open', 'none', '/orders'], ['closed', undefined, ''],
  ]);
  assert.ok(browser.sites.includes('greenleaf.example'));
  assert.equal(live.at(-2).signs, 'greenleaf.example', 'the app asks whether that shall last');
  assert.match(text, /Watering can[^]*This is a demo/);
  assert.ok(!text.includes('secret'));
});
