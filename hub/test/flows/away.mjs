// The server goes offline while Beeko answers, and what a new phone and an old pairing link may do.
import assert from 'node:assert/strict';
import { reach, reasonOf } from '../../../app/src/away.js';
import { readyPhone } from '../helpers.js';

export const about = 'server offline during a reply, a link that no longer works, the greeting of a new phone';

export default async function away(t) {
  const { page, ai } = t, link = t.link(), at = { hubName: 'Test PC' }; // Its name in helpers.js.
  await page.goto(link);
  await t.text('What do you need done?').waitFor({ timeout: 40_000 });

  // This phone knows that it is new. Only the others are told.
  await t.say('Hi'); await t.at('chat');
  await t.text('Hello from the fake model.').waitFor();
  assert.equal(await page.getByText('A new phone can now use Beeko').count(), 0, 'nobody is greeted about themselves');

  // It is told in the reply itself, there is no Stop that nobody would hear, and the words go on afterwards.
  await page.evaluate(() => { const said = document.querySelector('.said[aria-live]'); window.told = []; new MutationObserver(() => { if (said.textContent) window.told.push(said.textContent); }).observe(said, { childList: true, characterData: true, subtree: true }); });
  ai.hold = true;
  await t.say('A long one');
  await t.here.locator('.its').last().getByText('Hello', { exact: true }).waitFor();
  t.away();
  await t.text(reach.during(at)).waitFor();
  await t.shot('went-away');
  assert.equal(await t.button('Stop').count(), 0);
  await t.text('Test PC is offline. Check that it is running and that this phone is on its network or VPN. What you write is sent later.', { exact: false }).waitFor();
  t.back();
  await t.text(reach.during(at)).waitFor({ state: 'detached' });
  await t.button('Stop').waitFor();
  await t.here.locator('.unreached:not(.on)').waitFor({ state: 'attached' });
  assert.deepEqual(await page.evaluate(() => window.told.slice(-2)), [reach.during(at), reach.back(at)], 'it is also said aloud by a screen reader');
  await page.waitForTimeout(700);
  await t.button('Stop').click();
  await t.text('You stopped this reply.').waitFor();
  ai.hold = false;

  // The mail with the pairing link is opened once more. Nothing happens without a yes.
  const place = () => page.evaluate(() => document.querySelector('.app').dataset.place), saved = () => page.evaluate(() => JSON.parse(localStorage['beeko:hub'] ?? 'null')?.token ?? Object.keys(JSON.parse(localStorage['beeko:hub'] ?? '{}')).join());
  const token = await saved();
  assert.ok(token);
  await page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
  const asked = () => t.text(/^This phone is already connected to /);
  await asked().waitFor();
  await t.shot('old-link');
  assert.equal(page.url().includes('pair='), false, 'the secret has left the address');
  await page.waitForTimeout(700);
  await t.button('Not now').click();
  await t.at('chat');

  // With a yes it fails, and there is a way back.
  await page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
  await asked().waitFor(); await page.waitForFunction(() => document.querySelector('.sure.is-ready'));
  await t.button('Connect again').click();
  await t.at('handshake');
  const back = t.here.getByRole('button', { name: /^Back to / });
  await back.waitFor({ timeout: 40_000 });
  await page.waitForTimeout(900);
  await t.shot('link-failed');
  assert.deepEqual(await t.covered(), []);
  await back.click();
  await t.at('home');
  assert.equal(await saved(), token, 'the phone still belongs to its server');

  // Another phone is new, and home says so until something else is asked.
  const tablet = await readyPhone(t.hub, null, 'Kitchen tablet');
  await t.text('A new phone can now use Beeko: Kitchen tablet.', { exact: true }).waitFor();
  await page.waitForTimeout(700);
  await t.shot('new-phone');
  assert.deepEqual(await t.covered(), []);
  await t.button('See phones').click(); await t.at('phones');
  await t.text('Kitchen tablet').waitFor();
  await t.button('Back').click(); await t.at('home');
  tablet.close();

  // On a small phone the reason needs room too, and the field stays on the screen.
  const size = page.viewportSize(); await page.setViewportSize({ width: 320, height: 568 });
  t.away();
  await t.here.locator('.unreached.on').waitFor();
  await t.here.locator('.unreached p > span').evaluate((said, words) => { said.textContent = words; }, `${reasonOf({ ...at, why: 'unknown' })} ${reach.later}`); // The longest one.
  await page.waitForTimeout(700);
  await t.shot('small-away');
  const field = await t.here.locator('textarea').boundingBox();
  assert.ok(field.y + field.height <= 568, `the field ends at ${Math.round(field.y + field.height)} of 568`);
  t.back();
  await t.here.locator('.unreached:not(.on)').waitFor({ state: 'attached' }); await page.setViewportSize(size);

  await t.say('Still there?'); await t.at('chat');
  await t.text('Hello from the fake model.').last().waitFor();
  assert.equal(await place(), 'chat');

  // The same in a tab that was closed in between.
  await page.goto('about:blank'); await page.goto(link);
  await asked().waitFor({ timeout: 20_000 });
}
