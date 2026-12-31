// A spoken conversation against the real hub. Only the ear and the mouth of the browser are stand-ins.
import assert from 'node:assert/strict';
import { giveVoice } from './voice.mjs';

export const about = 'talk: consent, full turn, large and small, interrupting, cards by hand, questions by voice, offline, background, no microphone, the voice after the first conversation';

/** Runs in the page before the app. window.ear.hear(words) speaks, window.said holds what Beeko said aloud. */
function pretend() {
  window.said = []; window.ear = { open: false };
  if (!localStorage.deaf) {
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() { window.ear = this; this.open = true; }
      stop() { if (this.open) { this.open = false; setTimeout(() => this.onend?.(), 20); } }
      async hear(words) {
        const list = words.split(' ');
        this.onspeechstart?.();
        for (let i = 1; i <= list.length; i++) { await new Promise((ok) => setTimeout(ok, 40)); this.onresult?.({ results: [Object.assign([{ transcript: list.slice(0, i).join(' ') }], { isFinal: i === list.length })] }); }
        this.stop();
      }
      refuse() { this.open = false; this.onerror?.({ error: 'not-allowed' }); this.onend?.(); }
    };
  } else { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; }
  const queue = [];
  let going = null;
  function next() {
    if (going || !queue.length) return;
    const words = going = queue.shift();
    window.said.push(words.text);
    words.onstart?.();
    setTimeout(() => { if (going !== words) return; going = null; words.onend?.(); next(); }, 250 + words.text.length * 12);
  }
  const mouth = { speak(words) { if (localStorage.voiceless) { setTimeout(() => words.onerror?.({ error: 'synthesis-unavailable' }), 5); return; } queue.push(words); next(); }, cancel() { const all = [going, ...queue.splice(0)].filter(Boolean); going = null; for (const words of all) words.onerror?.({ error: 'canceled' }); }, getVoices: () => [], addEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: mouth });
}

