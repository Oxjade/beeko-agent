// Moving through the app: back in all its forms, the focus, sheets, and the demo.
import assert from 'node:assert/strict';
import { HOME_LATER, later } from '../../../shared/later.js';

export const about = 'places, back button, swipe, focus, sheet, demo';

export default async function places(t) {
  const { page } = t;
  await page.goto(t.origin);
  await t.button('Try the demo').click();
  await t.at('home');
  await t.button('Menu').click();
  await t.at('menu');
  await t.button('Settings').click();
  await t.at('settings');
  await page.waitForFunction(() => document.querySelectorAll('.place').length === 1 || document.activeElement.tagName === 'H1');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Settings', 'the title of a new page has the focus');

  // A real finger. What it holds stands where it is at every moment, and not only once it lets go.
  const finger = await t.context.newCDPSession(page), touch = (type, x, y) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  /** Waits until the box has moved by so many pixels since "from". */
  const follows = (query, side, from, by) => page.waitForFunction(([q, s, want]) => Math.abs([...document.querySelectorAll(q)].at(-1).getBoundingClientRect()[s] - want) < 2.5, [query, side, from + by], { timeout: 4000 });
  const topOf = (query) => page.evaluate((q) => [...document.querySelectorAll(q)].at(-1).getBoundingClientRect().top, query);

  // A sheet that is pulled a little comes back. Only a tap after a moment of rest counts as a yes.
  await t.text('Clear the chat').click();
  await page.waitForFunction(() => document.querySelector('.sure.is-ready'));
  await page.waitForTimeout(500);
  const high = await topOf('.sheet');
  await touch('touchStart', 190, high + 30);
  for (const by of [20, 45, 70, 95]) { await touch('touchMove', 190, high + 30 + by); await follows('.sheet', 'top', high, by); }
  await page.waitForTimeout(200);
  await touch('touchEnd');
  await follows('.sheet', 'top', high, 0);
  await t.button('Cancel').click();
  await t.at('settings');
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));

  // The browser's back button closes a sheet and nothing else.
  await t.text('Clear the chat').click();
  await t.at('sheet');
  assert.equal(await page.getByRole('dialog').count(), 1);
  await page.goBack();
  await t.at('settings');
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Clear the chat/, 'the focus goes back to what opened the sheet');
  await page.goBack();
  await t.at('home');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Menu', 'the focus goes back to what opened the page');

  // The edge of the screen pulls a page away.
  await t.button('Menu').click(); await t.at('menu');
  await t.button('Memory').click(); await t.at('memory');
  await page.waitForTimeout(900);
  await touch('touchStart', 6, 400);
  for (let x = 30; x < 330; x += 30) { await touch('touchMove', x, 400); await follows('.place[data-kind=push]', 'left', 0, x - 6); }
  await touch('touchEnd');
  await t.at('home');

  // Beeko is the same one everywhere: one canvas, and it sits in the pill in the chat.
  await t.say('Turn off the lights'); // It comes later, and Beeko says so.
  await t.at('chat');
  await t.text(later.smartHome ? 'Done.' : HOME_LATER, { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('.app').dataset.orb), 'seat');
  assert.equal(await page.locator('canvas.light').count(), 1);
  await page.keyboard.press('Escape');
  await t.at('home');
  await t.shot('home');

  await t.button('Menu').click(); await t.at('menu');
  await t.button('Connect my server').click();
  await t.at('welcome');

  // A question: nothing lies on its answers, not even the field of the chat below.
  await t.demo('file', 'chat');
  await t.at('sheet');
  await page.waitForFunction(() => document.querySelector('[role=dialog]:not([inert])'));
  assert.deepEqual(await t.covered(), []);
  await t.shot('question');
  // Another page sweeps the question away. That is no answer, so it comes again there.
  await page.evaluate(() => { document.querySelector('[role=dialog]').old = true; window.beeko.go('home', {}, { under: 'all' }); });
  await page.waitForFunction(() => { const sheet = document.querySelector('[role=dialog]:not([inert])'); return sheet && !sheet.old; });
  // Something lies over a careful yes: it does not count, and not right after either.
  await page.evaluate(() => { window.said = 'nothing yet'; window.beeko.sure({ title: 'Really?', text: 'It is gone then.', yes: 'Do it' }).then((yes) => { window.said = yes; }); });
  const ready = (on) => page.waitForFunction((want) => document.querySelector('.sure')?.classList.contains('is-ready') === want, on);
  await ready(true);
  await page.evaluate(() => { window.over = window.beeko.sheet({ title: 'Something else' }); });
  await ready(false);
  await page.waitForTimeout(900); // Longer than the moment of rest.
  assert.equal(await page.evaluate(() => { window.over.close(); return document.querySelector('.sure').classList.contains('is-ready'); }), false);
  await ready(true);
  await t.button('Do it').click();
  assert.equal(await page.waitForFunction(() => window.said !== 'nothing yet' && String(window.said)).then((it) => it.jsonValue()), 'true');
  await page.waitForFunction(() => document.querySelectorAll('[role=dialog]').length === 1);
  await page.waitForTimeout(900); // A tap right after the change does not count.
  await t.button("Deny").click();
  await t.text('Tell Beeko why').waitFor();
  await page.waitForTimeout(700); // Here too.
  await t.button('Skip').click();
  await t.at('home');
}
