// The morning brief: one card with the day, written by code, at the hour on the clock of the person. The clock is pretend, the sources of mail and calendar are stand-ins.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeAI, fakeClock, fakePlatform, healthy, phone, readyPhone, startHub } from './helpers.js';
import { compose, daysLeft, isDue, spokenOf } from '../src/itself/brief.js';
import { PlainError } from '../src/checks.js';
import { pushService } from './push-stand.js';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, GB = 1024 ** 3;
const settle = (ms = 2) => new Promise((resolve) => setTimeout(resolve, ms));
const failed = { services: { systemd: true, failed: [{ unit: 'nginx.service', since: null, why: 'ended with an error' }] } };
const source = (name, lines) => ({ name, news: async () => [], brief: async () => (typeof lines === 'function' ? lines() : lines) });

/** A hub called atlas for Ada in London, on Wednesday 23 December 2026 at 20:00. */
async function start({ clock = fakeClock(Date.UTC(2026, 11, 23, 20)), sources = [], home, quiet = { from: '22:00', to: '08:00' }, zone = 'Europe/London' } = {}) {
  const hub = { now: {}, clock, rung: [], quick: [] };
  const platform = fakePlatform({ health: async ({ quick }) => { hub.quick.push(quick); if (hub.now === null) throw new PlainError('No answer.'); return healthy(hub.now); } });
  const world = await startHub({ home, clock, platform, rounds: { sources } });
  world.parts.name = 'atlas';
  const { ring } = world.parts, tell = ring.tell.bind(ring);
  ring.tell = (kind, id, more) => { hub.rung.push([kind, id]); tell(kind, id, more); };
  if (!home) world.store.changeOptions({ zone, quiet, names: { person: 'Ada', beeko: '' } });
  return Object.assign(hub, {
    ...world, rounds: world.parts.rounds, messages: () => world.log.chat().messages, briefs: () => world.log.chat().messages.filter(({ brief }) => brief), said: () => world.log.chat().messages.map(({ text }) => text),
    async pass(ms, wait = 0) { for (let left = ms; left > 0; left -= 5 * MINUTE) { await clock.advance(Math.min(5 * MINUTE, left)); await settle(wait); } },
  });
}
const lines = (message) => message.brief.lines.map(({ text }) => text);

test('off as long as nobody turned it on', async () => {
  const hub = await start();
  await hub.pass(2 * DAY);
  assert.deepEqual([hub.said(), hub.rounds.view().brief], [[], null]);
  hub.close();
});

test('from the phone: turned on in the evening, there at 8 on the minute, once a day, and the AI is not asked', async () => {
  const ai = await fakeAI(), hub = await start(), one = await readyPhone(hub, ai);
  one.send({ type: 'setItself', brief: '08:00' });
  assert.equal((await one.until('itself')).brief, '08:00');
  await hub.pass(12 * HOUR - MINUTE);
  assert.deepEqual(hub.briefs(), []);
  await hub.pass(MINUTE);
  const { message } = await one.until('done', ({ message }) => message.brief);
  assert.equal(new Date(message.at).toISOString(), '2026-12-24T08:00:00.000Z');
  assert.deepEqual(message.brief, { day: 'Thursday, 24 December', lines: [{ text: 'Nothing needs you. atlas is running.', from: 'done' }], spoken: 'Good morning, Ada: nothing needs you, and atlas is running.' });
  assert.deepEqual([message.why, message.from, message.outside, hub.rung.filter(([, id]) => id !== 'told')], ['The morning brief is on for 08:00.', { job: 'brief', name: 'Morning brief' }, undefined, [['brief', message.id]]]);
  await hub.pass(3 * DAY);
  assert.deepEqual([hub.briefs().length, ai.calls.length], [4, 0]);
  one.send({ type: 'setItself', brief: null });
  await one.until('itself', ({ brief }) => brief === null);
  await hub.pass(2 * DAY);
  assert.equal(hub.briefs().length, 4);
  one.close(); hub.close(); ai.close();
});

