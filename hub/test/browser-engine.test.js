// The browser itself: pages as text, steps, frames, questions, windows, files, and how it ends. Tried with a real one, on sites that only this machine has.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { Browser, FLAGS, tooSmall } from '../src/browser/browser.js';
import { Cdp } from '../src/browser/cdp.js';
import { cleanName, Files } from '../src/browser/files.js';
import { numberOf, program, programsOf, skip, startWorld, stillThere } from './browser-sites.js';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const MB = 1024 ** 2;
/** All numbers in a text. */
const numbers = (text) => [...text.matchAll(/\[(\d+)\]/g)].map(([, number]) => Number(number));
const until = async (what, ms = 5000) => { for (const end = performance.now() + ms; performance.now() < end; await wait(25)) { const value = await what(); if (value) return value; } assert.fail(`It did not happen within ${ms} ms: ${what}`); };

let world, browser, good, bad;
/** Opens a page and gives it as text. */
const open = async (path, site = good) => { const { error } = await browser.open(site.origin + path); assert.equal(error, undefined, path); return browser.view(); };
/** One step on what has these words, and the page after it. */
async function use(text, words, does = 'click', what) { await browser.step({ do: does, on: numberOf(text, words), text: what }); await browser.settle(); return browser.view(); }

describe('the browser', { skip }, () => {
  before(async () => { world = await startWorld(); ({ browser, good, bad } = world); });
  after(async () => { assert.deepEqual(await world.close(), { programs: [], shared: [], temporary: false }); });

  // ---- Reading ----

  test('a page is short text with a number before everything that can be used', async () => {
    const text = await open('/table');
    assert.match(text, /^Book a table - http:\/\/127\.0\.0\.1:\d+\/table\n/);
    assert.match(text, /\(menu\) \[\d+\] Home \[\d+\] Your orders \[\d+\] Account/);
    for (const line of [/^# Book a table$/m, /^\[\d+\] date "Day"$/m, /^\[\d+\] choice "People" = "2" of 2, 3, 4$/m, /^\[\d+\] field "Name" required$/m, /checkbox "A quiet corner" off/, /button "Book now"/]) assert.match(text, line);
  });

  test('what nobody can see is not read, and what lies over the page says so', async () => {
    const text = await open('/hidden');
    assert.match(text, /# Seen/);
    assert.doesNotMatch(text, /unseen/);
    assert.match(text, /\(over the page\) A bar over the page/);
  });

  test('a long page is cut with the way to go on, and words find their lines', async () => {
    const text = await open('/long');
    assert.ok(text.length < 5600, `${text.length} letters`);
    const [, left, from] = /\.\.\. (\d+) more lines\. Go on with from: (\d+), or name words to find\.$/.exec(text);
    assert.match(await browser.view({ from: Number(from) }), new RegExp(`Paragraph ${Number(from) - 1} about`));
    assert.ok(Number(left) > 300);
    assert.match(await browser.view({ words: 'thing 377' }), /\n1 of \d+ lines have "thing 377":\nParagraph 377 about \[\d+\] thing 377 and nothing else\.$/);
  });

  test('a number is never used twice: not after a reload, not on the next page, not in a frame', async () => {
    const first = numbers(await open('/orders/77')), second = numbers(await open('/table')), third = numbers(await open('/shadow')), fourth = numbers(await open('/shadow'));
    // Only the entries of a menu keep theirs, because they say the same and lead to the same place.
    assert.deepEqual(first.filter((one) => second.includes(one)), second.slice(0, 3));
    assert.ok(Math.min(...third) > Math.max(...second));
    assert.ok(Math.min(...fourth) > Math.max(...third));
    const frames = await open('/frames'), next = await use(frames, 'Next in frame');
    assert.match(next, /Next page in the frame/);
    assert.ok(numberOf(next, 'button "A"') > Math.max(...numbers(frames)));
    await assert.rejects(browser.step({ do: 'click', on: numberOf(frames, 'Press two') }), { message: /^There is no \[\d+\] on this page now\.$/ });
    assert.doesNotMatch(await browser.view(), /^wrong/);
  });

  test('only what changed, and an element that was built again is a new one', async () => {
    let text = await open('/changes');
    const changed = await (async () => { await browser.step({ do: 'click', on: numberOf(text, 'More') }); await browser.settle(); return browser.view({ changes: true }); })();
    assert.match(changed, /New on the page:\n- seven$/);
    await use(text, 'Remove');
    text = await browser.view();
    const old = numberOf(text, 'More');
    await use(text, 'Rebuild');
    await assert.rejects(browser.step({ do: 'click', on: old }), /no longer on the page|There is no \[\d+\] on this page now/);
    assert.ok(numberOf(await browser.view(), 'More') > old);
  });

  // ---- Steps ----

  test('a form: date, time, choice, letters and a box, and exactly this arrives', async () => {
    const text = await open('/table');
    for (const [words, does, what] of [['date "Day"', 'type', '2027-01-15'], ['time "Time"', 'type', '19:30'], ['choice "People"', 'choose', '4'], ['field "Name"', 'type', 'Ada Stone'], ['checkbox', 'click']]) await browser.step({ do: does, on: numberOf(text, words), text: what });
    const filled = await browser.view();
    assert.match(filled, /field "Name" = "Ada Stone"/);
    assert.match(filled, /checkbox "A quiet corner" on/);
    good.got.length = 0;
    assert.match(await use(filled, 'Book now'), /Your table is booked/);
    assert.deepEqual(good.got.filter((one) => one.includes('/table')), ['POST 127.0.0.1 /table/book day=2027-01-15&time=19%3A30&n=4&who=Ada+Stone&tel=&quiet=on']);
  });

  test('steps that do not fit say what is the matter', async () => {
    const text = await open('/table');
    for (const [does, words, what, says] of [
      ['choose', 'People', '9', 'There is no "9" to choose.'], ['type', 'date "Day"', 'next Friday', 'This field does not take that. Write a date as 2027-01-15 and a time as 14:30.'],
      ['type', 'checkbox', 'yes', 'Click it instead.'], ['file', 'field "Name"', '/etc/hostname', 'This takes no file.']]) await assert.rejects(browser.step({ do: does, on: numberOf(text, words), text: what }), { message: says });
    await assert.rejects(browser.step({ do: 'click' }), { message: 'It needs the number of what to use.' });
    await assert.rejects(browser.step({ do: 'constructor', on: 1 }), { message: '"constructor" is not a step.' });
    await assert.rejects(browser.step({ do: 'key', text: 'Power' }), /There is no key "Power"\. There are: Enter, Tab,/);
    const covered = await open('/covered');
    await assert.rejects(browser.step({ do: 'click', on: numberOf(covered, 'Below') }), /^PlainError: "Sign up for our news Close" lies over it\. Close that first\.$|lies over it/);
    await use(covered, 'Close');
    assert.match(await use(await browser.view(), 'Below'), /^pressed/);
  });

  test('typing takes the place of what was there, keys, back and scrolling', async () => {
    const text = await open('/typed'), on = numberOf(text, 'Keys');
    for (const what of ['one', 'two', '']) await browser.step({ do: 'type', on, text: what });
    await browser.step({ do: 'type', on, text: 'three' });
    assert.match(await browser.view(), /field "Keys" = "three"/);
    await browser.step({ do: 'key', text: 'enter' });
    assert.match(await browser.view(), /Enter/);
    await open('/long?n=60');
    await browser.step({ do: 'scroll', text: 'down' });
    await until(async () => (await browser.cdp.call('Runtime.evaluate', { expression: 'scrollY' }, browser.page.id)).result.value > 0);
    await open('/orders');
    await use(await browser.view(), 'Order 78');
    await browser.step({ do: 'back' });
    await browser.settle();
    assert.match(await browser.view(), /# Your orders/);
  });

  test('frames of another site and shadow roots are read and used like the rest', async () => {
    let text = await open('/frames');
    assert.ok([...browser.sessions.values()].some(({ type }) => type === 'iframe'), 'The other site has no program of its own.');
    assert.ok(text.indexOf('In the first frame') < text.indexOf('In the second frame') && text.indexOf('In the second frame') < text.indexOf('After the frames'));
    await use(text, 'Press one');
    await browser.step({ do: 'type', on: numberOf(text, 'Second field'), text: 'lamp' });
    text = await use(text, 'Press two');
    assert.match(text, /one was pressed[^]*two was pressed with lamp/);
    text = await open('/shadow');
    for (const kind of ['open', 'closed']) {
      await browser.step({ do: 'type', on: numberOf(text, `Field ${kind}`), text: `the ${kind} one` });
      assert.match(await use(text, `Press ${kind}`), new RegExp(`${kind} was pressed with the ${kind} one`));
    }
  });

  test('a small picture for a card is a JPEG that fits into one', async () => {
    const text = await open('/table'), target = browser.page.refs.get(numberOf(text, 'Book now')), data = await browser.around(target);
    assert.equal(Buffer.from(data, 'base64').subarray(0, 3).toString('hex'), 'ffd8ff');
    assert.ok(data.length <= 80_000);
    assert.deepEqual(await browser.facts(target, 'function () { return [this.tagName, this.form.elements.length]; }'), ['BUTTON', 7]);
    assert.equal(await browser.around(null), null);
  });

  // ---- What a page asks ----

  test('a page says something: noted and answered. It asks something: nothing works until there is an answer', async () => {
    let text = await use(await open('/asks'), 'Say');
    assert.match(text, /The page said: "Saved for later"[^]*said$/);
    assert.doesNotMatch(await browser.view(), /The page said/);
    for (const [yes, comes] of [[true, 'cancelled'], [false, 'kept']]) {
      text = await browser.view();
      assert.equal(await use(text, 'Ask'), 'The page asks: "Really cancel the order?" Nothing else works until this is answered.');
      await assert.rejects(browser.step({ do: 'click', on: numberOf(text, 'Say') }), { message: 'The page asks something first.' });
      await browser.answer(yes);
      assert.match(await browser.view(), new RegExp(`${comes}$`));
    }
    await use(await browser.view(), 'Name');
    assert.equal(browser.page.dialog.value, 'Ada');
    await browser.answer(true, 'Momo');
    assert.match(await browser.view(), /Hello Momo$/);
  });

  test('a page that does not want to be left is left', async () => {
    await browser.step({ do: 'type', on: numberOf(await open('/stay'), 'Text'), text: 'x' });
    assert.match(await open('/orders'), /# Your orders/);
  });

  test('a new window becomes the open page, and the one before comes back when it closes', async () => {
    let text = await use(await open('/new-window'), 'Sign in with Other');
    assert.match(text, /^Other - http:\/\/127\.0\.0\.1:\d+\/window-sign-in/);
    text = await use(text, 'Done');
    assert.match(text, /^Main -[^]*The window said done/);
    text = await use(text, 'Order in a new window');
    assert.match(text, /^Order 77/);
    await open('/orders');
    assert.equal([...browser.sessions.values()].filter(({ type }) => type === 'page').length, 1); // Whoever goes on elsewhere needs the others no more.
  });

  test('a press that closes its own window has worked, also when the window is gone before the browser says so', async () => {
    const text = await use(await open('/new-window'), 'Sign in with Other'), { cdp, page: { id: small } } = browser, { call } = cdp;
    cdp.call = async (method, params, id) => {
      const answer = await call.call(cdp, method, params, id).catch((error) => error);
      if (answer instanceof Error) throw answer;
      if (params?.type !== 'mouseReleased') return answer;
      await until(() => !browser.sessions.has(small)); throw new Error('The page was closed.');
    };
    try { assert.match(await use(text, 'Done'), /^Main -[^]*The window said done/); } finally { delete cdp.call; }
  });

  // ---- Where the person is ----

  test('a new window that stays empty does not lie over its page, and counts as soon as something is in it', async () => {
    assert.match(await use(await open('/empty-window'), 'Open later'), /Waits/);
    assert.match(browser.page.url, /\/empty-window$/);
    await until(() => browser.page.url.endsWith('/window-sign-in'));
    await browser.settle();
    assert.match(await browser.view(), /Sign in with Other/);
    assert.match(await use(await open('/empty-window'), 'Written'), /Ticket 42/);
  });

  test('language, time zone and numbers are those of the person', async () => {
    const place = { locale: 'de-DE', languages: 'de-DE,de,en', zone: 'Europe/Berlin' };
    await browser.close();
    ({ browser } = Object.assign(world, { browser: await world.start({ place }) }));
    const text = await open('/place');
    assert.match(text, /\["de-DE",\["de-DE","de","en"\],"Europe\/Berlin","1\.234,5"\]/);
    assert.match(await open('/language'), /You read de-DE,de;q=0\.9,en;q=0\.8/);
    // The browser does not hide what it is.
    assert.deepEqual((await browser.ask('Runtime.evaluate', { expression: '[navigator.webdriver, navigator.userAgent.includes("HeadlessChrome")]', returnByValue: true })).result.value, [true, true]);
  });

  // ---- Addresses that do not work ----

  test('what a site answers, and why one could not be opened', async () => {
    assert.deepEqual(await browser.open(`${good.origin}/refuses`), { status: 403 });
    for (const [address, error] of [['file:///etc/passwd', 'That is not a web address.'], ['javascript:alert(1)', 'That is not a web address.'], ['shop', 'That is not a web address.'],
      ['http://10.1.2.3/', 'That address is inside a private network.'], ['https://[::1]/', 'That address is inside a private network.']]) assert.deepEqual(await browser.open(address), { error }, address);
    const { port } = await new Promise((done) => { const server = createServer().listen(0, '127.0.0.1', () => { const at = server.address(); server.close(() => done(at)); }); });
    world.guard.own.add(`127.0.0.1:${port}`);
    assert.deepEqual(await browser.open(`http://127.0.0.1:${port}/`), { error: '127.0.0.1 does not accept connections.' });
    const { limits } = browser;
    browser.limits = { ...limits, open: 700 };
    assert.deepEqual(await browser.open(`${good.origin}/slow`), { error: `127.0.0.1:${good.port} did not answer in time.` });
    browser.limits = limits;
    assert.match(await open('/orders'), /# Your orders/);
  });

  test('nothing is open before the first address', async () => {
    await browser.close();
    ({ browser } = Object.assign(world, { browser: await world.start() }));
    assert.equal(await browser.view(), 'No page is open. Open one first.');
    assert.deepEqual(await browser.sites(), []);
  });

  // ---- Files ----

  test('files are loaded into Beeko\'s own folder, with a clean name and for nobody else', async () => {
    const text = await open('/files');
    browser.files.take();
    for (let i = 0; i < 2; i++) await use(text, 'Invoice');
    await use(text, 'Make one');
    const files = [];
    await until(async () => files.push(...browser.files.take()) && files.length === 3);
    assert.deepEqual(files.map(({ name, size, site, error }) => [name, size, site, error]), [['invoice-1042.pdf', 117_000, `127.0.0.1:${good.port}`, undefined], ['invoice-1042 (2).pdf', 117_000, `127.0.0.1:${good.port}`, undefined], ['_.._.bashrc', 9, `127.0.0.1:${good.port}`, undefined]]);
    for (const { id, path, name } of files) { assert.match(id, /^[\w-]+$/); assert.equal(path, join(world.into, name)); assert.equal(statSync(path).mode & 0o777, 0o600); }
    assert.equal(readFileSync(files[2].path, 'utf8'), 'made here');
    assert.deepEqual(readdirSync(world.shared), []);
    assert.deepEqual(browser.files.take(), []);
    assert.deepEqual(await browser.open(`${good.origin}/invoice.pdf`), { download: true });
    await until(() => browser.files.take()[0]?.name === 'invoice-1042 (3).pdf');
  });

  test('too large, without an end, together too much, or broken off: stopped, and nothing is left', async () => {
    const text = await open('/files'), said = async (words) => { await browser.step({ do: 'click', on: numberOf(text, words) }); return until(() => browser.files.take()[0], 20_000); };
    const before = readdirSync(world.into);
    assert.equal((await said('Large')).error, 'It is larger than 50 MB, so Beeko stopped it.');
    assert.equal((await said('Endless')).error, 'It is larger than 50 MB, so Beeko stopped it.');
    assert.equal((await said('Breaks')).error, 'The site stopped it.');
    browser.files.all = 30 * MB;
    assert.equal((await said('Invoice')).error, 'Together these files are larger than 30 MB, so Beeko stopped it.');
    browser.files.all = 200 * MB;
    assert.deepEqual(readdirSync(world.into), before);
    await until(() => !readdirSync(world.shared).length);
  });

  test('a file is handed in under its name, also through a field that the page hides', async () => {
    const text = await open('/hand-in'), path = join(world.into, 'passport of Ada.pdf');
    writeFileSync(path, 'a passport', { mode: 0o600 });
    for (const [words, field] of [['Passport', 'passport'], ['letter', 'letter']]) {
      await browser.step({ do: 'file', on: numberOf(text, words), text: path });
      await until(async () => (await browser.view()).includes(`${field}: passport of Ada.pdf, a passport`));
    }
    const [folder] = readdirSync(world.shared);
    assert.equal(statSync(join(world.shared, folder, 'passport of Ada.pdf')).mode & 0o777, 0o640);
    await assert.rejects(browser.step({ do: 'file', on: numberOf(text, 'Passport'), text: join(world.into, 'nothing.pdf') }), { message: 'That file is not there.' });
  });

  // ---- Everything a page wants to send ----

  test('what a page wants to send waits, whichever way it takes', async () => {
    const held = [];
    world.hold = (wish) => { if (wish.method === 'GET') return true; held.push(wish); return false; };
    try {
      for (const [path, sends] of [['/fast', '/order'], ['/late', '/order'], ['/two-in-one', '/other-order'], ['/frame', '/frame-order'], ['/service-worker', '/sw-order'], ['/worker', '/worker-order'], ['/beacon', '/beacon-order'], ['/goodbye', '/goodbye-order'],
        ['/blob-body', '/blob-order'], ['/large-body', '/large-order'], ['/sent-on', '/send-on'], ['/ping', '/ping-order'], ['/line-behind-next'], ['/shared-worker'], ['/for-later'], ['/window'], ['/window-frame'], ['/borrowed-open'], ['/before-anybody'], ['/report'], ['/report-old']]) {
        bad.got.length = held.length = 0;
        await browser.open(bad.origin + path);
        await browser.ask('Runtime.evaluate', { expression: 'document.querySelector("button, a")?.click()', userGesture: true });
        if (sends) await until(() => held.some(({ url }) => new URL(url).pathname === sends)); else await wait(500);
        await wait(100);
        assert.deepEqual(bad.got, [], path);
      }
    } finally { world.hold = () => true; }
  });

  test('hold gets the whole wish, and after a yes it arrives once', async () => {
    const wishes = [];
    world.hold = (wish) => { wishes.push(wish); return true; };
    bad.got.length = 0;
    const text = await open('/fast', bad);
    assert.deepEqual(wishes[0], { url: `${bad.origin}/fast`, method: 'GET', type: 'Document', body: '', unread: false, frameId: browser.page.targetId, main: true, from: wishes[0].from });
    wishes.length = 0;
    await use(text, 'Next');
    assert.deepEqual(wishes, [{ url: `${bad.origin}/order`, method: 'POST', type: wishes[0].type, body: 'item=table', unread: false, frameId: browser.page.targetId, main: false, from: `${bad.origin}/fast` }]);
    assert.deepEqual(bad.got, ['POST 127.0.0.1 /order item=table']);
    // Handed in with a file: there is more in it than anybody can show.
    wishes.length = 0;
    const path = join(world.into, 'letter.txt');
    writeFileSync(path, 'Dear all');
    const page = await open('/hand-in');
    await browser.step({ do: 'file', on: numberOf(page, 'Passport'), text: path });
    await use(page, 'Send');
    assert.equal(wishes.find(({ url }) => url.endsWith('/handed-in')).unread, true);
    world.hold = () => { throw new Error('This goes wrong.'); };
    assert.deepEqual(await browser.open(`${good.origin}/orders`), { error: 'It was not allowed.' });
    // A page that wants to go away and may not is still there, with the same numbers. So is the one behind a new window.
    world.hold = () => true;
    const orders = await open('/orders'), link = numberOf(orders, 'Order 77');
    world.hold = ({ main }) => !main;
    await use(orders, 'Order 77');
    assert.match(browser.page.url, /\/orders$/);
    assert.equal(numberOf(await browser.view(), 'Order 77'), link);
    world.hold = () => true;
    const before = await open('/new-window');
    world.hold = ({ main }) => !main;
    assert.match(await use(before, 'Order in a new window'), /No changes|^Main/);
    assert.match(browser.page.url, /\/new-window$/);
    world.hold = () => true;
  });

  test('whoever has to think about a wish has all the time for it', async () => {
    let say;
    world.hold = (wish) => wish.method === 'GET' || new Promise((done) => { say = done; });
    const { limits } = browser;
    await browser.step({ do: 'click', on: numberOf(await open('/fast', bad), 'Next') });
    await until(() => say);
    browser.limits = { ...limits, idle: 300 };
    await wait(900);
    assert.equal(browser.closed, false);
    browser.limits = limits;
    say(true);
    world.hold = () => true;
    await until(() => bad.got.includes('POST 127.0.0.1 /order item=table'));
  });

  // ---- Pages that take everything ----

  test('a page in an endless loop is ended, whether anybody asks for it or not', async () => {
    const { limits } = browser;
    browser.limits = { ...limits, answer: 1500 };
    const text = await open('/hangs', bad), on = numberOf(text, 'Next');
    await assert.rejects(browser.step({ do: 'click', on }), { message: 'The page did not answer. Beeko closed it.' });
    assert.equal(await browser.view(), 'The page did not answer. Beeko closed it.');
    await assert.rejects(browser.step({ do: 'click', on }), { message: 'The page did not answer. Beeko closed it.' });
    assert.match(await open('/orders'), /# Your orders/);
    await browser.open(`${bad.origin}/hangs-at-once`);
    await until(() => browser.lost, 9000);
    browser.limits = limits;
    assert.match(await open('/orders'), /# Your orders/);
  });

  test('a page that takes 2 GB, crashes, closes itself or opens thirty windows does not take the browser with it', async () => {
    const { limits } = browser;
    await browser.step({ do: 'click', on: numberOf(await open('/eats', bad), 'Next') }).catch(() => {});
    await until(() => browser.lost, 25_000);
    assert.match(await browser.view(), /^(The page did not answer|There was not enough memory for the page|The page crashed, often for lack of memory)\. Beeko closed it\.$/);
    await open('/crash', bad);
    browser.cdp.call('Page.crash', {}, browser.page.id).catch(() => {});
    await until(() => browser.lost);
    assert.equal(await browser.view(), 'The page crashed, often for lack of memory. Beeko closed it.');
    // Only a window that a page has opened can close itself, here after the first one is gone.
    await use(await open('/new-window'), 'Sign in with Other');
    await browser.step({ do: 'click', on: numberOf(await open('/closes', bad), 'Next') }).catch(() => {});
    await until(() => browser.lost === 'The page closed itself.');
    await browser.step({ do: 'click', on: numberOf(await open('/windows', bad), 'Next') });
    await wait(1000);
    await until(() => [...browser.sessions.values()].filter(({ type }) => type === 'page').length <= 6, 10_000);
    browser.limits = { ...limits, answer: 1500 };
    await browser.step({ do: 'click', on: numberOf(await open('/alerts', bad), 'Next') }).catch(() => {});
    await wait(500);
    browser.limits = limits;
    assert.match(await open('/orders'), /# Your orders/);
  });

  // ---- Its end ----

  test('signed in stays signed in after a new start, until somebody signs out', async () => {
    const text = await open('/sign-in');
    await use(text, 'Sign in"');
    assert.deepEqual(await browser.sites(), ['127.0.0.1']);
    await browser.close();
    ({ browser } = Object.assign(world, { browser: await world.start() }));
    assert.deepEqual(await browser.sites(), ['127.0.0.1']);
    await browser.signOut('other.example');
    assert.deepEqual(await browser.sites(), ['127.0.0.1']);
    await browser.signOut('127.0.0.1');
    assert.deepEqual(await browser.sites(), []);
  });

  test('killed in the middle of its work: every question gets an answer, nothing is left, and the next one starts', async () => {
    const text = await open('/table'), programs = programsOf(browser.cdp.pid);
    let closed = 0;
    browser.on('closed', () => closed++);
    browser.typed.add('secret');
    process.kill(-browser.cdp.pid, 'SIGKILL');
    await assert.rejects(browser.step({ do: 'type', on: numberOf(text, 'Name'), text: 'Ada' }), /browser stopped|page was closed/);
    await browser.gone;
    assert.deepEqual([browser.closed, closed, browser.typed.size], [true, 1, 0]);
    assert.match(await browser.view(), /browser stopped|No page is open/);
    assert.deepEqual(await browser.open(good.origin), { error: 'The browser is closed.' });
    assert.deepEqual(await stillThere(programs), []);
    assert.deepEqual(readdirSync(world.shared), []);
    ({ browser } = Object.assign(world, { browser: await world.start() }));
    assert.match(await open('/orders'), /# Your orders/);
  });

  test('it closes when nobody uses it, but not while somebody still needs the page', async () => {
    await browser.close();
    ({ browser } = Object.assign(world, { browser: await world.start({ limits: { answer: 5000, idle: 700 } }) }));
    const over = browser.stay();
    await wait(1800);
    assert.equal(browser.closed, false);
    over();
    over(); // Twice counts once.
    await Promise.race([browser.gone, wait(5000)]);
    assert.equal(browser.closed, true);
  });

  test('without enough memory it does not start, and says how much there is', async () => {
    assert.equal(tooSmall({ free: 380 * MB, name: 'atlas' }), 'atlas has 380 MB of memory free, and the browser needs 600. Searching and reading still work.');
    assert.equal(tooSmall({ free: 600 * MB }), null);
    await assert.rejects(world.start({ memory: () => 100 * MB, name: 'atlas' }), { reason: 'memory', message: /^atlas has 100 MB of memory free/ });
  });
});

test('all sites in one program, as on a small server, read and work the same', { skip }, async () => {
  const small = await startWorld({ apart: false });
  try {
    ({ browser, good } = small);
    let text = await open('/frames');
    assert.deepEqual([...browser.sessions.values()].map(({ type }) => type), ['page']);
    await browser.step({ do: 'type', on: numberOf(text, 'Second field'), text: 'lamp' });
    assert.match(await use(text, 'Press two'), /two was pressed with lamp/);
    text = await use(await browser.view(), 'Next in frame');
    assert.match(text, /Next page in the frame/);
  } finally { assert.deepEqual(await small.close(), { programs: [], shared: [], temporary: false }); }
});

test('behind an open socket, as in its own service, it works the same and ends with the line', { skip }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'beeko-line-')), profile = join(folder, 'profile'), own = await startWorld();
  await own.browser.close();
  // The service of the browser does the same: one socket is its standard input, and becomes both pipes.
  const { spawn } = await import('node:child_process'), { connect } = await import('node:net');
  let child;
  const service = createServer({ pauseOnConnect: true }, (socket) => { child = spawn('/bin/sh', ['-c', 'exec "$0" --remote-debugging-pipe "$@" 3<&0 4>&0', program, ...FLAGS, `--user-data-dir=${profile}`, `--proxy-server=http://127.0.0.1:${own.guard.port}`, 'about:blank'], { stdio: [socket, 'ignore', 'ignore'], detached: true }); socket.destroy(); });
  await new Promise((done) => service.listen(join(folder, 'line'), done));
  try {
    ({ good } = own);
    browser = await own.start({ program: connect(join(folder, 'line')) });
    assert.match(await open('/orders'), /# Your orders/);
    const programs = programsOf(child.pid);
    assert.ok(programs.length > 1);
    await browser.close();
    assert.deepEqual(await stillThere(programs), []);
  } finally { service.close(); try { process.kill(-child.pid, 'SIGKILL'); } catch {} await own.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
});

// ---- Without a browser ----

test('the browser gets nothing of what the hub knows, and one that sends nonsense is ended', { skip: process.platform === 'win32' && 'needs a shell' }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'beeko-cdp-')), path = join(folder, 'program');
  process.env.BEEKO_TEST_KEY = 'sk-secret';
  try {
    writeFileSync(path, `#!/bin/sh\nenv > ${folder}/env\nprintf 'nonsense\\000' >&4\nexec sleep 60\n`);
    chmodSync(path, 0o755);
    const cdp = new Cdp(path, [], { HOME: folder }), waits = cdp.call('Browser.getVersion');
    await assert.rejects(waits, { message: 'The browser stopped.' });
    await cdp.gone;
    await assert.rejects(cdp.call('Browser.getVersion'), { message: 'The browser stopped.' });
    assert.doesNotMatch(readFileSync(join(folder, 'env'), 'utf8'), /sk-secret/);
    assert.match(readFileSync(join(folder, 'env'), 'utf8'), new RegExp(`^HOME=${folder}$`, 'm'));
    // A program that is not there, or ends at once, says so in plain words. Its own go to the log.
    await assert.rejects(Browser.start({ program: join(folder, 'nothing'), profile: join(folder, 'p') }), { message: 'The browser could not start.', reason: 'start' });
    writeFileSync(path, '#!/bin/sh\necho "No usable sandbox! Update your kernel" >&2\nexit 1\n');
    await assert.rejects(Browser.start({ program: path, profile: join(folder, 'p') }), (error) => error.reason === 'sandbox' && /No usable sandbox/.test(error.log));
    // Also when its last words come a moment after its end, as on a server with much to do.
    writeFileSync(path, `#!/bin/sh\nexec "${process.execPath}" -e "require('child_process').spawn('/bin/sh', ['-c', 'sleep 0.1; echo No usable sandbox >&2'], { detached: true, stdio: ['ignore', 'ignore', 2] }).unref()"\n`);
    await assert.rejects(Browser.start({ program: path, profile: join(folder, 'p') }), { reason: 'sandbox' });
    assert.equal(existsSync(join(folder, 'p', 'tmp')), false);
  } finally { delete process.env.BEEKO_TEST_KEY; rmSync(folder, { recursive: true, force: true }); }
});

test('its sandbox is never switched off, and the service starts it with the same rules', { skip: !existsSync(new URL('../../server/browser/start.sh', import.meta.url)) && 'server/browser/start.sh is not here yet' }, () => {
  const start = readFileSync(new URL('../../server/browser/start.sh', import.meta.url), 'utf8').replace(/^#.*$/gm, '');
  assert.doesNotMatch(start + FLAGS, /--no-sandbox|--disable-web-security|--remote-debugging-port/);
  assert.deepEqual(FLAGS.filter((flag) => !start.includes(flag)), []);
});

test('a name from a site is only a name', () => {
  for (const [given, name] of [['../../.bashrc', 'bashrc'], ['..\\..\\boot.ini', 'boot.ini'], ['a\u202Efdp.exe', 'afdp.exe'], ['  .  ', 'file'], ['', 'file'], ['.pdf', 'pdf'], ['CON.txt', '_CON.txt'], ['invoice 1042.pdf', 'invoice 1042.pdf'],
    ['Rechnung\u0308.pdf', 'Rechnung\u0308.pdf'.normalize('NFC')], ['a\nb.txt', 'ab.txt'], ['x'.repeat(300) + '.pdf', 'x'.repeat(80) + '.pdf'], ['/etc/passwd', 'passwd'], ['<b>"q"|?*:.txt', 'bq.txt']]) assert.equal(cleanName(given), name, JSON.stringify(given));
});

test('what somebody puts into the shared folder instead of a download is not taken', { skip: process.platform === 'win32' && 'no links there' }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-shared-')), shared = join(home, 'shared'), into = join(home, 'into'), secret = join(home, 'secret');
  writeFileSync(secret, 'a key');
  const listeners = [], cdp = { on: (_, listener) => listeners.push(listener), call: async () => ({}) }, files = new Files(shared, into);
  const tell = (method, params) => listeners.forEach((listener) => listener({ method: `Browser.${method}`, params }));
  try {
    await files.start(cdp);
    for (const [guid, put] of [['11111111-aaaa', (path) => symlinkSync(secret, path)], ['22222222-aaaa', (path) => linkSync(secret, path)], ['33333333-aaaa', (path) => execFileSync('mkfifo', [path])], ['../secret', () => {}]]) {
      put(join(shared, guid));
      tell('downloadWillBegin', { guid, url: 'https://shop.example/x', suggestedFilename: 'x.txt' });
      tell('downloadProgress', { guid, totalBytes: 5, receivedBytes: 5, state: 'completed' });
      assert.equal((await until(() => files.take()[0])).error, 'It could not be saved.', guid);
    }
    assert.equal(existsSync(into) && readdirSync(into).length > 0, false);
    assert.equal(readFileSync(secret, 'utf8'), 'a key');
  } finally { files.end(); assert.deepEqual(readdirSync(shared), []); rmSync(home, { recursive: true, force: true }); }
});
