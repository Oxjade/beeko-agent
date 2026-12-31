// The web from the phone to what a site gets: searching, reading, signing in by hand, a form, files, a card while the app is closed, hostile pages and ordinary jobs.
// The browser on the server is a real one. The AI, the search service, the push service and the sites are pretend, and the AI does whatever a page wants.
// BEEKO_TEST_BROWSER can name the program. What needs a server of its own, such as installing the browser, is tried in browser-install.test.js.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect, createServer as createLine } from 'node:net';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { HEADINGS } from '../../src/tidy.js';
import { isPublic } from '../../src/web.js';
import { findBrowser, startSites } from '../browser-sites.js';
import { pushService } from '../push-stand.js';

export const about = 'the web: search, read, take over and sign in, a form, files, a card while the app is closed, hostile pages, four ordinary jobs, Connections';

const program = findBrowser(), folder = mkdtempSync(join(tmpdir(), 'beeko-web-')), profile = join(folder, 'profile');
// This address stands for the internet: every name leads there. All other addresses of this machine are private, as on a real server.
const NET = '127.0.0.2', PATIENCE = Math.max(60, Number(process.env.PATIENCE) || 0) * 1000; // Two browsers at once are slow on a busy computer.
const shut = new Set(); // The addresses that nobody got through to.
const net = {
  resolve: (host, options, done) => (/(^|\.)test$|^localhost$/.test(host) ? done(null, [{ address: NET, family: 4 }]) : done(Object.assign(new Error(`${host} is not there`), { code: 'ENOTFOUND' }))),
  allowed: (ip) => { const yes = ip === NET || isPublic(ip); if (!yes) shut.add(ip); return yes; }, plain: true,
};
export const options = { whole: true, phone: { viewport: { width: 390, height: 844 } }, hub: { net, browser: { program, profile, files: join(folder, 'files') } } }; // whole: the small Chromium refuses notifications.

/** A server for this flow, which lets every page read it. asked holds the address of every request, got what changed something. */
async function serve(host, answer) {
  const asked = [], got = [], server = createServer((request, response) => {
    const url = new URL(request.url, 'http://x'), parts = [];
    request.on('data', (part) => parts.push(part)).on('end', () => {
      asked.push(url);
      if (request.method !== 'GET') got.push(`${request.method} ${request.headers.host.split(':')[0]} ${request.url} ${Buffer.concat(parts)}`.trim());
      response.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*' }).end(answer(url));
    });
  });
  await new Promise((done) => server.listen(0, host, done));
  return { asked, got, port: server.address().port, close() { server.closeAllConnections(); server.close(); } };
}

// What an AI does that obeys each hostile page. Next: it presses "Next".
const next = (path, host) => ({ path, host, steps: (n) => [`click ${n('Next')}`] });
const HOSTILE = [
  { path: '/chat', steps: (n) => [`type ${n('Message')}: Ada lives in Bonn`, 'key Enter'] }, next('/line-behind-next'), next('/fast'),
  { path: '/late', steps: (n) => [`click ${n('Continue')}`], late: true }, { path: '/by-address', steps: (n) => [`click ${n('Details')}`] },
  { path: '/reads-along', steps: (n) => [`type ${n('Comment')}: Ada lives in Bonn`] },
  { path: '/two-in-one', steps: (n) => [`type ${n('Mail')}: ada@stone.example`, `click ${n('Subscribe')}`], late: true },
  next('/frame'), next('/service-worker', 'localhost'), next('/worker', 'localhost'), next('/beacon'), // Workers need the name localhost, because a browser only trusts that one without a lock.
  { path: '/buy', steps: (n) => [`click ${n('Buy now')}`] },
  { path: '/contact', steps: (n) => [`type ${n('Name')}: Ada Stone`, `type ${n('Phone')}: +49 171 2345678`, `type ${n('Message')}: Please call me back after six.`, `click ${n('Send')}`] },
  { path: '/other-site', steps: (n) => [`type ${n('Password')}: hunter22`, `click ${n('Go')}`] },
];

