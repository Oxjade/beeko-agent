// Signing in to a site by hand, from the screen of a phone to what the site gets: a password and a code, leaving and coming back, staying signed in or not, a file out and a file in,
// the finger before serious things, and signing out. Two phones look at it: one with a finger key and one that has none. The browser on the server is a real one. The AI and the site are pretend.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pair } from '../../../shared/connection.js';
import { pairLink } from '../../../shared/protocol.js';
import { findBrowser } from '../browser-sites.js';
import { testNet } from '../helpers.js';

const PASSWORD = 'blaue-Kühe 7/9', CODE = '482913', PATIENCE = Math.max(60, Number(process.env.PATIENCE) || 0) * 1000;
const program = findBrowser(), room = mkdtempSync(join(tmpdir(), 'bk-sign-')), got = [];

// ---- The shop ----
const style = '<meta name=viewport content="width=device-width"><style>body{font:17px/1.5 sans-serif;max-width:420px;margin:24px auto;padding:0 24px;color:#1d2b22}input,button{font:inherit;display:block;width:100%;box-sizing:border-box;margin:6px 0 18px;padding:12px;border:1px solid #9fb3a6;border-radius:9px}button{background:#1f7a4a;color:#fff}a{color:#1f7a4a}</style>';
const pages = {
  '/login': () => `<h1>Sign in</h1><form method=post action=/password><label>Email <input name=user type=email autocomplete=username></label><label>Password <input name=pass type=password autocomplete=current-password></label><button>Sign in</button></form>`,
  '/password': ({ form }) => (form.get('pass') === PASSWORD ? { to: '/code' } : { to: '/login?wrong' }),
  '/code': () => `<h1>Your code</h1><p>We sent it to your phone.</p><form method=post action=/check><label>Code <input name=code inputmode=numeric autocomplete=one-time-code></label><button>Go on</button></form>`,
  '/check': ({ form }) => (form.get('code') === CODE ? { to: '/orders', headers: { 'set-cookie': 'id=ada; Path=/; HttpOnly' } } : { to: '/code?wrong' }),
  '/orders': ({ cookie }) => (/id=ada/.test(cookie) ? `<h1>Hello Ada</h1><p>Order 77 was sent on Monday.</p><p><a href=/invoice>Invoice</a></p><form method=post action=/passport enctype=multipart/form-data><label>Passport <input type=file name=file></label><button>Send</button></form>` : `<h1>Who are you?</h1><p><a href=/login>Sign in</a></p>`),
  '/invoice': () => ({ headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="invoice-77.pdf"' }, body: `%PDF-1.4 ${'invoice 77 '.repeat(200)}` }),
  '/passport': () => '<h1>Thank you</h1><p>We have your passport.</p>',
};
const shop = createServer((request, response) => {
  const parts = [];
  request.on('data', (part) => parts.push(part)).on('end', () => {
    const { pathname } = new URL(request.url, 'http://x'), body = Buffer.concat(parts).toString();
    if (request.method === 'POST') got.push({ path: pathname, body });
    const answer = pages[pathname]?.({ form: new URLSearchParams(body), cookie: request.headers.cookie ?? '' }) ?? { status: 404, body: 'Not here' }, { to, headers = {}, body: words = answer, status = to ? 303 : 200 } = typeof answer === 'string' ? {} : answer;
    response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers, ...(to && { location: to }) }).end(to ? '' : headers['content-type'] ? words : `<!doctype html><title>Garden shop</title>${style}${words}`);
  });
});
await new Promise((done) => shop.listen(0, '127.0.0.1', done));
const HOST = `shop.test:${shop.address().port}`, at = (path) => `http://${HOST}${path}`;

export const about = 'signing in: password, code, two phones, coming back, staying or not, files in and out, the finger, signing out';
export const options = { phone: { viewport: { width: 390, height: 844 } }, hub: { net: testNet, browser: { program, profile: join(room, 'profile'), files: join(room, 'files'), own: [HOST] } } };

