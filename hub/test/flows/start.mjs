// What a paired phone loads when the app is opened: first only the first screen, the rest at the first touch or in a quiet moment.
import assert from 'node:assert/strict';

export const about = 'the first screen loads alone, the rest at the first touch or in a quiet moment, and after that the app works without the server';
const LATER = ['talk', 'card-sheet', 'push', 'sign', 'welcome-link'], start = () => { window.addEventListener('DOMContentLoaded', () => { const look = setInterval(() => { if (window.ready) { clearInterval(look); window.atReady = performance.now(); } }, 5); }); };

export default async function begin(t) {
  const { page } = t; await page.addInitScript(start); await t.pair();
  const parts = () => page.evaluate(() => performance.getEntriesByType('resource').filter(({ name }) => /\/parts\/.*\.js$/.test(name)).map(({ name, startTime }) => ({ name: /parts\/(.+)-\w+\.js$/.exec(name)[1], after: startTime - window.atReady })));
  const late = async () => (await parts()).filter(({ name }) => LATER.includes(name)), open = async () => { await page.reload(); await page.waitForFunction(() => window.atReady); };
  const all = () => page.waitForFunction((names) => names.every((name) => performance.getEntriesByType('resource').some((one) => one.name.includes(`/parts/${name}-`))), ['talk', 'card-sheet', 'push', 'welcome-link']);

  // Nobody touches it.
  await open(); await all();
  for (const { name, after } of await late()) assert.ok(after >= 1400, `${name} came ${Math.round(after)} ms after the start`);

  // The first touch does not wait for the quiet moment.
  await open(); await page.touchscreen.tap(195, 300); await page.waitForTimeout(400);
  assert.ok((await late()).some(({ name }) => name === 'talk'), 'the first touch loads what talks');
  await all();

  // Everything is there when the server is not.
  t.away(); await page.waitForTimeout(300); await page.locator('.place:not([inert]) .composer .speak').last().tap();
  await t.text('May I listen?').or(page.getByText('May I listen?')).first().waitFor(); t.back();
}
