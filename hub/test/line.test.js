// The line at home, with a pretend line whose days are known: what the measuring finds of them, and what the answer says is measured and what is guessed.
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { history, Line, readRows, RENTED, slowNow, source, sources, usualAt, withPast } from '../src/machines/line.js';
import { placeOf, providerOf, stepIn } from '../src/network.js';
import { Store } from '../src/store.js';
import { fakeAI, fakeClock, fakePlatform, readyPhone, startHub } from './helpers.js';

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR, START = Date.UTC(2026, 11, 21, 0, 0), zone = 'UTC';
const folders = [], lines = [];
afterEach(() => { for (const line of lines.splice(0)) line.close(); for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

/** A home whose line does what `does` says for each moment: { world, provider, router, speed, wifi }. Without a word it is fine. */
function home({ does = () => ({}), start = START, folder = mkdtempSync(join(tmpdir(), 'beeko-line-')), pings = true, page = true, place = 'home', metered = false, name = 'pi', speed = true } = {}) {
  folders.push(folder);
  const clock = fakeClock(start), store = new Store(folder), asked = { ping: 0, connect: [], download: [] };
  const now = () => ({ world: 14, provider: 9, router: 2, speed: 94, wifi: null, ...does(clock.now()) });
  const platform = {
    os: 'linux', container: false, router: async () => '192.168.1.1', wifi: async () => now().wifi,
    ping: async (host) => { asked.ping++; const { router, provider } = now(), ms = host === '192.168.1.1' ? (pings ? router : null) : provider; return ms === null ? [] : [ms]; },
    connectTime: async (host, port) => { asked.connect.push(`${host}:${port}`); return host === '192.168.1.1' ? (page && port === 80 ? now().router : null) : now().world; },
    download: async (_, address) => { asked.download.push([clock.now(), address]); return now().world === null ? null : now().speed; },
  };
  const parts = { store, clock, platform, name, net: {} };
  const line = parts.line = new Line(parts, { place: async () => ({ place, metered }), provider: async () => '203.0.113.1', chance: () => 0 });
  if (speed) line.speed = true; // Off until the person turns it on.
  lines.push(line); line.start();
  return { clock, store, line, parts, asked, folder, tell: (days) => history(line.all(), { days, now: clock.now(), zone, me: name, speed: line.speed }) };
}
const hour = (time) => new Date(time).getUTCHours(), from = (days, hours, minutes = 0, seconds = 0) => START + days * DAY + hours * HOUR + minutes * MINUTE + seconds * SECOND;
const between = (time, a, b) => time >= a && time < b;

test('Three days: a break of 40 seconds and a slow evening are found with their times, and the guess stands beside what was measured', async () => {
  const one = home({ does: (time) => (between(time, from(1, 2, 14, 5), from(1, 2, 14, 45)) ? { world: null, provider: null } : between(time, from(2, 17, 30), from(2, 23, 30)) ? { speed: 12, world: 180 } : {}) });
  await one.clock.advance(3 * DAY - HOUR); // It is 23:00 now.
  const [found, ...more] = one.line.rows.filter(({ k }) => k === 'x');
  assert.equal(more.length, 0);
  assert.deepEqual([found.r, found.p], ['yes', 'no']);
  assert.ok(found.last <= from(1, 2, 14, 5) && found.from >= from(1, 2, 14, 5) && found.to >= from(1, 2, 14, 45) && found.to - found.last < 80 * SECOND, JSON.stringify(found));
  const text = one.tell(3), [measured, guess, unknown] = text.split(/\n\n(?=Guess|Not known)/);
  assert.match(text, /^The line at home, 3 days up to Wed 23 Dec 23:00, measured by pi\.\n\nMeasured:\n- [\d,]+ looks since Mon 21 Dec 00:00, one every 30 seconds\. [2-9] of them without an answer/);
  assert.match(measured, /The line broke off once, for .* in all:\n {2}Tue 22 Dec 02:14:\d\d, \d\d to \d\d seconds\. The router answered, the provider did not answer\./);
  assert.match(measured, /94 is usual:\n[^]*Wed 23 Dec: 0\d:\d\d 94[^\n]* 18:\d\d 12 slow, 21:\d\d 12 slow/);
  assert.match(measured, /Less than half of what is usual from Wed 23 Dec 18:\d\d until now: 12, 12 instead of 94 Mbit\/s\./);
  assert.match(measured, /Answers usually take 2\.0 ms from the router, 9\.0 ms from the provider, 14 ms from the internet\./);
  assert.match(measured, /Slow answers from Wed 23 Dec 17:30 to 23:00: router 2\.0 ms, internet 180 ms\./);
  assert.match(guess, /lies behind the router: the provider, or something at home that used the whole line\. The router answered as quickly as always\. But the internet needed 180 ms instead of 14 ms, as when a line is full\./);
  assert.match(guess, /The break of Tue 22 Dec 02:14 lies behind the router/);
  assert.doesNotMatch(measured, /probably|likely|typical|provider or|lies/); assert.match(unknown, /What other devices at home did/);
  assert.ok(text.length < 3000, String(text.length));
});

test('A look every 30 seconds, a test of the speed every 3 hours with at most 25 MB, and none until the person wants it', async () => {
  const one = home();
  await one.clock.advance(DAY);
  assert.ok(Math.abs(one.line.rows.reduce((sum, { n = 0 }) => sum + n, 0) - 2880) < 40);
  assert.equal(one.asked.download.length, 8);
  assert.ok(one.asked.download.every(([, address]) => address === 'https://speed.cloudflare.com/__down?bytes=25000000'));
  assert.ok(one.asked.download.slice(1).every(([at], i) => at - one.asked.download[i][0] >= 3 * HOUR) && one.asked.download[0][0] - START >= 10 * MINUTE);
  one.line.speed = false;
  await one.clock.advance(DAY);
  assert.deepEqual([one.asked.download.length, one.line.speed], [8, false]);
  assert.match(one.tell(1), /The speed\. Its tests are off, because they cost volume\. The person can turn them on in the menu, under Connections, pi\./);
  const fresh = home({ speed: false });
  await fresh.clock.advance(DAY);
  assert.deepEqual([fresh.asked.download.length, fresh.line.speed], [0, false]); assert.match(fresh.tell(1), /The line never broke off/); // The small looks go on.
  fresh.line.speed = true; await fresh.clock.advance(HOUR); assert.equal(fresh.asked.download.length, 1);
});

test('A router that answers no pings is asked at its own page, and one that never answers is not called broken', async () => {
  const down = (time) => (between(time, from(0, 5), from(0, 5, 10)) ? { world: null, provider: null, router: null } : {});
  const page = home({ pings: false, does: down }), mute = home({ pings: false, page: false, does: down });
  for (const one of [page, mute]) await one.clock.advance(6 * HOUR);
  assert.match(page.tell(1), /05:00:\d\d, about 10 minutes\. The router did not answer, the provider did not answer\.[^]*Guess[^]*the router was gone too\. It restarted, had no power, or pi lost its way to it/);
  assert.match(mute.tell(1), /about 10 minutes\. The provider did not answer\.[^]*Guess[^]*cannot be said, because the router never answers/);
  assert.doesNotMatch(mute.tell(1), /from the router/);
  assert.ok(mute.asked.connect.filter((what) => what.startsWith('192.168.1.1')).length < 40); // Asked again once an hour, not every time.
});

test('One look without an answer is a moment, a machine that slept is no break, and a strict firewall is none either', async () => {
  const blip = home({ does: (time) => (between(time, from(0, 1, 0, 25), from(0, 1, 0, 32)) ? { world: null } : {}) });
  await blip.clock.advance(2 * HOUR);
  assert.deepEqual(blip.line.rows.filter(({ k }) => k === 'x'), []);
  assert.match(blip.tell(1), /1 of them without an answer from the internet\.\n- The line never broke off\./);
  await blip.clock.jump(8 * HOUR); await blip.clock.advance(HOUR);
  assert.match(blip.tell(1), /The line never broke off\.[^]*Not measured, because pi was off or asleep: Mon 21 Dec 0[12]:\d\d to Mon 21 Dec 10:0\d\./);
  const wall = home({ does: () => ({ world: null }) });
  await wall.clock.advance(2 * HOUR);
  assert.deepEqual(wall.line.rows.filter(({ k }) => k === 'x'), []);
});

test('The file keeps 30 days and at most 5 MB, goes on after a restart, and a line that was written in half does no harm', async () => {
  const one = home();
  await one.clock.advance(5 * HOUR);
  one.line.close();
  const path = join(one.folder, 'line.jsonl'), before = readRows(path, one.clock.now());
  assert.equal(statSync(path).mode & 0o777, 0o600);
  appendFileSync(path, '{"k":"s","at":1766');
  const next = home({ folder: one.folder, start: one.clock.now() + 2 * HOUR });
  await next.clock.advance(2 * HOUR);
  const rows = readRows(path, next.clock.now());
  assert.ok(rows.length > before.length); assert.deepEqual(rows.slice(0, before.length), before);
  assert.deepEqual(rows.filter(({ k }) => k === 'g').length, 1);
  await next.clock.jump(28 * DAY); await next.clock.advance(DAY + 3 * HOUR); assert.ok(readRows(path, next.clock.now()).some(({ at }) => at === before[0].at));
  await next.clock.advance(DAY); // Now the first ones are older than 30 days.
  assert.equal(readFileSync(path, 'utf8').includes(JSON.stringify(before[0])), false); assert.ok(next.line.rows.every((row) => (row.at ?? row.from) > next.clock.now() - 31 * DAY));
  next.line.close();
  const many = Array.from({ length: 70_000 }, (_, i) => JSON.stringify({ k: 'x', from: next.clock.now() - 20 * DAY + i * 10_000, last: next.clock.now() - 20 * DAY + i * 10_000, to: next.clock.now() - 20 * DAY + i * 10_000 + 5000, r: 'yes', p: 'no' }));
  writeFileSync(path, `${many.join('\n')}\n`);
  const full = home({ folder: one.folder, start: next.clock.now() + HOUR });
  await full.clock.advance(HOUR);
  assert.ok(statSync(path).size < 5_010_000 && statSync(path).size > 4_000_000, String(statSync(path).size));
  assert.ok(readFileSync(path, 'utf8').includes(many.at(-1)) && !readFileSync(path, 'utf8').includes(many[0]));
});

test('The alarm comes after three slow tests in a row, says what is usual, and ends with the first good one', async () => {
  const bad = [from(4, 9), from(5, 12)], one = home({ does: (time) => (between(time, ...bad) || between(time, from(3, 6), from(3, 7)) ? { speed: 20 } : hour(time) >= 19 ? { speed: 75 } : {}) }), news = () => source(one.parts).news({ now: one.clock.now(), zone, signal: new AbortController().signal });
  await one.clock.advance(4 * DAY + 9 * HOUR);
  assert.deepEqual(await news(), []); // One low test alone wakes nobody.
  while (!(await news()).length && one.clock.now() < bad[1]) await one.clock.advance(HOUR);
  const [item] = await news(), late = (one.clock.now() - bad[0]) / HOUR;
  assert.ok(late >= 6 && late <= 11, String(late));
  assert.match(item.text, /^The line at home has been slow since \d\d:\d\d\. The last 3 tests gave 20, 20, 20 Mbit\/s, and 94 are usual at this time\.$/);
  assert.deepEqual([item.id, item.level, item.outside, item.what], ['slow', 'now', false, 'The speed of the line at home']);
  assert.equal(await source(one.parts).over(item.keep), null);
  await one.clock.advance(from(5, 16) - one.clock.now());
  assert.equal((await news()).length, 0);
  assert.equal(await source(one.parts).over(item.keep), 'The line at home is fast again. The last test gave 94 Mbit/s.');
});

test('Too few tests say nothing about what is usual, and another machine of the home speaks with its name', async () => {
  const tests = [1, 2, 3, 4].map((day) => ({ k: 's', at: from(day, 9), v: 90 }));
  assert.equal(usualAt(tests, from(5, 9)), null); assert.equal(usualAt([...tests, { k: 's', at: from(5, 9), v: 100 }], from(6, 9)), 90); assert.equal(usualAt([...tests, { k: 's', at: from(5, 21), v: 5 }], from(6, 9)), null);
  assert.equal(slowNow(tests), null);
  const one = home({ place: 'rented', name: 'atlas' }), slow = { since: from(0, 5), last: [9.44, 12, 11], usual: 94 };
  await one.clock.advance(HOUR);
  one.parts.machines = { lines: async () => [{ name: 'pi', state: { slow, last: { v: 11 }, breaks: [1, 2, 3].map((n) => ({ from: from(0, n), to: from(0, n, 1) })) } }] };
  const at = { now: from(0, 14), zone, signal: new AbortController().signal };
  assert.match((await source(one.parts).news(at))[0].text, /^The line at home, as pi measures it, has been slow since 05:00\. The last 3 tests gave 9\.4, 12, 11 Mbit\/s/);
  assert.deepEqual((await source(one.parts).brief(at)).map(({ text }) => text), ['The line at home, as pi measures it, broke off 3 times in the last day, for 3 minutes in all.']);
});

test('The guess knows a weak Wi-Fi, slow evenings and a provider that renews the line each night, and says so when all is fine', async () => {
  const run = async (does, days) => { const one = home({ does }); await one.clock.advance(days * DAY); return one.tell(days).split('\n\n'); };
  const [, measured, wifi] = await run((time) => (between(time, from(2, 8), from(3, 0)) ? { speed: 10, router: 60, world: 90, wifi: 22 } : { wifi: 78 }), 3);
  assert.match(measured, /router 60 ms/); assert.match(wifi, /lies between pi and the router: the Wi-Fi signal was only 22 percent\. The router itself needed 60 ms instead of 2\.0 ms/);
  const [, , evening] = await run((time) => (hour(time) >= 18 && hour(time) < 22 ? { world: 120, speed: 30 } : {}), 4);
  assert.match(evening, /It was slow in the evening on 4 days\. That is typical when many homes share a line\./);
  const [, , night] = await run((time) => (between((time - START) % DAY, 4 * HOUR + 3 * MINUTE, 4 * HOUR + 4 * MINUTE) ? { world: null, provider: null } : {}), 4);
  assert.match(night, /4 of the breaks came at about 04:03\. Some providers end and renew the line once a day\./); assert.doesNotMatch(night, /behind the router/);
  const [, , fine] = await run(() => ({}), 1);
  assert.match(fine, /Nothing that was measured is out of the ordinary\. If it still feels slow, it is more likely the device, or its way to the router/);
});

test('A rented server measures nothing and says so, and it is known by its maker, its address or the network around its container', async () => {
  const one = home({ place: 'rented' });
  await one.clock.advance(DAY);
  assert.deepEqual([one.asked.connect.length, one.asked.ping, one.asked.download.length, one.line.speed], [0, 0, 0, undefined]);
  const tool = withPast({ name: 'check_internet', description: 'Test.', parameters: { properties: {}, required: [] }, title: () => 'Testing the network', run: async () => ({ ok: true, text: 'online' }) }, one.parts);
  assert.equal((await tool.run({ days: 2 }, {})).text, 'I can only measure the line of the data centre. Add a machine at home.'); assert.equal(RENTED, (await tool.run({ days: 2 }, {})).text);
  assert.equal((await tool.run({}, {})).text, 'online\nThis is the line of the data centre, not the one at home.');
  const names = (parts) => sources(parts).map(({ name }) => name), pi = { all: () => [{ id: 'pi' }] };
  assert.deepEqual([names(one.parts), names({ ...one.parts, machines: pi }), names(home().parts)], [[], ['line'], ['line']]); // The page lists only what can be looked at.
  const net = (...all) => () => Object.fromEntries(all.map(([name, address]) => [name, [{ family: 'IPv4', address, internal: false }]])), none = async () => { throw new Error('no such file'); }, step = async () => null;
  const where = async (more) => (await placeOf({ out: null, read: none, step, ...more })).place;
  assert.equal(await where({ interfaces: net(['eth0', '192.168.1.20']) }), 'home');
  assert.equal(await where({ interfaces: net(['eth0', '10.0.0.4']), read: async (path) => (path.endsWith('chassis_asset_tag') ? '7783-7084-3265-9085-8269-3286-77\n' : 'Microsoft Corporation') }), 'rented');
  assert.equal(await where({ interfaces: net(['eth0', '10.0.0.4']), read: async (path) => (path.endsWith('sys_vendor') ? 'Hetzner\n' : '') }), 'rented');
  assert.equal(await where({ interfaces: net(['eth0', '10.0.0.4']), read: async () => 'LENOVO' }), 'home');
  assert.equal(await where({ interfaces: net(['eth0', '203.0.113.7']) }), 'rented');
  assert.equal(await where({ interfaces: net(['eth0', '172.17.0.2']), container: true, step: async () => '203.0.113.1' }), 'rented');
  assert.equal(await where({ interfaces: net(['eth0', '172.17.0.2']), container: true, step: async () => '192.168.1.1' }), 'home');
  assert.equal(await where({ interfaces: net() }), null);
  assert.deepEqual(await placeOf({ interfaces: net(['wwan0', '10.8.1.2']), out: '10.8.1.2', read: none, step }), { place: 'home', metered: true });
});

test('The way out is read from what ping says on each system', async () => {
  assert.equal(stepIn('PING 1.1.1.1 (1.1.1.1) 56(84) bytes of data.\nFrom 192.168.1.1 icmp_seq=1 Time to live exceeded\n\n--- 1.1.1.1 ping statistics ---', '1.1.1.1'), '192.168.1.1');
  assert.equal(stepIn('PING 1.1.1.1 (1.1.1.1): 56 data bytes\n92 bytes from 203.0.113.1: Time to live exceeded\n', '1.1.1.1'), '203.0.113.1');
  assert.equal(stepIn('\r\nPing wird ausgeführt für 1.1.1.1 mit 32 Bytes Daten:\r\nAntwort von 100.64.0.1: Die Gültigkeitsdauer wurde bei der Übertragung überschritten.\r\n\r\nPing-Statistik für 1.1.1.1:\r\n', '1.1.1.1'), '100.64.0.1');
  assert.equal(stepIn('PING 1.1.1.1 (1.1.1.1) 56(84) bytes of data.\n64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=9 ms\n', '1.1.1.1'), null); assert.equal(stepIn('', '1.1.1.1'), null);
  const steps = { 1: '192.168.1.1', 2: '10.4.0.1', 4: '203.0.113.1' };
  assert.equal(await providerOf({ step: async (n) => steps[n] ?? null }), '203.0.113.1'); assert.equal(await providerOf({ step: async (n) => (n < 4 ? steps[n] ?? null : null) }), null);
});

test('"Why is the internet at home so slow since yesterday?" gets the times and numbers, without a card', async () => {
  // Three days that are over stand in the file: the speed fell on Wednesday at 16:00.
  const ai = await fakeAI(), end = from(3, 9), slow = from(2, 16), folder = mkdtempSync(join(tmpdir(), 'beeko-line-')), rows = [];
  for (let at = START; at < end; at += 15 * MINUTE) rows.push({ k: 'b', at, n: 30, miss: 0, r: [2, 3], w: at < slow ? [14, 16] : [150, 190] }, ...((at - START) % (3 * HOUR) ? [] : [{ k: 's', at, v: at < slow ? 94 : 12 }]));
  mkdirSync(join(folder, '.beeko'), { recursive: true }); writeFileSync(join(folder, '.beeko', 'line.jsonl'), rows.map((row) => `${JSON.stringify(row)}\n`).join('')); folders.push(folder);
  const clock = fakeClock(end), world = await startHub({ home: folder, clock, platform: fakePlatform({ connectTime: async () => 150, download: async () => 12, wifi: async () => null }), line: { place: async () => ({ place: 'home', metered: false }), provider: async () => null, chance: () => 0 } });
  let one;
  try {
    await clock.advance(5 * MINUTE);
    one = await readyPhone(world, ai);
    ai.script.push({ calls: [['check_internet', { days: 2 }]] }, { text: 'It was slow from Wednesday evening on.' });
    one.say('Why is the internet at home so slow since yesterday?');
    await one.until('done', ({ message }) => /Wednesday/.test(message.text));
    const result = ai.calls.at(-1).body.messages.findLast(({ role }) => role === 'tool').content;
    assert.match(result, /^The line at home, 2 days up to Thu 24 Dec \d\d:\d\d, measured by Test PC\.[^]*Less than half of what is usual from Wed 23 Dec 18:00 until now: 12[^]*Guess, not measured:[^]*lies behind the router/);
    assert.equal(one.seen.some(({ type }) => type === 'ask'), false);
    assert.ok(one.seen.some((message) => message.type === 'step' && message.step?.text === 'Looking at the line of the last 2 days'), JSON.stringify(one.seen.filter(({ type }) => type === 'step').slice(0, 2)));
  } finally { one?.close(); world.close(); ai.close(); }
});