test('the day in one card: what is wrong first, 8 lines at most, and the text holds all of them', async () => {
  const appointments = [['16:30 Dentist', 16.5], ['09:00 Call with the bank', 9]].map(([text, hour]) => ({ text, at: Date.UTC(2026, 11, 24, hour) }));
  const hub = await start({ sources: [source('calendar', appointments), source('mail', [{ text: '2 mails wait for an answer.', needs: true, spoken: 'two mails wait for an answer' }]), source('page', ['a', 'b', 'c', 'd'].map((n) => ({ text: `Page ${n} has changed.` })))] });
  hub.rounds.change({ brief: '08:00' });
  hub.parts.schedule.add({ kind: 'reminder', what: 'Call the plumber', at: '2026-12-24 11:00' });
  await hub.pass(4 * HOUR);
  hub.now = failed;
  await hub.pass(8 * HOUR + 10 * MINUTE);
  const [message] = hub.briefs();
  assert.deepEqual(lines(message), ['nginx.service on atlas has failed. It ended with an error.', '2 mails wait for an answer.', '09:00 Call with the bank', '11:00 Call the plumber', '16:30 Dentist', 'Page a has changed.', 'Page b has changed.', 'Page c has changed.']);
  assert.deepEqual([message.brief.rest, message.brief.lines[0], message.outside], [[{ text: 'Page d has changed.', from: 'page' }], { text: 'nginx.service on atlas has failed. It ended with an error.', from: 'server', warn: true }, true]);
  assert.match(message.brief.lines[3].open.job, /^[\w-]+$/);
  assert.equal(message.text.split('\n').length, 10);
  assert.equal(message.brief.spoken, 'Good morning, Ada: nginx.service on atlas has failed, two mails wait for an answer, 09:00 Call with the bank and 6 more things in the app.');
  assert.deepEqual(hub.said().filter((text) => text.includes('nginx')).length, 1, 'what stands in the brief comes no second time as an alarm');
  await hub.pass(5 * HOUR);
  assert.equal(hub.messages().filter(({ from }) => from?.job === 'rounds').length, 0);
  hub.close();
});

test('a day with many appointments hides nothing that needs the person, and the card holds the rest of it', async () => {
  const hub = await start({ sources: [source('calendar', Array.from({ length: 28 }, (_, i) => ({ text: `Appointment ${i}`, at: Date.UTC(2026, 11, 24, 9, i) }))), source('mail', [{ text: 'Mum asks whether you come on Sunday.', needs: true }])] });
  await hub.parts.brief.show({ asked: true }); const [message] = hub.briefs();
  assert.deepEqual([lines(message)[0], lines(message).length, message.brief.rest.length, message.brief.rest.at(-1).text], ['Mum asks whether you come on Sunday.', 8, 21, 'Appointment 27']);
  hub.close();
});

test('what came and went at night stands in the brief, and is not told a second time', async () => {
  const hub = await start();
  hub.rounds.change({ brief: '08:00' });
  await hub.pass(4 * HOUR);
  hub.now = failed; await hub.pass(HOUR);
  hub.now = {}; await hub.pass(8 * HOUR);
  assert.deepEqual([hub.messages().length, lines(hub.briefs()[0])], [1, ['nginx.service on atlas is running again. It had failed for 60 minutes.', 'Nothing needs you. atlas is running.']]);
  hub.close();
});

test('could not look is a line, never silence. And one that hangs holds up nobody for long', async () => {
  const hub = await start({ sources: [source('calendar', () => { throw new PlainError('The calendar did not answer.'); }), source('mail', () => new Promise(() => {}))] });
  hub.rounds.change({ brief: '08:00' });
  await hub.pass(12 * HOUR + 5 * MINUTE);
  const [message] = hub.briefs();
  assert.deepEqual([message.brief.lines, message.at - Date.UTC(2026, 11, 24, 8)], [[{ text: 'Could not look at: Calendar, Mail.', from: 'done', warn: true }], 30_000]);
  assert.equal(message.brief.spoken, 'Good morning, Ada: I could not look at the calendar and the mail.');
  hub.close();
});

