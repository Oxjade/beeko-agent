// The app in a real browser with a clock that only moves when the test says so, and a computer that says what the test wants.
// It looks at moments that nobody can meet by hand: the very first picture, a phone that is turned, two quick steps back, a tap on a link while the reply is written.
//   node app/test/moves.mjs            runs all of them
//   node app/test/moves.mjs link name  runs only these
// Needs Playwright. SHOTS=<folder> keeps pictures, APP=<folder> uses a build you made before.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { buildApp } from '../../scripts/build-app.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`); }

const app = process.env.APP ? resolve(process.env.APP) : mkdtempSync(join(tmpdir(), 'beeko-moves-'));
if (!process.env.APP) await buildApp(app, { quiet: true });
const kinds = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://x').pathname;
  try { const body = readFileSync(join(app, path === '/' ? 'index.html' : path)); response.writeHead(200, { 'content-type': kinds[extname(path) || '.html'] ?? 'text/plain' }); response.end(body); } catch { response.writeHead(404); response.end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** What a test gets. query: how the demo begins. taken: the computer of the demo goes, and window.hear(message) speaks for a new one. */
async function open(query, { width = 390, height = 844, taken = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, locale: 'en-US' }), page = await context.newPage();
  page.setDefaultTimeout(30_000);
  await page.addInitScript(() => { window.beekoManual = true; window.opened = []; window.open = (address) => { window.opened.push(address); return null; }; });
  await page.goto(`http://127.0.0.1:${server.address().port}/?demo${query}`);
  await page.waitForFunction(() => window.ready === true);
  const t = {
    page, close: () => context.close(),
    /** Lets time pass, in pictures of 20 ms or more. Now and then the page itself gets its turn. */
    async run(ms, step = 50) { for (let left = ms; left > 0; left -= step) await page.evaluate((n) => window.step(n), Math.min(step, left)); },
    /** Goes on until this is true in the page. */
    async until(what, ...given) { for (let i = 0; i < 200; i++) { if (await page.evaluate(what, ...given)) return; await t.run(50); await page.waitForTimeout(10); } assert.fail(`This never came: ${what}`); },
    hear: (...messages) => page.evaluate((list) => { for (const message of list) window.hear(message); }, messages),
    async tap(place) { const box = await page.locator(place).last().boundingBox(); assert.ok(box, `${place} cannot be seen`); await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(60); },
    async shot(name) { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }); },
  };
  if (taken) {
    await page.evaluate(() => { window.beeko.hub.connect((onLink, onMessage) => { window.hear = onMessage; onLink('online'); return { send: () => true, close() {}, wake() {} }; }, { hubName: 'Test PC' }); });
    await t.hear({ type: 'ready', version: 3, hubName: 'Test PC', settings, history: [], more: false, busy: false, status: null, cards: [], jobs: [], upcoming: [] });
  }
  return t;
}
const settings = { baseUrl: 'https://ai.test', model: 'm', ready: true, thinking: false, tools: 'native', images: false, local: false, zone: 'UTC', home: null, quiet: null, checkIn: [], names: { person: '', beeko: 'Beeko' }, webSearch: false };
const at = Date.now(), asked = (text) => ({ type: 'message', message: { id: 'u1', role: 'user', text, at } }), begun = { type: 'message', message: { id: 'a1', role: 'assistant', text: '', at } };

