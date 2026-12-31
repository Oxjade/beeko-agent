// From a server that cannot call to a booked table, on the screen: the voice for calls is loaded on its page, then one call books a table, one is taken over, one is ended, and the voice is removed again.
// The programs that speak and listen are pretend. With CALL_REAL=<folder> they are the real ones: voice/ and ear/ there are what the server has loaded, see voice/pack.js and people/ear-pack.js. Then the
// people have recorded voices, and it says how long each answer took on the phone, from their last sound to Beeko's first one.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CallVoice } from '../../src/people/call-voice.js';
import { EAR, EAR_BYTES, isThere } from '../../src/people/ear-pack.js';
import { ACCOUNT, hiss, NUMBER, OWN, PLACE, speech, TOKEN } from '../people-world.js';
import { Service } from '../stand-in/service.js';

export const about = 'the voice for calls: loading it on its page, a booked table, a call that is taken over, one that is ended, and removing it';
const PATIENCE = Number(process.env.PATIENCE) || 15, REAL = process.env.CALL_REAL, pause = (ms) => new Promise((done) => setTimeout(done, ms));
const day = new Date(), shift = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 15) - day.getTime(); // Three in the afternoon in Universal Time, so that it is day in New York.
export const options = { hub: { clock: { now: () => Date.now() + shift, later: (fn, ms) => setTimeout(fn, ms), cancel: clearTimeout } } };

/** The two programs of a call without their models. spoken: what the ear understands, in this order. */
function pretend(spoken, program) {
  const child = Object.assign(new EventEmitter(), { connected: true, pid: 1, stderr: new EventEmitter() }), tell = (message) => child.connected && child.emit('message', message); let loud = 0, quiet = 0;
  child.kill = () => { child.connected = false; };
  child.send = ({ do: what, id, text, pcm }, done) => {
    if (what === 'say') setTimeout(() => tell({ is: 'sound', id, pcm: hiss(text) }), 120);
    if (what === 'open') loud = quiet = 0;
    if (what === 'sound') { if (pcm.some((v) => Math.abs(v) > 300)) { if (++loud === 6) tell({ is: 'began', id }); quiet = 0; } else if (loud > 5 && ++quiet === 30) { const words = spoken.shift(); tell(words ? { is: 'heard', id, text: words, waited: 0.6 } : { is: 'nothing', id }); } }
    done?.();
  };
  setTimeout(() => tell({ is: 'ready' }), 20); assert.match(program, /ear-child|mouth-child/); return child;
}

