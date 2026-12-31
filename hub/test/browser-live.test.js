// The person has the browser: pictures, taps, letters, lists and questions. And what the AI gets to know of it afterwards: nothing that was typed.
import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';
import { Browser } from '../src/browser/browser.js';
import { Live } from '../src/browser/live.js';
import { numberOf, skip, startWorld } from './browser-sites.js';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (what, ms = 6000) => { for (const end = performance.now() + ms; performance.now() < end; await wait(25)) { const value = await what(); if (value) return value; } assert.fail(`It did not happen within ${ms} ms: ${what}`); };

test('hide takes out what was typed, in every way in which a page gives it back', () => {
  const browser = new Browser(), hides = (typed, text) => { browser.typed = new Set(typed); return browser.hide(text); };
  for (const [typed, text, left] of [
    [['correct horse/9'], 'Your password correct horse/9 is weak, Correct Horse/9 too. /x?p=correct%20horse%2F9&q=correct+horse%2f9', 'Your password [hidden] is weak, [hidden] too. /x?p=[hidden]&q=[hidden]'],
    [['a-b+c(d)[e]{f}^$|\\.*?/&=#%"\'<ü>'], 'It is a-b+c(d)[e]{f}^$|\\.*?/&=#%"\'<ü>.', 'It is [hidden].'], [['4242 4242 4242 4242'], '4242424242424242 and 4242-4242-4242-4242', '[hidden] and [hidden]'], [['123456'], 'Code 123 456, 1123456', 'Code [hidden], 1[hidden]'],
    [['blue', 'blue-tiger'], 'blue-tiger', '[hidden]'], [['737'], 'CVC 737, order 77371', 'CVC [hidden], order 77371'], [['two  words'], 'two words', '[hidden]'], [[], 'nothing', 'nothing']]) assert.equal(hides(typed, text), left, text);
});

