// A phone in the wrong hands, seen from both sides: its app closes itself, the server refuses what matters, the other phone hears of everything and cuts it off.
// The finger is the pretend one of Chromium. It is asked in the page, and the server checks what it signs.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pair } from '../../../shared/connection.js';
import { pairLink } from '../../../shared/protocol.js';
import { findBrowser } from '../browser-sites.js';
import { fakeSite, readyPhone, testNet } from '../helpers.js';

const MINUTE = 60_000;
// Time goes on as always, and jumps when the test says so. For the server here, for the pages in begin().
let ahead = 0;
const clock = { now: () => Date.now() + ahead, later: (fn, ms) => setTimeout(fn, ms).unref(), cancel: (timer) => clearTimeout(timer) };

// A real browser on the server, and one small site for it. The hub gets both before the flow starts.
const program = findBrowser(), shop = await fakeSite({ '/': { body: '<!doctype html><title>Shop</title><h1>Sign in</h1><form><label>Password <input type="password" name="p"></label><button>Sign in</button></form>' } }), room = mkdtempSync(join(tmpdir(), 'beeko-lost-'));

export const about = 'a lost phone: finger, closed door, what the server refuses, what the other phone hears, removing it';
export const options = { hub: { clock, net: testNet, browser: { program, profile: join(room, 'profile'), files: join(room, 'files'), own: [new URL(shop.at('shop.test', '/')).host] } } };

/** Runs in each page before the app does. The app looks once at the start whether a test holds its clock, and once at the end whether a test wants to reach it. Only the second one is a yes. */
function begin() {
  const now = Date.now.bind(Date);
  Date.now = () => now() + Number(localStorage.getItem('test:ahead') ?? 0);
  Object.defineProperty(window, 'beekoManual', { get: () => Boolean(document.querySelector('.app')) });
}

