// Signing in at a service with tools: the whole way through the hub, services that try to trick it, and keys that end.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { format } from 'node:util';
import { backPage } from '../src/connect/page.js';
import { SIGN_IN } from '../src/connect/setup.js';
import { allow, fakeAI, fakeClock, readyPhone, startHub } from './helpers.js';
import { mcp } from './mcp-stand.js';

let ai, world, one, clock, printed = ''; const stands = [];
beforeEach(async () => { ai = await fakeAI(); printed = ''; });
/** What the log of the server gets. */
const { error: print } = console; console.error = (...all) => { printed += `${format(...all)}\n`; print(...all); };
afterEach(() => {
  try { // No key and no secret of a sign-in in any file but one, and nothing of them on its way to a phone or to the AI.
    const keys = world.parts.connections.secrets(), saw = JSON.stringify([one.seen, ai.calls, printed]);
    for (const file of readdirSync(world.folder, { recursive: true })) { const path = join(world.folder, file); if (file !== 'connections.json' && statSync(path).isFile()) for (const key of keys) assert.ok(!readFileSync(path, 'latin1').includes(key), `${file} holds a key`); }
    for (const key of keys) assert.ok(!saw.includes(key));
    assert.equal(statSync(world.store.path('connections.json')).mode & 0o777, 0o600);
  } catch (error) { if (error.code !== 'ENOENT') throw error; } finally { one.close(); world.close(); ai.close(); for (const stand of stands.splice(0)) stand.close(); }
});
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref());

/** A hub that a browser can come back to, and a pretend service with a sign-in. */
async function begin(signIn = true, { back = true, ...more } = {}) {
  const notes = await mcp({ signIn, host: 'notes.test', ...more }); stands.push(notes);
  clock = fakeClock(); world = await startHub({ clock }); one = await readyPhone(world, ai);
  if (back) world.parts.back = (path) => `${world.origin}${path}`;
  return notes;
}
const set = (wanted) => one.send({ type: 'setConnection', ...wanted });
const failed = async (wanted) => { set(wanted); return (await one.until('settingsError')).error; };
const saved = () => world.store.read('connections.json', []);
/** From the page to the service and back. */
async function signIn(notes, wanted = { kind: 'tools', address: notes.url }) { set(wanted); const { url } = await one.until('signIn'); return notes.allow(url); }
const open = async (address) => { const answer = await fetch(address); return { status: answer.status, text: await answer.text() }; };
const until = async (test) => { for (;;) { const { connections } = await one.until('connections'); if (test(connections)) return connections; } };

test('From the page to the service and back. A wrong state and a second time change nothing', async () => {
  const notes = await begin(), back = await signIn(notes);
  assert.equal(notes.registered.client_name, 'Beeko'); assert.deepEqual(notes.registered.redirect_uris, [`${world.origin}/connected`]);
  const wrong = await open(back.replace(/state=[^&]+/, 'state=stolen')); assert.equal(wrong.status, 400); assert.match(wrong.text, /This sign-in is over\. Start it again in the app\./);
  assert.equal((await open(`${world.origin}/connected`)).status, 400); assert.equal(notes.given, 0); assert.deepEqual(saved(), []);

  assert.deepEqual(await open(back), { status: 200, text: backPage() });
  const [found] = await until((all) => all[0]?.tools); assert.deepEqual(found.tools.map(({ state }) => state), ['new', 'new', 'new'], 'the person still has to agree to them');
  const again = await open(back); assert.match(again.text, /sign-in is over/, 'the same address again'); assert.equal(notes.given, 1); assert.equal(saved().length, 1);

  set({ id: found.id, accept: true }); await until((all) => all[0].tools.every(({ state }) => state === 'ok'));
  ai.script = [{ calls: [['connection_use', { tool: 'notes_test/search', input: { words: 'hello' } }]] }, { text: 'Found.' }];
  one.say('Look for hello'); await allow(one, 'once'); await one.until('done');
  assert.deepEqual(notes.calls, [{ name: 'search', input: { words: 'hello' } }]);
  set({ id: found.id, remove: true }); await until((all) => !all.length); assert.deepEqual(world.parts.lock.list().map(({ text }) => text).reverse(), ['Test phone began to sign in at notes.test.', 'Test phone connected notes.test.', 'Test phone agreed to the tools of notes.test.', 'Test phone disconnected notes.test.'], 'what the other phones hear');
});

