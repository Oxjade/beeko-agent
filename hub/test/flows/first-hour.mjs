// The first hour with a new server: from the pairing over what is missing to a search and a phone that rings while the app is closed. The taps are counted.
// The real hub, the real loading of a browser, a real worker. On this machine stand the search service, the place that hands out the browser, and the push service.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomId } from '../../../shared/protocol.js';
import { findBrowser } from '../browser-sites.js';
import { browserShop } from '../first-server.js';
import { ringPhone } from '../ring-phone.js';

export const about = 'the first hour: what is missing has one button each, the browser on a server that is too small, ringing with the app closed, a question that is over';
const shop = await browserShop(findBrowser()), asked = [];
const duck = createServer((request, response) => { asked.push(new URL(request.url, 'http://duck.test').searchParams.get('q')); response.end('<div class="result"><a class="result__a" href="https://bins.example/">When the bins go out</a><a class="result__snippet">Every Tuesday.</a></div>'); });
await new Promise((done) => duck.listen(0, '127.0.0.1', done));
let free = 380;
export const options = { ready: false, whole: true, phone: { viewport: { width: 390, height: 844 } },
  hub: { browser: { installer: shop.Installer, memory: () => free * 1024 ** 2, search: { bases: { duckduckgo: `http://127.0.0.1:${duck.address().port}/` } } } } };

