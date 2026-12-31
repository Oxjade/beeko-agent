// The menu's pages without a screen: their sentences, the search, lines that change their id, and removing with a way back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pass } from './still.js';

const { clock, clockOf } = await import('../src/parts.js');
const { allowedLine, checkInLine, fits, host, inClock, isCheckIn, lastTime, namesLines, nextLine, phoneLine, phoneSince, quietLine, reachLine, reminds, renamed, saidOn, service, skillName, speedOf, tidyTimes } = await import('../src/pages/words.js');
const { isGoing, later, onGoing, undoable } = await import('../src/pages/later.js');
const { oneOpen } = await import('../src/pages/living.js');

const HOUR = 3_600_000, now = new Date(2026, 5, 10, 9, 0).getTime(); // A Wednesday.
const job = { id: 'a', kind: 'task', name: 'Morning overview', words: 'Every day at 08:00', on: true, running: false, next: now + 23 * HOUR, last: null };

test('every time on these pages is written as the phone writes it, like in its time fields', () => {
  const nice = (lang) => inClock('Weekdays at 07:30, not 24:10 or 1:30 of 10:300', clockOf(lang));
  assert.equal(nice('en-US'), 'Weekdays at 7:30\u00A0AM, not 24:10 or 1:30 of 10:300');
  assert.equal(nice('en-GB'), 'Weekdays at 07:30, not 24:10 or 1:30 of 10:300');
  assert.equal(inClock('22:00 to 00:05', clockOf('en-US')), '10:00\u00A0PM to 12:05\u00A0AM');
  assert.equal(inClock('22:00 to 00:05', clockOf('de-DE')), '22:00 to 00:05');
  // Without a style it is the one of the phone, in the same words for a moment and for the times the server sends.
  assert.equal(clock(new Date(2026, 5, 10, 22, 0)), inClock('22:00'));
  assert.equal(quietLine({ from: '22:00', to: '08:00' }), `${inClock('22:00')} to ${inClock('08:00')}`);
  assert.equal(quietLine(null), 'Off');
});
test('the next time is said in the words and the clock of the phone', () => {
  assert.equal(nextLine(job, { now }), `Next: tomorrow, ${inClock('08:00')}`);
  assert.equal(nextLine({ ...job, next: now + 6 * HOUR }, { now }), `Next: today, ${inClock('15:00')}`);
  assert.equal(nextLine({ ...job, on: false }, { now }), 'Paused');
  assert.equal(nextLine({ ...job, next: null }, { now }), 'No next time');
});
test('working and waiting for an answer come before the next time', () => {
  assert.equal(nextLine({ ...job, running: true }, { now }), 'Working on it now');
  assert.equal(nextLine({ ...job, running: true }, { card: true, now }), 'Waiting for your answer');
});
test('the last result says how it went, without signs from the chat', () => {
  assert.equal(lastTime(job, now), null);
  assert.deepEqual(lastTime({ last: { at: now - HOUR, outcome: 'done', message: '**Two** things\ntoday' } }, now), { icon: 'check', title: `Done today ${inClock('08:00')}`, text: 'Two things today' });
  assert.equal(lastTime({ last: { at: now - 24 * HOUR, outcome: 'failed', message: '' } }, now).title, `Did not work yesterday ${inClock('09:00')}`);
  assert.equal(lastTime({ last: { at: now, outcome: 'something new' } }, now).icon, 'check');
});
test('a check-in belongs to Settings', () => { assert.equal(isCheckIn({ id: 'checkin-1' }), true); assert.equal(isCheckIn(job), false); });

test('every word of a search has to be there, also without accents and in the words that bring a line back', () => {
  const fact = { text: 'The café is at the harbour', when: ['coffee'] };
  assert.equal(fits(fact, 'cafe harb'), true);
  assert.equal(fits(fact, 'Coffee'), true);
  assert.equal(fits(fact, 'cafe station'), false);
});
test('a line that was changed keeps its row, and one that was forgotten does not', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id }));
  assert.deepEqual(renamed([a, b], [a, c]), ['b', 'c']);
  assert.equal(renamed([a, b], [a]), null);
  assert.equal(renamed([a, b], [b, a]), null);
  assert.equal(renamed([a, b], [a, b]), null);
});
test('the words that bring a line back', () => {
  assert.equal(reminds({}), '');
  assert.equal(reminds({ when: ['wiki', 'port', 'proxy'] }), 'It comes up when you mention wiki, port or proxy.');
  assert.equal(saidOn({ date: '2026-06-09' }, now), 'Yesterday');
});