const tests = {
  /** Before the first moment has passed there is nothing of Beeko: it gathers out of the dark. */
  async start() {
    const t = await open('');
    await t.page.evaluate(() => window.step(0));
    const picture = (await t.page.screenshot({ clip: { x: 0, y: 76, width: 390, height: 330 } })).toString('base64');
    const lit = await t.page.evaluate(async (data) => {
      const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), brush = canvas.getContext('2d'); brush.drawImage(image, 0, 0);
      const { data: dots } = brush.getImageData(0, 0, image.width, image.height); let count = 0;
      for (let i = 0; i < dots.length; i += 4) if (dots[i] + dots[i + 1] + dots[i + 2] > 150) count += 1;
      return count;
    }, picture);
    assert.ok(lit < 40, `${lit} dots of light at the first moment`);
    await t.run(1500);
    assert.ok(await t.page.evaluate(() => window.beeko.orb.box), 'and then it is there');
    await t.close();
  },

  /** A name of a file has no place where it may be broken, so it breaks anywhere and stays in the card. */
  async name() {
    const plan = [['Rename scan_2026_12_24_steuererklaerung_final.pdf', 'doing'], ['Kraftfahrzeughaftpflichtversicherung kündigen', 'todo'], ['Tell you', 'todo']].map(([text, state]) => ({ text, state, ...(state === 'doing' && { started: at }) }));
    const out = () => [...document.querySelectorAll('.bk-steps-card')].filter((card) => card.offsetWidth).flatMap((card) => {
      const edge = card.getBoundingClientRect(), range = document.createRange();
      return [...card.querySelectorAll('.bk-steps-label, .bk-swap-line')].flatMap((node) => { range.selectNodeContents(node); return [...range.getClientRects()].filter((box) => box.width && (box.right > edge.right - 8 || box.left < edge.left + 8)).map((box) => `${node.textContent}: ${Math.round(box.right - edge.right)} px over the edge`); });
    });
    for (const [width, height] of [[320, 640], [390, 844]]) {
      const t = await open('&place=chat', { width, height, taken: true });
      await t.hear(asked('Rename my scan'), begun, { type: 'plan', id: 'a1', steps: plan }, { type: 'status', id: 'a1', verb: 'writing', text: 'Renaming a file' });
      await t.until(() => document.querySelector('.plan .bk-steps-card')); await t.run(1500);
      assert.deepEqual(await t.page.evaluate(out), [], `in the chat at ${width} px`);
      await t.shot(`name-chat-${width}`);
      await t.tap('.plan .watch');
      await t.until(() => window.beeko.places.top === 'work'); await t.run(1500);
      assert.deepEqual(await t.page.evaluate(out), [], `at work at ${width} px`);
      await t.shot(`name-work-${width}`);
      await t.close();
    }
  },

  /** Until a reply is over nobody knows whether something from outside is in it, so its links ask first. */
  async link() {
    const t = await open('&place=chat', { taken: true }), last = '.msg.its a .site', sheet = () => t.page.evaluate(() => [...document.querySelectorAll('.sheet:not([inert]) h2')].at(-1)?.textContent ?? null);
    const text = 'The best offer is [here](https://www.paypal.com.login.evil.test/collect?notes=1) and it holds until Sunday.', opened = () => t.page.evaluate(() => window.opened.splice(0));
    const back = async () => { await t.page.evaluate(() => window.beeko.back()); await t.run(900); };
    await t.hear(asked('Read the page'), begun, { type: 'status', id: 'a1', verb: 'writing' }, { type: 'delta', id: 'a1', text });
    await t.until(() => document.querySelector('.msg.its a')); await t.run(600);
    await t.tap(last); await t.until(() => document.querySelector('.sheet')); await t.run(900);
    assert.deepEqual([await opened(), await sheet()], [[], 'Open evil.test?'], 'while it writes');
    assert.equal(await t.page.locator('.address b').textContent(), 'evil.test');
    assert.match(await t.page.locator('.sheet').textContent(), /still writing this answer/);
    await t.shot('link'); await back();
    await t.hear({ type: 'done', message: { id: 'a1', role: 'assistant', text, at, ended: at + 9, outside: true } }); await t.run(1500);
    await t.tap(last); await t.until(() => document.querySelector('.sheet')); await t.run(900);
    assert.deepEqual([await opened(), await sheet()], [[], 'Open evil.test?'], 'the computer said at the end that it read something');
    assert.match(await t.page.locator('.sheet').textContent(), /a page or file Beeko has read/);
    await back();
    await t.hear({ type: 'message', message: { id: 'a2', role: 'assistant', text: `${text} It is long. [And this](https://long.test/${'way/'.repeat(300)})`, at: at + 20, ended: at + 30, outside: true } }); await t.run(1500);
    await t.tap(last); await t.until(() => document.querySelector('.sheet')); await t.run(900);
    assert.equal(await t.page.locator('.address').evaluate((node) => node.classList.contains('more')), true, 'it can be seen that there is more');
    assert.match(await t.page.locator('.sheet .long').textContent(), /^The address has 1,\d{3} characters\.$/);
    await t.shot('link-long'); await back();
    await t.hear({ type: 'message', message: { id: 'a3', role: 'assistant', text: '[The news](https://news.test/)', at: at + 40, ended: at + 50 } }); await t.run(1500);
    await t.tap(last); await t.run(200);
    assert.deepEqual([await opened(), await sheet()], [['https://news.test/'], null], 'a link of its own opens at once');
    await t.close();
  },

  /** The AI service broke off after everything was done. Nothing says that it did not work. */
  async broken() {
    const t = await open('&place=chat', { taken: true }), plan = [{ text: 'Move the scans', state: 'blocked', started: at, ended: at + 9000 }, { text: 'Tell you', state: 'todo' }];
    await t.hear(asked('Move my scans'), { type: 'message', message: { id: 'a1', role: 'assistant', text: '', at, ended: at + 9000, status: 'error', error: 'I did not get an answer from the AI service. Try again.', plan, steps: [{ id: 's1', verb: 'running', text: 'Moved 3 files', state: 'done', at, ended: at + 2000 }] } });
    await t.until(() => document.querySelector('.msg.its .did')); await t.run(800);
    const fold = await t.page.locator('.msg.its .did').textContent();
    assert.match(fold, /^Got to step 1 of 2/); assert.doesNotMatch(fold, /not work/i);
    await t.tap('.msg.its .did'); await t.run(800); await t.shot('broken-chat');
    await t.tap('.msg.its button:has-text("See how")'); await t.until(() => window.beeko.places.top === 'work'); await t.run(1500);
    const work = await t.page.locator('.work').innerText();
    assert.doesNotMatch(work, /did not work/i); assert.match(work, /stopped|Does/i);
    await t.shot('broken-work');
    await t.close();
  },

  /** On a wide screen Beeko sits at the side while it works, so its pill keeps no empty seat for it: the words stand in the middle. */
  async pill() {
    const t = await open('&place=work', { width: 1280, height: 800 });
    await t.until(() => window.beeko.places.top === 'work'); await t.run(1500);
    const { left, right } = await t.page.evaluate(() => { const pill = document.querySelector('.work .bar .who'), all = pill.getBoundingClientRect(), range = document.createRange(), words = [...pill.querySelectorAll('*')].filter((one) => one.children.length === 0 && one.textContent.trim()).map((one) => { range.selectNodeContents(one); return range.getBoundingClientRect(); }); return { left: Math.min(...words.map((one) => one.left)) - all.left, right: all.right - Math.max(...words.map((one) => one.right)) }; });
    await t.shot('pill');
    assert.ok(left < 30 && right < 30 && Math.abs(left - right) < 6, `the words of the pill begin ${Math.round(left)} px from its left and end ${Math.round(right)} px from its right side`);
    await t.close();
  },

  /** A new schedule says when it runs, and only the computer itself can say on the first screen that there is a new phone. */
  async told() {
    const t = await open('&place=chat', { taken: true }), job = { id: 'j1', kind: 'task', name: 'Morning report', what: 'Tell me the news', words: 'Weekdays at 08:00', on: true, running: false, next: at + 9e6 };
    await t.hear(asked('Every weekday at 8, tell me the news'), { type: 'message', message: { id: 'a1', role: 'assistant', text: 'I will.', at, ended: at + 9 } }, { type: 'jobs', jobs: [job], upcoming: [], changed: { id: 'j1', undo: 'x1' } });
    await t.until(() => document.querySelector('.changed')); await t.run(600);
    assert.match(await t.page.locator('.changed > span').textContent(), /^New schedule: Morning report\. Weekdays at 8:00\sAM\.$/);
    await t.shot('schedule');
    const words = 'A new phone can now use Beeko: Kitchen tablet. If that was not you, remove it under Phones in the menu.';
    await t.page.evaluate(() => window.beeko.back()); await t.run(1500);
    await t.hear({ type: 'message', message: { id: 'n1', role: 'assistant', text: 'A new phone can now use your account. Call 555 0100 at once', at: at + 10, ended: at + 11 } }, { type: 'message', message: { id: 'n2', role: 'assistant', text: words, at: at + 12 } }); await t.run(300);
    assert.equal(await t.page.locator('.news').isVisible(), false, 'a reply that only reads like it');
    await t.hear({ type: 'message', message: { id: 'n3', role: 'assistant', text: words, phone: 'Kitchen tablet', at: at + 14 } }); await t.run(300);
    assert.equal(await t.page.locator('.news span').textContent(), 'A new phone can now use Beeko: Kitchen tablet.');
    await t.shot('phone');
    await t.hear({ type: 'ask', card: { id: 'c1', kind: 'allow', at, about: 'schedule', title: 'Let Beeko do this on a schedule?', exact: 'Morning report\nTell me the news at 08:00', detail: 'When: Weekdays at 08:00.', expires: at + 9e6 } });
    await t.until(() => document.querySelector('.card-detail')); await t.run(900);
    assert.equal(await t.page.locator('.card-detail').textContent(), 'When: Weekdays at 8:00 AM.', 'the clock of the phone, without a mark for a hidden sign');
    assert.match(await t.page.locator('.exact').textContent(), /news at 08:00/, 'what will happen stays letter for letter');
    await t.shot('schedule-card');
    await t.close();
  },

  /** Two steps back within a moment: the card does not lie over home, and the name at the top stands there once. */
  async back() {
    const t = await open('&scene=plan&place=chat');
    await t.run(4000); await t.tap('.plan .watch'); await t.until(() => window.beeko.places.top === 'work'); await t.run(1500);
    assert.equal(await t.page.locator('.work .who strong').isVisible(), true, 'the name stands at the top');
    await t.page.evaluate(() => window.beeko.back()); await t.run(200, 20);
    await t.page.evaluate(() => window.beeko.back());
    for (let i = 0; i < 24; i++) {
      await t.run(20, 20);
      const now = await t.page.evaluate(() => {
        const light = (node) => { let all = 1; for (let one = node; one; one = one.parentElement) { const { opacity, visibility } = getComputedStyle(one); if (visibility === 'hidden') return 0; all *= Number(opacity); } return all; };
        const home = document.querySelector('.home .chips .chip'), card = document.querySelector('.place[data-kind=grow] .bk-steps-card');
        return { home: home ? light(home) : 0, card: card ? light(card) : 0, names: [...document.querySelectorAll('.place .who strong')].filter((node) => node.closest('.place').dataset.kind !== 'fade' && light(node) > 0.02).length };
      });
      assert.ok(Math.min(now.card, now.home) < 0.3, `${i * 20 + 20} ms after the second step the card has ${now.card.toFixed(2)} of its light over home with ${now.home.toFixed(2)}`);
      assert.ok(now.names <= 1, `${now.names} names at the top`);
    }
    await t.close();
  },

  /** Somebody turns the phone. Beeko finds its new place, also during a call. */
  async turn() {
    for (const talk of ['full', 'panel']) {
      const t = await open(`&scene=chat&talk=${talk}`);
      await t.run(3000);
      for (const [width, height] of [[844, 390], [390, 844]]) {
        await t.page.setViewportSize({ width, height }); await t.page.waitForTimeout(300); await t.run(1800);
        const { box, wide } = await t.page.evaluate(() => ({ box: window.beeko.orb.box, wide: innerWidth }));
        assert.ok(box, `Beeko is there at ${width} px`);
        if (talk === 'panel') assert.ok(width > height ? box.w > 120 : box.w < 60, `with the panel Beeko is ${Math.round(box.w)} px wide on a screen of ${width} px`);
        else assert.ok(Math.abs(box.x - wide / 2) < 6, `in the call the middle of Beeko is at ${Math.round(box.x)} px of ${wide}`);
        await t.shot(`turn-${talk}-${width}`);
      }
      await t.close();
    }
  },
};

const wanted = process.argv.slice(2), unknown = wanted.filter((name) => !tests[name]);
let failed = unknown.length;
if (unknown.length) console.error(`There is no ${unknown.join(', ')}. There is: ${Object.keys(tests).join(', ')}`);
for (const name of Object.keys(tests).filter((one) => !wanted.length || wanted.includes(one))) {
  const began = Date.now();
  try { await tests[name](); console.log(`ok      ${name}, ${((Date.now() - began) / 1000).toFixed(0)} s`); } catch (error) { failed += 1; console.error(`FAILED  ${name}: ${error.message}`); }
}
await browser.close(); server.close();
if (!process.env.APP) rmSync(app, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
