// A watch over the server itself. It is the switch for the alarms of the rounds, notes what it sees, and answers when somebody asks. It never writes beside them, and no AI is ever asked. The server is a pretend one whose health the test changes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toolsFor } from '../src/tools/index.js';
import { fakeAI, fakeClock, fakePlatform, healthy, readyPhone, startHub } from './helpers.js';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, GB = 1024 ** 3;
const settle = (ms = 2) => new Promise((resolve) => setTimeout(resolve, ms));
const failed = (unit = 'postgresql@17-main.service', why = 'ran out of memory') => ({ unit, since: null, why });

/** A hub called atlas on Thursday 24 December 2026, 09:14 in London. now holds what differs from a healthy server; look counts the looks. */
async function start({ home, clock = fakeClock(), quiet = null, now = {}, state = 'active' } = {}) {
  const hub = { now, state, looks: 0, boot: 'one', clock };
  const platform = fakePlatform({
    hasScreen: () => false,
    health: async () => { hub.looks++; if (hub.now === null) throw new Error('no answer'); return healthy({ boot: hub.boot, up: 41 * 86_400, ...hub.now }); },
    service: async () => ({ state: hub.state, sub: '', once: false, twins: [] }),
  });
  const world = await startHub({ home, clock, platform });
  world.parts.name = 'atlas';
  if (!home) world.store.changeOptions({ zone: 'Europe/London', quiet });
  const asked = [];
  world.parts.runs.runJob = async (task) => { asked.push(task); return { outcome: 'done', message: 'x', outside: false }; };
  return Object.assign(hub, {
    ...world, asked, schedule: world.parts.schedule, watch: (more) => world.parts.schedule.add({ kind: 'watch', target: 'server', ...more }),
    said: () => world.log.chat().messages.map((message) => message.text), job: () => world.parts.schedule.list()[0],
    async pass(ms, step = 5 * MINUTE) { for (let left = ms; left > 0; left -= step) { await clock.advance(Math.min(step, left)); await settle(); } },
  });
}
const services = (...list) => ({ services: { systemd: true, failed: list } });
const ALARM = 'postgresql@17-main.service on atlas has failed. It ran out of memory.';

test('32. all well for three days: not a word, and no AI. A failure is one message, and that is the one of the rounds', async () => {
  const hub = await start();
  const { ok, text, first } = hub.watch();
  assert.deepEqual([ok, await first], [true, '']);
  assert.match(text, /^Set: Every hour\. The id is \w{4}\.$/);
  await hub.pass(3 * DAY, HOUR);
  assert.deepEqual(hub.said(), []);
  assert.deepEqual([hub.job().name, hub.job().what, hub.job().last.outcome], ['Server check', 'Tells you when something is wrong.', 'nothing_new']);
  hub.now = services(failed());
  await hub.pass(5 * HOUR);
  assert.deepEqual(hub.said(), [ALARM]);
  const [message] = hub.log.chat().messages;
  assert.deepEqual([message.outside, message.from.name], [true, 'Look around']);
  assert.deepEqual([hub.job().last.outcome, hub.job().last.message], ['done', 'postgresql@17-main.service has failed. It ran out of memory.'], 'its page says it too');
  hub.now = {};
  await hub.pass(HOUR);
  assert.deepEqual(hub.said().slice(1), ['postgresql@17-main.service on atlas is running again. It had failed for 5 hours.']);
  await hub.pass(5 * HOUR);
  assert.deepEqual([hub.said().length, hub.asked], [2, []]);
  hub.close();
});

test('32. it is the switch: off is silent, on again tells what is wrong', async () => {
  const hub = await start();
  await hub.watch().first;
  hub.schedule.change({ id: hub.job().id, on: false });
  hub.now = services(failed());
  await hub.pass(5 * HOUR);
  assert.deepEqual(hub.said(), []);
  hub.schedule.change({ id: hub.job().id, on: true });
  await hub.pass(2 * HOUR);
  assert.deepEqual(hub.said(), [ALARM]);
  hub.close();
});