test('phones, permissions, skills and services in plain words', () => {
  assert.equal(phoneLine({ thisOne: true, here: true }), 'This phone');
  assert.equal(phoneLine({ here: true }), 'Connected now');
  assert.equal(phoneLine({ lastSeen: now - 24 * HOUR }, now), `Last here yesterday ${inClock('09:00')}`);
  assert.equal(phoneSince({ pairedAt: now - HOUR }, now), 'Connected for the first time today.');
  assert.equal(allowedLine({ at: now - 24 * HOUR, lastUsed: now }, now), 'Last used today');
  assert.equal(allowedLine({ at: now, lastUsed: now }, now), 'Allowed today');
  assert.equal(skillName('find-anything'), 'Find anything');
  assert.deepEqual(['from-openclaw', 'adguard', 'pi-hole', 'searxng', 'uptime-kuma', 'proxmox'].map(skillName), ['From OpenClaw', 'AdGuard Home', 'Pi-hole', 'SearXNG', 'Uptime Kuma', 'Proxmox']);
  assert.equal(host('https://api.example.com/v1'), 'api.example.com');
  assert.equal(service({ ready: false }), 'Not connected yet');
  assert.equal(service({ ready: true, local: true, baseUrl: 'http://localhost' }), 'Self-hosted');
  assert.equal(service({ ready: true, baseUrl: 'https://ai.example' }, true), 'Part of the demo');
});
test('the menu says how it stands with the server, and why when it is known', () => {
  assert.equal(reachLine({ link: 'online' }), 'Connected');
  assert.equal(reachLine({ link: 'offline', why: null }), 'Offline');
  assert.equal(reachLine({ link: 'offline', why: 'unknown' }), 'It does not know this phone');
  assert.equal(reachLine({ link: 'connecting', why: 'unknown' }), 'Connecting');
  assert.equal(reachLine({ link: 'offline', why: 'something new' }), 'Offline');
  assert.equal(reachLine({ link: 'none' }), '');
});
test('settings in one line', () => {
  assert.equal(checkInLine([]), 'Off');
  assert.equal(checkInLine(['08:30', '18:00']), `Every day at ${inClock('08:30')} and ${inClock('18:00')}`);
  assert.deepEqual(namesLines({ person: '', beeko: 'Beeko' }), { title: 'Agent: Beeko', text: 'Your name: not set' });
  assert.equal(namesLines({ person: 'Robin', beeko: 'Momo' }).text, 'Your name: Robin');
  assert.deepEqual(tidyTimes(['18:00', '', '08:30', '18:00', 'x']), ['08:30', '18:00']);
  assert.equal(speedOf(1.05), 1); assert.equal(speedOf(3), 1.45);
});

/** Only what later.js and undoable() use of the app. */
function fake() {
  const said = [], sleep = [];
  return { said, sleep, device: { onsleep: (fn) => { sleep.push(fn); return () => {}; } }, toast(text, options = {}) { const note = { text, ...options, gone: false }; said.push(note); return () => { note.gone = true; }; } };
}
test('removing waits until Undo is over', async () => {
  const app = fake(), seen = [];
  let ran = 0;
  const off = onGoing(() => seen.push(isGoing('one')));
  later(app, 'one', 'Removed.', async () => { ran += 1; return { ok: true }; });
  assert.equal(isGoing('one'), true);
  await pass(5000); assert.equal(ran, 0);
  await pass(1200); assert.equal(ran, 1);
  assert.equal(isGoing('one'), false); assert.equal(app.said[0].gone, true);
  assert.deepEqual(seen, [true, false]);
  off();
});
test('Undo keeps it, and nothing is sent', async () => {
  const app = fake();
  let ran = 0;
  later(app, 'two', 'Removed.', async () => { ran += 1; return { ok: true }; });
  app.said[0].onaction();
  assert.equal(isGoing('two'), false);
  await pass(8000);
  assert.equal(ran, 0);
});
test('a removal that fails says why, and the row comes back', async () => {
  const app = fake();
  later(app, 'three', 'Removed.', async () => ({ ok: false, error: 'atlas is offline.' }));
  await pass(6200);
  assert.equal(isGoing('three'), false);
  assert.equal(app.said[1].text, 'atlas is offline.'); assert.equal(app.said[1].bad, true);
});
test('Undo of a change goes to the server, but only for a change of this phone', async () => {
  const app = fake(), asked = [];
  app.hub = { state: { changes: [{ about: 'memory', mine: true, undo: 'u1' }, { about: 'memory', mine: false, undo: 'u2' }] }, undo: async (id) => { asked.push(id); return { ok: true }; } };
  undoable(app, 'Forgotten.');
  await app.said[0].onaction();
  assert.deepEqual(asked, ['u1']);
  app.hub.state.changes = [];
  undoable(app, 'Forgotten.');
  assert.equal(app.said[1].onaction, undefined);
});
test('after Undo the focus is on the row that came back, or on the title, and nobody is pulled away from elsewhere', async () => {
  const app = fake(), title = { focus() { app.on = 'title'; } }, slot = { dataset: { id: 'four' }, querySelector: () => ({ focus() { app.on = 'row'; } }) };
  let slots = [slot], where = null;
  app.root = { querySelector: () => ({ querySelectorAll: () => slots, querySelector: () => title }) };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { body: {}, get activeElement() { return where; } } });
  try {
    const undo = () => { app.on = null; later(app, 'four', 'Removed.', async () => ({ ok: true })); app.said.at(-1).onaction(); return app.on; };
    assert.equal(undo(), 'row');
    slots = []; assert.equal(undo(), 'title');
    where = { closest: () => null }; assert.equal(undo(), null, 'the person is typing somewhere else');
  } finally { if (before) Object.defineProperty(globalThis, 'document', before); else delete globalThis.document; }
});
test('only one row of a page is open', () => {
  const among = oneOpen(), shut = [], row = (name) => ({ shut() { shut.push(name); } }), a = row('a'), b = row('b');
  among.take(a); among.take(b);
  assert.deepEqual(shut, ['a']); assert.equal(among.now, b);
  among.leave(a); assert.equal(among.now, b);
  among.leave(b); assert.equal(among.now, null);
});

test('the line below the brain says what a light is, and only where there are lights', async () => {
  const { remembers } = await import('../src/pages/memory.js');
  assert.equal(remembers(14, true), 'Beeko remembers 14 things. Each light is one of them, tap it.');
  assert.equal(remembers(1, true), 'Beeko remembers 1 thing. It is the light up here, tap it.');
  assert.equal(remembers(60, true), `Beeko remembers 60 things. Each light is one of them, tap it.`);
  assert.equal(remembers(61, true), `Beeko remembers 61 things. Tap a light to see which one it is. Some lights stand for more than one.`);
  assert.equal(remembers(14, false), 'Beeko remembers 14 things.', 'a phone that cannot draw them says nothing about lights');
  assert.match(remembers(0, true), /^Beeko remembers nothing yet\./);
});
