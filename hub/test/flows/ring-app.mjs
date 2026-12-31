// The phone apps and ringing: the page with Capacitor's own bridge, the real hub, a pretend push service, and a pretend phone where Push.java is. The notification itself needs a real phone.
import assert from 'node:assert/strict';
import { pushService } from '../push-stand.js';
import { install } from './phone.mjs';

export const about = 'ringing in the Android app, with a pretend phone: on, a tap, what is in the way, off, and the iPhone app';

/** Runs in the page after the pretend phone of phone.mjs. It answers for the plugin "Push" as the head of Push.java says. localStorage stands for what the phone keeps. */
function pretend(subscription) {
  if (localStorage.shell !== 'android') return;
  const { postMessage } = androidBridge, asked = window.pushed = [];
  const does = {
    look: () => ({ allowed: localStorage.allowed ?? 'ask', by: localStorage.nobody ? null : 'app.beeko' }),
    at: () => ({ endpoint: localStorage.endpoint ?? '' }),
    add({ ask }) {
      if (localStorage.nobody) throw 'none';
      if (localStorage.allowed === 'no' || (!localStorage.allowed && !ask)) throw 'denied';
      localStorage.allowed = 'yes'; localStorage.endpoint = subscription.endpoint;
      return subscription;
    },
    end() { delete localStorage.endpoint; }, tidy() {},
    tapped() { const { arrive = null } = localStorage; delete localStorage.arrive; return { arrive }; },
  };
  androidBridge.postMessage = (text) => {
    const { callbackId, pluginId, methodName, options } = JSON.parse(text);
    if (pluginId !== 'Push') return postMessage.call(androidBridge, text);
    asked.push([methodName, options]);
    let data, error;
    try { data = does[methodName](options); } catch (code) { error = { message: 'No', code }; }
    setTimeout(() => androidBridge.onmessage({ data: JSON.stringify({ callbackId, pluginId, methodName, success: !error, data, error }) }));
  };
  Capacitor.PluginHeaders.push({ name: 'Push', methods: Object.keys(does).map((name) => ({ name, rtype: 'promise' })) });
}