test('"Preview" shows it at once, does not ring, and the one of the morning still comes', async () => {
  const hub = await start(), one = await readyPhone(hub);
  hub.rounds.change({ brief: '08:00' });
  one.send({ type: 'briefNow' }); one.send({ type: 'briefNow' });
  const { message } = await one.until('done', ({ message }) => message.brief);
  assert.equal(message.why, 'You asked me to show it.');
  await settle(20);
  assert.deepEqual([hub.briefs().length, hub.rung], [1, []]);
  await hub.pass(12 * HOUR);
  assert.equal(hub.briefs().length, 2);
  one.close(); hub.close();
});

test('the server was off at 8: the brief comes at once before 11, and not at all after it', async () => {
  for (const [hour, many] of [[10.5, 1], [11.5, 0]]) {
    const hub = await start();
    hub.rounds.change({ brief: '08:00' });
    await hub.pass(HOUR);
    hub.stop();
    const clock = fakeClock(Date.UTC(2026, 11, 24, hour)), later = await start({ home: hub.home, clock });
    await later.pass(5 * MINUTE);
    assert.equal(later.briefs().length, many, `on again at ${hour}`);
    await later.pass(DAY);
    assert.equal(later.briefs().length, many + 1);
    later.close();
  }
});

test('muted things stay out of it, and a source that is off is not named', async () => {
  const hub = await start({ sources: [source('mail', () => { throw new Error('never asked'); })], quiet: null });
  hub.now = failed; await hub.pass(5 * MINUTE);
  hub.rounds.mute({ id: hub.messages()[0].mute });
  hub.rounds.change({ sources: ['server'] });
  await hub.parts.brief.show({ asked: true });
  assert.deepEqual(lines(hub.briefs()[0]), ['Nothing needs you. atlas is running.']);
  hub.close();
});

test('the server in it: updates for security, a restart that waits, a disk that fills up, but no small things', async () => {
  const hub = await start({ quiet: null });
  for (let day = 0; day < 6; day++) { hub.now = { disks: [{ place: '/', free: (60 - 4 * day) * GB, size: 160 * GB, files: 90 }] }; await hub.pass(DAY); }
  assert.deepEqual(hub.said(), []);
  hub.now = { ...hub.now, updates: { waiting: 12, security: 3, lists: null }, restart: 'linux-image' };
  await hub.parts.brief.show({ asked: true });
  assert.deepEqual(lines(hub.briefs()[0]), ['The disk of atlas is full in about 10 days, if it goes on like this.', '3 updates for security wait on atlas.', 'atlas waits for a restart, because of linux-image.']);
  assert.match(hub.briefs()[0].brief.spoken, /, 3 updates for security wait on atlas and atlas waits for a restart\.$/);
  assert.equal(hub.quick.at(-1), false, 'updates and a pending restart are only counted for the brief');
  hub.close();
});

test('from the phone to the locked screen: turned on, the app closed, at 8 one encrypted push, and the brief is in the chat. Then 24 hours without news', async () => {
  const clock = fakeClock(Date.UTC(2026, 11, 23, 20)), service = await pushService({ now: clock.now }), pocket = service.phone(), ai = await fakeAI();
  const hub = await start({ clock }), one = await readyPhone(hub, ai);
  one.send({ type: 'pushOn', ...pocket.subscription });
  assert.equal((await one.until('ring')).phone, 'here');
  one.send({ type: 'setItself', brief: '08:00' });
  await one.until('itself');
  one.close();
  await settle(50);
  await hub.pass(12 * HOUR + MINUTE);
  await service.took(1);
  const [{ body, headers }] = service.got, [push] = pocket.got;
  assert.equal(push.body, 'The morning brief is ready.');
  assert.ok(!body.includes('atlas') && !body.includes('brief') && headers['content-encoding'] === 'aes128gcm');
  assert.equal(service.got.length, 1);

  hub.rounds.change({ brief: null });
  await hub.pass(DAY);
  assert.deepEqual([hub.messages().length, service.got.length, ai.calls.length], [1, 1, 0]);
  hub.now = failed;
  await hub.pass(6 * MINUTE);
  await service.took(2);
  assert.equal(pocket.got[1].body, 'Needs attention.');

  const again = phone(one.saved), { history } = await again.until('ready');
  assert.deepEqual([history[0].id, history[0].brief.lines[0].text], [push.id, 'Nothing needs you. atlas is running.']);
  again.close(); hub.close(); ai.close(); service.close();
});