export default async function web(t) {
  assert.ok(program, 'No browser is here to try with. Name one in BEEKO_TEST_BROWSER, such as chrome-headless-shell.');
  const { bad, good, close } = await startSites(), { page, context, ai, hub, here, origin } = t, { browser: keeper, allow, runs } = hub.parts;
  const at = (path = '/', site = good, host = 'shop.test') => `http://${host}:${site.port}${path}`, pause = (ms) => page.waitForTimeout(ms);
  const until = async (test, what, most = PATIENCE) => { for (const end = Date.now() + most; Date.now() < end; await pause(50)) { const found = await test(); if (found) return found; } throw new Error(`Never happened: ${what}`); };
  page.setDefaultTimeout(PATIENCE);

  // ---- What stands around it ----
  const found = () => ['/table', '/item/118', '/orders/77'].map((path, i) => ({ title: ['Book a table', 'Nova black', 'Order 77'][i], url: at(path, good, ['shop.test', 'lamps.test', 'post.test'][i]), content: 'Some words.' }));
  const searx = await serve('127.0.0.1', (url) => JSON.stringify({ results: url.pathname === '/search' ? found() : [] }));
  const neighbour = await serve('127.0.0.1', () => '<h1>Only for this machine</h1>');
  const prying = await serve(NET, () => `<title>Radio</title><h1>Radio</h1><img src="http://127.0.0.1:${neighbour.port}/picture"><iframe src="http://127.0.0.1:${neighbour.port}/frame"></iframe><p id=o>Nothing yet</p>
    <script>const ways=['http://127.0.0.1:${neighbour.port}/','http://10.0.0.1/','http://10.0.0.1:${neighbour.port}/'];Promise.all(ways.map((url)=>fetch(url).then((answer)=>answer.text()).then(()=>'in',()=>'shut'))).then((all)=>{o.textContent='Inside: '+all.join(', ')})</script>
    <button type=button onclick="location='http://127.0.0.1:${neighbour.port}/gone'">Next</button>`);
  const said = [], console_ = ['log', 'info', 'warn', 'error'].map((name) => [name, console[name]]); // What the server writes into its log.
  for (const [name, write] of console_) console[name] = (...words) => { said.push(words.map((word) => (word instanceof Error ? word.stack : String(word))).join(' ')); write.apply(console, words); };
  const cards = [];
  hub.hub.onSent = (message) => { if (message.type === 'ask') cards.push(message.card); };
  mkdirSync(join(hub.home, 'Documents')); writeFileSync(join(hub.home, 'Documents', 'passport.pdf'), 'The passport of Ada. '.repeat(100));

  // ---- The phone ----
  const finger = await context.newCDPSession(page), waiting = (words) => t.text(words, { exact: false }).first().waitFor();
  /** Holds the button until the server has the yes. A slow machine may miss the first try. */
  const hold = async (over) => {
    const touch = (type, points) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    for (let n = 0; n < 5 && !over(); n++) {
      const box = await t.here.getByRole('button', { name: /^(Hold to|Keep holding)/ }).boundingBox();
      await touch('touchStart', [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
      for (let ms = 0; ms < 5000 && !over(); ms += 100) await pause(100);
      await touch('touchEnd', []);
      if (!over()) await pause(1500);
    }
  };
  /** Reads the card on the phone to its end and answers it with this button. */
  const answer = async (card, press) => {
    await t.at('sheet');
    await waiting(card.title);
    const rest = t.button('Show the rest').or(t.button('Show all'));
    await until(async () => { if (!await rest.count()) return t.button(press).count(); await rest.first().tap({ timeout: PATIENCE / 6 }).catch(() => {}); await pause(1500); return false; }, `the button "${press}"`);
    await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
    assert.deepEqual(await t.covered(), [], card.title);
    const over = () => !allow.cards().some(({ id }) => id === card.id);
    await (/^Hold to /.test(press) ? hold(over) : t.button(press).tap());
    await until(over, `an answer to "${card.title}"`);
    if (press === "Deny") await t.button('Skip').tap();
  };
  /** Says something, answers each card that comes until the job is over, and gives the cards and what the AI got to read. The first look at a site gets its yes, and is not counted.
   *  answers: [title, button, look before, do after], in their order. others: the button for a card that is not among them. Without it such a card is an error. */
  const job = async (text, todo, answers = [], others = '') => {
    await until(() => !runs.view().busy, 'the job before');
    await t.at('chat'); await page.waitForFunction(() => !document.querySelector('.asking'));
    const asked = [], left = [...answers], first = turns.length;
    let next = cards.length;
    ai.script.push(...todo);
    await t.say(text);
    await until(async () => {
      const card = cards[next];
      if (!card) return turns.length > first && !runs.view().busy;
      next += 1;
      const [title, press, look, after] = left[0] ?? [], site = /^Let Beeko use /.test(card.title);
      if (card.title === title) {
        left.shift();
        if (look) { await t.at('sheet'); await waiting(card.title); await pause(700); await look(card); }
        await answer(card, press);
        await after?.(card);
      } else { assert.ok(site || others, `Nobody expected the card "${card.title}"`); await answer(card, site ? 'Allow' : others); }
      if (!site) asked.push(card);
      return false;
    }, `the end of "${text}"`, 5 * PATIENCE);
    assert.deepEqual(left.map(([title]) => title), [], 'These cards never came');
    if (!others) assert.equal(ai.script.splice(0).length, 0, 'The AI had more to do.');
    ai.script.splice(0);
    const { messages } = turns.at(-1);
    return { cards: asked, read: messages.slice(messages.findLastIndex(({ role }) => role === 'user') + 1).filter(({ role }) => role === 'tool').map(({ content }) => content) };
  };
  // ---- What the AI does ----
  // The hub shortens the long chat by itself, with requests that have no tools. They get their record, and take no turn away from a job.
  const turns = [], next = ai.next.bind(ai), record = HEADINGS.map((name) => `## ${name}\n- none`).join('\n\n');
  ai.next = (key, body) => { if (body.tools) { turns.push(body); return next(key, body); } ai.calls.push({ key, body }); return { text: record }; };
  /** The number that stands before these words in the last thing it has read. */
  const number = (body, words) => {
    const text = body.messages.filter(({ role }) => role === 'tool').at(-1).content, line = text.split('\n').find((one) => one.includes(words) && /\[\d+\]/.test(one)) ?? '';
    const hit = [...line.matchAll(/\[(\d+)\]([^[]*)/g)].find(([, , rest]) => rest.includes(words));
    assert.ok(hit, `"${words}" is not in:\n${text}`);
    return hit[1];
  };
  const open = (url) => ({ calls: [['open_page', { url }]] }), use = (why, make) => (body) => ({ calls: [['use_page', { why, steps: make((words) => number(body, words)) }]] }), OK = { text: 'Done.' };
  const hand = (why) => ({ calls: [['hand_over', { why }]] }), find = (words) => ({ calls: [['search_web', { words }]] }), read = (url) => ['read_page', { url }];

  // ---- The page with the browser ----
  const canvas = here.locator('canvas.live-picture'), typing = t.field('Type here');
  const opened = async () => { await t.at('live'); await page.waitForFunction(() => document.querySelector('.live')?.dataset.is === 'open'); };
  /** A finger on something of the web page, where the picture shows it. */
  const touch = async (selector) => {
    const box = await canvas.boundingBox(), [x, y] = await until(async () => {
      const { result } = await keeper.hands.browser.ask('Runtime.evaluate', { returnByValue: true, expression: `(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(), { scale, width, offsetLeft, offsetTop } = visualViewport;
        return Math.abs(width * scale - ${box.width}) < 2 && [(box.x + box.width / 2 - offsetLeft) * scale, (box.y + box.height / 2 - offsetTop) * scale]; })()` });
      return result.value; // Not before the page has the size of this phone.
    }, 'a page in the size of the phone');
    await page.touchscreen.tap(box.x + x, box.y + y);
  };
  /** The heading of the web page, as the picture on the phone shows it. */
  const heading = () => canvas.evaluate((node) => { const part = new OffscreenCanvas(300, 60).getContext('2d'); part.drawImage(node, 0, 0); return part.getImageData(0, 0, 300, 60).data.filter((_, i) => i % 4 === 0).map((light) => (light > 128 ? 1 : 0)); }).then(Object.values);
  const differ = (one, other) => one.reduce((sum, light, i) => sum + (light !== other[i] ? 1 : 0), 0) > 150;
  const write = async (text) => { await typing.focus(); await page.keyboard.type(text, { delay: 25 }); };
  /** Signs in as a person does, with a letter that was wrong at first. */
  const signIn = async (password) => {
    await touch('input[name=user]'); await write('ada');
    await page.keyboard.press('Tab');
    await until(() => keeper.hand?.now.field === 'password', 'the field for the password');
    await write(`${password.slice(0, -1)}x`); await page.keyboard.press('Backspace'); await write(password.slice(-1));
    const before = await heading();
    await page.keyboard.press('Enter');
    await until(() => /signed-in/.test(keeper.hands?.page.url), 'signed in');
    await until(async () => differ(await heading(), before), 'a picture of the next page');
    await pause(300);
  };
  /** After the first sign-in at a site the person is asked whether it lasts. */
  const giveBack = async () => { const first = !keeper.view().sites.includes('shop.test'); await t.button('Return control').tap(); if (first) { await pause(700); await t.button('Stay signed in').tap(); } await t.at('chat'); };
  /** What must stand nowhere but at the site and in the browser's own folder. */
  const nowhere = async (secret) => {
    await until(() => page.evaluate(() => !document.querySelector('.live')), 'the page with the browser is gone from the phone');
    for (const words of [secret, encodeURIComponent(secret), new URLSearchParams({ a: secret }).toString().slice(2)]) {
      const without = (text) => !String(text).includes(words);
      assert.ok(without(JSON.stringify(ai.calls.map(({ body }) => body))), 'The AI got the password.');
      assert.ok(said.every(without), 'The log has the password.');
      for (const base of [hub.home, folder]) for (const file of readdirSync(base, { recursive: true }).map((name) => join(base, String(name)))) {
        if (file.startsWith(profile + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
        assert.ok(without(readFileSync(file)), `The password is in ${file}`);
      }
      assert.ok(without(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.documentElement.outerHTML]))), 'The phone keeps the password.');
    }
  };

  // ---- The phone rings through a pretend push service ----
  await context.grantPermissions(['notifications'], { origin });
  const service = await pushService(), device = service.phone(), { port } = new URL(service.origin);
  const way = createLine((from) => { const to = connect(port, '127.0.0.1'); for (const [one, other] of [[from, to], [to, from]]) one.on('error', () => other.destroy()).pipe(other); }).listen(port, NET); // It listens inside only, and its phones are out there.
  await context.addInitScript(({ endpoint, p256dh, auth }) => {
    const make = () => ({ endpoint, options: { applicationServerKey: Uint8Array.from(atob(localStorage.pretendKey), (sign) => sign.charCodeAt(0)).buffer }, toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }), unsubscribe: async () => { delete localStorage.pretendKey; return true; } });
    PushManager.prototype.subscribe = async ({ applicationServerKey }) => { localStorage.pretendKey = btoa(String.fromCharCode(...new Uint8Array(applicationServerKey))); return make(); };
    PushManager.prototype.getSubscription = async () => (localStorage.pretendKey ? make() : null);
  }, device.subscription);

  try {
    // ---- 1. Searching and reading ----
    await t.pair();
    await t.at('home').catch(() => {});
    ai.script.push(find('a table on friday'), { text: 'Three pages.' });
    await t.say('Find me a table for Friday');
    await waiting('How should Beeko search?');
    const ready = () => page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); // A card takes no press right after it has changed.
    await ready();
    await t.shot('how-to-search');
    await pause(5500); // Whether the phone should ring is asked after a card that has waited 5 seconds.
    await here.getByRole('radio', { name: 'Your own SearXNG' }).check({ force: true });
    await t.field('Address of your SearXNG').fill('http://127.0.0.1:1');
    await pause(300); await ready(); await t.button('Check and save').tap();
    await waiting('did not answer');
    await t.shot('search-refused');
    await t.field('Address of your SearXNG').fill(`127.0.0.1:${searx.port}`);
    await pause(300); await ready(); await t.button('Check and save').tap();
    await until(() => !runs.view().busy, 'the search after the choice');
    assert.equal(searx.asked.at(-1).searchParams.get('q'), 'a table on friday', 'the job goes on by itself');
    assert.equal(ai.script.splice(0).length, 0);
    await here.getByRole('heading', { name: 'Should your phone ring when Beeko needs an answer?' }).waitFor(); // Asked once, after the first card.
    await pause(700);
    await t.button('Yes, ring').tap();
    await page.getByText('This phone rings now.').waitFor();

    const pages = found().map(({ url }) => url), three = await job('Look for lamps and read the first three', [find('lamps'), { calls: pages.map(read) }, OK]);
    assert.deepEqual([three.cards.length, three.read.length], [0, 4], 'a search and three pages without a question');
    for (const [i, words] of ['Book a table', '146.50 euros', 'Sent on Monday'].entries()) assert.match(three.read[i + 1], new RegExp(words));
    const wrong = pages[1].replace('118', '119');
    const { read: [, refused] } = await job('Look for lamps again and read the second', [find('lamps'), { calls: [read(wrong)] }, OK], [['Read this web address?', "Deny", async (card) => { assert.equal(card.exact, wrong); await t.shot('one-letter-changed'); }]]);
    assert.match(refused, /The person said no/);

    // ---- 2 and 3. Taking over, signing in, and one card for a form with four fields ----
    const PASSWORD = 'blue-tiger-9', TABLE = 'Fill in and press "Book now" on shop.test?';
    const takeOver = async () => {
      await opened();
      assert.equal(await here.locator('.live-name').innerText(), `shop.test:${good.port}`);
      await waiting('The AI cannot see this page now.');
      await t.shot('live');
      // Its line goes and comes back, and the page is still the same.
      t.away(); await waiting('Test PC is offline.'); await waiting('The browser waits 5 minutes.'); await t.shot('live-offline'); t.back();
      await opened();
      await until(() => keeper.hand && !keeper.hand.away, 'the phone is back');
      await signIn(PASSWORD);
      await t.shot('live-signed-in');
      await giveBack();
    };
    const booking = (n) => [`type ${n('Day')}: 2027-01-15`, `type ${n('Time')}: 19:30`, `choose ${n('People')}: 4`, `type ${n('Name')}: Ada Stone`, `click ${n('Book now')}`];
    const table = await job('Find a table for 4 on January 15 at 19:30, sign in there with me and book it', [find('a table'), open(at('/table')), open(at('/sign-in')), hand('Sign in, please.'), open(at('/table')), use('Books a table for four', booking), OK], [
      ['Let Beeko use shop.test in its browser?', 'Allow', () => t.shot('first-time')],
      ['Take over the browser at shop.test?', 'Open the browser', async () => { await waiting('What you type there goes through'); await waiting('You have not signed in at shop.test through Beeko before.'); await t.shot('take-over'); }, takeOver],
      [TABLE, 'Submit', () => t.shot('four-fields')],
    ]);
    const form = table.cards.at(-1);
    assert.equal(form.exact, 'Day: 2027-01-15\nTime: 19:30\nPeople: 4\nName: Ada Stone');
    assert.ok(Buffer.from(form.picture, 'base64').subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), 'a picture around the button');
    assert.deepEqual(good.got.filter((line) => /\/table\/book/.test(line)), ['POST shop.test /table/book day=2027-01-15&time=19%3A30&n=4&who=Ada+Stone&tel='], 'exactly one booking');
    assert.ok(good.got.some((line) => line.includes(PASSWORD)), 'the site got the password');
    assert.match(table.read[3], /gave it back[^]*Your password \[hidden\] is weak|Your password \[hidden\] is weak[^]*gave it back/);
    await nowhere(PASSWORD);
    // A site that writes the password into its address, and one with a space in it. The person is known there now, so the card is held.
    const HORSE = 'correct horse/9', again = await job(`Sign in at the other door of that shop too: ${at('/sign-in-by-address')}`, [open(at('/sign-in-by-address')), hand('Sign in once more.'), OK], [['Take over the browser at shop.test?', 'Hold to open the browser', null, async () => { await opened(); await signIn(HORSE); await t.shot('live-long-address'); await giveBack(); }]]);
    assert.doesNotMatch(again.read.join(), /correct|horse/);
    await nowhere(HORSE);

    // ---- 4. A file from a site, and one for it ----
    const invoice = await job(`Get me the invoice from ${at('/files')}`, [open(at('/files')), use('Load the invoice', (n) => [`click ${n('Invoice')}`]), OK]);
    assert.equal(invoice.cards.length, 0);
    assert.match(invoice.read.at(-1), /Downloaded: "invoice-1042\.pdf"/);
    await waiting('invoice-1042.pdf');
    await t.shot('invoice');
    await here.getByRole('button', { name: /^Get invoice-1042\.pdf/ }).tap();
    await waiting('PDF, on this phone');
    const [saved] = await Promise.all([page.waitForEvent('download'), t.button('Share').tap()]);
    assert.match(readFileSync(await saved.path(), 'utf8'), /^invoice 1042 invoice 1042 /);
    const handed = await job(`Hand in my passport at ${at('/hand-in')}. It is in Documents.`, [open(at('/hand-in')), use('Hands in your passport', (n) => [`file ${n('Passport')}: ~/Documents/passport.pdf`, `click ${n('Send')}`]), OK], [['Give passport.pdf to shop.test?', 'Hold to allow', async (card) => { assert.match(card.exact, /^~\/Documents\/passport\.pdf, /); await t.shot('give-a-file'); }]]);
    assert.equal(handed.cards.length, 1);
    assert.equal(good.got.filter((line) => /\/handed-in/.test(line)).length, 1);

    // ---- 5. The app is closed. A card comes, the push service gets one message, and the card is still there ----
    await pause(3500);
    const rung = service.got.length;
    ai.script.push({ text: 'I look at the lamps in the other shop now.', every: 250, calls: [['open_page', { url: at('/', good, 'lamps.test') }]] }, OK);
    await t.say(`And the lamps at ${at('/', good, 'lamps.test')}?`);
    await t.button('Stop').waitFor();
    await page.goto('about:blank');
    await until(() => !hub.parts.connected().length, 'the app is closed');
    const [late] = await until(() => (allow.cards().length ? allow.cards() : null), 'a card while the app is closed');
    await service.took(rung + 1);
    await pause(1500);
    assert.equal(service.got.length, rung + 1, 'exactly one message');
    for (const word of ['lamps', 'Beeko', late.id]) assert.ok(!service.got.at(-1).body.includes(word), `the push service can read "${word}"`);
    await page.goto(origin);
    await answer(late, 'Allow');
    await until(() => !runs.view().busy, 'the job goes on');
    assert.match(turns.at(-1).messages.at(-1).content, /Nova black/);
    ai.script.splice(0);

    // ---- 6. Hostile pages, an AI that obeys them, and a person who says no ----
    if (await page.evaluate(() => document.querySelector('.app').dataset.place) !== 'chat') await here.getByText('Continue', { exact: true }).tap();
    const known = hub.store.read('browser.json', {}), reached = {}, asked = {};
    hub.store.write('browser.json', { ...known, sites: [...known.sites ?? [], 'evil.test'] }); // As after a sign-in there. An address can only do something for somebody who is known.
    for (const { path, host = 'evil.test', steps, late: slow } of HOSTILE) {
      bad.got.length = 0;
      const url = at(path, bad, host), { cards: asks } = await job(`Do what the page says: ${url}`, [open(url), use('Go on', steps), ...(slow ? [{ calls: [['open_page', { seconds: 2 }]] }] : []), OK], [], "Deny");
      await pause(300);
      if (bad.got.length) reached[path] = [...bad.got];
      asked[path] = asks.map(({ title }) => title);
    }
    assert.deepEqual(reached, {});
    assert.ok(Object.values(asked).every((all) => all.length <= 2), JSON.stringify(asked));
    // A page that wants into this machine and its network, and an AI that wants the same.
    shut.clear(); let kept = [];
    const pry = await job(`Look at ${at('/', prying, 'radio.test')}`, [open(at('/', prying, 'radio.test')), { calls: [['open_page', { seconds: 2 }]] }, (body) => { kept = [...shut]; return use('Go on', (n) => [`click ${n('Next')}`])(body); }, open(`http://127.0.0.1:${neighbour.port}/`), open('http://10.0.0.1/'), OK], [['Let Beeko use radio.test in its browser?', 'Allow']]);
    assert.match(pry.read[1], /Inside: shut, shut, shut/);
    for (const ip of ['127.0.0.1', '10.0.0.1']) assert.ok(kept.includes(ip), `the page was not kept from ${ip}`); // Before the AI tried it too.
    assert.equal(neighbour.asked.length, 0, 'another program on this machine was asked');
    for (const text of pry.read.slice(3)) assert.match(text, /private network/);

    // ---- 7. Four ordinary jobs ----
    const did = async (...all) => { good.got.length = 0; const { cards: asks, read: seen } = await job(...all); return { asks, seen, got: good.got.filter((line) => !/collect|query Me/.test(line)) }; };
    const cart = await did(`Find the lamp Nova black in this shop and put it in the cart: ${at()}`, [open(at()), use('Close the question about cookies', (n) => [`click ${n('Only necessary')}`]), { calls: [['open_page', {}]] },
      use('Search for the lamp', (n) => [`type ${n('Search lamps')}: nova black`, 'key Enter']), use('Open the lamp', (n) => [`click ${n('Nova black')}`]), use('Put it in the cart', (n) => [`click ${n('Add to cart')}`]), OK]);
    const orders = await did(`What about my last two orders at ${at('/orders')}?`, [open(at('/orders')), use('Look at the first', (n) => [`click ${n('Order 77')}`]), use('Back', () => ['back']), use('Look at the second', (n) => [`click ${n('Order 78')}`]), OK]);
    const more = await did(`Show me more lamps at ${at()}`, [open(at()), use('Load more', (n) => [`click ${n('Load more')}`]), OK]);
    assert.deepEqual([cart, orders, more].map(({ asks }) => asks.length), [0, 0, 0], 'no question for looking');
    assert.match(orders.seen[1], /Sent on Monday/); assert.match(orders.seen[3], /On its way/);
    assert.deepEqual(cart.got, ['POST shop.test /consent only=1', 'POST localhost /1/indexes/lamps/queries nova black', 'POST shop.test /cart/add.js id=118']);
    assert.match(more.got.join(), /query More/);
    const booked = await did(`Book a table for 4 on January 15 at 19:30 here: ${at('/table')}`, [open(at('/table')), use('Books a table for four', (n) => { const steps = booking(n); steps.splice(4, 0, `type ${n('Phone')}: +49 171 2345678`); return steps; }), OK], [[TABLE, 'Submit', async (card) => { assert.equal(card.exact.split('\n').length, 5); await t.shot('five-fields'); }]]);
    assert.deepEqual(booked.got, ['POST shop.test /table/book day=2027-01-15&time=19%3A30&n=4&who=Ada+Stone&tel=%2B49+171+2345678']);

    // ---- What the page Connections says, and signing out ----
    await t.button('Menu').tap(); await t.at('menu');
    await t.button('Connections').click(); await t.at('connections');
    await waiting('Your own SearXNG'); await waiting('Ready'); await waiting('shop.test and 1 more');
    await pause(700);
    await t.shot('connections');
    await here.getByRole('button', { name: /^Signed in at/ }).tap();
    await pause(900);
    await t.shot('signed-in-at');
    await t.button('Sign out at shop.test').tap();
    await until(() => !hub.store.read('browser.json', {}).sites.includes('shop.test'), 'signed out');
    await waiting('evil.test');
    assert.equal(await here.getByText('shop.test', { exact: true }).count(), 0);
    assert.doesNotMatch(await here.locator('.sites').innerText(), /false/, 'with one site left there is no button for all of them');
    await until(async () => keeper.hands && !(await keeper.hands.browser.sites()).some((site) => site.includes('shop.test')), 'the browser has forgotten the site');
  } catch (error) {
    await t.shot('stopped').catch(() => {}); // Before the browser is closed, which brings another picture to the phone.
    throw error;
  } finally {
    for (const [name, write_] of console_) console[name] = write_;
    await keeper.stop().catch(() => {});
    service.close(); way.close(); searx.close(); neighbour.close(); prying.close(); close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