export default async function callVoice(t) {
  const { page, context, ai, hub } = t, { people, store } = hub.parts, spoken = ['The table is for four people on Friday evening.'], at = (name) => store.path(name), until = async (test, what, seconds = PATIENCE) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(50)) { const found = await test(); if (found) return found; } throw new Error(`Never happened: ${what}`); };
  people.port = 0; people.ready = true; people.lookUp = [50, 100]; store.changeOptions({ zone: 'America/New_York' });
  const local = (kind) => `${kind}://127.0.0.1:${people.door?.port}`, route = (address) => address.replace(PLACE, local('http')).replace(PLACE.replace('https', 'wss'), local('ws'));
  const service = await new Service({ now: options.hub.clock.now, account: ACCOUNT, token: TOKEN, number: NUMBER, route }).open();
  people.places = { api: service.api, prices: service.api, lookups: service.api, fetch: (address, more) => fetch(route(address), more) };

  let tries = 0;
  // ---- What start.js does. The download is short here, and with the real programs the files are copied ----
  if (REAL) cpSync(join(REAL, 'voice'), at('voice'), { recursive: true, verbatimSymlinks: true });
  hub.parts.voiceFile ??= { ready: true, view: () => ({ state: 'ready', size: 140_747_272 }), onready() {}, tell() {}, do() {}, work: Promise.resolve() };
  const voice = new CallVoice(hub.parts, { voice: at('voice'), ear: at('call-ear'), sentences: at('call-sentences') }, {
    free: REAL ? undefined : () => 4 * 1024 ** 3,
    async load(folder, onpart, signal) {
      if (!tries++) { onpart(EAR_BYTES / 3); return new Promise((done, failed) => { signal.addEventListener('abort', () => failed(new Error('Stopped.'))); }); } // The first one stands still until the person stops it.
      for (let i = 1; i <= 4; i++) { onpart((EAR_BYTES * i) / 4); await pause(550); }
      if (REAL) cpSync(join(REAL, 'ear'), folder, { recursive: true, dereference: true }); else { mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'tokens.txt'), 'x'); writeFileSync(join(folder, 'ready.json'), JSON.stringify({ ear: EAR, files: { 'tokens.txt': 1 } })); }
      assert.equal(isThere(folder), true);
    },
    ...(!REAL && { start: (program) => pretend(spoken, program) }),
  });
  const says = (line, words) => { spoken.push(words); return line.say(speech(words)); }, lines = () => people.call?.lines ?? [], took = [];
  /** Waits for the whole answer. The time counts from the last sound of the other side to the first one of Beeko, as somebody with the phone at their ear would count. The real voice may need a moment after "One moment, please.", and people wait for that. */
  const answer = async (line, quiet = REAL ? 4000 : 900) => { const from = performance.now(); await line.listen(quiet); const first = line.loud.find((when) => when > from); if (first) took.push(Math.round(first - from)); };

  const finger = await context.newCDPSession(page), room = page.locator('.calling'), seen = (words) => room.getByText(words, { exact: false }).last().waitFor();
  const calm = async () => { await page.waitForFunction(() => !document.querySelector('.asking, .calling')); await until(() => !hub.parts.runs.view().busy, 'the end of the work'); };
  const rests = (seconds) => page.evaluate((left) => new Promise((done) => { let last = performance.now(); const go = (now) => { left -= Math.min(0.1, (now - last) / 1000); last = now; if (left <= 0) done(); else requestAnimationFrame(go); }; requestAnimationFrame(go); }), seconds);
  const hold = async (name) => { // Reads the card to its end and holds its button.
    const rest = t.button('Show the rest'), done = () => page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')));
    await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking:not([inert])'));
    await until(async () => { await rests(1.4); if (await done()) return true; if (await rest.isVisible()) await rest.tap().catch(() => {}); return false; }, 'the card was read to its end', 4 * PATIENCE);
    const box = await t.button(name).boundingBox(), spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [spot] }); await page.waitForFunction(() => !document.querySelector('.asking.is-ready:not([inert])')); await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const ask = async (words, more, ...script) => {
    await calm(); await until(() => t.field('Message').isVisible(), 'the chat');
    ai.script.push({ calls: [['make_call', { to: '+1 212 555 0142', name: 'Trattoria Sole', aim: 'Book a table for four on Friday at 7:30 pm. Any time from 7 to 8:30 pm is fine.', first: 'I would like to book a table for four on Friday at seven thirty in the evening.', may_say: 'the name Alex Moreno', may_agree: 'any time from 7:00 to 8:30 pm', ...more }]] }, ...script); await t.say(words);
  };
  /** The AI on the phone answers what it hears and not in a fixed order: it may be asked before the other side has finished, and that answer is thrown away. It needs half a second for its first word. */
  const PHONE = [[/^The phone rings/, 'name: The name is Alex Moreno.'], [/eight fifteen/i, 'Thank you, eight fifteen works well for us.'], [/how many people/i, 'Of course, it is for four people. So that is Friday at eight fifteen for four people, under the name Alex Moreno. Is that right?'], [/that is right/i, '[done: A table for four on Friday at 8:15 pm, under Alex Moreno.] Thank you very much. Goodbye.'], [/./s, '[wait]']], next = ai.next.bind(ai);
  ai.next = (key, body) => { if (!/speaks on the phone for/.test(body.messages[0].content)) return next(key, body); const last = body.messages.at(-1).content; return { first: 500, every: 25, text: PHONE.find(([fits]) => fits.test(last))[1] }; };
  const measured = voice.measured.bind(voice); voice.measured = (times) => { console.log('each answer, in milliseconds:', JSON.stringify(times)); measured(times); };
  const back = () => ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').at(-1).content;

  // ---- The page of the number: no voice yet, one tap, and it is there ----
  await t.pair(); await people.setLine({ account: ACCOUNT, secret: TOKEN, number: NUMBER, address: PLACE, owner: 'Alex Moreno', own: OWN, incoming: 'off' }); people.sendView();
  await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').click(); await t.at('connections'); await t.text('Beeko has no voice for calls yet, so it only sends texts.').waitFor();
  const own = t.here.getByRole('button', { name: /^Beeko's own number/ }); await own.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await own.tap(); await t.at('number');
  assert.ok((await t.here.locator('.voice-file').boundingBox()).y < 780, 'it stands on the first screen, where nobody has to look for it');
  const load = t.button('Download 31 MB'), panel = t.here.locator('.voice-file'), shows = async (name) => { await panel.scrollIntoViewIfNeeded(); await page.waitForTimeout(500); assert.deepEqual(await t.covered(), []); await t.shot(name); };
  await load.waitFor(); await t.text('Calls need one download').waitFor(); await page.waitForTimeout(500); await t.shot('first'); await shows('none'); await load.tap();
  await t.text('Downloading the voice for calls').waitFor(); assert.match(await panel.innerText(), /\d+ of 31 MB\. You can leave this page, it goes on\./); await shows('loading'); await t.button('Stop').tap(); await load.waitFor(); assert.equal(voice.view().state, 'none'); assert.equal(people.talker, null);
  await load.tap(); await t.text('Downloading the voice for calls').waitFor();
  const gone = t.button('Remove the voice for calls'); await gone.waitFor({ timeout: 90_000 }); assert.equal(voice.view().state, 'ready'); await panel.waitFor({ state: 'hidden' }); await gone.scrollIntoViewIfNeeded(); await page.waitForTimeout(700); assert.deepEqual(await t.covered(), []); await t.shot('ready');
  if (REAL) console.log('the first half of a sentence takes', store && hub.log.state('call-voice'));
  await page.goBack(); await t.at('connections'); assert.equal(await t.text('Beeko has no voice for calls yet, so it only sends texts.').count(), 0); await page.goBack(); await until(() => t.field('Message').isVisible(), 'the chat');

  // ---- A table is booked while the person reads along ----
  service.people.set('+12125550142', { ring: 4000, async talk(line) {
    await says(line, 'Trattoria Sole, good evening. How can I help you?'); await line.listen(900);
    await says(line, 'We are fully booked at seven, but I could do eight fifteen.'); await answer(line);
    await says(line, 'Okay. And for how many people was that?'); await answer(line);
    await says(line, 'Yes, that is right. See you on Friday.'); await answer(line);
  } });
  await ask('Call Trattoria Sole, 212 555 0142, and book a table for four on Friday at 7:30 pm', {}, { text: 'You have a table for four on Friday at 8:15 pm.' }, { text: 'OK' });
  await hold('Hold to call'); await seen('How can I help you?'); await seen('I am a computer program, calling for Alex Moreno.'); await seen('Thank you, eight fifteen works well for us.'); await page.waitForTimeout(300); await t.shot('talking');
  await seen('Is that right?'); await room.getByText('The call is over', { exact: true }).waitFor(); await t.shot('over'); await calm(); await t.text('You have a table for four on Friday at 8:15 pm.', { exact: false }).waitFor();
  assert.match(back(), /Result: A table for four on Friday at 8:15 pm, under Alex Moreno/); assert.doesNotMatch(back(), /not certain/); assert.equal(service.last.status, 'completed'); console.log(`from their last sound to the first one of the answer: ${took.join(', ')} ms. By its own clock mostly ${voice.usual} ms`);
  assert.ok(existsSync(at('call-sentences')));

  // ---- One is taken over, one is ended ----
  service.people.set('+12125550146', { ring: 300, async talk(line) { await says(line, 'City Garage, Tom speaking.'); await line.listen(900); await says(line, 'One moment, please.'); await line.listen(90_000).catch(() => {}); } }); service.people.set(OWN, { ring: 1500, press: '1' });
  const garage = { to: '+12125550146', name: 'City Garage', aim: 'Ask whether the car is ready.', first: 'I call because of the car of Alex Moreno. Is it ready?' };
  await ask('Call the garage, 212 555 0146', garage, { text: 'You took over the call, so I do not know how it ended.' }, { text: 'OK' });
  await hold('Hold to call'); await seen('One moment, please.'); await t.button('Take over').tap(); await room.getByText('You are on the phone yourself', { exact: true }).waitFor(); assert.equal(service.last.joined, OWN); assert.equal(service.last.status, 'in-progress'); await t.shot('taken');
  await t.button('Hang up').tap(); await until(() => service.last.status === 'completed', 'the call that was taken over is ended'); await calm();
  await ask('Call the garage again, 212 555 0146', garage, { text: 'You ended the call. I do not know whether the car is ready.' }, { text: 'OK' });
  await hold('Hold to call'); await seen('One moment, please.'); await t.button('Hang up').tap(); await until(() => service.last.status === 'completed', 'the call is ended'); await calm(); assert.match(back(), /ended the call/i); assert.equal(lines().length, 0);

  // ---- And it goes away again ----
  await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').click(); await t.at('connections'); await own.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await own.tap(); await t.at('number'); await gone.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await gone.tap();
  await page.getByText('Remove the voice for calls?').waitFor(); await page.waitForTimeout(500); await t.shot('remove'); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .is-ready .sure-yes, .place:not([inert]).is-ready .sure-yes')); await t.button('Remove').tap(); await load.waitFor();
  assert.equal(existsSync(at('call-ear')), false); assert.equal(existsSync(at('call-sentences')), false); assert.equal(people.talker, null);
  voice.close(); await service.close();
}