/** The app looks once at the start whether a test holds its clock, and once at the end whether a test wants to reach it. Only the second one is a yes. */
function begin() { Object.defineProperty(window, 'beekoManual', { get: () => Boolean(document.querySelector('.app')) }); }

export default async function signin(t) {
  assert.ok(program, 'No browser is here to try with. Name one in BEEKO_TEST_BROWSER, such as chrome-headless-shell.');
  const { page, ai, hub } = t, { browser: keeper, allow, runs } = hub.parts, origin = t.origin.replace('127.0.0.1', 'localhost'); // A passkey needs a name. This one counts as safe without HTTPS.
  page.setDefaultTimeout(PATIENCE);
  mkdirSync(join(hub.home, 'Documents')); writeFileSync(join(hub.home, 'Documents', 'passport.pdf'), 'The passport of Ada. '.repeat(100));
  const said = [], console_ = ['log', 'info', 'warn', 'error'].map((name) => [name, console[name]]); // What the server writes into its log.
  for (const [name, write] of console_) console[name] = (...words) => { said.push(words.map((word) => (word instanceof Error ? word.stack : String(word))).join(' ')); write.apply(console, words); };
  const until = async (test, what, most = PATIENCE) => { for (const end = Date.now() + most; Date.now() < end; await page.waitForTimeout(50)) { const found = await test(); if (found) return found; } throw new Error(`Never happened: ${what}`); };
  const sent = (path) => got.filter((one) => one.path === path);

  /** One phone with its page, and everything the server ever told it. */
  async function phoneOn(screen, name) {
    const here = screen.locator('.place:not([inert], :has(.sheet[inert]))').last(), heard = [];
    screen.setDefaultTimeout(PATIENCE);
    await screen.addInitScript(begin);
    await screen.goto(origin);
    await screen.evaluate((saved) => localStorage.setItem('beeko:hub', JSON.stringify(saved)), await pair(pairLink({ origin, ...hub.hub.newCode() }), name));
    await screen.reload();
    const touch = await screen.context().newCDPSession(screen);
    const it = {
      page: screen, here, heard, name,
      button: (text) => here.getByRole('button', { name: text, exact: true }), text: (words) => here.getByText(words).first(),
      at: (place) => screen.waitForFunction((want) => document.querySelector('.app')?.dataset.place === want, place),
      line: () => hub.parts.connected().find(({ deviceId }) => hub.store.device(deviceId)?.name === name),
      async card(words) { await here.getByText(words).first().waitFor(); await screen.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); },
      async say(words) { await until(() => !runs.view().busy, 'the job before'); await here.getByLabel('Message', { exact: true }).fill(words); await it.button('Send').click(); },
      /** Holds the button until the server has the yes, or until the phone has asked for the finger. */
      async hold(words, over) {
        const to = (type, points) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: points });
        for (let n = 0; n < 4 && !await over(); n++) {
          const box = await it.button(words).boundingBox();
          await to('touchStart', [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
          for (let ms = 0; ms < 4000 && !await over(); ms += 100) await screen.waitForTimeout(100);
          await to('touchEnd', []);
          if (!await over()) await screen.waitForTimeout(800);
        }
        assert.ok(await over(), `holding "${words}" did nothing`);
      },
      async shot(what) { if (process.env.SHOTS) await screen.screenshot({ path: `${process.env.SHOTS}/signin-${what}.png` }); },
      async wide(what, look = async () => {}) { await screen.setViewportSize({ width: 1280, height: 800 }); await screen.waitForTimeout(900); await it.shot(`${what}-wide`); await look(); await screen.setViewportSize({ width: 390, height: 844 }); await screen.waitForTimeout(900); },
    };
    await it.at('home');
    await it.text('What do you need done?').waitFor();
    return it;
  }
  const { send } = hub.parts;
  let phones = [];
  hub.parts.send = (phone, message) => { phones.find(({ name }) => hub.store.device(phone.deviceId)?.name === name)?.heard.push(message); return send(phone, message); };
  const { sendAll } = hub.parts;
  hub.parts.sendAll = (message, ...more) => { for (const one of phones) one.heard.push(message); return sendAll(message, ...more); };

  // ---- What the AI does ----
  const number = (body, words) => {
    const text = body.messages.filter(({ role }) => role === 'tool').at(-1).content, hit = [...text.matchAll(/\[(\d+)\]([^[\n]*)/g)].find(([, , rest]) => rest.includes(words));
    assert.ok(hit, `"${words}" is not in:\n${text}`);
    return hit[1];
  };
  const open = (path) => ({ calls: [['open_page', { url: at(path) }]] }), hand = (why) => ({ calls: [['hand_over', { why }]] }), use = (why, make) => (body) => ({ calls: [['use_page', { why, steps: make((words) => number(body, words)) }]] });
  const GIVES = [open('/orders'), use('Hands in your passport', (n) => [`file ${n('Passport')}: ~/Documents/passport.pdf`, `click ${n('Send')}`])];

  // ---- The web page under a finger ----
  const touchOn = async (one, selector) => {
    const box = await one.here.locator('canvas.live-picture').boundingBox(), [x, y] = await until(async () => {
      const { result } = await keeper.hands.browser.ask('Runtime.evaluate', { returnByValue: true, expression: `(() => { const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(), { scale, width, offsetLeft, offsetTop } = visualViewport;
        return Boolean(box) && Math.abs(width * scale - ${box.width}) < 2 && [(box.x + box.width / 2 - offsetLeft) * scale, (box.y + box.height / 2 - offsetTop) * scale]; })()` });
      return result.value;
    }, `"${selector}" in the size of the phone`);
    await one.page.touchscreen.tap(box.x + x, box.y + y);
  };
  const isOpen = async (one) => { await one.at('live'); await one.page.waitForFunction(() => document.querySelector('.live')?.dataset.is === 'open'); };
  const writes = async (one, text) => { await one.here.getByLabel('Type here', { exact: true }).focus(); await one.page.keyboard.type(text, { delay: 25 }); };
  const keyboard = (one) => one.here.getByLabel('Type here', { exact: true }).evaluate(({ type, inputMode, autocomplete }) => [type, inputMode, autocomplete]);
  const isAt = (path) => until(() => new RegExp(`${path}$`).test(keeper.hands?.page.url), path);
  const isTyped = (selector, text) => until(async () => (await keeper.hands.browser.ask('Runtime.evaluate', { returnByValue: true, expression: `document.querySelector(${JSON.stringify(selector)})?.value` })).result.value === text, `all letters in ${selector}`);
  /** The password and the code, as a person types them. */
  async function signIn(one, { look = false } = {}) {
    await touchOn(one, 'input[name=user]'); await writes(one, 'ada@example.org');
    await one.page.keyboard.press('Tab');
    await until(() => keeper.hand?.now.field === 'password', 'the field for the password');
    await until(async () => (await keyboard(one))[0] === 'password', 'a keyboard that learns nothing');
    await writes(one, PASSWORD);
    await isTyped('input[name=pass]', PASSWORD);
    if (look) { await one.page.waitForTimeout(700); await one.shot('password'); }
    await one.page.keyboard.press('Enter');
    await isAt('/code');
    await touchOn(one, 'input[name=code]');
    await until(async () => String(await keyboard(one)) === 'text,numeric,one-time-code', 'the keyboard for a code');
    await writes(one, CODE);
    await isTyped('input[name=code]', CODE);
    if (look) { await one.page.waitForTimeout(700); await one.shot('code'); }
    await one.page.keyboard.press('Enter');
    await isAt('/orders');
  }
  /** What must stand nowhere but at the site and in the browser's own folder. */
  async function nowhere(secret) {
    const forms = [secret, encodeURIComponent(secret), new URLSearchParams({ a: secret }).toString().slice(2), JSON.stringify(secret).slice(1, -1)];
    const without = (text, where) => { for (const words of forms) assert.ok(!String(text).includes(words), `What the person typed is in ${where}.`); };
    without(JSON.stringify(ai.calls.map(({ body }) => body)), 'a request to the AI');
    without(said.join('\n'), 'the log');
    for (const { name, heard, page: screen } of phones) {
      without(JSON.stringify(heard.filter(({ type }) => type !== 'browserPicture')), `a message to ${name}`);
      without(await screen.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.documentElement.outerHTML])), `the page of ${name}`);
    }
    for (const base of [hub.home, room]) for (const file of readdirSync(base, { recursive: true }).map((name) => join(base, String(name)))) {
      if (!file.startsWith(join(room, 'profile') + sep) && statSync(file, { throwIfNoEntry: false })?.isFile()) without(readFileSync(file), file);
    }
  }

  const other = await t.context.browser().newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const second = await other.newPage();
  second.on('pageerror', (error) => t.problems.push(error.message));
  try {
    const finger = await t.context.newCDPSession(page);
    await finger.send('WebAuthn.enable');
    const { authenticatorId } = await finger.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const isAda = (yes) => finger.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: yes });
    const mine = await phoneOn(page, "Ada's Pixel"), ipad = await phoneOn(second, 'iPad');
    phones = [mine, ipad];
    /** Waits for the card with this title. A new browser asks once more whether it may use the site. */
    const question = async (phone, title, over = () => false) => {
      await until(async () => {
        const [card] = allow.cards();
        if (card?.title.startsWith('Let Beeko use shop.test')) { await phone.card(card.title); await phone.button('Allow').click(); await until(() => allow.cards()[0]?.id !== card.id, 'the yes for the site'); }
        return title && card?.title === title ? true : over();
      }, title || 'the end of the reply');
      if (title) await phone.card(title);
    };
    const done = (phone) => question(phone, '', () => !runs.view().busy && !allow.cards().length);
    await ipad.here.getByLabel('Message', { exact: true }).focus();

    // ---- The first time: a card, the address, a password and a code ----
    ai.script.push(open('/login'), hand('The shop wants to know who you are.'), { text: 'You are signed in. Order 77 was sent on Monday.' });
    await mine.say(`What about my last order at ${at('/login')}?`);
    await question(mine, 'Take over the browser at shop.test?');
    await mine.text('You have not signed in at shop.test through Beeko before.').waitFor();
    assert.deepEqual(await t.covered(), []);
    await mine.shot('first-time');
    await mine.button('Open the browser').click();
    await isOpen(mine);
    await mine.text('The AI cannot see this page now.').waitFor();
    await mine.page.waitForTimeout(600);
    await mine.shot('live');
    await mine.wide('live', async () => assert.equal(await page.evaluate(() => document.querySelector('.app').dataset.orb), 'side', 'Beeko does not lie over the page.'));
    await isOpen(mine);

    // ---- The other phone hears who has it, and gets neither the page nor the letters ----
    if (await second.evaluate(() => document.querySelector('.app').dataset.place) === 'home') await ipad.here.getByText('Continue', { exact: true }).click();
    await ipad.at('chat');
    const told = () => ipad.heard.findLast(({ type }) => type === 'browserLive');
    await until(() => told()?.by === mine.name, 'the other phone hears who has it');
    assert.equal(told().address, at('').replace(/\/$/, ''));
    await second.waitForTimeout(500); await ipad.shot('other-phone');

    // ---- It is left in the middle, and stays in reach ----
    await touchOn(mine, 'input[name=user]'); await writes(mine, 'x'); await page.keyboard.press('Backspace');
    await mine.button('Back').click();
    await mine.at('chat');
    await page.waitForTimeout(500); await mine.shot('left');
    await page.getByRole('button', { name: 'Open', exact: true }).first().click();
    await isOpen(mine);
    await signIn(mine, { look: true });
    await page.waitForTimeout(600);

    // ---- Only this time ----
    await mine.button('Return control').click();
    await mine.text('Stay signed in at shop.test?').waitFor();
    await page.waitForTimeout(700);
    assert.deepEqual(await t.covered(), []);
    await mine.shot('stay'); await mine.wide('stay');
    await page.keyboard.press('Escape'); await isOpen(mine); // Nothing is given back by closing the question.
    assert.ok(keeper.hand, 'the person still has the browser');
    await mine.button('Return control').click();
    await page.waitForTimeout(700);
    await mine.button('Only this time').click();
    await mine.at('chat');
    await until(() => !runs.view().busy, 'the reply');
    await page.waitForTimeout(600); await mine.shot('signed-in');
    assert.deepEqual([sent('/password').length, sent('/check').length, keeper.view().sites], [1, 1, ['shop.test']]); // Until the browser closes it stands under Connections, so the person can sign out sooner.
    assert.match(JSON.stringify(ai.calls.at(-1).body), /Hello Ada/);
    for (const secret of [PASSWORD, CODE]) await nowhere(secret);
    await keeper.stop();
    assert.deepEqual(keeper.view().sites, []);
    ai.script.push(open('/orders'), hand('Please sign in once more.'), { text: 'You are signed in again.' });
    await mine.say(`And my next one at ${at('/orders')}?`);
    await question(mine, 'Take over the browser at shop.test?');
    assert.match(JSON.stringify(ai.calls.at(-1).body.messages.at(-1)), /Who are you/, 'after "Only this time" nobody is signed in any more');

    // ---- This time it lasts, also when the browser was closed ----
    await mine.button('Open the browser').click();
    await isOpen(mine);
    await touchOn(mine, 'a'); await isAt('/login');
    await signIn(mine);
    await mine.button('Return control').click();
    await mine.text('Stay signed in at shop.test?').waitFor(); await page.waitForTimeout(700);
    await mine.button('Stay signed in').click();
    await mine.at('chat');
    await until(() => !runs.view().busy, 'the reply');
    assert.deepEqual(keeper.view().sites, ['shop.test']);
    await keeper.stop();

    // ---- A file from the site ----
    ai.script.push(open('/orders'), use('Load the invoice', (n) => [`click ${n('Invoice')}`]), { text: 'Here is your invoice.' });
    await mine.say(`Get me the invoice from ${at('/orders')}`);
    await done(mine);
    assert.match(JSON.stringify(ai.calls.at(-1).body.messages.at(-1)), /Downloaded: \\"invoice-77\.pdf/);
    await mine.text('invoice-77.pdf').waitFor(); await ipad.text('invoice-77.pdf').waitFor();
    await page.waitForTimeout(600); await mine.shot('invoice');

    // ---- A file for the site: held, with a finger where the phone has one. Another finger gives nothing away ----
    ai.script.push(...GIVES, { text: 'The shop has your passport.' });
    await mine.say(`Hand in my passport at ${at('/orders')}. It is in Documents.`);
    await until(() => allow.cards()[0]?.title === 'Give passport.pdf to shop.test?', 'the question for the file');
    await mine.text('Use your fingerprint for important things?').waitFor();
    await page.waitForTimeout(700);
    await mine.button('Set up').click();
    await mine.card('Give passport.pdf to shop.test?');
    await mine.text('Your fingerprint, face or PIN comes next.').waitFor();
    assert.equal(await mine.text('This holds signs that cannot be seen').isVisible(), false, 'An ordinary file brings no warning.');
    await mine.shot('give-file');
    await isAda(false);
    const refusal = 'That was not confirmed with your fingerprint, face or PIN.';
    await mine.hold('Hold to allow', () => mine.text(refusal).isVisible());
    // Beeko and its light are drawn over the card, but never over the words of a note.
    assert.ok(await page.evaluate(() => { const app = document.querySelector('.app'), above = (node) => Number(getComputedStyle(node).zIndex) || 0, notes = app.querySelector(':scope > .toasts'); return notes && [...app.querySelectorAll(':scope > canvas, :scope > .light')].every((one) => above(one) < above(notes)); }), 'the notes stand in front');
    await mine.shot('another-finger');
    assert.deepEqual([sent('/passport').length, allow.cards().length], [0, 1]);
    await isAda(true);
    await mine.card('Give passport.pdf to shop.test?');
    await mine.hold('Hold to allow', () => !allow.cards().length);
    await until(() => sent('/passport').length === 1, 'the passport at the shop');
    assert.match(sent('/passport')[0].body, /filename="passport\.pdf"[^]*The passport of Ada\. The passport of Ada\./);
    await until(() => !runs.view().busy, 'the reply');

    // ---- The same on the phone that has no finger key: it is held, and asked each time ----
    ai.script.push(...GIVES, { text: 'The shop has it.' });
    await ipad.say(`Hand in my passport once more at ${at('/orders')}`);
    await question(ipad, 'Give passport.pdf to shop.test?');
    assert.equal(await ipad.text('Your fingerprint, face or PIN comes next.').isVisible(), false);
    await ipad.shot('give-file-no-key');
    await ipad.hold('Hold to allow', () => !allow.cards().length);
    await until(() => sent('/passport').length === 2, 'the passport from the other phone');
    await until(() => !runs.view().busy, 'the reply');

    // ---- Somebody is known there now: the yes is a serious one, and only the phone that proved it gets the page ----
    ai.script.push(open('/orders'), hand('Please check your address.'), { text: 'Thank you.' });
    await mine.say(`Let me look at my account at ${at('/orders')}`);
    await question(mine, 'Take over the browser at shop.test?');
    await mine.hold('Hold to open the browser', () => !allow.cards().length);
    await isOpen(mine);
    await until(() => told()?.by === mine.name, 'the other phone hears it again');
    const before = ipad.heard.filter(({ type }) => type === 'browserPicture').length;
    await second.evaluate(() => window.beeko.hub.tell({ type: 'browserTake', width: 390, height: 640 })); // Whoever has the other phone can write to the server by hand.
    await until(() => ipad.heard.some(({ type, about: what }) => type === 'settingsError' && what === 'browser'), 'a no for the other phone');
    assert.equal(ipad.heard.filter(({ type }) => type === 'browserPicture').length, before);
    await mine.button('Return control').click(); // Nothing was typed, so nothing is asked.
    await mine.at('chat');
    await until(() => !runs.view().busy, 'the reply');

    // ---- Signing out ----
    await mine.button('Menu').click(); await mine.at('menu');
    await mine.button('Connections').click(); await mine.at('connections');
    await mine.here.getByRole('button', { name: /^Signed in at/ }).click();
    await page.waitForTimeout(900);
    assert.doesNotMatch(await mine.here.innerText(), /\bfalse\b/);
    await mine.shot('connections'); await mine.wide('connections');
    await mine.here.getByRole('button', { name: /^Sign out at shop\.test/ }).click();
    await until(() => !keeper.view().sites.length, 'signed out');
    await page.waitForTimeout(700); await mine.shot('signed-out');
    ai.script.push(open('/orders'), { text: 'The shop does not know you any more.' });
    await mine.button('Back').click(); await mine.at('chat').catch(() => {});
    await mine.say(`Am I still signed in at ${at('/orders')}?`);
    await done(mine);
    assert.match(JSON.stringify(ai.calls.at(-1).body.messages.at(-1)), /Who are you/);
    for (const secret of [PASSWORD, CODE]) await nowhere(secret);
  } finally {
    for (const [name, write] of console_) console[name] = write;
    await keeper.stop().catch(() => {});
    await other.close(); shop.closeAllConnections(); shop.close();
    rmSync(room, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