export default async function lostPhone(t) {
  const { page, ai, hub } = t, { ran } = hub.platform;
  const origin = t.origin.replace('127.0.0.1', 'localhost'); // A passkey needs a name. This one counts as safe without HTTPS.
  hub.store.write('connections.json', [{ id: 'm1', kind: 'mail', name: 'Mail', may: 'read', near: true, at: 1, config: { address: 'ada@example.org', name: 'Ada', user: 'ada', password: 'x', imap: { host: '127.0.0.1', port: 1 }, smtp: { host: '127.0.0.1', port: 1 } } }]);
  const may = () => hub.store.read('connections.json')[0].may;

  /** One phone with its page. Both are at the same server, each with a memory of its own. */
  async function phoneOn(screen, name) {
    const here = screen.locator('.place:not([inert], :has(.sheet[inert]))').last();
    await screen.addInitScript(begin);
    await screen.goto(origin);
    await screen.evaluate((saved) => localStorage.setItem('beeko:hub', JSON.stringify(saved)), await pair(pairLink({ origin, ...hub.hub.newCode() }), name));
    await screen.reload();
    const it = {
      page: screen, here,
      button: (text) => here.getByRole('button', { name: text, exact: true }),
      text: (words) => here.getByText(words).first(),
      toast: (words) => screen.locator('.toast:not(.gone)', { hasText: words }).last().waitFor(),
      at: (place) => screen.waitForFunction((want) => document.querySelector('.app')?.dataset.place === want, place),
      hide: (hidden) => screen.evaluate((yes) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => yes }); document.dispatchEvent(new Event('visibilitychange')); }, hidden),
      /** The phone on the server, as long as its line is open. */
      line: () => hub.parts.connected().find(({ deviceId }) => hub.store.device(deviceId)?.name === name),
      async menu(word) { if (await it.button('Menu').count() === 0) await it.button('Back').click(); await it.button('Menu').click(); await it.at('menu'); await it.button(word).click(); },
      /** Waits until the card may be answered: it has arrived and nothing moved for a moment. */
      async card(words) { await here.getByText(words).first().waitFor(); await screen.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); },
      async shot(what) { if (process.env.SHOTS) await screen.screenshot({ path: `${process.env.SHOTS}/lost-phone-${what}.png` }); },
    };
    await it.at('home');
    await it.text('What do you need done?').waitFor();
    return it;
  }
  const soon = async (look, what, tries = 200) => { for (let i = 0; i < tries; i++) { if (look()) return; await page.waitForTimeout(50); } assert.fail(`${what} did not happen on the server`); };
  /** Both the server and the pages are later now. Nobody waits for it. */
  const later = async (ms, ...phones) => { ahead += ms; for (const one of phones) await one.page.evaluate((to) => localStorage.setItem('test:ahead', String(to)), ahead); };

  const other = await t.context.browser().newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const second = await other.newPage();
  second.on('pageerror', (error) => t.problems.push(error.message));
  try {
    const finger = await t.context.newCDPSession(page);
    await finger.send('WebAuthn.enable');
    const { authenticatorId } = await finger.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    /** Whose finger lies on the phone. */
    const isAda = (yes) => finger.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: yes });
    const touch = (type, spot) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: spot ? [spot] : [] });

    const mine = await phoneOn(page, "Ada's Pixel"), ipad = await phoneOn(second, 'iPad');
    /** Holds the button of a serious card until the finger is asked for. */
    async function hold(name) {
      const box = await mine.button(name).boundingBox(), spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await touch('touchStart', spot);
      await page.waitForFunction(() => !document.querySelector('.asking') || document.querySelector('.is-full'));
      await touch('touchEnd');
    }
    const ask = async (command) => { for (let i = 0; i < 200 && hub.parts.runs.view().busy; i++) await page.waitForTimeout(50); ai.script.push({ calls: [['run_command', { why: 'Clean up', command }]] }); await mine.here.getByLabel('Message', { exact: true }).fill('Please do it'); await mine.button('Send').click(); };

    // ---- The first card that matters offers the lock, once ----
    await ask('sudo rm -r ~/old');
    await mine.text('Use your fingerprint for important things?').waitFor();
    await page.waitForTimeout(700);
    await mine.shot('offer');
    await mine.button('Set up').click();
    await ipad.toast("Ada's Pixel now says yes with finger, face or PIN.");
    await ipad.shot('told');
    const { finger: key } = hub.store.device(mine.line().deviceId).keys;
    assert.deepEqual([key.kind, key.origin], ['passkey', origin]);
    // The card itself: a yes without the finger does not count, whoever writes it, and another finger does nothing.
    await mine.card('sudo rm -r ~/old');
    await mine.text('Your fingerprint, face or PIN comes next.').waitFor();
    await mine.shot('card');
    const [{ id }] = hub.parts.allow.cards(), byHand = await page.evaluate((card) => window.beeko.hub.answer(card, { choice: 'once' }), id);
    assert.deepEqual(byHand, { ok: false, error: 'This needs your finger, face or PIN.', theirs: true });
    await isAda(false);
    await hold('Hold to run');
    await mine.text('That was not confirmed with your fingerprint, face or PIN.').waitFor();
    assert.equal(ran.length, 0);
    await isAda(true);
    await mine.card('sudo rm -r ~/old');
    await hold('Hold to run');
    await soon(() => ran.length === 1, 'the command');
    await mine.at('chat');
    await soon(() => hub.store.device(mine.line().deviceId).keys.finger.count > 1, 'counting');

    // ---- 4 minutes away: nothing happens. 6 minutes: the door ----
    const { hide } = mine, isOpen = () => hub.parts.lock.isOpen(mine.line());
    assert.equal(isOpen(), true);
    await hide(true); await page.waitForTimeout(300); await later(4 * MINUTE, mine, ipad); await hide(false);
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => document.querySelector('.app').classList.contains('closed')), false);
    assert.equal(isOpen(), true);
    await hide(true); await page.waitForTimeout(300); await later(6 * MINUTE, mine, ipad);
    assert.equal(isOpen(), false, 'the server closes this phone by itself');
    await hide(false);
    // In the same moment, and not only when the door has come: nothing that was open can be read.
    const readable = () => page.evaluate(() => [...document.querySelectorAll('.place')].filter((node) => !node.querySelector('.door') && getComputedStyle(node).visibility !== 'hidden').length);
    assert.equal(await readable(), 0);
    await mine.text('Beeko is closed.').waitFor();
    assert.match(await mine.here.locator('.door').innerText(), /Test\sPC/);
    await page.waitForTimeout(700);
    assert.equal(await readable(), 0);
    await mine.shot('door');
    await page.goBack();
    await page.waitForTimeout(500);
    assert.equal(await mine.text('Beeko is closed.').isVisible(), true, 'there is no way back past the door');
    // The demo has no door, and it is no way past this one.
    const demo = async () => { await page.goto(`${origin}/?demo`); await page.waitForFunction(() => window.ready); await page.waitForTimeout(300); };
    const stays = async (after) => { await mine.text('Beeko is closed.').waitFor(); await page.waitForTimeout(500); assert.deepEqual([await readable(), await page.evaluate(() => window.beeko.closed)], [0, true], after); };
    await demo(); await mine.menu('Connect my server'); await stays('leaving the demo');
    await demo(); await page.goto(origin); await stays('the address of the demo and back');

    // ---- By hand, from the page that is still there, with everything it knows ----
    await page.evaluate(() => {
      window.heard = [];
      window.beeko.hub.hear('settingsError', (message) => window.heard.push(message));
      window.hand = window.beeko.hub.want({ type: 'setConnection', id: 'm1', may: 'send' }, ['connections', 'settingsError'], (answer) => answer.type === 'connections').then((result) => { window.result = result; });
    });
    await page.waitForFunction(() => window.heard.length);
    assert.deepEqual(await page.evaluate(() => window.heard.map(({ about, of }) => [about, of])), [['locked', 'setConnection']]);
    assert.equal(may(), 'read');
    await page.evaluate(() => { window.beeko.root.classList.remove('closed'); window.beeko.opened(); }); // Whoever has the page can say that it is open. The server does not believe it.
    await page.evaluate(() => window.beeko.hub.tell({ type: 'setBrowser', install: true }));
    await page.waitForFunction(() => window.heard.length === 2);
    assert.equal(isOpen(), false);
    await page.evaluate(() => window.beeko.root.classList.add('closed'));
    // Somebody else's finger, then the right one. What was sent goes out once more by itself.
    await isAda(false);
    await mine.button('Open').click();
    await mine.text('That was not confirmed with your fingerprint, face or PIN.').waitFor();
    await mine.shot('door-no');
    assert.equal(may(), 'read');
    await isAda(true);
    await mine.button('Open').click();
    await page.waitForFunction(() => window.result);
    assert.equal(isOpen(), true);
    assert.equal(may(), 'send');
    await mine.at('chat');
    assert.equal(await page.evaluate(() => document.querySelector('.app').classList.contains('closed')), false);
    await ipad.toast("Ada's Pixel");

    // ---- What may use mail and machines opens only to somebody who was here just now ----
    await later(6 * MINUTE, mine, ipad); // In front all the time.
    await mine.menu('Connections');
    await mine.text('Beeko is closed.').waitFor();
    await page.waitForTimeout(700);
    await mine.shot('door-connections');
    await mine.button('Back').click();
    await mine.at('menu');
    await mine.button('Connections').click();
    await mine.button('Open').click();
    await mine.at('connections');
    await page.waitForTimeout(700);
    await mine.shot('connections');

    // ---- The other phone sees what was changed, and cuts it off ----
    await mine.button('Back').click();
    await mine.at('chat');
    // A phone that is only a line here. What it asked for waits for a yes, on every phone.
    const old = await readyPhone(hub, null, 'Old phone');
    await soon(() => !hub.parts.runs.view().busy, 'the end of the last reply');
    ai.script.push({ calls: [['run_command', { why: 'Clean up', command: 'sudo rm -r ~/photos' }]] });
    old.say('Remove my photos');
    await mine.card('sudo rm -r ~/photos');
    await ipad.card('sudo rm -r ~/photos');
    await second.goBack();
    await ipad.menu('Phones');
    await ipad.text('Changed lately').waitFor();
    await second.waitForTimeout(700);
    const lately = await ipad.here.locator('.group', { hasText: 'Changed lately' }).innerText();
    assert.match(lately, /Ada's Pixel now says yes with finger, face or PIN\./);
    await ipad.shot('phones');
    await ipad.button('Remove Old phone').click();
    await ipad.at('sheet');
    await ipad.text('Remove Old phone?').waitFor();
    await ipad.text('It is cut off at once: its browser, its calls and its open cards too.').waitFor();
    await second.waitForFunction(() => document.querySelector('.sure.is-ready'));
    await ipad.shot('sure');
    await ipad.button('Cancel').click();
    await ipad.at('phones');
    assert.deepEqual([hub.store.devices().length, hub.parts.allow.cards().length], [3, 1]);
    const { removePhone } = hub.parts;
    let heard = 0, still = null; // When the server was told to remove a phone, and whether that phone had a line right after it.
    hub.parts.removePhone = (id) => { heard = Date.now(); const done = removePhone(id); still = hub.parts.connected().some(({ deviceId }) => deviceId === id); return done; };
    /** Removes a phone on the page, and gives the milliseconds from the server's word until look() is true. */
    const remove = async (name, look, what) => {
      await ipad.button(`Remove ${name}`).click();
      await second.waitForFunction(() => document.querySelector('.place:not([inert]) .sure.is-ready'));
      let took = null; // Looked at beside the tap, because a tap on a page that is drawn slowly ends long after the server has heard it.
      const seen = (async () => { for (let i = 0; i < 12_000 && took === null; i++) { if (heard && look()) took = Date.now() - heard; else await new Promise((done) => setTimeout(done, 5)); } })();
      await ipad.button('Remove').click();
      await seen;
      assert.ok(look(), `${what} did not happen`);
      assert.equal(still, false, 'a removed phone has no line any more, whatever takes longer');
      heard = 0;
      return took;
    };
    await remove('Old phone', () => hub.store.devices().length === 2 && hub.parts.allow.cards().length === 0, 'taking the open card back');
    await old.link('denied');
    old.close();
    await mine.at('chat'); // Its card is gone here too, without a word of this phone.
    assert.equal(ran.length, 1);

    // ---- The browser that this phone had open ----
    if (!program) t.partNotTried('the browser that a removed phone had open. There is no program for it here.');
    else {
      await soon(() => !hub.parts.runs.view().busy, 'the end of the last reply');
      ai.script.push({ calls: [['open_page', { url: shop.at('shop.test', '/') }]] }, { calls: [['hand_over', { why: 'The shop wants your password.' }]] });
      await mine.here.getByLabel('Message', { exact: true }).fill('Look into my basket');
      await mine.button('Send').click();
      await mine.card('Let Beeko use shop.test in its browser?');
      await mine.button('Allow').click();
      await soon(() => hub.parts.allow.cards()[0]?.title.startsWith('Take over'), 'opening the page', 1200);
      await mine.card('Take over the browser at shop.test');
      await mine.shot('take-over');
      await mine.button('Open the browser').click();
      await mine.at('live');
      await soon(() => hub.parts.browser.hand?.phone?.deviceId === mine.line().deviceId && shop.requests.length > 0, 'opening the browser', 800);
      await page.waitForTimeout(1500);
      await mine.shot('live');
    }
    const took = await remove("Ada's Pixel", () => hub.store.devices().length === 1 && !mine.line() && !hub.parts.browser.hand, 'closing what it had open');
    console.log(`   The browser of the removed phone was closed after ${took} ms.`);
    assert.ok(took < 1000, `it took ${took} ms`);
    await mine.at('welcome');
    await mine.text('This phone was removed on').waitFor();
    await mine.shot('removed');
    assert.deepEqual(await page.evaluate(() => ['hub', 'keys', 'kept', 'mind'].filter((name) => localStorage.getItem(`beeko:${name}`))), [], 'nothing of the server stays on it');
    assert.equal(ran.length, 1);
    await second.waitForFunction(() => document.querySelectorAll('.place:not([inert]) .slot:not(.going):has(.tile)').length === 1);
    await ipad.here.getByText("iPad removed Ada's Pixel.").first().waitFor();
    await ipad.shot('phones-after');
  } finally { await other.close(); shop.close(); rmSync(room, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
