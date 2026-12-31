// A call as the person sees it: the own number set up on its page, every word while it is said, a question, one line of help, away and back, taking over, hanging up, and the ring at the end when the app is closed.
// The service, the people and their voices are pretend (stand-in/service.js, people-world.js). The page, the hub, the door for the calls and the worker for the ring are real.
import assert from 'node:assert/strict';
import { ACCOUNT, FakeEar, FakeVoice, hiss, NUMBER, OWN, PLACE, TOKEN } from '../people-world.js';
import { pushService } from '../push-stand.js';
import { Phone, Service } from '../stand-in/service.js';

export const about = 'a call on the screen: setting up the number, reading along, a question, a line of help, away and back, taking over, hanging up, the ring at the end';
// Three in the afternoon in Universal Time, so that it is day in New York whenever this runs.
// It is always an hour or more behind the clock of the phone, because an app that mixes the two opens in the wrong place.
const day = new Date(), noon = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 15) - day.getTime(), shift = noon > -3_600_000 ? noon - 24 * 3_600_000 : noon;
/** Only a phone gets the links to other apps. */
const userAgent = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
const PATIENCE = Number(process.env.PATIENCE) || 15;
export const options = { whole: true, phone: { userAgent }, hub: { clock: { now: () => Date.now() + shift, later: (fn, ms) => setTimeout(fn, ms), cancel: clearTimeout } } };

const SOLE = { to: '+1 212 555 0142', name: 'Trattoria Sole', aim: 'Book a table for four on Friday at 7:30 pm.', first: 'I would like to book a table for four on Friday at seven thirty in the evening.', may_say: 'the name Moreno', may_agree: 'any time from 7:00 to 8:30 pm' };
const make = (more) => ({ calls: [['make_call', { ...SOLE, ...more }]] });