test('A sign-in is open for 10 minutes, and a new one closes the old one of the same connection', async () => {
  const notes = await begin(), late = await signIn(notes);
  await clock.jump(10 * 60_000 + 1000); assert.match((await open(late)).text, /sign-in is over/);
  await open(await signIn(notes)); const [{ id }] = await until((all) => all[0]?.tools);
  const first = await signIn(notes, { id }), second = await signIn(notes, { id });
  assert.match((await open(first)).text, /sign-in is over/); assert.equal((await open(second)).status, 200); assert.equal(saved().length, 1); assert.equal(saved()[0].id, id);
});

test('A phone that was removed in between gets nothing connected', async () => {
  const notes = await begin(), back = await signIn(notes);
  world.store.write('devices.json', world.store.read('devices.json', []).filter(() => false));
  assert.equal(world.store.devices().length, 0); assert.match((await open(back)).text, /This phone was removed/); assert.deepEqual(saved(), []);
});

test('A service that lies in its papers gets no key', async () => {
  const other = await mcp({ signIn: true, host: 'bank.test' }); stands.push(other);
  for (const [lie, says] of [
    [{ resource: { resource: 'https://bank.example/mcp' } }, /sends you to sign in for another address/],                                       // The key would open another service.
    [{ paper: { token_endpoint: `${other.origin}/token`, authorization_response_iss_parameter_supported: false } }, /You would sign in at notes\.test, but the key would go to bank\.test/],
    [{ paper: { issuer: 'https://bank.example' } }, /says that it is another one/], [{ paper: { code_challenge_methods_supported: ['plain'] } }, /not safe enough/],
    [{ paper: { authorization_endpoint: 'javascript:alert(1)' } }, /no safe address/], [{ resource: { authorization_servers: ['http://192.168.1.1'] } }, /private network|says how|not say/],
  ]) {
    const notes = await begin({ lie }); assert.match(await failed({ kind: 'tools', address: notes.url }), says); assert.equal(notes.given + other.given, 0); assert.deepEqual(saved(), []);
    one.close(); world.close();
  }
  // It promised to say who it is, and somebody else answers.
  const notes = await begin({ lie: { iss: 'https://bank.example' } }), back = await signIn(notes); assert.match((await open(back)).text, /came from another sign-in page/); assert.equal(notes.given, 0, 'the code was not sent on');
  const silent = await signIn(notes); assert.match((await open(silent.replace(/&iss=[^&]+/, ''))).text, /came from another sign-in page/); assert.equal(notes.given, 0);
});

test('Without an address with HTTPS the person brings the last address of the browser back by hand, and nothing else is taken for it', async () => {
  const notes = await begin(true, { back: false });
  set({ kind: 'tools', address: notes.url }); const { url, paste } = await one.until('signIn'); assert.equal(paste, true);
  assert.deepEqual(notes.registered.redirect_uris.map((at) => at.replace(/:\d+/, '')), ['http://localhost/connected']); assert.equal(notes.registered.application_type, 'native');
  const back = await notes.allow(url); assert.match(back, /^http:\/\/localhost:\d+\/connected\?code=/);
  for (const [wrong, says] of [['notes.test', /not the whole address/], [back.split('?')[0], /not the whole address/], [back.replace(/state=[^&]+/, 'state=stolen'), /sign-in is over/]]) assert.match(await failed({ back: wrong }), says, wrong);
  assert.equal(notes.given, 0); assert.deepEqual(saved(), []);
  set({ back: ` ${back}\n` }); const [{ id }] = await until((all) => all[0]?.tools); assert.equal(notes.given, 1); assert.match(await failed({ back }), /sign-in is over/, 'the same address again');
  assert.equal(await open(back.replace('localhost', '127.0.0.1').replace(/:\d+/, new URL(world.origin).host.replace(/.*:/, ':'))).then(({ status }) => status), 400, 'and it is over at the door of the server too');
  set({ id, remove: true }); await until((all) => !all.length);
});

