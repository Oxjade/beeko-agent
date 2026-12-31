// The first screen: what is wrong, the one tap that puts it right, and the websites somebody named. The clock is pretend and so are the websites. No AI is asked for any of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allow, fakeClock, fakePlatform, healthy, readyPhone, startHub } from './helpers.js';
import { cardOf, inPlain, largest, remedy } from '../src/watch/ability.js';
import { addressOf, lookAt } from '../src/watch/sites.js';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, GB = 1024 ** 3;
const failed = { services: { systemd: true, failed: [{ unit: 'shop.service', since: null, why: 'ended with an error' }] } };
const boxes = { containers: { allowed: true, program: 'docker', list: [{ name: 'immich', state: 'restarting', restarts: 14 }] } };

/** A hub with websites that the test turns on and off. down: by address, a status or an error code. */
async function start({ clock = fakeClock(), online = () => true } = {}) {
  const world = { now: {}, down: {}, asked: [], clock };
  const get = async (address) => { world.asked.push(address); const what = world.down[address]; if (typeof what === 'string') throw Object.assign(new TypeError('fetch failed'), { cause: { code: what } }); return new Response('', { status: what ?? 200 }); };
  const platform = fakePlatform({ health: async () => healthy(world.now), connectTime: async () => (online() ? 20 : null) });
  const hub = await startHub({ clock, platform, watch: { get, certificate: async () => ({ ends: clock.now() + (world.ends ?? 80 * DAY), life: 90 * DAY }), again: 1 } });
  hub.parts.name = 'atlas'; hub.store.changeOptions({ zone: 'UTC', quiet: null });
  return Object.assign(world, hub, {
    said: () => hub.log.chat().messages.map(({ text }) => text),
    async pass(ms) { for (let left = ms; left > 0; left -= 5 * MINUTE) { await clock.advance(Math.min(5 * MINUTE, left)); await new Promise((resolve) => { setTimeout(resolve, 25); }); } },
  });
}

test('without an AI the first screen says how everything is', async () => {
  const world = await start(), one = await readyPhone(world);
  one.send({ type: 'getNow' });
  const now = await one.until('now');
  assert.deepEqual([now.problems, now.sites, now.facts], [[], [], ['61 GB free', 'all services run']]);
  one.close(); world.close();
});

test('a website is watched, told about once when it stays down, and once when it works again', async () => {
  const world = await start(), one = await readyPhone(world), URL_ = 'https://shop.example/';
  one.send({ type: 'addSite', address: ' shop.example ' });
  const { sites: [site] } = await one.until('now');
  assert.deepEqual([site.name, site.address, site.up], ['shop.example', URL_, true]);
  await world.pass(10 * MINUTE);
  assert.deepEqual(world.said(), []);
  world.down[URL_] = 502;
  await world.pass(5 * MINUTE); // One look is a moment.
  assert.deepEqual(world.said(), []);
  await world.pass(5 * MINUTE);
  assert.equal(world.said().length, 1); assert.match(world.said()[0], /^shop\.example is down since .+\. It answers with error 502\.$/);
  await world.pass(2 * HOUR);
  assert.equal(world.said().length, 1);
  delete world.down[URL_];
  await world.pass(20 * MINUTE);
  assert.equal(world.said().length, 2); assert.match(world.said()[1], /^shop\.example works again\. It was down for 2 hours\.$/);
  one.close(); world.close();
});

test('one failed answer that is right the second time is nothing', async () => {
  const world = await start(), URL_ = 'https://shop.example/';
  await world.parts.watch.sites.add('shop.example');
  world.down[URL_] = 'ECONNRESET'; const before = world.asked.length;
  const real = world.parts.watch.sites.get; let first = true;
  world.parts.watch.sites.get = (address, how) => { if (first) { first = false; return real(address, how); } delete world.down[URL_]; return real(address, how); };
  await world.parts.watch.sites.look();
  assert.deepEqual([Object.values(world.parts.watch.sites.seen())[0].up, world.asked.length - before], [true, 2]);
  world.close();
});

test('when the server itself has no internet, no website is called down', async () => {
  let online = true; const world = await start({ online: () => online });
  await world.parts.watch.sites.add('shop.example');
  online = false; world.down['https://shop.example/'] = 'EAI_AGAIN';
  await world.parts.watch.sites.look();
  assert.equal(Object.values(world.parts.watch.sites.seen())[0].up, true);
  await world.pass(20 * MINUTE);
  assert.deepEqual(world.said().filter((text) => /shop\.example/.test(text)), []);
  online = true; delete world.down['https://shop.example/']; await world.parts.watch.sites.add('http://192.168.1.20:8096'); // One at home answers without the internet, so it is known to be down.
  online = false; world.down['http://192.168.1.20:8096/'] = 'ECONNREFUSED'; world.down['https://shop.example/'] = 'EAI_AGAIN';
  await world.parts.watch.sites.look();
  assert.deepEqual(Object.values(world.parts.watch.sites.seen()).map(({ up }) => up), [true, false]);
  world.close();
});