export default async function ringApp(t) {
  const { page, ai, hub, origin } = t, { ring, store, allow } = hub.parts, service = await pushService(), device = service.phone();
  await install(page);
  await page.addInitScript(pretend, device.subscription);
  page.setDefaultTimeout(30_000);
  const until = async (test, what) => { for (let n = 0; n < 400; n++) { const found = await test(); if (found) return found; await page.waitForTimeout(50); } throw new Error(`Never happened: ${what}`); };
  const shell = async (kind, more = {}) => { await page.goto(`${origin}/icon.svg`); await page.evaluate(([name, values]) => { localStorage.clear(); Object.assign(localStorage, { shell: name, ...values }); }, [kind, more]); };
  /** The page Connections wants finger, face or PIN when they were not here lately, and that depends on how long this flow takes. */
  const connections = async () => {
    await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').click();
    await page.waitForFunction(() => ['connections', 'door'].includes(document.querySelector('.app')?.dataset.place));
    if (await t.button('Open').count()) await t.button('Open').click();
    await t.at('connections'); await t.text('Ring on this phone').waitFor();
  };
  /** Opens the app again. The phone app is closed after a while, and then nothing of the card may be seen before finger, face or PIN. */
  const enter = async () => {
    await page.goto(origin);
    const door = t.button('Open');
    await door.or(t.button('Menu')).or(page.locator('.asking')).first().waitFor();
    if (!(await door.count())) return;
    assert.equal(await t.text('old-backups', { exact: false }).count(), 0);
    await page.waitForTimeout(600);
    await t.shot('closed');
    await door.click();
    await page.waitForFunction(() => !document.querySelector('.app.closed'));
  };
  /** The app goes back in the history when a place closes. A page that is opened in the middle of that is thrown away by the browser. */
  const rest = () => page.waitForFunction(() => {
    const now = `${history.length} ${history.state?.beeko ?? 0} ${document.querySelectorAll('.place').length}`;
    if (window.restsAt?.now !== now) window.restsAt = { now, since: Date.now() };
    return !document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])') && Date.now() - window.restsAt.since > 700;
  }, null, { polling: 100 });
  const flip = t.here.getByRole('switch', { name: 'Ring on this phone' }), phones = () => Object.values(store.read('push.json', null)?.phones ?? {});

  // ---- Android: on ----
  await shell('android');
  await t.pair();
  await connections();
  await t.text('Off', { exact: true }).waitFor();
  assert.deepEqual(phones(), []);
  await flip.click({ force: true });
  await t.text('On', { exact: true }).waitFor();
  assert.deepEqual(phones(), [{ ...device.subscription, words: false, app: true }]);
  const [, given] = await page.evaluate(() => window.pushed.find(([name]) => name === 'add'));
  assert.deepEqual(given, { key: ring.key(), ask: true, fresh: false, origin });

  // ---- The app is closed, a card comes, and the tap leads to it ----
  await page.goto(`${origin}/icon.svg`);
  await until(() => !hub.parts.connected().length, 'the phone is gone');
  ai.script.push({ calls: [['run_command', { why: 'Make room', command: 'rm -r old-backups' }]] });
  hub.parts.runs.accept({ id: 'from-another-phone', text: 'Tidy up the backups' });
  const card = await until(() => allow.cards()[0], 'a card');
  await service.took(1);
  assert.deepEqual([device.got[0].id, device.got[0].body, typeof device.got[0].no], [card.id, 'Needs your answer.', 'string']);
  await page.evaluate((id) => { localStorage.arrive = `#card=${id}`; }, card.id);
  await enter();
  await t.text('rm -r old-backups', { exact: false }).first().waitFor();
  await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
  await t.shot('card-after-the-tap');
  // While the card still moves into its place a tap can miss it. A person taps again then.
  await until(async () => { if (allow.cards().length) await t.button("Deny").click({ timeout: 1000 }).catch(() => {}); await page.waitForTimeout(1000); return !allow.cards().length; }, 'the no');
  if (await t.button('Skip').count()) await t.button('Skip').click(); // The sheet asks why for half a minute, and that is not what this flow is about.
  await until(() => page.evaluate(() => window.pushed.some(([name]) => name === 'tidy')), 'old notifications go');

  // ---- Google's service gives a new address, as it does now and then ----
  const next = service.phone();
  await rest();
  await page.goto(`${origin}/icon.svg`);
  await page.evaluate((endpoint) => { localStorage.endpoint = endpoint; }, next.subscription.endpoint);
  await page.addInitScript(pretend, { ...next.subscription }); // Its answers lie over the ones from before.
  await enter();
  await until(() => phones()[0]?.endpoint === next.subscription.endpoint, 'the server has the new address');

  // ---- What can stand in the way ----
  const row = async (values, words) => {
    await page.goto(`${origin}/icon.svg`);
    await page.evaluate((all) => { delete localStorage.nobody; Object.assign(localStorage, all); }, values);
    await enter(); await t.button('Menu').waitFor(); await connections();
    await t.text(words, { exact: true }).waitFor();
    assert.equal(await flip.count(), 0);
    await until(() => !phones().length, 'the server knows that this phone cannot ring');
    await page.waitForTimeout(500);
  };
  await row({ allowed: 'no' }, 'Blocked in the settings of this phone');
  await t.shot('blocked');
  await t.button('Ring on this phone', { exact: false }).click();
  await until(() => page.evaluate(() => window.phone.asked.includes('openSettings')), 'the settings of the phone open');
  await row({ allowed: 'yes', nobody: '1' }, 'This phone has no service that can wake an app. ntfy is one, for example.');
  await t.shot('no-service');

  // ---- The iPhone app says honestly that it cannot ----
  await shell('ios');
  await t.pair();
  await connections();
  await t.text('The iPhone app cannot ring yet. Use the page on the home screen.', { exact: true }).waitFor();
  assert.equal(await flip.count(), 0);
  await page.waitForTimeout(500);
  await t.shot('iphone-app');
  assert.deepEqual(await t.covered(), []);
  service.close();
}
