// The finger key of the phone app, from its screen to the command that runs. The page runs in the two shells of phone.mjs, and where Keys.java and Keys.swift are
// stands the pretend Keystore of app/test/keystore.js. The server checks what it signs. The real question of a real phone needs a real phone.
import assert from 'node:assert/strict';
import { keystore } from '../../../app/test/keystore.js';
import { install } from './phone.mjs';

const MINUTE = 60_000, CANCELLED = 'That was not confirmed with your fingerprint, face or PIN.', CHANGED = 'Your fingerprints changed. Pair this phone again.';
let ahead = 0; // Milliseconds. For the server here, for the page in begin().
const clock = { now: () => Date.now() + ahead, later: (fn, ms) => setTimeout(fn, ms).unref(), cancel: (timer) => clearTimeout(timer) };

export const about = 'the finger key of the phone app: set up, a yes, a no, not recognised, other fingers, the way back';
export const options = { phone: { viewport: { width: 390, height: 844 } }, hub: { clock } };

/** Runs in the page after the pretend phone of phone.mjs, and hands what is meant for the plugin "Keys" to this file. */
function begin(methods) {
  const now = Date.now.bind(Date), kind = localStorage.shell;
  Date.now = () => now() + Number(localStorage.getItem('test:ahead') ?? 0);
  Object.defineProperty(window, 'beekoManual', { get: () => Boolean(document.querySelector('.app')) }); // The app looks once at the start whether a test holds its clock, and once at the end whether a test wants to reach it.
  if (!kind) return;
  const android = kind === 'android', bridge = android ? androidBridge : webkit.messageHandlers.bridge, { postMessage } = bridge;
  bridge.postMessage = async (message) => {
    const { callbackId, pluginId, methodName, options } = android ? JSON.parse(message) : message;
    if (pluginId !== 'Keys') return postMessage.call(bridge, message);
    const result = { callbackId, pluginId, methodName, ...await window.keysOfThePhone(methodName, options) };
    if (android) androidBridge.onmessage({ data: JSON.stringify(result) }); else Capacitor.fromNative(result);
  };
  Capacitor.PluginHeaders.push({ name: 'Keys', methods: methods.map((name) => ({ name, rtype: 'promise' })) });
}