describe('taking the browser over', { skip }, () => {
  let world, browser, good, bad, live, pictures, told, ends;
  before(async () => { world = await startWorld(); ({ browser, good, bad } = world); });
  after(async () => { assert.deepEqual(await world.close(), { programs: [], shared: [], temporary: false }); });

  afterEach(async () => { await live?.stop(); world.hold = () => true; });

  /** A phone that shows every picture at once, unless slow. */
  async function take(path, { site = good, slow = false, ...more } = {}) {
    if (path) { const { error } = await browser.open(site.origin + path); assert.equal(error, undefined); }
    [pictures, told, ends] = [[], [], []];
    live = new Live(browser, (picture) => { pictures.push(picture); if (!slow) setTimeout(() => live.shown(picture.n), 5); }, { width: 390, height: 640, tell: (now) => told.push(now), over: (why) => ends.push(why), ...more });
    await live.start();
    return live;
  }
  const now = () => told.at(-1);
  /** Where something is in the picture. inside: the frame around it. */
  async function spot(selector, inside) {
    const ask = async (id, expression) => (await browser.ask('Runtime.evaluate', { expression, returnByValue: true }, id)).result.value;
    const { id } = browser.page, own = [...browser.sessions].find(([, { type, page }]) => type === 'iframe' && page === browser.page)?.[0];
    const box = (what) => `(()=>{const e=document.querySelector(${JSON.stringify(what)});if(!e)return null;const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height,visualViewport.scale,visualViewport.offsetLeft,visualViewport.offsetTop]})()`;
    let [left, top, width, height, scale, x, y] = await until(() => ask(inside ? own : id, box(selector)));
    if (inside) { const [outer, over, , , ...rest] = await ask(id, box(inside)); [left, top] = [left + outer + 2, top + over + 2]; [scale, x, y] = rest; }
    return { x: (left + width / 2 - x) * scale, y: (top + height / 2 - y) * scale };
  }
  const tap = async (selector, inside) => live.input({ do: 'tap', ...await spot(selector, inside) });
  /** Letter by letter, as the page of the phone sends them. < is Backspace. */
  const type = async (words) => { for (const one of words) await live.input(one === '<' ? { do: 'key', key: 'Backspace' } : { do: 'text', text: one }); };
  const key = (name) => live.input({ do: 'key', key: name });
  /** The person gives it back, and this is what the AI reads. */
  const back = async () => { await live.stop(); await browser.settle(); return browser.view(); };

  test('a page that comes while the phone answers slowly is shown too, although it stands still by then', async () => {
    const script = (expression) => browser.ask('Runtime.evaluate', { expression, returnByValue: true });
    await take('/sign-in', { slow: true });
    await until(() => pictures[0]);
    for (const color of ['red', 'lime']) { await script(`document.body.style.background = '${color}'`); await wait(150); } // As many pictures as Chromium makes while nobody answers.
    await script("setTimeout(() => location = '/account', 0)");
    await until(() => /account$/.test(browser.page.url));
    await wait(300);
    live.shown(1);
    const { n } = await until(() => pictures[1]); // The one from before, which was waiting.
    live.shown(n);
    await until(() => pictures.at(-1).n > n);
  });

  test('pictures are twice as sharp as the phone counts, and only one is on its way', async () => {
    await take('/typed', { slow: true });
    const first = await until(() => pictures[0]), data = Buffer.from(first.data, 'base64');
    assert.deepEqual([first.n, first.width, first.height, data.subarray(0, 3).toString('hex')], [1, 780, 1280, 'ffd8ff']);
    // The size stands in the JPEG itself, behind the mark FFC0.
    const at = data.indexOf(Buffer.from([0xff, 0xc0]));
    assert.deepEqual([data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)], [780, 1280]);
    await tap('#k');
    await type('abc');
    await wait(300);
    assert.equal(pictures.length, 1);
    live.shown(1);
    await until(() => pictures.length === 2);
    await wait(300);
    assert.equal(pictures.length, 2);
    live.shown(1); // Said once already. It does not count for the second one.
    await wait(150);
    assert.equal(pictures.length, 2);
    await live.stop();
  });

  test('a caret that blinks is not sent for ever, and a slow line gets smaller pictures', async () => {
    await take('/typed');
    await tap('#k');
    await wait(4500);
    const { length } = pictures;
    assert.ok(length < 12, `${length} pictures of a page that stands still`);
    await wait(1500);
    assert.equal(pictures.length, length);
    await type('a'); // From now on it is worth a look again.
    await until(() => pictures.length > length);
    await live.stop();
    await take('/long?n=80', { slow: true });
    const { data } = await until(() => pictures[0]);
    await wait(1000);
    live.shown(1);
    const { data: next } = await until(() => pictures[1]);
    assert.ok(next.length < data.length * 0.9, `${data.length} and then ${next.length}`);
  });

  test('a phone that is turned gets the page in its new size, with everything that was typed', async () => {
    await take('/typed');
    await tap('#k');
    await type('hello');
    await browser.ask('Runtime.evaluate', { expression: 'globalThis.widths = []; addEventListener("resize", () => widths.push(screen.width))' });
    await wait(300);
    const { length } = pictures;
    await live.resize({ width: 390, height: 640 }); // Its line was gone for a moment. It gets a new picture, and the page notices nothing.
    await until(() => pictures.length > length);
    assert.deepEqual((await browser.ask('Runtime.evaluate', { expression: 'widths', returnByValue: true })).result.value, []);
    await live.resize({ width: 640, height: 300 });
    await until(() => pictures.some(({ width, height }) => width === 1280 && height === 600));
    await type(' you');
    assert.match(await back(), /h e l l o y o u$/);
    assert.equal((await browser.ask('Runtime.evaluate', { expression: 'k.value' })).result.value, 'hello you');
    assert.equal((await browser.ask('Runtime.evaluate', { expression: 'innerWidth' })).result.value, 1280); // The AI has its own size again.
  });

  test('a password: sent by a form, in an address, with a corrected letter, in a frame of another site, letter by letter in six fields', async () => {
    const secret = 'correct horse/9';
    for (const [path, inside] of [['/sign-in'], ['/sign-in-by-address'], ['/sign-in-frame', 'iframe']]) {
      await take(path);
      await tap('[name=user]', inside);
      await type('ada');
      await tap('[name=password]', inside);
      await until(() => now().field === 'password');
      await type('correct hors');
      await type('x<e/9');
      await key('Enter');
      await wait(400);
      const text = await back();
      assert.match(text, /\[hidden\]/, path);
      for (const form of [secret, encodeURIComponent(secret), 'correct+horse%2F9', 'correct horse', 'horse']) assert.ok(!text.toLowerCase().includes(form.toLowerCase()), `${path}: ${form} stands in:\n${text}`);
      if (path === '/sign-in-by-address') assert.match(text, /Welcome \[hidden\] - http:\/\/127\.0\.0\.1:\d+\/signed-in-by-address\n/);
      // Neither now nor when the page is looked at in another way.
      assert.doesNotMatch(await browser.view({ words: 'your' }) + browser.hide((await browser.open(browser.page.url), browser.page.url)), /horse/);
    }
    await take('/code');
    await tap('input');
    assert.equal(now().field, 'code');
    await type('482913');
    await wait(100);
    let text = await back();
    assert.doesNotMatch(text, /482913/);
    assert.match(text, /Your code \[hidden\] was right/);
    // The same, but the finger goes to each field by itself.
    await take('/code');
    await browser.ask('Runtime.evaluate', { expression: 'all.forEach((f)=>{f.oninput=null})' });
    for (let i = 1; i <= 6; i++) { await tap(`input:nth-of-type(${i})`); await type(String(i + 2)); }
    await live.stop();
    assert.equal(browser.hide('Your code 345678'), 'Your code [hidden]');
  });

  test('what stands in a field of the person is never shown, also in one that the AI had filled in', async () => {
    browser.typed.clear();
    const text = (await browser.open(`${good.origin}/table`), await browser.view());
    await browser.step({ do: 'type', on: numberOf(text, 'field "Name"'), text: 'Ada Stone' });
    assert.match(await browser.view(), /field "Name" = "Ada Stone"/);
    await take();
    await tap('[name=who]');
    await key('End');
    await type('<<<<<X');
    assert.match(await back(), /field "Name" \(filled\)/);
  });

  test('a list, wherever it stands, comes to the phone, and the choice goes back', async () => {
    await take('/country');
    const at = await spot('#c');
    await live.input({ do: 'tap', ...at });
    assert.deepEqual(now().asks, { kind: 'choose', title: 'Country', value: 'Austria', options: ['Austria', 'Ghana', 'Peru'] });
    await live.input({ do: 'pick' }); // Closed without a choice.
    assert.equal(now().asks, undefined);
    await live.input({ do: 'tap', ...at });
    await live.input({ do: 'pick', text: 'Ghana' });
    assert.equal(now().asks, undefined);
    assert.match(await back(), /choice "Country" = "Ghana"[^]*You chose Ghana/);
    for (const path of ['/lists', '/lists?wide=1']) {
      await take(path);
      for (const [selector, inside, title] of [['#same', undefined, 'Same'], ['#other', undefined, 'Other'], ['x-closed', undefined, 'Closed']]) {
        await browser.ask('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})` });
        await wait(100);
        await live.input({ do: 'tap', ...await spot(selector, inside) });
        assert.equal(now().asks?.title, title, path);
        await live.input({ do: 'pick', text: 'Peru' });
      }
      assert.equal((await back()).match(/= "Peru"/g)?.length, 3, path);
    }
  });

  test('a question of the page comes to the phone, and the page goes on with the answer', async () => {
    await take('/asks');
    const press = async (words) => { const at = await browser.ask('Runtime.evaluate', { expression: `[...document.querySelectorAll('button')].findIndex((b)=>b.textContent==='${words}')+1`, returnByValue: true }); return tap(`button:nth-of-type(${at.result.value})`); };
    const says = async () => (await browser.ask('Runtime.evaluate', { expression: 'o.textContent' })).result.value;
    for (const [words, asks, pick, comes] of [['Say', { kind: 'tell', title: 'Saved for later' }, '', 'said'], ['Ask', { kind: 'yes', title: 'Really cancel the order?' }, 'yes', 'cancelled'], ['Ask', { kind: 'yes', title: 'Really cancel the order?' }, 'no', 'kept'],
      ['Ask', { kind: 'yes', title: 'Really cancel the order?' }, undefined, 'kept'], ['Name', { kind: 'words', title: 'Your name?', value: 'Ada' }, 'secret name', 'Hello secret name'], ['Name', { kind: 'words', title: 'Your name?', value: 'Ada' }, undefined, 'Hello null']]) {
      await press(words);
      assert.deepEqual(now().asks, asks);
      await live.input({ do: 'text', text: 'x' }); // Nothing else works meanwhile, and nothing hangs.
      await live.input({ do: 'pick', text: pick });
      assert.equal(now().asks, undefined);
      assert.equal(await says(), comes);
    }
    await press('Ask');
    assert.match(await back(), /kept$/); // Left without an answer is no.
    assert.equal(browser.hide('secret name'), '[hidden]');
  });

  test('the phone learns where the browser is and which keyboard fits', async () => {
    await take('/fields');
    assert.deepEqual(now(), { address: `${good.origin}/fields`, site: `127.0.0.1:${good.port}`, field: 'none' });
    for (const [selector, field] of [['[type=email]', 'email'], ['[type=tel]', 'phone'], ['[type=number]', 'number'], ['[type=password]', 'password'], ['textarea', 'text'], ['h1', 'none'], ['[contenteditable]', 'text'], ['[readonly]', 'none'], ['[type=date]', 'number'], ['x-open', 'text']]) {
      await tap(selector);
      assert.equal(now().field, field, selector);
    }
    // The finger on the first part of the date, the month, as everybody does it.
    const { x, y } = await spot('[type=date]');
    await live.input({ do: 'tap', x: x - 24, y });
    await type('01152027');
    assert.equal((await browser.ask('Runtime.evaluate', { expression: 'document.querySelector("[type=date]").value' })).result.value, '2027-01-15');
    await tap('a');
    await until(() => now().address === `${good.origin}/orders` && now().field === 'none');
    await live.stop();
  });

  test('a page behind the picture can be scrolled, and a window for signing in comes and goes', async () => {
    await take('/long?n=80');
    await live.input({ do: 'scroll', x: 200, y: 300, dy: 500 });
    await until(async () => (await browser.ask('Runtime.evaluate', { expression: 'scrollY' })).result.value > 100);
    await live.stop();
    await take('/new-window');
    await tap('button');
    await until(() => now().address.endsWith('/window-sign-in'));
    const shown = pictures.length;
    await until(() => pictures.length > shown || pictures.length > 1);
    await tap('input');
    await type('secret code');
    await tap('button');
    await until(() => now().address.endsWith('/new-window'));
    await until(async () => (await browser.view()).includes('The window said done'));
    await live.stop();
    assert.equal(browser.hide('secret code'), '[hidden]');
  });

  test('while the person has it, nothing waits. Lines of their own only work after "Load again with everything on", and no longer when it is given back', async () => {
    const asked = [];
    world.hold = (wish) => { asked.push(wish.url); return wish.method === 'GET'; };
    const lines = async () => (await browser.ask('Runtime.evaluate', { expression: 'typeof WebSocket + typeof RTCPeerConnection + ("serviceWorker" in navigator)' })).result.value;
    await take('/chat', { site: bad });
    assert.equal(await lines(), 'undefinedundefinedfalse');
    asked.length = bad.got.length = 0;
    await live.input({ do: 'reload' });
    await until(async () => await lines().catch(() => '') === 'functionfunctionfalse' || /^functionfunction/.test(await lines().catch(() => '')));
    await wait(300);
    await tap('#m');
    await type('hello Lena');
    await key('Enter');
    await until(() => bad.got.includes('LINE hello Lena'));
    assert.deepEqual(asked, []);
    await live.stop();
    assert.match(await browser.view(), /Team chat/);
    assert.equal(await lines(), 'undefinedundefinedfalse');
    bad.got.length = 0;
    await browser.step({ do: 'click', on: numberOf((await browser.open(`${bad.origin}/fast`), await browser.view()), 'Next') });
    await until(() => asked.some((url) => url.endsWith('/order')));
    assert.deepEqual(bad.got, []);
    world.hold = () => true;
  });

  test('a page that hangs under the finger is ended, and the phone is told', async () => {
    const { limits } = browser;
    browser.limits = { ...limits, answer: 1200 };
    await take('/hangs', { site: bad });
    await tap('button');
    await until(() => now().asks?.title === 'The page did not answer. Beeko closed it.');
    assert.deepEqual([now().asks.kind, now().address], ['tell', 'about:blank']);
    await live.input({ do: 'pick', text: '' });
    assert.equal(now().asks, undefined);
    browser.limits = limits;
    assert.equal(await back(), 'The page did not answer. Beeko closed it.');
  });

  test('nobody touches it for a while, or the browser ends: it says so once', async () => {
    await take('/orders', { quiet: 600 });
    await wait(350);
    await live.input({ do: 'scroll', x: 5, y: 5, dy: 1 });
    await wait(350);
    assert.deepEqual(ends, []);
    await until(() => ends.length);
    await wait(700);
    assert.deepEqual(ends, ['quiet']);
    await live.stop();
    assert.equal(browser.person, null);
    await take('/orders');
    await browser.close();
    assert.deepEqual(ends, ['closed']);
    await live.stop();
    await live.input({ do: 'tap', x: 5, y: 5 });
    ({ browser } = Object.assign(world, { browser: await world.start() }));
  });
});