// ---- The hour ----

test('when it is due: the clock of the person, the change of the clock, and what was chosen after its hour', () => {
  const at = (text) => Date.parse(text), set = (more) => ({ time: '08:00', zone: 'Europe/London', ...more });
  assert.equal(isDue(set(), at('2026-12-24T07:59:59Z')), false);
  assert.equal(isDue(set(), at('2026-12-24T08:00:00Z')), true);
  assert.equal(isDue(set(), at('2026-12-24T10:59:00Z')), true);
  assert.equal(isDue(set(), at('2026-12-24T11:00:00Z')), false);
  assert.equal(isDue(set({ shown: '2026-12-24' }), at('2026-12-24T09:00:00Z')), false);
  assert.equal(isDue(set({ time: null }), at('2026-12-24T09:00:00Z')), false);
  assert.equal(isDue(set({ since: at('2026-12-24T09:30:00Z') }), at('2026-12-24T09:31:00Z')), false, 'turned on at 9:30, so tomorrow is the first');
  assert.equal(isDue(set({ zone: 'America/New_York' }), at('2026-12-24T13:00:00Z')), true);
  assert.equal(isDue(set({ zone: 'Asia/Tokyo' }), at('2026-12-23T23:00:00Z')), true);
  // In London the clock goes forward on 28 March 2027 at 01:00 and back on 31 October 2027 at 02:00.
  assert.equal(isDue(set({ shown: '2027-03-27' }), at('2027-03-28T07:00:00Z')), true);
  assert.equal(isDue(set({ shown: '2027-03-27' }), at('2027-03-28T06:59:00Z')), false);
  assert.equal(isDue(set({ time: '01:30', shown: '2027-03-27' }), at('2027-03-28T01:30:00Z')), true, 'an hour that does not exist moves on');
  assert.equal(isDue(set({ shown: '2027-10-30' }), at('2027-10-31T07:59:00Z')), false);
  assert.equal(isDue(set({ shown: '2027-10-30' }), at('2027-10-31T08:00:00Z')), true);
  // Somebody who has it at noon gets an hour.
  assert.equal(isDue(set({ time: '12:00' }), at('2026-12-24T12:50:00Z')), true);
  assert.equal(isDue(set({ time: '12:00' }), at('2026-12-24T13:00:00Z')), false);
});

test('over the change of the clock it stays at 8, and a flight to the west brings no second one', async () => {
  const hub = await start({ clock: fakeClock(Date.UTC(2027, 2, 27, 20)) });
  hub.rounds.change({ brief: '08:00' });
  await hub.pass(2 * DAY);
  assert.deepEqual(hub.briefs().map(({ at }) => new Date(at).toISOString().slice(5, 16)), ['03-28T07:00', '03-29T07:00']);
  hub.store.changeOptions({ zone: 'America/New_York' });
  await hub.pass(12 * HOUR);
  assert.equal(hub.briefs().length, 2);
  await hub.pass(6 * HOUR);
  assert.deepEqual(hub.briefs().map(({ at }) => new Date(at).toISOString().slice(5, 16)).slice(2), ['03-30T12:00']);
  hub.close();
});

// ---- The words ----

