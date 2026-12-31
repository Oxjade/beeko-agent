// Fast fingers: opening again what is still leaving, going back at once, and tapping twice.
import assert from 'node:assert/strict';
import { later } from '../../../shared/later.js';

export const about = 'reopen and go back in the middle of a movement, two taps on Send';

export default async function quick(t) {
  const { page, ai } = t;
  await t.pair();
  await page.waitForTimeout(1200);

  // Writes down in every frame how many of each place there are.
  await page.evaluate(() => {
    const seen = window.seen = { most: {} };
    (function look() {
      const count = {};
      for (const place of document.querySelectorAll('.place')) { const name = place.firstElementChild?.className ?? ''; count[name] = (count[name] ?? 0) + 1; }
      for (const [name, n] of Object.entries(count)) seen.most[name] = Math.max(seen.most[name] ?? 0, n);
      requestAnimationFrame(look);
    })();
  });
  /** The places on the page that can be seen, from below to the top. */
  const seen = () => page.evaluate(() => [...document.querySelectorAll('.place')].filter((place) => {
    for (let node = place.querySelector('h1, .bar, button') ?? place; node instanceof Element; node = node.parentElement) if (getComputedStyle(node).visibility === 'hidden' || Number(getComputedStyle(node).opacity) < 0.02) return false;
    return true;
  }).map((place) => place.firstElementChild?.className ?? ''));

  // The chat is opened again while it is still going.
  await t.say('Hi'); await t.at('chat');
  await t.text('Hello from the fake model.').waitFor();
  for (const pause of [120, 200, 400, 700]) {
    await page.goBack(); await t.at('home');
    await page.waitForTimeout(pause);
    await page.goForward().catch(() => {});
    if (await page.evaluate(() => document.querySelector('.app').dataset.place) !== 'chat') { await t.button('Menu').click(); await t.at('menu'); await t.button('Chat').click(); }
    await t.at('chat');
    await page.waitForTimeout(1400);
    assert.deepEqual(await seen(), ['screen chat'], `after ${pause} ms`);
    assert.ok(await t.text('Hello from the fake model.').first().isVisible());
  }
  assert.equal((await page.evaluate(() => window.seen.most))['screen chat'], 1, 'the chat was never there twice');

  // Back at once, from everything in the menu.
  await page.goBack(); await t.at('home'); await page.waitForTimeout(900);
  const names = ['Chat', 'Schedules', 'Memory', 'Skills', ...(later.smartHome ? ['Lights and home'] : []), 'Phones', 'Settings'], pauses = [100, 300, 600];
  for (const [name, pause] of [...pauses.map((pause) => ['Chat', pause]), ...names.map((name, i) => [name, pauses[i % 3]])]) {
    await t.button('Menu').click(); await t.at('menu');
    await page.waitForTimeout(350);
    await t.button(name).click();
    await page.waitForTimeout(pause);
    await page.goBack(); await t.at('home');
    await page.waitForFunction(() => document.querySelectorAll('.place').length === 1, null, { timeout: 5000 }).catch(() => { throw new Error(`something is left over after ${name} and back in ${pause} ms`); });
    assert.deepEqual(await t.covered(), [], `${name}, back after ${pause} ms`);
  }
  await t.shot('home');

  // Two taps on Send: the second one lands on the button that is Stop by then, and does nothing.
  ai.hold = true;
  const stopped = () => t.text('You stopped this reply.').count();
  for (const place of ['home', 'chat']) {
    await t.at(place);
    const before = await stopped();
    await t.field('Message').fill(`Tapped twice on ${place}`);
    const box = await t.button('Send').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.touchscreen.tap(x, y); await page.waitForTimeout(place === 'home' ? 150 : 90); await page.touchscreen.tap(x, y);
    await t.at('chat');
    await t.here.locator('.its').last().getByText('Hello', { exact: true }).waitFor();
    await page.waitForTimeout(900);
    assert.equal(await stopped(), before, `the second tap on ${place} stopped the reply`);
    assert.equal(await page.locator('.bk-panel, .call').count(), 0, 'it did not start to talk either');
    await t.button('Stop').click(); // A tap that is meant works.
    await t.text('You stopped this reply.').nth(before).waitFor();
    if (place === 'home') { ai.hold = false; await t.say('Next'); await t.text('Hello from the fake model.').last().waitFor(); await page.waitForTimeout(900); ai.hold = true; }
  }
  ai.hold = false;
}