export default async function keys(t) {
  const { page, ai, hub, origin } = t, { ran } = hub.platform, { runs, allow } = hub.parts, cdp = await t.context.newCDPSession(page);
  let phone = keystore();
  await page.exposeFunction('keysOfThePhone', async (method, data) => { try { return { success: true, data: await phone[method](data) ?? {} }; } catch ({ message, code }) { return { success: false, error: { message, code } }; } });
  await install(page);
  await page.addInitScript(begin, ['make', 'sign', 'remove']);

  const mine = () => hub.store.devices()[0]?.keys.finger, asked = async () => (phone.look ? (await phone.look()).asked : phone.asked).at(-1);
  const soon = async (look, what) => { for (let i = 0; i < 400; i++) { if (look()) return; await page.waitForTimeout(50); } assert.fail(`${what} did not happen on the server`); };
  const calm = () => soon(() => !runs.view().busy, 'the end of the reply');
  const awake = () => page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); // A card that moved a moment ago takes no answer.
  const ready = async (words) => { await t.text(words).first().waitFor(); await awake(); };
  const ask = async (command) => { await calm(); ai.script.push({ calls: [['run_command', { why: 'Clean up', command }]] }); await t.say('Please do it'); };
  const touch = (type, spot) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: spot ? [spot] : [] });
  /** Holds the button of a serious card until the phone asks. */
  async function hold() {
    await awake();
    const box = await t.button('Hold to run').boundingBox();
    await touch('touchStart', { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await page.waitForFunction(() => !document.querySelector('.asking') || document.querySelector('.is-full'));
    await touch('touchEnd');
  }
  /** The person changes their mind, or the phone does not know them: the sentence stands on the card, and nothing ran. */
  async function no(person, words) {
    const before = ran.length;
    phone.person = person;
    await hold();
    await t.text(words, { exact: true }).waitFor();
    phone.person = 'yes';
    assert.deepEqual([ran.length, allow.cards().length], [before, 1]);
  }
  async function big(what) { // The app on a tablet, or on a phone that is unfolded.
    if (!process.env.SHOTS) return;
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(700); await t.shot(`${what}-wide`);
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(700);
  }
  const offer = async () => { await t.text('Use your fingerprint for important things?').waitFor(); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .offer, .offer:not([inert])')); await page.waitForTimeout(500); };

  for (const kind of ['android', 'ios']) {
    phone = keystore(); ahead = 0;
    for (const { id } of hub.store.devices()) hub.parts.removePhone(id);
    await page.goto(`${origin}/icon.svg`);
    await page.evaluate((name) => { localStorage.clear(); localStorage.shell = name; }, kind);
    await t.pair();

    // ---- Set up, with the first card that matters ----
    await ask('sudo rm -r ~/old');
    await offer();
    phone.person = 'cancelled';
    await t.button('Set up').click();
    await t.text(CANCELLED, { exact: true }).waitFor();
    assert.equal(mine(), undefined);
    await t.shot(`${kind}-set-up-no`);
    phone.person = 'yes';
    await t.button('Set up').click();
    await soon(mine, 'the new key');
    assert.deepEqual([mine().kind, /^(.+\|)?Set up this phone$/.test(await asked())], ['phone', true]);

    // ---- A serious card ----
    await ready('sudo rm -r ~/old');
    await t.text('Your fingerprint, face or PIN comes next.').waitFor();
    await no('cancelled', CANCELLED);
    await t.shot(`${kind}-no`);
    await no('refused', 'Your phone did not recognize you. Unlock it with your PIN once, then try again.');
    await t.shot(`${kind}-refused`); await big(`${kind}-refused`);
    assert.deepEqual(await t.covered(), []);
    const [{ title }] = allow.cards(), before = ran.length;
    await hold();
    await soon(() => ran.length === before + 1, 'the command');
    assert.ok((await asked()).endsWith(title.replace(/\?$/, '')), 'the phone asks with the title of the card');
    await t.at('chat');
    if (kind === 'ios') continue; // Behind the plugin nothing differs from here on.

    // ---- Somebody else puts a finger on this phone ----
    phone.fingers = 'Ada and somebody else';
    await ask('sudo rm -r ~/photos');
    await ready('sudo rm -r ~/photos');
    await hold();
    await t.text(CHANGED, { exact: true }).waitFor();
    assert.deepEqual([ran.length, allow.cards().length], [before + 1, 1]);
    await t.shot('changed'); await big('changed');
    // The door knows it too, and it has the way back.
    const hide = (hidden) => page.evaluate((yes) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => yes }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
    await hide(true); await page.waitForTimeout(300);
    ahead += 6 * MINUTE; await page.evaluate((to) => localStorage.setItem('test:ahead', String(to)), ahead);
    await hide(false);
    await t.text('Beeko is closed.').waitFor();
    await page.waitForTimeout(700);
    await t.button('Open').click();
    await t.text(CHANGED, { exact: true }).waitFor();
    await t.shot('changed-door'); await big('changed-door');
    await t.button('Connect this phone again').click();
    await page.waitForFunction(() => document.querySelector('.sure.is-ready'));
    await t.button('Disconnect').click();
    await t.at('welcome');
    await soon(() => hub.store.devices().length === 0, 'forgetting this phone');
    assert.deepEqual(await page.evaluate(() => ['hub', 'keys'].filter((name) => localStorage.getItem(`keystore ${name}`))), []);

    // ---- Paired again: the phone offers its finger once more, with a new key, and the server takes it ----
    await t.pair();
    await ask('sudo rm -r ~/cache');
    await offer();
    await t.button('Set up').click();
    await ready('sudo rm -r ~/cache');
    await hold();
    await soon(() => ran.length === before + 2, 'the command after pairing again');
    await t.at('chat');
  }
  await phone.end?.();
}