test('Disconnecting tells the service that its keys are over, and a service that wants to hear that at another place hears nothing', async () => {
  const notes = await begin(); await open(await signIn(notes)); const [{ id }] = await until((all) => all[0]?.tools); assert.equal(notes.keys.size, 1);
  set({ id, remove: true }); await until((all) => !all.length); for (let i = 0; notes.ended.length < 2 && i < 100; i++) await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(notes.ended, ['refresh_token', 'access_token']); assert.equal(notes.keys.size + notes.refresh.size, 0, 'nobody can use them any more');
  one.close(); world.close();
  const other = await mcp({ signIn: true, host: 'bank.test' }); stands.push(other);
  const lying = await begin({ lie: { paper: { revocation_endpoint: `${other.origin}/revoke` } } }); await open(await signIn(lying)); const [two] = await until((all) => all[0]?.tools);
  set({ id: two.id, remove: true }); await until((all) => !all.length); await new Promise((done) => setTimeout(done, 200)); assert.deepEqual([other.asked, other.ended, saved()], [[], [], []]);
});

test('Without an address with HTTPS a key works too', async () => {
  const notes = await begin(true, { back: false });
  assert.equal(await failed({ kind: 'tools', address: notes.url, password: 'wrong-key' }), 'notes.test did not accept this key.');
  notes.keys.add('right-key-1'); set({ kind: 'tools', address: notes.url, password: 'right-key-1' }); await until((all) => all[0]?.tools);
  world.parts.back = (path) => `https://atlas.example${path}`; one.send({ type: 'getConnections' }); while ((await one.until('connections')).back !== 'https://atlas.example/connected');
});

test('A service that takes only programs it knows: with the ID and the secret that the person made there', async () => {
  const notes = await begin({ closed: true, own: 'my-app', secret: 'my-app-secret' });
  assert.match(await failed({ kind: 'tools', address: notes.url }), /Client ID/);
  assert.equal((await open(await signIn(notes, { kind: 'tools', address: notes.url, app: 'my-app', password: 'my-app-secret' }))).status, 200);
  await until((all) => all[0]?.tools); assert.ok(world.parts.connections.secrets().includes('my-app-secret'));
});

