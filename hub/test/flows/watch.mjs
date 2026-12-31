// Looking on while Beeko uses a website, taking the browser in the middle, leaving it open and finding it again, and stopping. At the end the same on a wide screen.
// The browser on the server is a real one. The AI and the site are pretend. BEEKO_TEST_BROWSER can name the program.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isPublic } from '../../src/web.js';
import { findBrowser, startSites } from '../browser-sites.js';

export const about = 'a website: look on while Beeko works, take over, leave it and come back, stop, no movement, a wide screen';

const program = findBrowser(), folder = mkdtempSync(join(tmpdir(), 'beeko-watch-')), NET = '127.0.0.2', PATIENCE = Math.max(60, Number(process.env.PATIENCE) || 0) * 1000;
const net = {
  resolve: (host, options, done) => (/(^|\.)test$/.test(host) ? done(null, [{ address: NET, family: 4 }]) : done(Object.assign(new Error(`${host} is not there`), { code: 'ENOTFOUND' }))),
  allowed: (ip) => ip === NET || isPublic(ip), plain: true,
};
export const options = { phone: { viewport: { width: 390, height: 844 } }, hub: { net, browser: { program, profile: join(folder, 'profile'), files: join(folder, 'files') } } };

export default async function watch(t) {
  assert.ok(program, 'No browser is here to try with. Name one in BEEKO_TEST_BROWSER, such as chrome-headless-shell.');
  const { good, close } = await startSites(), { page, ai, hub, here, origin } = t, { browser: keeper, runs } = hub.parts, url = (path) => `http://shop.test:${good.port}${path}`;
  const pause = (ms) => page.waitForTimeout(ms), waiting = (words) => t.text(words, { exact: false }).first().waitFor();
  const until = async (look, what) => { for (const end = Date.now() + PATIENCE; Date.now() < end; await pause(50)) if (await look()) return; throw new Error(`Never happened: ${what}`); };
  page.setDefaultTimeout(PATIENCE);

  // ---- What the AI does. ----
  const number = (body, words) => { const all = body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content).reverse().join('\n'), line = all.split('\n').find((one) => one.includes(words) && /\[\d+\]/.test(one)) ?? ''; return [...line.matchAll(/\[(\d+)\]([^[]*)/g)].find(([, , rest]) => rest.includes(words))?.[1] ?? assert.fail(`"${words}" is not in:\n${all}`); };
  const next = ai.next.bind(ai), open = (path) => ({ calls: [['open_page', { url: url(path) }]] }), use = (why, make) => (body) => ({ calls: [['use_page', { why, steps: make((words) => number(body, words)) }]] }), hand = (why) => ({ calls: [['hand_over', { why }]] });
  ai.next = (key, body) => (body.tools ? next(key, body) : { text: '- none' });

  const page_ = here.locator('.screen.live'), is = async (what, watching) => { await t.at('live'); await until(() => page.evaluate(([kind, on]) => { const own = [...document.querySelectorAll('.live')].at(-1); return own?.dataset.is === kind && own.classList.contains('is-watching') === on; }, [what, watching]), `the page is ${what}${watching ? ' while the person looks on' : ''}`); };
  const yes = async (press) => { await t.at('sheet'); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); await until(async () => !await t.text('Let Beeko use', { exact: false }).count() || press === 'Allow', 'the card before is gone'); await t.button(press).tap(); };
  /** A site that was allowed in this chat is not asked about again. */
  const maybe = async () => { for (const end = Date.now() + 5000; Date.now() < end; await pause(100)) { if (hub.parts.allow.cards().some(({ title }) => /^Let Beeko use/.test(title))) return yes('Allow'); if (keeper.job || keeper.hand) return; } };
  const size = async () => (await keeper.hands.browser.ask('Runtime.evaluate', { expression: 'innerWidth', returnByValue: true })).result.value;
  const slow = (turn) => (body) => ({ text: 'One moment, I am looking at what is on the page now, and then I go on with it.', every: 160, ...(typeof turn === 'function' ? turn(body) : turn) });
  try {
    await t.pair();

    // ---- 1. The line in the chat leads to the page, and there is a picture of what Beeko does ----
    ai.script.push(open('/table'), slow(use('Fills in the day and the time', (n) => [`type ${n('Day')}: 2027-01-15`, `type ${n('Time')}: 19:30`])), slow(use('Fills in the name', (n) => [`type ${n('Name')}: Ada Stone`])), slow({ calls: [['open_page', {}]] }), slow({ calls: [['open_page', {}]] }), { text: 'The table is ready to book.' });
    await t.say(`Fill in the table for Ada Stone on 2027-01-15 at 19:30 here: ${url('/table')}`);
    await yes('Allow');
    await waiting('Beeko is on shop.test');
    await pause(700); await t.shot('chat-line');
    await t.button('Watch').tap();
    await is('open', true);
    assert.equal(await size(), 1280, 'the site does not notice that somebody looks on');
    await waiting('Beeko works here. You are looking on.');
    await waiting('Fills in the name');
    await pause(900); await t.shot('looking-on');
    assert.deepEqual(await t.covered(), []);
    assert.equal(await t.field('Type here').isVisible(), false, 'nothing can be typed while Beeko has it');

    // ---- 2. Taking it in the middle of the job, without another question ----
    await t.button('Take over').tap();
    await waiting('It is yours as soon as this step is done.'); await t.shot('asked-for-it');
    await is('open', false);
    await until(async () => await size() < 1280, 'a page for a phone');
    await waiting('The AI cannot see this page now.');
    await pause(700); await t.shot('taken-over');
    assert.equal(hub.parts.allow.cards().length, 0);
    await t.button('Return control').tap(); await t.at('chat');
    await waiting('The table is ready to book.');
    await until(() => page.evaluate(() => document.querySelector('.at-site')?.closest('.reveal').classList.contains('shut')), 'the line is gone with the job');

    // ---- 3. Left open: the way back stands in the chat, at work and on the first page ----
    ai.script.push(open('/sign-in'), hand('Sign in, please.'), { text: 'Never said.' });
    await t.say(`Look at my orders: ${url('/sign-in')}`);
    await maybe();
    await yes('Open the browser');
    await is('open', false); await waiting('Sign in, please.'); await pause(600); await t.shot('with-the-reason');
    await t.button('Back').tap(); await t.at('chat');
    await waiting('You have the browser at shop.test');
    await pause(700); await t.shot('left-open');
    await here.getByText('Beeko', { exact: true }).first().tap(); await t.at('home');
    await waiting('You have the browser at shop.test'); await pause(900); await t.shot('left-open-home');
    // The app is closed and opened again, now for somebody who wants no movement.
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto(origin);
    await waiting('The browser waits for you at');
    await t.button('Open').tap(); await is('open', false);
    await until(async () => await size() < 1280, 'the page again');
    await page.touchscreen.tap(200, 400); await pause(150);
    assert.equal(await here.locator('.live-tap').count(), 1);
    await pause(900);
    assert.equal(await here.locator('.live-tap').count(), 0, 'the ring of a tap goes away without movement too');
    await t.button('Back').tap(); await t.at('chat'); await waiting('You have the browser at shop.test');
    assert.equal(await page.evaluate(() => getComputedStyle([...document.querySelectorAll('.at-site .small')].at(-1)).backgroundColor), 'rgb(246, 243, 250)', 'the way back is a white button');

    // ---- 4. Stop: it is over, and nothing says that it still waits ----
    await t.button('Stop').tap();
    await until(() => !runs.view().busy && !keeper.hand, 'the job is over');
    await pause(1200); await t.shot('stopped-by-hand');
    assert.doesNotMatch(await here.locator('.screen.chat').innerText(), /Waiting|You have the browser at|waits for you at/);
    await waiting('You stopped this reply.');
    ai.script.splice(0);

    // ---- 5. Stop on the page itself, on a wide screen ----
    await page.emulateMedia({ reducedMotion: 'no-preference' }); await page.setViewportSize({ width: 1280, height: 800 }); await page.goto(origin);
    ai.script.push(open('/orders'), ...Array.from({ length: 8 }, () => slow({ calls: [['open_page', {}]] })), { text: 'Never said either.' });
    await t.say(`And my orders at ${url('/orders')}`);
    await maybe();
    await t.button('Watch').click();
    await is('open', true); await pause(900); await t.shot('wide-looking-on');
    await page.setViewportSize({ width: 320, height: 568 }); await pause(700); await t.shot('small-looking-on'); assert.deepEqual(await t.covered(), []);
    await page.setViewportSize({ width: 1280, height: 800 }); await pause(400);
    await page_.getByRole('button', { name: 'Stop', exact: true }).click();
    await is('closed', true); await waiting('Beeko is done with the browser.'); await t.shot('wide-stopped');
    await until(() => !runs.view().busy, 'stopped');
    ai.script.splice(0);
    await t.button('Go to the chat').click(); await t.at('chat');
  } catch (error) {
    await t.shot('stopped').catch(() => {});
    throw error;
  } finally {
    await keeper.stop().catch(() => {});
    close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