const found = (more) => ({ lines: [], missing: [], cards: [], name: 'atlas', person: 'Ada', zone: 'Europe/London', now: Date.UTC(2026, 11, 24, 8), ...more });
test('the last line says what waits, what could not be looked at, or that nothing needs you', () => {
  const last = (more) => compose(found(more)).brief.lines.map(({ text }) => text);
  assert.deepEqual(last({}), ['Nothing needs you. atlas is running.']);
  assert.deepEqual(last({ name: '' }), ['Nothing needs you. Your server is running.']);
  assert.deepEqual(last({ cards: [{ id: 'a', about: 'mail' }, { id: 'b', about: 'mail' }] }), ['Waiting for your yes: 2 mails.']);
  assert.deepEqual(compose(found({ cards: [{ id: 'a', about: 'mail' }] })).brief.lines, [{ text: 'Waiting for your yes: 1 mail.', from: 'wait', open: { card: 'a' } }]);
  assert.deepEqual(last({ cards: [{ id: 'a', about: 'command' }, { id: 'b', kind: 'question' }, { id: 'c', about: 'new' }] }), ['Waiting for your yes: 1 command, 1 question and 1 thing.']);
  // With one card its title says what it is, on the phone. The text that the AI reads keeps the number, because a title can hold words of a stranger.
  const one = compose(found({ cards: [{ id: 'a', about: 'connection', title: 'Restart nginx at Portainer?' }] }));
  assert.deepEqual([one.brief.lines.at(-1).text, one.text.split('\n').at(-1)], ['Waiting for your yes: Restart nginx at Portainer?', 'Waiting for your yes: 1 service request.']);
  assert.equal(compose(found({ cards: [{ id: 'a', kind: 'question', title: 'Which day?' }] })).brief.lines.at(-1).text, 'Waiting for your answer: Which day?');
  assert.deepEqual(last({ cards: [{ id: 'a', about: 'connection' }, { id: 'b', about: 'connection' }, { id: 'c', about: 'screen' }, { id: 'd', about: 'screen' }] }), ['Waiting for your yes: 2 service requests and 2 steps on the screen.']);
  assert.deepEqual(last({ missing: ['calendar'], cards: [{ id: 'a', about: 'mail' }] }), ['Waiting for your yes: 1 mail.', 'Could not look at: Calendar.']);
  assert.deepEqual(last({ missing: ['page'] }), ['Could not look at: Pages.']);
  assert.deepEqual(last({ lines: [{ text: 'The front door is unlocked.', needs: true, from: 'home' }] }), ['The front door is unlocked.']);
  assert.ok(compose(found({ lines: Array.from({ length: 30 }, (_, i) => ({ text: `${i}`, from: 'mail' })), missing: ['calendar'], cards: [{ id: 'a', about: 'mail' }] })).brief.lines.length <= 8);
});
test('the voice gets one sentence', () => {
  assert.equal(spokenOf([{ text: 'Nothing needs you. atlas is running.', spoken: 'nothing needs you, and atlas is running' }], '', 8), 'Good morning: nothing needs you, and atlas is running.');
  const spoken = spokenOf([{ text: 'a.service has failed. It ran out of memory.' }, { text: 'The disk has 1.2 GB free.' }], 'Ada', 8);
  assert.equal(spoken, 'Good morning, Ada: a.service has failed and the disk has 1.2 GB free.');
  // "Preview" in the evening, on the clock of the person.
  for (const [zone, day] of [['Europe/London', 'Good evening'], ['America/New_York', 'Good afternoon'], ['Asia/Tokyo', 'Good morning']]) assert.match(compose(found({ zone, now: Date.UTC(2026, 11, 24, 19) })).brief.spoken, new RegExp(`^${day}, Ada: `));
});
test('in how many days a disk is full: only when it falls steadily', () => {
  const days = (free) => free.map((value, day) => ({ at: day * DAY, free: value * GB }));
  assert.equal(daysLeft(days([50, 48, 46, 44, 42])), 21);
  assert.equal(daysLeft(days([50, 50, 50, 50, 10])), null, 'one big file');
  assert.equal(daysLeft(days([40, 42, 44, 46])), null);
  assert.equal(daysLeft(days([50, 40])), null, 'two days say nothing');
});