test('32. the first look tells at once what is wrong, and the time by the clock of the person', async () => {
  const hub = await start({ now: services({ ...failed('nginx.service', 'ended with an error'), since: Date.UTC(2026, 11, 24, 3, 12) }) });
  const tool = toolsFor(hub.parts).find(({ name }) => name === 'schedule');
  const run = { id: 'r', room: 'main', outside: false, roomOutside: false, said: [] };
  const use = async (args) => { const here = { ...hub.parts, run }; const rule = await tool.rule(args, here); return { rule, result: await tool.run(args, { ...here, rule }) }; };
  const { result } = await use({ action: 'add', kind: 'watch', target: ' Server ', every_minutes: 60 });
  assert.match(result.text, /^Set: Every hour\. The id is \w{4}\.\nWrong right now:\nnginx\.service has failed since 03:12\. It ended with an error\.$/);
  assert.match(result.note, /^Tell the person: the message comes at once in the app, and no phone rings for it until they turn that on in the app under Connections\. When atlas itself is down, nothing can come\.$/);
  assert.deepEqual([result.quiet, Boolean(result.outside), hub.said()], [true, true, []]);
  await hub.pass(2 * HOUR);
  assert.deepEqual(hub.said(), [], 'the answer of the tool has told it');
  hub.now = {};
  hub.schedule.remove(hub.job().id);
  const { result: fine } = await use({ action: 'add', kind: 'watch', target: 'server', at: '08:00', days: ['every day'], name: 'Morning look' });
  assert.match(fine.text, /^Set: Every day at 08:00\. The first time is Friday 25 December, 08:00 \(tomorrow\)\. The id is \w{4}\. Nothing is wrong now\.$/);
  assert.equal(fine.outside, undefined);
  assert.equal((await tool.check(...fine.did[0], hub.parts)).text, '"Morning look" is in your schedules: Every day at 08:00');
  assert.match((await use({ action: 'add', kind: 'watch', target: 'SERVER', at: '08:00', days: ['every day'] })).result.text, /already set/);
  assert.match((await use({ action: 'add', kind: 'watch' })).result.text, /Give kind and what|give kind and what/);
  hub.close();
});

test('34. one with an hour of its own does not wait for it with an alarm, and the quiet hours count', async () => {
  const hub = await start({ quiet: { from: '22:00', to: '08:00' } });
  await hub.watch({ at: '06:00', days: ['every day'] }).first;
  hub.now = services(failed());
  await hub.pass(5 * MINUTE);
  assert.deepEqual(hub.said(), [ALARM]);
  hub.now = {};
  await hub.pass(15 * HOUR); // 00:19
  hub.now = services(failed('nginx.service', 'ended with an error'));
  await hub.pass(7 * HOUR); // 07:19, after its own look.
  assert.equal(hub.said().length, 2);
  await hub.pass(HOUR);
  assert.deepEqual(hub.said().slice(2), ['nginx.service on atlas has failed. It ended with an error.']);
  hub.close();
});

test('35. what somebody has just read here comes as no alarm as well, and that it is over comes once', async () => {
  const hub = await start({ now: services(failed()) });
  assert.equal(await hub.watch().first, 'postgresql@17-main.service has failed. It ran out of memory.');
  await hub.pass(2 * HOUR);
  assert.deepEqual(hub.said(), []);
  hub.now = {};
  await hub.pass(15 * MINUTE);
  assert.match(hub.said().join(), /^postgresql@17-main\.service on atlas is running again\. It had failed for \d+ (minutes|hours)\.$/);
  hub.close();
});