test('a certificate that ends soon is said before it ends', async () => {
  const world = await start();
  world.ends = 6 * DAY;
  await world.parts.watch.sites.add('shop.example');
  await world.pass(10 * MINUTE);
  assert.equal(world.said().length, 1); assert.match(world.said()[0], /^The certificate of shop\.example ends in \d days?\. Browsers warn everybody away after that\.$/);
  world.close();
});

test('what cannot be watched is said, and nothing is kept', async () => {
  const world = await start(), one = await readyPhone(world), { sites } = world.parts.watch;
  for (const [typed, why] of [['hello', /not a web address/], ['ftp://a.example', /not a web address/], ['javascript:alert(1)', /not a web address/], ['https://me:secret@a.example', /Leave the name and the password out/]]) assert.throws(() => addressOf(typed), why);
  world.down['https://shpo.example/'] = world.down['http://shpo.example/'] = 'ENOTFOUND';
  one.send({ type: 'addSite', address: 'shpo.example' });
  assert.deepEqual(await one.until('settingsError'), { type: 'settingsError', about: 'site', error: 'shpo.example leads nowhere. Is it spelled right?' });
  assert.deepEqual(sites.list(), []);
  await sites.add('shop.example'); await assert.rejects(sites.add('https://shop.example'), /already watch/);
  world.down['https://home.example/'] = 'ECONNREFUSED'; // Somebody who types only the name does not know that it has no HTTPS.
  assert.equal((await sites.add('home.example')).address, 'http://home.example/');
  one.close(); world.close();
});

test('a page that asks for a sign-in is up, one that is gone or broken is not', async () => {
  const at = async (status) => (await lookAt('https://a.example/', { get: async () => new Response(null, { status }) })).up;
  assert.deepEqual(await Promise.all([200, 204, 401, 403, 404, 410, 500, 503].map(at)), [true, true, true, true, false, false, false, false]);
});

test('one tap restarts what hangs: only after a yes, with the exact command on the card', async () => {
  const world = await start(), one = await readyPhone(world);
  world.now = boxes;
  one.send({ type: 'getNow' });
  const { problems: [problem] } = await one.until('now');
  assert.deepEqual([problem.title, problem.fix, problem.bad], ['immich keeps crashing', 'Restart it', true]);
  one.send({ type: 'fixNow', id: problem.id });
  const card = await allow(one, 'no');
  assert.deepEqual([card.title, card.exact, card.said], ['Restart immich?', 'docker restart immich', undefined]);
  assert.deepEqual([(await one.until('fixed')).text, world.platform.ran], ['Nothing was changed.', []]);
  one.send({ type: 'fixNow', id: problem.id });
  await allow(one, 'once'); world.now = {};
  while (!world.platform.ran.length) await new Promise((resolve) => { setTimeout(resolve, 5); });
  await new Promise((resolve) => { setTimeout(resolve, 20); }); await world.clock.advance(3000);
  assert.deepEqual([await one.until('fixed'), world.platform.ran.map(({ command }) => command)], [{ type: 'fixed', id: problem.id, ok: true, text: 'immich is fine again.' }, ['docker restart immich']]);
  one.close(); world.close();
});

test('it never offers what it may not do, and never runs a name that is no name', () => {
  const none = { service: false, may: { restart: [], start: [], update: false, reboot: false } }, may = { service: true, may: { restart: ['shop.service'], start: [], update: false, reboot: false } };
  assert.deepEqual(remedy({ id: 'service:shop.service' }, {}, none), { how: 'sudo systemctl restart shop.service' });
  assert.deepEqual(remedy({ id: 'service:shop.service' }, {}, may), { fix: 'Restart it', command: 'systemctl restart shop.service' });
  assert.deepEqual(remedy({ id: 'service:other.service' }, {}, may), { how: 'sudo systemctl restart other.service' });
  assert.deepEqual([remedy({ id: 'service:a;reboot.service' }, {}, may), remedy({ id: 'container:a$(reboot)' }, boxes, may), remedy({ id: 'container:--help' }, boxes, may)], [{}, {}, {}]);
  assert.deepEqual(remedy({ id: 'container:immich' }, { containers: { allowed: false, program: 'podman' } }, may), { how: 'sudo podman restart immich' });
});

test('the words on the first screen name the thing, not the machinery', () => {
  assert.deepEqual(inPlain({ id: 'service:shop.service', text: 'shop.service has failed since 02:10. It ended with an error.' }), { title: 'shop stopped working', note: 'shop.service has failed since 02:10. It ended with an error.' });
  assert.equal(cardOf('service:shop.service').title, 'Restart shop?');
});

test('the largest folders: not the ones around them that hold little else, and not the same one twice', () => {
  const text = [[90, '/'], [60, '/srv'], [58, '/srv/photos'], [20, '/var'], [9, '/var/lib'], [8, '/var/log'], [1, '/etc']].map(([size, path]) => `${size * GB}\t${path}`).join('\n');
  assert.deepEqual(largest(text, '/').map(({ path }) => path), ['/srv/photos', '/var', '/etc']);
});