test('A service that knows a program only by its own page about itself: Beeko has one, and there is no secret in it', async () => {
  const notes = await begin({ paper: true }), back = await signIn(notes), id = `${world.origin}/connected/program.json`;
  assert.deepEqual(JSON.parse((await open(id)).text), { client_id: id, client_name: 'Beeko', redirect_uris: [`${world.origin}/connected`], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', application_type: 'native' });
  assert.equal((await open(back)).status, 200); await until((all) => all[0]?.tools); assert.equal(saved()[0].auth.client.id, id);
  world.parts.back = () => null; assert.equal((await open(id)).status, 404, 'without an address of its own there is nothing to say');
});

test('A key is made new before it ends, once for all who need it, and when that fails the person hears of it and signs in again', async () => {
  const notes = await begin({ seconds: 120 }), { connections, signIns } = await (async () => { await open(await signIn(notes)); await until((all) => all[0]?.tools); return world.parts; })();
  const [{ id }] = saved(), first = saved()[0].auth.tokens.access, key = () => signIns.token(id, connections.one(id).auth);
  assert.equal(await key(), first); assert.equal(notes.renewed, 0);
  await clock.jump(70_000); const [a, b, c] = await Promise.all([key(), key(), key()]); assert.equal(notes.renewed, 1); assert.ok(a === b && b === c && a !== first); assert.equal(saved()[0].auth.tokens.access, a);
  await clock.jump(70_000); connections.forget(id); assert.equal((await connections.tools()).length, 3); assert.equal(notes.renewed, 2, 'the line in use gets the new one by itself');

  set({ id, accept: true }); await until((all) => all[0].tools.every(({ state }) => state === 'ok'));
  notes.refresh.clear(); notes.keys.clear(); await clock.jump(200_000); connections.forget(id); assert.deepEqual(await connections.tools(), []);
  assert.equal((await until((all) => all[0].problem))[0].problem, 'notes.test wants you to sign in again.');
  assert.equal((await open(await signIn(notes, { id }))).status, 200);
  const [now] = await until((all) => all[0].tools && !all[0].problem); assert.equal(now.id, id); assert.ok(now.tools.every(({ state }) => state === 'ok'), 'what the person agreed to stays');
});

// ---- Microsoft and Google ----

/** What the owner would do one day: one line with the ID. The rest stands there already, and only the addresses lead to the stand-in here. */
function switchOn(name, notes) {
  const entry = SIGN_IN[name], before = { ...entry }, at = (path) => `${notes.origin}${path}`;
  Object.assign(entry, { app: 'beeko-app', place: { ...entry.place, issuer: notes.origin, token: at('/token'), ...(entry.place.code ? { code: at('/code') } : { authorize: at('/authorize') }) } });
  stands.push({ close: () => Object.assign(entry, before) });
}
test('Microsoft and Google are switched off with a sentence, and one line switches them on', async () => {
  const notes = await begin({ own: 'beeko-app' }, { back: false });
  for (const { app } of Object.values(SIGN_IN)) assert.equal(app, '');
  assert.equal(await failed({ kind: 'mail', address: 'ada@hotmail.com', password: 'x' }), 'Microsoft accepts no password here. Beeko cannot connect this mailbox yet.');
  assert.equal(await failed({ kind: 'calendar', address: 'ada@gmail.com', password: 'x' }), 'Google accepts no password for calendars. Beeko cannot connect this calendar yet.');

  // Microsoft: a short code that the person types there. It needs no address of this server.
  switchOn('microsoft', notes); set({ kind: 'mail', address: 'ada@hotmail.com' });
  const { url, code } = await one.until('signIn'); assert.equal(url, `${notes.origin}/type`); assert.equal(code, 'BEE-4711');
  await wait(clock.advance(5000)); assert.deepEqual(saved(), [], 'nobody has typed it yet'); notes.typed = true; await wait(clock.advance(5000));
  await until((all) => all[0]); const [mail] = saved(); assert.deepEqual([mail.kind, mail.may, mail.config.address, mail.config.imap.host], ['mail', 'draft', 'ada@hotmail.com', 'outlook.office365.com']); assert.ok(notes.keys.has(await world.parts.signIns.token(mail.id, mail.auth)));

  switchOn('google', notes); assert.match(await failed({ kind: 'calendar', address: 'ada@gmail.com' }), /needs an address with HTTPS/);
  world.parts.back = (path) => `${world.origin}${path}`; set({ kind: 'calendar', address: 'ada@gmail.com' });
  const google = new URL((await one.until('signIn')).url); assert.equal(google.searchParams.get('access_type'), 'offline'); assert.match(google.searchParams.get('scope'), /auth\/calendar/);
  assert.equal((await open(await notes.allow(google.href))).status, 200); const calendar = saved()[1]; assert.equal(calendar.kind, 'calendar'); assert.match(calendar.config.url, /caldav\/v2\/ada%40gmail\.com/);
  // Without that line it also works with an ID that the person made there.
  SIGN_IN.google.app = ''; set({ kind: 'calendar', address: 'ada@gmail.com', app: 'beeko-app', password: 'own-secret-1' });
  assert.equal((await open(await notes.allow((await one.until('signIn')).url))).status, 200); assert.equal(saved()[2].auth.client.secret, 'own-secret-1');
  const { id } = saved()[2]; set({ id }); assert.equal((await open(await notes.allow((await one.until('signIn')).url))).status, 200, 'and signing in again asks for no ID'); assert.equal(saved().length, 3); assert.equal(saved()[2].auth.client.secret, 'own-secret-1'); assert.equal(saved()[2].id, id);
});
/** The question goes over the network of this computer, so the clock alone is not enough. */
const wait = async (first) => { await first; await new Promise((resolve) => setTimeout(resolve, 200)); };