export default async function talk(t) {
  const { page, ai, hub } = t;
  await page.addInitScript(pretend);
  await t.pair();
  const listens = () => page.waitForFunction(() => window.ear.open), said = () => page.evaluate(() => window.said);
  const says = (words) => page.waitForFunction((wanted) => window.said.some((text) => text.includes(wanted)), words);
  const hear = async (words) => { await listens(); await page.evaluate((text) => { window.ear.hear(text); }, words); };
  const key = (name) => page.locator('.voice-layer').getByRole('button', { name, exact: true });
  /** The panel stands in the middle, whatever was touched in it before, and its words are not cut off. */
  const inPlace = async () => assert.deepEqual(await page.evaluate(() => { const layer = document.querySelector('.voice-layer'), panel = layer.querySelector('.bk-panel').getBoundingClientRect(), words = layer.querySelector('.voice-strip').getBoundingClientRect(); return { moved: [layer.scrollLeft, layer.scrollTop], middle: Math.abs(panel.x + panel.width / 2 - innerWidth / 2) < 2, words: words.x >= 0 && words.right <= innerWidth }; }), { moved: [0, 0], middle: true, words: true });
  const wave = () => page.locator('.place:not([inert]) .composer .speak').last();

  // Before the first time it says who gets the sound, and nothing listens until the person agrees.
  await wave().tap();
  await t.text('May I listen?').or(page.getByText('May I listen?')).first().waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.ear.open), false);
  await t.shot('may-i');
  await key('Not now').tap();
  await page.waitForFunction(() => !document.querySelector('.voice-note'));
  await wave().tap();
  await key('Yes, listen').tap();

  // From home the conversation is large. One turn: words, silence, sending, the answer aloud, and listening again.
  await t.at('call');
  await hear('Are you there?');
  await says('Hello from the fake model.');
  assert.match(JSON.stringify(ai.calls.at(-1).body.messages.at(-1)), /Are you there\?/);
  await listens();
  assert.deepEqual(await t.covered(), []);
  await t.shot('large');

  // While Beeko speaks the large button stops it, and the first conversations say so. The button beside it is only the microphone, and it says so at once.
  const large = page.locator('.call'), press = (name) => large.getByRole('button', { name, exact: true }).tap(), many = Array.from({ length: 40 }, (_, i) => `This is part number ${i + 1} of a report.`).join(' ');
  assert.equal(await large.locator('[data-stops=true]').count(), 0);
  ai.script.push({ text: many }); await hear('Give me the report');
  await large.getByText('Tap to interrupt.').waitFor(); await large.locator('[data-stops=true]').waitFor(); await t.shot('interrupt');
  await press('Switch the microphone off'); await large.getByText('Your microphone is off.').waitFor(); const far = (await said()).length;
  await page.waitForFunction((n) => window.said.length > n, far); await t.shot('only-the-microphone');
  await press('Interrupt'); await large.locator('[data-stops=false]').waitFor(); const heard = (await said()).length; await page.waitForTimeout(900);
  assert.deepEqual([(await said()).length, await page.evaluate(() => window.ear.open)], [heard, false], 'it is quiet, and the microphone stays off');
  await press('Switch the microphone on'); await listens();
  ai.script.push({ text: many }); await hear('Once more'); await large.locator('[data-stops=true]').waitFor(); assert.equal(await large.getByText('Tap to interrupt.').count(), 0, 'who has done it is not told again'); await press('Interrupt'); await listens();

  // A note lies over no button, also not when the phone is turned.
  const note = page.getByText('My own voice is not available right now, so your phone speaks.');
  hub.parts.sendAll({ type: 'awake', ready: false, why: 'weak' }); await note.waitFor(); await page.waitForTimeout(500);
  assert.deepEqual(await t.covered(), []);
  await t.shot('large-note');

  // On its side both buttons at the top can still be reached.
  await page.setViewportSize({ width: 740, height: 340 });
  await page.waitForTimeout(500);
  assert.deepEqual(await t.covered(), []);
  if (await note.isVisible()) await t.shot('on-its-side-note'); // On a busy computer it is over by now.
  const caption = page.locator('.call').getByRole('button', { name: 'Captions' }), pressed = () => caption.getAttribute('aria-pressed'), was = await pressed();
  await caption.tap();
  assert.notEqual(await pressed(), was);
  await caption.tap();
  await t.shot('on-its-side');
  await page.locator('.call').getByRole('button', { name: 'Back to the chat' }).tap();
  await t.at('chat');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.waitForTimeout(500);
  await key('Make it large').tap();
  await t.at('call');
  await listens();

  // Smaller: the chat is under it and has the words. The browser's own back button does the same as the arrow.
  await page.goBack();
  await t.at('chat');
  await key('End').waitFor();
  await t.text('Hello from the fake model.').waitFor();
  assert.equal(await page.evaluate(() => window.ear.open), true, 'it goes on listening');
  await page.waitForTimeout(900);
  await inPlace();
  await t.shot('small');

  // Signs, code and addresses are not read out.
  ai.script.push({ text: '**Done.** It is here:\n\n- https://site.test/a/b?c=1\n\n```js\nlet secret = 1;\n```\n\nAnything else?' });
  await hear('Make me a page');
  await says('Anything else?');
  const aloud = (await said()).join(' | ');
  assert.match(aloud, /Done\./);
  assert.match(aloud, /The link is in the chat\./);
  assert.doesNotMatch(aloud, /https|secret|\*\*/);

  // A tap interrupts: the voice stops, the rest is not read, and it listens.
  ai.script.push({ text: Array.from({ length: 12 }, (_, i) => `This is sentence number ${i + 1} of a long story.`).join(' ') });
  await hear('Tell me a story');
  await says('sentence number two of');
  await key('Interrupt').first().tap();
  await listens();
  const before = (await said()).length;
  await page.waitForTimeout(900);
  assert.equal((await said()).length, before);

  // A card: Beeko asks for the hand, saying yes aloud does nothing, and the conversation goes on afterwards.
  ai.script.push({ calls: [['run_command', { why: 'Try something', command: 'echo hello' }]] }, { text: 'That worked.' });
  await hear('Try something');
  await t.at('sheet');
  await says('Please confirm this on the screen.');
  assert.equal(await page.evaluate(() => window.ear.open), false, 'nobody can say yes');
  await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
  assert.deepEqual(await t.covered(), []);
  await t.shot('card');
  await t.button('Run').tap();
  await says('That worked.');
  assert.equal(hub.platform.ran.at(-1).command, 'echo hello');
  await t.at('chat');
  await key('End').waitFor();

  // A question can be answered by voice.
  ai.script.push({ calls: [['ask_person', { question: 'Which folder?', options: ['Documents', 'Desktop'] }]] }, { text: 'Then the desktop.' });
  await hear('Put it away');
  await says('Which folder?');
  await hear('The desktop');
  await says('Then the desktop.');
  await t.at('chat');

  // The server goes offline and comes back.
  t.away();
  await says('I lost the connection to your server.');
  await page.getByText("Test PC is offline. I'll go on when it's back.").first().waitFor();
  await inPlace();
  await t.shot('lost');
  t.back();
  await listens();

  // A phone call, or another app: the microphone closes and does not open again by itself.
  const hide = (hidden) => page.evaluate((yes) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => yes }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
  await hide(true);
  assert.equal(await page.evaluate(() => window.ear.open), false);
  await hide(false);
  await page.getByText('Tap the microphone to go on.').first().waitFor();
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.ear.open), false);
  await key('Go on').first().tap();
  await listens();

  // The microphone is refused in the settings of the phone.
  await page.evaluate(() => window.ear.refuse());
  await page.getByText('The microphone is switched off for this page.', { exact: false }).first().waitFor();
  await inPlace();
  await t.shot('refused');
  giveVoice(hub); hub.parts.sendAll({ type: 'settings', settings: hub.parts.settings() }); // From here on this server can load the voice, as after an update of Beeko.
  await key('End').tap();
  await page.waitForFunction(() => !document.querySelector('.voice-layer'));
  assert.equal(await page.evaluate(() => window.beeko?.talk.active ?? false), false);

  // This phone was connected before the voice existed, so it hears it after the first conversation. Once.
  await t.at('sheet');
  await t.text('This is my voice.').waitFor();
  await page.waitForTimeout(900);
  assert.deepEqual(await t.covered(), []);
  await t.shot('voice-sheet');
  await page.setViewportSize({ width: 360, height: 640 }); await page.waitForTimeout(500); assert.deepEqual(await t.covered(), []); await t.shot('voice-sheet-small'); await page.setViewportSize({ width: 390, height: 780 }); await page.waitForTimeout(400);
  await t.button('Listen').tap(); await t.button('Stop').waitFor();
  await t.button('Not now').tap();
  await t.at('chat');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('beeko:prefs')).met), true);

  // Beeko's own voice is chosen and still on its way: a conversation says so before the first word, also in the small size.
  const use = (by) => { hub.store.setVoice({ by, voice: 'beeko', service: null }); hub.parts.sendAll({ type: 'settings', settings: hub.parts.settings() }); };
  use('own'); hub.parts.voiceFile.do('load');
  await wave().tap();
  await page.locator('.voice-words').getByText('My voice is on its way, 59 of 141 MB. Until then your phone speaks.').waitFor();
  await page.waitForTimeout(700);
  await inPlace();
  await t.shot('until-then');
  await page.setViewportSize({ width: 360, height: 640 }); await page.waitForTimeout(500); await t.shot('until-then-small'); await page.setViewportSize({ width: 390, height: 780 }); await page.waitForTimeout(400);
  await key('End').tap();
  await page.waitForFunction(() => !document.querySelector('.voice-layer'));
  hub.parts.voiceFile.do('stop'); use('phone');

  // A phone without a voice: the words stay on the screen as long as saying them would take, and the conversation goes on.
  await page.evaluate(() => { localStorage.voiceless = '1'; });
  await wave().tap();
  await hear('Can you hear me?');
  await page.getByText('This phone has no voice').waitFor();
  await page.locator('.voice-words').getByText('Hello from the fake model.').waitFor();
  await listens();

  // The menu ends the conversation: an open microphone must be seen.
  await page.locator('.place:not([inert]) .bar .round').first().tap();
  await page.waitForFunction(() => !document.querySelector('.voice-layer') && !window.ear.open);
  await page.goBack();
  await t.at('chat');
  await page.evaluate(() => { delete localStorage.voiceless; });

  // A browser that cannot listen says so, and says what works.
  await page.evaluate(() => { localStorage.deaf = '1'; });
  await page.reload();
  await t.at('chat');
  await wave().tap();
  await page.getByText('I cannot listen here').waitFor();
  await page.waitForTimeout(500);
  await t.shot('deaf');
  await key('Read answers aloud').tap();
  await t.say('And now?');
  await says('Hello from the fake model.');
}
