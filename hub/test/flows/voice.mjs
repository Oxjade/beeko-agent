// The voice from the first minute on: heard, taken to the server while the AI is chosen, called ready, and removed again. The download and the speaking program are stand-ins, the clips are real.
import assert from 'node:assert/strict';
import { VoiceFile } from '../../src/voice-file.js';
import { tellVoice } from '../../src/phones.js';
import { whyNot } from '../../../shared/voices.js';

export const about = 'voice: the step in the welcome, on its way, ready, not now, a server that cannot, the page, removing';
export const options = { ready: false };
const SIZE = 140_747_272, PARTS = 12;

/** A server that can load the voice. go() lets the rest of the download through. */
export function giveVoice({ parts, store }, { weak = null } = {}) {
  let there = false, let_ = () => {}; const open = new Promise((ok) => { let_ = ok; });
  const pack = {
    keeps: true, size: SIZE, there: () => there, whyNot: () => weak, whyNotLoad: () => null, damaged: () => [], sweep: () => false, remove: async () => { there = false; },
    async load(onpart, signal) {
      for (let i = 1; i <= PARTS; i++) {
        if (i === 6) await Promise.race([open, new Promise((ok) => signal.addEventListener('abort', ok))]);
        if (signal.aborted) throw new Error('Stopped.');
        await new Promise((ok) => setTimeout(ok, 120)); onpart(Math.round(SIZE * i / PARTS));
      }
      there = true;
    },
  };
  store.setVoice({ by: 'phone', voice: 'beeko', service: null });
  parts.voiceFile = new VoiceFile({ pack, speak: async () => { await new Promise((ok) => setTimeout(ok, 400)); return { pace: 0.4 }; }, tell: () => tellVoice(parts) });
  return { go: () => let_() };
}