test('36. it works without a key for an AI, and "Run now" always answers', async () => {
  const ai = await fakeAI();
  const hub = await start();
  const phone = await readyPhone(hub);
  await hub.watch().first;
  await hub.clock.advance(MINUTE);
  phone.send({ type: 'setJob', id: hub.job().id, runNow: true });
  const { message } = await phone.until('done', (item) => item.message.from);
  assert.equal(message.text, 'Nothing is wrong on atlas.\nDisk /: 61.0 GB free of 160.0 GB (38 percent)\nMemory: 4.9 GB free of 8.0 GB (61 percent)\nUp for 41 days 0 hours');
  hub.now = { load: 400, ...services(failed()) };
  phone.send({ type: 'setJob', id: hub.job().id, runNow: true });
  const { message: wrong } = await phone.until('done', (item) => item.message.from);
  assert.match(wrong.text, /^atlas needs attention\.\npostgresql@17-main\.service has failed\..+\nThe processors cannot keep up/);
  phone.send({ type: 'setJob', id: hub.job().id, runNow: true });
  assert.match((await phone.until('done', (item) => item.message.from)).message.text, /^atlas needs attention\.\npostgresql/, 'also when it was told before');
  await hub.pass(HOUR);
  assert.equal(hub.said().filter((text) => text.includes('has failed')).length, 2, 'only the two answers');
  assert.deepEqual([ai.calls.length, hub.asked], [0, []]);
  phone.close(); hub.close(); ai.close();
});

test('36. when it cannot look, it says so after three times, once a day, and it goes on', async (t) => {
  t.mock.method(console, 'error', () => {});
  const hub = await start();
  await hub.watch().first;
  hub.now = null;
  await hub.pass(2 * HOUR);
  assert.deepEqual(hub.said(), []);
  await hub.pass(5 * HOUR);
  assert.deepEqual(hub.said(), ['I could not do "Server check" today. I could not look at atlas.']);
  hub.now = services(failed());
  await hub.pass(HOUR);
  assert.equal(hub.said().at(-1), ALARM);
  hub.now = { services: null }; // Systemd does not answer: that is not "running again".
  await hub.pass(2 * HOUR);
  assert.equal(hub.said().length, 2);
  hub.now = {};
  await hub.pass(HOUR);
  assert.match(hub.said().at(-1), /is running again/);
  hub.close();
});

test('37. attack: after outside text it needs a yes, names from others are cut, and a path is a path like any other', async () => {
  const hub = await start();
  const tool = toolsFor(hub.parts).find(({ name }) => name === 'schedule');
  const rule = (args, run) => tool.rule({ action: 'add', kind: 'watch', ...args }, { ...hub.parts, run: { id: 'r', outside: false, roomOutside: false, said: [], ...run } });
  assert.equal((await rule({ target: 'server' })).level, 'free');
  const asks = await rule({ target: 'Server ', name: 'Look' }, { outside: true });
  assert.deepEqual([asks.level, asks.card.title, asks.card.exact], ['ask', 'Let Beeko keep watching this?', 'Look\nWhether something is wrong on atlas']);
  assert.equal((await rule({ target: 'server' }, { job: { id: 'j', name: 'x' } })).level, 'refuse');
  for (const target of ['server/../etc/passwd', '/etc/passwd', 'server/x']) assert.equal((await rule({ target, what: 'x' })).level, 'refuse', target);
  const id = `x${'y'.repeat(300)}`;
  hub.now = { containers: { program: 'docker', allowed: true, list: [{ name: id.slice(0, 80), state: 'dead', healthy: null, restarts: 0, code: 1 }] }, ...services(...Array.from({ length: 20 }, (none, index) => failed(`s${index}.service`))) };
  await hub.watch().first;
  hub.schedule.change({ id: hub.job().id, runNow: true });
  await settle();
  const [text] = hub.said();
  assert.equal(text.split('\n').length, 12);
  assert.match(text, /\nAnd 11 more\.$/);
  hub.close();
});

test('it says "your server" when the machine has no name', async () => {
  const hub = await start();
  hub.parts.name = '';
  await hub.watch().first;
  hub.now = services(failed());
  await hub.pass(5 * MINUTE);
  hub.schedule.change({ id: hub.job().id, runNow: true });
  await settle();
  assert.deepEqual(hub.said().map((text) => text.split('\n')[0]), ['postgresql@17-main.service on your server has failed. It ran out of memory.', 'Your server needs attention.']);
  hub.close();
});
