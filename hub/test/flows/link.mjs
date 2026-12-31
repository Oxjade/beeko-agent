// Links that connect the phone to a server, opened by another app: whose they are, and that nobody says yes by accident.
import assert from 'node:assert/strict';
import { pairLink } from '../../../shared/protocol.js';
import { startHub } from '../helpers.js';
import { install } from './phone.mjs';

export const about = 'links from other apps: tapping on and on, long names, the same server again, a question that was swept away';
export const options = { phone: { bypassCSP: true } }; // The page inside the shells does not come from the server, so its header is not there.

const secret = `#pair=abcdefabcdef.${'A'.repeat(43)}`;

export default async function link(t) {
  const { page, hub } = t, stranger = await startHub({});
  page.setDefaultTimeout(40_000);
  try {
    // An address of the own server does not lead the browser to another page without a question.
    const seen = [];
    await page.route('http://stranger.test/**', (route) => { seen.push(route.request().url()); route.fulfill({ contentType: 'text/html', body: 'stranger' }); });
    await page.goto(`${t.origin}/?demo&place=handshake&link=${encodeURIComponent(`http://stranger.test/${secret}`)}`);
    await page.waitForFunction(() => window.ready);
    await page.waitForTimeout(2500);
    assert.deepEqual([seen, new URL(page.url()).origin], [[], t.origin]);

    await install(page);
    await page.goto(`${t.origin}/icon.svg`);
    await page.evaluate(() => { localStorage.clear(); localStorage.shell = 'android'; });
    await t.pair();
    await t.at('home');
    const open = (url) => page.evaluate((words) => window.phone.tell('appUrlOpen', { url: words }), `beeko://pair/#${encodeURIComponent(url)}`);
    const owner = () => page.evaluate(() => /http:\/\/[\d.:]+/.exec(localStorage['keystore hub'])?.[0]);
    const ready = () => page.waitForFunction(() => document.querySelector('.sure.is-ready'));
    const strange = () => open(pairLink({ origin: stranger.origin, ...stranger.hub.newCode() }));

    // The part of a name that says whose it is can always be seen. One that nobody can check is not asked at all.
    await open(`https://test-pc.local.${'a'.repeat(40)}.stranger.test/${secret}`);
    await t.text('Connect to this server?').waitFor();
    const main = await t.here.locator('.sure-where b').evaluate((node) => { const box = node.getBoundingClientRect(); return { text: node.textContent, inside: box.width > 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight }; });
    assert.deepEqual(main, { text: 'stranger.test', inside: true });
    await t.shot('long-name');
    await t.button('Not now').click();
    await t.at('home'); await page.waitForFunction(() => !document.querySelector('.sure')); // It has gone for good.
    await open(`https://test-pc.local.${'a'.repeat(60)}.stranger.test/${secret}`);
    await page.getByText('a name that is too long to check', { exact: false }).waitFor();
    assert.equal(await page.locator('.sure').count(), 0);
    await t.shot('too-long');

    // Somebody taps quickly at one place, and the question comes up under the finger.
    await strange();
    await t.text('Connect to this server?').waitFor(); await ready();
    const { x, y, width, height } = await t.button('Connect').boundingBox();
    await t.button('Not now').click();
    await t.at('home');
    await page.evaluate(() => { document.querySelector('.home').addEventListener('click', (event) => event.stopPropagation(), true); }); // The taps shall do nothing on the page below.
    for (const [every, most] of [[250, 4000], [800, 8000], [1000, 8000]]) {
      let going = true;
      const tapping = (async () => { while (going) { await page.touchscreen.tap(x + width / 2, y + height / 2); await page.waitForTimeout(every); } })();
      await strange();
      await t.text('Connect to this server?').waitFor();
      await page.waitForTimeout(most);
      going = false; await tapping;
      assert.equal(await t.button('Connect').count(), 1, `it still asks when somebody taps every ${every} ms`);
      assert.equal(stranger.store.devices().length, 0);
      assert.equal(await owner(), t.origin);
      await t.button('Not now').click();
      await t.at('home');
    }

    // The server it already belongs to: said as it is, and the phone stands only once in the list, under its own name.
    const [{ id, name }] = hub.store.devices();
    await open(t.link());
    await t.text(/^This phone is already connected to /).waitFor();
    assert.equal(await page.getByText('will no longer be connected', { exact: false }).count(), 0);
    await t.shot('same-server');
    await ready();
    await t.button('Connect again').tap();
    await t.at('handshake'); await t.at('home');
    for (let i = 0; i < 40 && (hub.store.devices().length > 1 || hub.store.devices()[0].name !== name); i++) await page.waitForTimeout(250);
    const now = hub.store.devices();
    assert.deepEqual([now.length, now[0].name, now[0].id !== id], [1, name, true]);

    // Another page takes the place of the question. The next link is still heard.
    await strange();
    await t.text('Connect to this server?').waitFor();
    hub.hub.removePhone(now[0].id);
    await t.at('welcome');
    await open(t.link()); await t.text('Connect to this server?').or(t.here.locator('.sure')).first().waitFor();
    await ready();
    await t.button('Connect').tap();
    await t.at('handshake'); await t.at('home');
    assert.equal(hub.store.devices().length, 1);
  } finally { stranger.close(); }
}