export default async function voice(t) {
  const { page, hub } = t;
  const size = (width, height) => page.setViewportSize({ width, height }), small = async (what) => { await size(360, 640); await page.waitForTimeout(700); assert.deepEqual(await t.covered(), []); await t.shot(`${what}-small`); await size(390, 780); await page.waitForTimeout(400); };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('beeko:prefs') ?? '{}'));
  const connect = (place) => page.goto(t.link()).then(() => page.waitForFunction((name) => document.querySelector('.app')?.dataset.place === name, place, { timeout: 100_000 }));
  const again = async () => { await page.goto(`${t.origin}/icon.svg`); await page.evaluate(() => localStorage.clear()); await page.goto('about:blank'); }; // The app writes down when it was left, and with that everything it still knew.

  // ---- Between connecting and the AI ----
  const load = giveVoice(hub);
  await connect('first-voice');
  await t.text('This is my voice.').waitFor();
  await t.text('It will be made on Test PC. No voice service gets the text.').waitFor();
  await page.waitForTimeout(1500);
  assert.deepEqual(await t.covered(), []);
  await t.shot('first');
  await small('first');
  // It sounds in the tap, with the clip of the app: nothing was loaded yet.
  await t.button('Listen').tap();
  await t.button('Stop').waitFor();
  await page.waitForTimeout(1200);
  await t.shot('first-sounds');
  await t.button('Listen').waitFor({ timeout: 15_000 });
  assert.equal(hub.parts.voiceFile.view().state, 'none');

  await t.button('Use my voice. 141 MB for your server.').tap();
  await t.at('ai');
  assert.equal((await saved()).met, true);
  await page.waitForTimeout(900);
  await t.shot('on-with-the-ai');

  // The AI is chosen while the voice is on its way. Settings says how far it is.
  await t.button('Another service', { exact: false }).click();
  await t.field('AI service address').fill(t.ai.url); await t.field('Model').fill('fake'); await t.field('Key').fill('sk-good');
  await t.button('Check and save').click();
  await t.at('home');
  const open = async (name) => { await t.button('Menu').click(); await t.at('menu'); await t.button(name).click(); await t.at(name.toLowerCase()); };
  await open('Settings');
  await t.text('The voice is on its way, 59 of 141 MB').waitFor();
  await page.waitForTimeout(700);
  await t.shot('settings');
  await t.here.getByRole('button', { name: /^Voice/ }).click(); await t.at('voice');
  await t.text('Downloading the voice').waitFor();
  await page.waitForTimeout(900);
  await t.shot('page-loading');
  await t.button('Back').click(); await t.at('settings');

  // The app is closed and opened again while it is on its way.
  assert.equal((await saved()).awaited, true);
  await page.reload(); await t.at('home');
  await open('Settings');
  await t.text('The voice is on its way, 59 of 141 MB').waitFor();

  // It is there: said once, where the person is, and the tap lets the voice be heard.
  load.go();
  await page.getByText('My voice is ready.').waitFor();
  await t.shot('ready');
  await page.locator('.toast').getByRole('button', { name: 'Listen' }).tap();
  await t.text('Beeko, normal speed').waitFor();
  assert.equal((await saved()).awaited, false);

  // ---- The page ----
  await t.here.getByRole('button', { name: /^Voice/ }).click(); await t.at('voice');
  await t.text('Beeko', { exact: true }).waitFor();
  const names = await t.here.locator('.a-voice b').allTextContents(), told = await t.here.locator('.a-voice small').allTextContents();
  assert.deepEqual(names, ['Beeko', 'Calm', 'Deep', 'The voice of your phone']);
  assert.deepEqual(told.slice(0, 3), ['Woman, clear', 'Woman, lower and calm', 'Man, deep']);
  assert.doesNotMatch(await t.here.innerText(), /ElevenLabs|Cartesia|Deepgram|own key/i);
  await t.text('Good in English, German, Spanish and French. Other languages may sound worse. These voices are made by a program.', { exact: false }).waitFor();
  const licence = await page.request.get(new URL(await t.here.getByRole('link', { name: 'Licence of the voices' }).getAttribute('href'), page.url()).href);
  assert.equal(licence.status(), 200); assert.match(await licence.text(), /Open RAIL-M License/);
  await page.waitForTimeout(900);
  await t.shot('page');
  await small('page');
  await t.button('Listen to Deep').tap(); await t.button('Stop Deep').waitFor(); await t.button('Stop Deep').tap(); await t.button('Listen to Deep').waitFor();
  await t.here.locator('.scroll').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await page.waitForTimeout(500);
  await t.shot('page-end');
  await small('page-end');
  await t.button('Remove').click(); await t.at('sheet');
  await t.shot('remove');
  await page.waitForFunction(() => document.querySelector('.sure.is-ready'));
  await t.button('Remove').click(); await t.at('voice');
  await t.text('Beeko needs one download').waitFor();
  assert.equal(hub.parts.voiceFile.view().state, 'none');
  await page.waitForTimeout(800);
  await t.here.locator('.scroll').evaluate((node) => { node.scrollTop = 0; });
  await t.shot('page-removed');

  // ---- Not now: it goes on, and nobody asks again ----
  await again(); giveVoice(hub);
  await connect('first-voice');
  await page.waitForTimeout(1000);
  await t.button('Not now').tap();
  await t.at('home');
  assert.equal((await saved()).met, true); assert.equal(hub.parts.voiceFile.view().state, 'none');
  await page.reload(); await t.at('chat'); await page.waitForTimeout(1500);
  assert.equal(await page.getByText('This is my voice.').count(), 0);

  // ---- A server that cannot do it is not asked for it, and the page says why ----
  await again(); giveVoice(hub, { weak: { why: 'cores' } });
  await connect('home');
  await open('Settings'); await t.here.getByRole('button', { name: /^Voice/ }).click(); await t.at('voice');
  await t.here.getByRole('radio', { name: /Beeko/ }).click({ force: true });
  await t.text('This server cannot make the voice').waitFor();
  await t.text(whyNot.cores(), { exact: false }).waitFor();
  await page.waitForTimeout(800);
  await t.shot('page-weak');
}