export default async function firstHour(t) {
  const { page, ai, hub, origin } = t, { ran } = hub.platform, { service, device, phone, until, notification, shown, press, answers } = await ringPhone(t, { ask: true });
  let taps = 0;
  const tap = async (what) => { taps += 1; await what.click(); };
  const row = (name) => t.here.locator('.row-line').filter({ has: page.getByText(name, { exact: true }) }).locator('small').first();
  const says = (name, words) => until(async () => (await row(name).textContent()).replaceAll('\u00a0', ' ') === words, `${name}: ${words}`); // The name of a server never breaks.
  const still = () => page.waitForTimeout(1500);
  const card = async (words) => { await t.text(words, { exact: false }).first().waitFor(); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); };
  const closed = async () => { await page.goto('about:blank'); await until(() => !hub.parts.connected().length, 'the phone is away'); await until(() => !hub.parts.runs.view().busy, 'the job has ended'); };
  try {
    // ---- An empty server. The first screen says what is missing, and one tap leads there ----
    await t.pair();
    await t.button('Another service', { exact: false }).click();
    await t.field('AI service address').fill(ai.url); await t.field('Model').fill('fake'); await t.field('Key').fill('sk-good');
    await t.button('Check and save').click(); await t.at('home');
    await t.text('Beeko cannot search the web or ring yet.').waitFor();
    await page.waitForTimeout(3000);
    assert.deepEqual(await t.covered(), []);
    await t.shot('home');
    await tap(t.button('Set up')); await t.at('connections');
    await says('Search', 'Not set up'); await t.text('DuckDuckGo is free. It may stop answering when you search a lot.').waitFor(); await says('Ring on this phone', 'Off');
    await still();
    assert.deepEqual(await t.covered(), []);
    await t.shot('missing');

    // ---- One tap each ----
    await tap(t.button('Use DuckDuckGo'));
    await says('Search', 'DuckDuckGo. It may stop answering when you search a lot.');
    assert.equal(asked.length, 1, 'it was tried before it was saved');
    assert.equal(await t.button('Use DuckDuckGo').count(), 0);
    const flip = t.here.getByRole('switch', { name: 'Ring on this phone' });
    /** Taps the switch once the page has come in. Without a graphics chip that takes a while. */
    const turn = async () => { await page.waitForFunction(() => [...document.querySelectorAll('.place:not([inert])')].at(-1).getBoundingClientRect().x === 0); await page.waitForTimeout(300); await flip.click({ force: true }); };
    taps += 1; await turn();
    await says('Ring on this phone', 'Allow it in the question that is shown now.'); // Nobody answers for a moment.
    await t.text('No question to see?', { exact: false }).waitFor();
    await still(); await t.shot('the-browser-asks');
    taps += 1; await answers('granted');
    await says('Ring on this phone', 'On');
    assert.equal(taps, 4, 'from the first screen to searching and ringing, with the yes that the browser asks for');
    await still(); await t.shot('search-and-ring');
    await t.button('Back').click(); await t.at('home'); await t.text('Your mail and calendar are not connected yet.').waitFor(); // The line goes on with what else there is to connect.
    await t.button('What can you do?').waitFor(); await until(async () => !(await t.covered()).length, 'the page has come in, and nothing on it is covered'); await t.shot('home-goes-on');
    await tap(t.button('Set up')); await t.at('connections'); await still();

    // ---- The browser, on a server that is too small: it is said before anything is loaded ----
    await says('Browser', 'Not installed. Not enough memory is free now.');
    assert.equal(await t.button('Install').count(), 0);
    await t.here.getByRole('button', { name: /^Browser/ }).click();
    await t.text('Test PC has 380 MB of memory free, and the browser needs 600. Searching and reading still work.').waitFor();
    await still(); await t.shot('too-small');
    await t.here.getByRole('button', { name: /^Browser/ }).click();
    free = 4000; hub.parts.browser.changed();
    await says('Browser', 'Not installed');
    shop.how.cut = 6e6; // The line breaks in the middle.
    await still(); await t.button('Install').click();
    assert.equal(await flip.isChecked(), true);
    await until(async () => /^Loading, [1-9]\d* of 12 MB$/.test(await row('Browser').textContent()), 'the megabytes count');
    await t.shot('loading');
    await says('Browser', 'Not installed. Loading it did not work.');
    await t.here.locator('.warning').getByText('Try again', { exact: false }).waitFor(); // The row opens by itself and says why.
    await still(); await t.shot('loading-broke');
    shop.how.cut = 0;
    await t.button('Install the browser').click();
    await says('Browser', 'Ready');
    assert.equal(await row('Browser').count(), 1);
    await still(); await t.shot('all-there');
    // One line has to be typed on the server: it stands there with a button that copies it. And one site that Beeko is signed in at.
    hub.parts.sendAll({ ...hub.parts.browser.view(), state: 'old', line: 'sudo beeko browser', sites: ['shop.example'] });
    await says('Browser', 'One line is missing on Test PC.');
    await t.text('sudo beeko browser', { exact: true }).waitFor(); await t.button('Copy').waitFor();
    await still(); await t.shot('one-line');
    await t.here.getByRole('button', { name: /^Signed in at/ }).click(); await t.button('Sign out at shop.example').waitFor();
    assert.deepEqual(await page.evaluate(() => [...document.querySelector('.inside.sites').childNodes].filter((node) => node.nodeType === 3).map((node) => node.data)), [], 'no "false" under the text');
    hub.parts.sendAll(hub.parts.browser.view()); await says('Browser', 'Ready');
    await t.button('Back').click(); await t.at('home');
    await page.waitForTimeout(700);
    assert.equal(await t.text('Beeko cannot', { exact: false }).isVisible(), false, 'nothing is missing any more');

    // ---- It searches, asks, and the phone rings with the app closed ----
    ai.script.push({ calls: [['search_web', { words: 'bin collection day' }]] }, { calls: [['run_command', { why: 'Write it down', command: 'echo Tuesday >> bins.txt' }]], text: 'The bins go out on Tuesday. I write it down.', every: 200 }, { text: 'It is written down.' });
    await t.say('When do the bins go out? Write it into bins.txt.');
    await t.button('Stop').waitFor();
    await page.goto('about:blank');
    await until(() => !hub.parts.connected().length, 'the phone is away');
    await service.took(1);
    assert.deepEqual(asked, [asked[0], 'bin collection day']);
    const [first] = hub.parts.allow.cards();
    assert.deepEqual(await notification(first.id), { title: 'Test PC', body: 'Needs your answer.', id: first.id, actions: ['Look at it', 'No'] });
    await page.goto(new URL(await press(first.id), `${origin}/`).href);
    await card('echo Tuesday');
    await t.shot('the-card-after-the-tap');
    const yes = t.here.getByRole('button', { name: /^(Run|Hold to run)$/ });
    if (/^Hold/.test(await yes.textContent())) { const box = await yes.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await until(() => !hub.parts.allow.cards().length, 'the yes'); await page.mouse.up(); } else await yes.click(); // It has read a page of others before.
    await t.text('It is written down.').waitFor();
    assert.deepEqual(ran.map(({ command }) => command), ['echo Tuesday >> bins.txt']);

    // ---- Answered on another phone: the locked screen stops asking, and an old notification says the truth ----
    await closed();
    const ring = async () => { const before = service.got.length; ai.script.push({ calls: [['run_command', { why: 'Tidy up', command: 'rm -r old' }]] }, { text: 'I left it.' }); hub.parts.runs.accept({ id: randomId(), text: 'Tidy up' }); await service.took(before + 1); return hub.parts.allow.cards()[0]; };
    const second = await ring();
    await notification(second.id);
    hub.parts.allow.refuse(second.id);
    await until(async () => (await shown()).find(({ id }) => id === second.id)?.body === 'This question is answered already.', 'the notification is over');
    assert.deepEqual((await notification(second.id)).actions, []);
    assert.equal(await press(second.id), './#chat');
    await page.goto(`${origin}/#card=${second.id}`); // An old notification that nobody could reach.
    await page.getByText('This question is over already.').waitFor();
    await still(); await t.shot('a-question-that-is-over');

    // ---- The question was closed, and then refused for good ----
    await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').click(); await t.at('connections');
    await says('Ring on this phone', 'On');
    await still(); await turn(); await says('Ring on this phone', 'Off');
    await page.evaluate(() => { delete localStorage.pretendAllowed; });
    await turn(); await answers('default');
    await page.getByText('The question was closed. Turn ringing on again to see it once more.').waitFor();
    assert.equal(await flip.isChecked(), false);
    await turn(); await answers('denied');
    await says('Ring on this phone', 'Blocked in the settings of this browser');
    await t.text('allow notifications', { exact: false }).waitFor();
    await page.waitForTimeout(5500); await t.shot('refused');
    assert.deepEqual(Object.keys(hub.parts.store.read('push.json', null).phones), []);
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(1200); await t.shot('wide');
    // ---- A page without HTTPS cannot ring. The row leads to the way out ----
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => Object.defineProperty(globalThis, 'isSecureContext', { get: () => false }));
    await page.goto(origin); await page.waitForFunction(() => window.ready);
    if (await t.button('Menu').count() === 0) await t.button('Back').click();
    await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').click(); await t.at('connections');
    await says('Ring on this phone', 'A browser can only ring on a page with HTTPS.');
    await still(); await t.button('Ring on this phone', { exact: false }).click(); await t.at('sheet');
    await t.text('sudo tailscale serve --bg', { exact: false }).waitFor();
    assert.equal(await t.button('Copy').count(), 2, 'each line to type can be copied');
    assert.ok(await t.here.locator('.typed').evaluateAll((all) => all.every((one) => getComputedStyle(one).display === 'block' && one.getBoundingClientRect().width > 300)), 'each stands in its own box');
    await still(); await t.shot('the-way-to-https');
    assert.deepEqual(await t.covered(), []);
    assert.ok(device.got.every((message) => !JSON.stringify(message).includes('Tuesday')), 'the locked screen says nothing of what it is about');
  } finally { await phone.close().catch(() => {}); service.close(); shop.close(); duck.closeAllConnections(); duck.close(); }
}