export default async function call(t) {
  const { page, context, ai, hub, origin } = t, { people } = hub.parts, spoken = [], voice = new FakeVoice();
  people.port = 0; people.ready = false; people.lookUp = [50, 100];
  hub.store.changeOptions({ zone: 'America/New_York' });
  const local = (kind) => `${kind}://127.0.0.1:${people.door?.port}`, route = (address) => address.replace(PLACE, local('http')).replace(PLACE.replace('https', 'wss'), local('ws'));
  const service = await new Service({ now: options.hub.clock.now, account: ACCOUNT, token: TOKEN, number: NUMBER, route }).open();
  people.places = { api: service.api, prices: service.api, lookups: service.api, fetch: (address, more) => fetch(route(address), more) };
  people.talker = () => ({ ear: new FakeEar(spoken), voice, end() {} });
  const says = (phone, words) => { spoken.push(words); return phone.say(hiss(words)); }, lines = () => people.call?.lines ?? [];
  const back = () => ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').at(-1).content;

  // ---- The phone: it can be rung, and a link to another app puts this page behind it ----
  await context.grantPermissions(['notifications'], { origin });
  const push = await pushService({ now: options.hub.clock.now, onpush: (phone, message) => deliver(message) }), device = push.phone();
  await context.addInitScript(({ endpoint, p256dh, auth }) => {
    const text = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))), one = () => ({
      endpoint, options: { applicationServerKey: Uint8Array.from(atob(localStorage.pretendKey), (sign) => sign.charCodeAt(0)).buffer },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }), unsubscribe: async () => { delete localStorage.pretendKey; return true; },
    });
    PushManager.prototype.subscribe = async function ({ applicationServerKey }) { localStorage.pretendKey = text(applicationServerKey); return one(); };
    PushManager.prototype.getSubscription = async () => (localStorage.pretendKey ? one() : null);
    window.went = [];
    window.saw = { pale: [], states: [] }; // What stood on the screen of a call, in the order it came. A busy test may look too late.
    const note = (list, text) => { if (text && list.at(-1) !== text) list.push(text); }, look = () => { note(window.saw.pale, document.querySelector('.calling .call-part:not([hidden])')?.textContent); note(window.saw.states, document.querySelector('.calling .call-now span')?.textContent); };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
    let hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
    const turn = (to) => { hidden = to; document.dispatchEvent(new Event('visibilitychange')); };
    addEventListener('click', (event) => {
      const link = event.target.closest?.('a[href^="sms:"], a[href^="tel:"], a[href^="https://wa.me/"]');
      if (!link || event.defaultPrevented) return;
      event.preventDefault(); window.went.push(link.href);
      setTimeout(() => (turn(true), setTimeout(() => turn(false), 300)), 60);
    });
  }, device.subscription);
  const phone = await context.newPage(), tools = await context.newCDPSession(phone); // Stands for the phone itself, which stays on when the app is closed.
  let registration = null;
  tools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => { registration = registrations.find(({ scopeURL, isDeleted }) => scopeURL.startsWith(origin) && !isDeleted)?.registrationId ?? registration; });
  await tools.send('ServiceWorker.enable'); await page.bringToFront();
  const deliver = (message) => tools.send('ServiceWorker.deliverPushMessage', { origin, registrationId: registration, data: JSON.stringify(message) });
  const notes = () => context.serviceWorkers()[0].evaluate(async () => (await self.registration.getNotifications()).map(({ title, body }) => ({ title, body })));

  // ---- Small helpers ----
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const until = async (test, what, seconds = PATIENCE) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(50)) { const found = await test(); if (found) return found; } throw new Error(`Never happened: ${what}`); };
  const finger = await context.newCDPSession(page), room = page.locator('.calling'), seen = (words) => room.getByText(words, { exact: false }).last().waitFor();
  /** The chat is back and nothing runs. */
  const calm = async () => { await page.waitForFunction(() => !document.querySelector('.asking, .calling')); await until(() => !hub.parts.runs.view().busy, 'the end of the work'); };
  const ask = async (words, ...script) => { await calm(); await until(() => t.field('Message').isVisible(), 'the chat'); ai.script.push(...script); await t.say(words); };
  const ready = () => page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
  /** So many seconds on the clock of the app, which goes slower than the one on the wall when the computer has a lot to do. */
  const rests = (seconds) => page.evaluate((left) => new Promise((done) => { let last = performance.now(); const go = (now) => { left -= Math.min(0.1, (now - last) / 1000); last = now; if (left <= 0) done(); else requestAnimationFrame(go); }; requestAnimationFrame(go); }), seconds);
  /** Reads the card to its end and holds its button. */
  const hold = async (name) => {
    const rest = t.button('Show the rest'), done = () => page.evaluate(() => Boolean(document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')));
    await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking:not([inert])'));
    await until(async () => { await rests(1.4); if (await done()) return true; if (await rest.isVisible()) await rest.tap().catch(() => {}); return false; }, 'the card was read to its end', 4 * PATIENCE); // Whoever taps on and on never gets further, that is what the card is made for.
    const box = await t.button(name).boundingBox(), spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [spot] });
    await page.waitForFunction(() => !document.querySelector('.asking.is-ready:not([inert])')); // A busy computer draws slowly, so the finger stays until the card has seen it.
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  /** Where the three things stand that must never move under a finger, once the screen of the call rests. */
  const places = async () => {
    const read = () => page.evaluate(() => JSON.stringify([...document.querySelectorAll('.calling .field, .calling .call-ends button')].map((node) => { const { x, y, width, height } = node.getBoundingClientRect(); return [x, y, width, height].map(Math.round); })));
    let last = ''; return until(async () => { const now = await read(), same = now === last && now !== '[]'; last = now; await page.waitForTimeout(120); return same && now; }, 'the screen of the call rests');
  };

  // ---- Without a number of its own: the own app of the phone, with a real link ----
  await t.pair();
  await ask('Text Mia, +491712345678, whether tea at 4 is fine', { calls: [['send_message', { to: '+491712345678', name: 'Mia', text: 'Hi Mia, tea at 4?' }]] }, { text: 'It is ready in your messages app.' });
  await ready();
  const link = t.here.getByRole('link', { name: 'Open in Messages', exact: true });
  assert.equal(await link.getAttribute('href'), 'sms:+491712345678?body=Hi%20Mia%2C%20tea%20at%204%3F', 'a real link, which a browser opens as well');
  await link.tap(); await calm();
  assert.deepEqual(await page.evaluate(() => window.went), ['sms:+491712345678?body=Hi%20Mia%2C%20tea%20at%204%3F']);
  assert.match(back(), /Whether they sent it cannot be seen from here/);
  assert.match(back(), /It is ready in your messages app\./);
  await page.getByText('It is ready in your messages app.').first().waitFor();
  assert.doesNotMatch(await page.evaluate(() => document.querySelector('[role=log]').innerText), /\bsent\b/i, 'nobody says that it was sent');
  await t.shot('own-app-after');
  await t.button('Yes, ring').tap(); await page.getByText('This phone rings now.').waitFor(); // Beeko asks this once, after the first card.

  // ---- The page of the own number: what it needs and costs stands before the first field ----
  await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').click(); await t.at('connections');
  const own = t.here.getByRole('button', { name: /^Beeko's own number/ });
  await own.scrollIntoViewIfNeeded(); await own.tap(); await t.at('number');
  await t.text('What it needs and costs').waitFor(); await page.waitForTimeout(600);
  const words = await page.evaluate(() => { const node = document.querySelector('.place:not([inert]) .scroll'), all = node.innerText; return { before: all.slice(0, all.indexOf('Account SID')), first: node.querySelector('input').closest('.field, label, div')?.textContent }; });
  for (const need of ['paid account at Twilio', 'USD 1.15', 'USD 15', 'German address', 'HTTPS', '2 GB', '700 MB', 'You pay Twilio yourself']) assert.ok(words.before.includes(need), `"${need}" stands before the first field`);
  assert.deepEqual(await t.covered(), []);
  await t.shot('number-before');
  const go = t.button('Check and connect');
  await go.tap(); await t.text('Enter the account SID. It begins with AC.').waitFor();
  for (const [label, value] of [['Account SID', ACCOUNT], ['Key (auth token)', 'wrong'], ['The name people hear', 'Alex Moreno'], ['Your own number', '+1 212 555 0111'], ['Address for calls', PLACE]]) await t.field(label).fill(value);
  await go.tap(); await t.text('Twilio does not accept the key.', { exact: false }).waitFor();
  assert.equal(people.view().account, undefined, 'a wrong key is not kept');
  assert.equal(await page.evaluate(() => document.activeElement.type), 'password', 'the error stands at the key, and so does the cursor');
  await page.waitForTimeout(400); await t.shot('number-wrong-key');
  await t.field('Key (auth token)').fill(TOKEN); await go.tap();
  await t.text('+1 212 555 0199').waitFor(); await t.text('It leads here').waitFor(); await t.text('Today: 0 of 5 calls, 0 of 20 texts.').waitFor();
  assert.equal(people.view().own, OWN); assert.equal(people.view().calls, true);
  assert.ok(!(await page.content()).includes(TOKEN) && !(await page.evaluate((key) => [...document.querySelectorAll('input')].some(({ value }) => value === key), TOKEN)), 'the key is not on the page any more');
  await t.text('Beeko answers slowly on this server.').waitFor();
  await page.waitForTimeout(700); await t.shot('number-after');
  // The switches, and back.
  const machine = t.here.getByRole('switch', { name: 'Leave a message on answering machines' }), takes = t.here.getByRole('switch', { name: 'Take messages when somebody calls' });
  await machine.scrollIntoViewIfNeeded(); await machine.tap(); await until(() => people.view().voicemail, 'the message on machines is on');
  await takes.tap(); await until(() => people.view().incoming === 'message', 'messages are taken');
  await takes.tap(); await until(() => people.view().incoming === 'forward', 'calls go to the person again');
  await takes.tap(); await until(() => people.view().incoming === 'message', 'and Beeko takes them after all');
  await page.goBack(); await t.at('connections'); await t.text('Today: 0 of 5 calls, 0 of 20 texts').waitFor();
  await page.goBack(); await page.goBack().catch(() => {}); await until(() => t.field('Message').isVisible(), 'the chat');

  // ---- A whole call: nothing rings before the yes, then every word, first pale and then certain, and a question about money ----
  service.people.set('+12125550142', { ring: 9000, async talk(line) {
    await says(line, 'Trattoria Sole, good evening. How can I help you?'); await line.listen();
    await says(line, 'Seven thirty is full, I am afraid, but eight fifteen is free, and we ask everybody for a deposit of 50 dollars.');
    while (!lines().some(({ who, text }) => who === 'us' && text.includes('Is that right?'))) await line.pause(100);
    await line.pause(400); await says(line, 'Yes, that is right. See you on Friday.'); await line.listen(3000).catch(() => {});
  } });
  await ask('Call Trattoria Sole, 212 555 0142, and book a table for four on Friday at 7:30 pm', make(), { text: '[ask: Eight fifteen is free, with a deposit of 50 dollars. May I agree to that? | Yes, agree | No]' }, { text: 'Yes, that is fine. That is Friday at eight fifteen for four people, under Moreno. Is that right?' },
    { text: '[done: A table for four on Friday at 8:15 pm, under Moreno, with a deposit of 50 dollars.] Thank you very much. Goodbye.' }, { text: 'You have a table for four on Friday at 8:15 pm. They ask for a deposit of 50 dollars.' }, { text: 'OK' });
  await t.text('Call Trattoria Sole', { exact: true }).waitFor(); await page.waitForTimeout(1500);
  assert.equal(service.calls.size, 0, 'nothing rings while the card waits');
  await hold('Hold to call');
  await room.getByText('Ringing', { exact: true }).waitFor(); const ends = await places(); assert.equal(await page.evaluate(() => document.activeElement.matches('textarea')), false, 'the finger that held the card does not open the keyboard');
  assert.equal(await t.button('Take over').isDisabled(), true, 'nobody is on the line yet'); assert.equal(await t.button('Hang up').isDisabled(), false);
  assert.deepEqual(await t.covered(), []); await t.shot('ringing');
  await seen('How can I help you?'); await seen('I am a computer program, calling for Alex Moreno.');
  await t.button('Yes, agree').waitFor(); await room.getByText('Waiting for your answer', { exact: true }).waitFor(); await page.waitForTimeout(500);
  assert.equal(await places(), ends, 'nothing moved under the finger, also with a question'); assert.deepEqual(await t.covered(), []); await t.shot('question');
  await t.button('Yes, agree').tap(); await seen('Is that right?'); assert.equal(await places(), ends);
  await seen('See you on Friday.'); await room.getByText('The call is over', { exact: true }).waitFor(); await t.shot('over');
  await calm(); await t.text('You have a table for four on Friday at 8:15 pm.', { exact: false }).waitFor();
  assert.match(back(), /Result: A table for four on Friday at 8:15 pm, under Moreno/); assert.equal(service.last.status, 'completed');
  const pale = await page.evaluate(() => window.saw.pale); assert.ok(pale.some((text) => /deposit of 50/.test(text)) || pale.some((text) => /computer program/.test(text)), `what is being said was pale first: ${JSON.stringify(pale)}`);
  await page.waitForTimeout(600); await t.shot('after');
  // Its line has air around the words, also when it needs two rows, and what was said names each speaker once in a row.
  const fold = await page.evaluate(() => {
    const row = document.querySelector('.call-fold summary'), [whole, words, sign] = [row, row.firstElementChild, row.lastElementChild].map((node) => node.getBoundingClientRect());
    return { above: words.top - whole.top, below: whole.bottom - words.bottom, beside: sign.left - words.right };
  });
  assert.ok(fold.above >= 9 && fold.below >= 9 && fold.beside >= 5, `the line of the call has air: ${JSON.stringify(fold)}`);
  await t.here.locator('.call-fold summary').tap(); await page.waitForTimeout(400);
  const named = await page.evaluate(() => [...document.querySelectorAll('.call-fold .call-lines p')].map((node) => ({ who: node.className.split(' ')[0], named: node.querySelector('b').getClientRects().length > 0 })));
  assert.ok(named.length > 6); assert.deepEqual(named.map(({ named: said }) => said), named.map(({ who }, i) => who !== named[i - 1]?.who));
  await t.shot('after-read'); await t.here.locator('.call-fold summary').tap(); await page.waitForTimeout(300);

  // ---- One line of help, and the app goes away and comes back in the middle ----
  let left = false;
  service.people.set('+12125550145', { ring: 300, async talk(line) { await says(line, 'Hello, the Corner Bakery.'); await line.listen(); await says(line, 'One moment, please.'); while (!left) await line.pause(200); await line.listen(60_000).catch(() => {}); } });
  await ask('Call the Corner Bakery, 212 555 0145, and order a cake', make({ to: '+12125550145', name: 'Corner Bakery', aim: 'Order a cake for Friday.', first: 'I would like to order a cake for Friday.' }), { text: 'Could it have candles, please?' }, { text: 'You ended the call. Nothing is ordered.' }, { text: 'OK' });
  await hold('Hold to call'); await seen('One moment, please.'); await room.getByText('They asked Beeko to wait', { exact: true }).waitFor();
  t.away(); await page.waitForTimeout(700); t.back(); await until(() => hub.parts.connected().length, 'the line is back'); await seen('One moment, please.'); await rests(3);
  assert.equal(await room.count(), 1, 'it stays when the line was cut'); await seen('One moment, please.');
  await page.reload(); await room.waitFor(); await seen('Hello, the Corner Bakery.'); await seen('One moment, please.');
  const again = await places();
  await page.goBack(); const bar = page.locator('.call-bar.there'); await bar.waitFor(); await room.waitFor({ state: 'detached' });
  assert.match(await bar.innerText(), /Corner Bakery\s+They asked Beeko to wait, \d+:\d\d/); await page.waitForTimeout(600); await t.shot('pulled-away');
  assert.equal(service.last.status, 'in-progress', 'pulling it away ends nothing');
  await bar.tap(); await room.waitFor(); assert.equal(await places(), again);
  await t.field('Tell Beeko something').fill('Ask for candles.'); await t.button('Send').tap(); left = true;
  await until(() => lines().some(({ who, text }) => who === 'you' && text === 'Ask for candles.'), 'the line of help arrives'); await seen('Ask for candles.'); await seen('Could it have candles, please?'); await page.waitForTimeout(400); await t.shot('helped');
  await page.setViewportSize({ width: 320, height: 568 }); await places(); assert.deepEqual(await t.covered(), []); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.calling button, .calling textarea')].every((node) => node.getBoundingClientRect().bottom <= innerHeight))); await t.shot('small-phone');
  await page.setViewportSize({ width: 390, height: 780 }); await places();
  await t.button('Hang up').tap(); await until(() => service.last.status === 'completed', 'the call is over'); await room.getByText('The call is over', { exact: true }).waitFor();
  await calm(); assert.match(back(), /You ended the call|The person ended the call|ended the call/i); await t.text('You ended the call. Nothing is ordered.', { exact: false }).waitFor();

  // ---- Taking over: the own phone rings, and nobody says "you are on the phone" before the person is ----
  service.people.set('+12125550146', { ring: 300, async talk(line) { await says(line, 'City Garage.'); await line.listen(); await says(line, 'One moment, please.'); await line.listen(60_000).catch(() => {}); } });
  service.people.set(OWN, { ring: 5000, press: '1' });
  await ask('Call the garage, 212 555 0146', make({ to: '+12125550146', name: 'City Garage', aim: 'Ask whether the car is ready.', first: 'I call because of the car of Alex Moreno.' }), { text: 'You took over the call, so I do not know how it ended.' }, { text: 'OK' });
  await hold('Hold to call'); await seen('One moment, please.'); await t.button('Take over').tap();
  await room.getByText('You are on the phone yourself', { exact: true }).waitFor(); assert.equal(service.last.joined, OWN); assert.deepEqual((await page.evaluate(() => window.saw.states)).slice(-2), ['Your phone rings. Press 1 there.', 'You are on the phone yourself']); await page.waitForTimeout(300); await t.shot('taken');
  assert.equal(service.last.status, 'in-progress'); await t.button('Hang up').tap(); await until(() => service.last.status === 'completed', 'hanging up works there as well'); await calm();

  // ---- Somebody calls the number: what they say is read along as well, and only hanging up is there ----
  const fields = { CallSid: 'CA00000000000000000000000000000009', From: '+12125550143', To: NUMBER, CallStatus: 'ringing', Direction: 'inbound' };
  const caller = { sid: fields.CallSid, phone: new Phone(() => caller.stream.close()) }, { text: answer } = await service.hook(`${PLACE}/calls/in`, fields);
  caller.stream = service.stream(caller, service.route(/url="([^"]+)"/.exec(answer)[1]));
  await room.getByText('Somebody calls. Beeko takes a message.', { exact: true }).waitFor(); await caller.phone.listen(); await says(caller.phone, 'Hi, this is Dan. The car is ready.'); await seen('The car is ready.'); await page.waitForTimeout(300);
  assert.equal(await room.getByRole('button').count(), 1); assert.equal(await room.locator('textarea').count(), 0); assert.deepEqual(await t.covered(), []); await t.shot('somebody-calls');
  await caller.phone.listen(1500).catch(() => {}); await calm(); await page.getByText('Hi, this is Dan. The car is ready.', { exact: false }).last().waitFor();

  // ---- Somebody does not want to be called again: the person sees it, can undo it, and finds it on the page ----
  service.people.set('+12125550147', { ring: 200, async talk(line) { await says(line, 'Hello?'); await line.listen(); await says(line, 'Never call this number again.'); await line.listen(2000).catch(() => {}); } });
  await ask('Call the florist, 212 555 0147', make({ to: '+12125550147', name: 'The florist', aim: 'Ask for red roses.', first: 'Do you have red roses today?' }), { text: 'They do not want to be called again.' }, { text: 'OK' });
  await hold('Hold to call'); await until(() => people.never().length === 1, 'the florist is on the list'); await page.locator('.toasts').getByText('The florist', { exact: false }).waitFor(); await page.locator('.toasts').getByRole('button', { name: 'Undo' }).waitFor(); await page.waitForTimeout(500); assert.deepEqual(await t.covered(), [], 'the note does not lie over the buttons'); await t.shot('never-again'); await calm();
  await t.button('Menu').click(); await t.at('menu'); await t.button('Connections').click(); await t.at('connections');
  const never = t.here.getByRole('button', { name: /^Never call or write to/ }); await never.scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await never.tap();
  await t.button('Remove +1 212 555 0147').waitFor(); await t.field('Add a number').fill('+1 212 555 0148'); await t.button('Add').tap(); await t.button('Remove +1 212 555 0148').waitFor(); await page.waitForTimeout(700); await t.shot('never');
  await t.button('Remove +1 212 555 0147').tap(); await page.waitForFunction(() => document.querySelector('.sure.is-ready')); await t.button('Allow').tap(); await until(() => people.never().length === 1, 'the florist is off the list'); assert.equal(people.never()[0].number, '+12125550148');
  await page.goBack(); await page.goBack().catch(() => {}); await until(() => t.field('Message').isVisible(), 'the chat');
  const before = service.calls.size;
  await ask('Call 212 555 0148', make({ to: '+12125550148', name: 'Somebody', aim: 'Say hello.', first: 'Hello.' }), { text: 'They are on your list.' }); await t.text('They are on your list.', { exact: false }).waitFor(); await calm(); assert.equal(service.calls.size, before, 'nobody on the list is called');

  // ---- The app is closed while a call runs: the phone rings once, and says nothing of what was said ----
  service.people.set('+12125550149', { ring: 300, async talk(line) {
    await says(line, 'Good evening, the Lion Theatre.'); await line.listen(); await says(line, 'One moment, please.');
    await until(() => !hub.parts.connected().length, 'the app is closed'); const from = Date.now(); while (Date.now() - from < 21_000) await line.pause(500);
    await says(line, 'Two tickets for Alex Moreno are at the door.'); await line.listen(3000).catch(() => {});
  } });
  await ask('Call the Lion Theatre, 212 555 0149, and ask for two tickets', make({ to: '+12125550149', name: 'Lion Theatre', aim: 'Reserve two tickets for tonight.', first: 'I would like to reserve two tickets for tonight.' }), { text: '[done: Two tickets for tonight are at the door, under Moreno.] Thank you very much. Goodbye.' }, { text: 'Two tickets for tonight wait at the door.' }, { text: 'OK' });
  await hold('Hold to call'); await seen('One moment, please.'); assert.equal(push.asked(), 0);
  await page.goto('about:blank');
  await until(() => push.asked(), 'the phone rings', 150); const [note] = await until(async () => { const all = await notes(); return all.length && all; }, 'the notification');
  assert.equal(note.body, 'A task is done.'); assert.doesNotMatch(JSON.stringify(note), /Lion|ticket|Moreno|212|call/i, 'and nothing more'); assert.equal(push.asked(), 1);
  await page.goto(origin); await t.at('chat').catch(() => {}); await page.getByText('Two tickets for tonight wait at the door.', { exact: false }).first().waitFor(); assert.equal(await room.count(), 0, 'no screen for a call that is over'); await t.shot('back-afterwards');
  await push.close(); await service.close();
}
