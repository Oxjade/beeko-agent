// Ringing on a phone whose app is closed: the encryption, the push service, who gets rung and when, and the no from the locked screen.
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { after, test } from 'node:test';
import { randomId } from '../../shared/protocol.js';
import { runRule } from '../src/allow.js';
import { authorization, encrypt, isNo, newKeys, notice, problemOf, push } from '../src/ring/push.js';
import { fakeAI, fakeClock, readyPhone, startHub, testNet, withAddresses } from './helpers.js';
import { decrypt, newPhone, pushService, readVapid } from './push-stand.js';

const bytes = (text) => Buffer.from(text, 'base64url'), CONTACT = 'https://example.org';
const nap = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- The encryption ----

test('the example of RFC 8291 comes out letter for letter', () => {
  const body = encrypt({ p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, 'When I grow up, I want to be a watermelon',
    { salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'), key: bytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), fill: false });
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('only the right phone opens it, it never gets too long, and its length says little', () => {
  const one = newPhone('https://push.example/1'), other = newPhone('https://push.example/2');
  for (const text of ['x', 'Ünïcode 漢字', 'a'.repeat(256), 'a'.repeat(3993)]) {
    const body = encrypt(one.subscription, text);
    assert.equal(decrypt(one, body), text);
    assert.ok(body.length <= 4096);
  }
  assert.equal(new Set(['no', 'a longer text that says something else'].map((text) => encrypt(one.subscription, text).length)).size, 1);
  assert.throws(() => encrypt(one.subscription, 'a'.repeat(3994)), /Too long/);
  assert.throws(() => decrypt(other, encrypt(one.subscription, 'x')));
  const bent = encrypt(one.subscription, 'x');
  bent[100] ^= 1;
  assert.throws(() => decrypt(one, bent));
});
test('the push service can see that it is always the same hub, and a wrong key is seen too', () => {
  const keys = newKeys(), address = 'https://push.example/1';
  assert.ok(readVapid(authorization(address, keys, CONTACT), 'https://push.example').ok);
  assert.equal(readVapid(authorization(address, keys, CONTACT), 'https://other.example').why, 'aud');
  assert.equal(readVapid(authorization(address, keys, CONTACT).replace(/k=.*/, `k=${newKeys().publicKey}`), 'https://push.example').why, 'signature');
  const derived = createECDH('prime256v1');
  derived.setPrivateKey(bytes(keys.privateKey));
  assert.equal(derived.getPublicKey('base64url'), keys.publicKey);
});
test('what a phone gives is looked at before it is used', () => {
  const { subscription } = newPhone('https://push.example/1'), problem = (changes, net = {}) => problemOf({ ...subscription, ...changes }, net);
  assert.equal(problem({}), undefined);
  for (const endpoint of ['http://push.example/1', 'ftp://push.example/1', 'https://a:b@push.example/1', 'not an address', '']) assert.match(problem({ endpoint }) ?? '', /cannot be used/, endpoint);
  for (const endpoint of ['https://192.168.1.1/x', 'https://127.0.0.1/', 'https://[::1]/', 'https://169.254.169.254/latest', 'https://10.0.0.1:8443/', 'https://0x7f.1/', 'https://2130706433/']) assert.match(problem({ endpoint }) ?? '', /private network/, endpoint);
  for (const keys of [{ p256dh: 'AAAA' }, { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url') }, { auth: 'AAAA' }, { p256dh: '' }]) assert.match(problem(keys) ?? '', /key for ringing/, JSON.stringify(keys)); // The second is no point on the curve.
});

// ---- The push service ----

const options = { keys: newKeys(), contact: CONTACT, seconds: 1800, topic: 'card1', net: testNet };

test('over the wire: what it sends, a phone that is gone, a service that is busy or refuses', async () => {
  const service = await pushService(); after(service.close);
  const one = service.phone(), message = notice({ id: 'card1', kind: 'ask', text: 'Run a command on atlas?', server: 'atlas', device: 'd1', until: 5, no: true }, 's');
  assert.deepEqual(await push(one.subscription, message, options), { ok: true, status: 201 });
  const [{ headers, body, vapid }] = service.got;
  assert.deepEqual([headers.ttl, headers.urgency, headers.topic.length, vapid.said.sub], ['1800', 'high', 32, CONTACT]);
  assert.deepEqual(one.got, [message]);
  assert.ok(!body.includes('atlas') && !headers.topic.includes('card1'));
  const says = async (answer) => { service.answers.push(answer); const { ok, ...rest } = await push(one.subscription, message, options); assert.equal(ok, false); return rest; };
  for (const status of [404, 410]) assert.deepEqual(await says({ status }), { status, gone: true });
  assert.deepEqual(await says({ status: 429, headers: { 'retry-after': '120' } }), { status: 429, again: 120 });
  assert.deepEqual(await says({ status: 503 }), { status: 503, again: 60 });
  for (const value of ['Wed, 21 Oct 2037 07:28:00 GMT', '-5', '0', 'soon']) assert.equal((await says({ status: 429, headers: { 'retry-after': value } })).again, 60, value);
  assert.equal((await says({ status: 429, headers: { 'retry-after': '99999999' } })).again, 3600);
  assert.deepEqual(await says({ status: 403 }), { status: 403 });
  assert.deepEqual(await says({ status: 302, headers: { location: 'http://127.0.0.1:1/' } }), { status: 302 }); // Nobody follows it.
});
test('5 MB of answer, a service that never answers, and one that is not there cost nothing', async () => {
  const service = await pushService(); after(service.close);
  const one = service.phone();
  service.answers.push({ status: 201, body: Buffer.alloc(5_000_000, 65) });
  const before = process.memoryUsage().external;
  assert.deepEqual(await push(one.subscription, {}, options), { ok: true, status: 201 });
  assert.ok(process.memoryUsage().external - before < 12_000_000);
  service.answers.push({ hang: true });
  assert.deepEqual(await push(one.subscription, {}, { ...options, most: 200 }), { ok: false, status: 0, again: 60 });
  service.close();
  await nap(20);
  assert.deepEqual(await push(one.subscription, {}, options), { ok: false, status: 0, again: 60 });
});
test('the public address of this server itself is not asked, as a number and as a name', () => withAddresses(['8.8.4.4'], async () => {
  const { subscription } = newPhone('https://8.8.4.4/restart?now=1'), resolve = (host, how, done) => done(null, [{ address: '8.8.4.4', family: 4 }]);
  assert.match(problemOf(subscription) ?? '', /private network/); assert.equal(problemOf({ ...subscription, endpoint: 'https://9.9.9.9/x' }), undefined);
  for (const endpoint of [subscription.endpoint, 'https://push.example/1']) assert.deepEqual(await push({ ...subscription, endpoint }, {}, { ...options, net: { resolve } }), { ok: false, status: 0, near: true }, endpoint);
}));
test('a name that leads into the private network is not asked', async () => {
  const service = await pushService(); after(service.close);
  const { subscription } = service.phone();
  const net = { plain: true, resolve: (host, how, done) => done(null, [{ address: '127.0.0.1', family: 4 }]) }; // As on a real hub: only public addresses.
  assert.deepEqual(await push(subscription, {}, { ...options, net }), { ok: false, status: 0, near: true });
  assert.equal(service.asked(), 0);
});

// ---- The words on the locked screen ----

test('the locked screen: no words as delivered, and only a no', () => {
  const what = { id: 'c1', kind: 'ask', text: 'Unlock the front door?', server: 'atlas', device: 'd1', until: 5, no: true };
  const quiet = notice(what, 's'), open = notice({ ...what, words: true }, 's');
  assert.deepEqual([quiet.title, quiet.body, open.body], ['atlas', 'Needs your answer.', 'Unlock the front door?']);
  assert.ok(!JSON.stringify(quiet).includes('door'));
  assert.ok(isNo({ id: 'c1', device: 'd1', token: quiet.no }, 's'));
  for (const wrong of [{ id: 'c2', device: 'd1' }, { id: 'c1', device: 'd2' }]) assert.ok(!isNo({ ...wrong, token: quiet.no }, 's'));
  for (const token of ['x', '', undefined, `${quiet.no}x`]) assert.ok(!isNo({ id: 'c1', device: 'd1', token }, 's'));
  assert.ok(!('no' in notice({ ...what, no: false }, 's')));
  assert.ok(notice({ ...what, words: true, text: 'word '.repeat(100) }, 's').body.length <= 180);
  assert.equal(notice({ ...what, words: true, text: 'One\n\ntwo\u202e three' }, 's').body, 'One two three');
  assert.deepEqual(['result', 'stopped', 'alarm', 'brief', 'news', 'test'].map((kind) => notice({ ...what, kind }, 's').body), ['A task is done.', 'A task has stopped.', 'Needs attention.', 'The morning brief is ready.', 'There is something new.', 'This is a test.']);
});

// ---- Who rings, and when ----

/** A hub with a pretend clock, a push service, and a phone that has turned ringing on. */
async function world(more = {}) {
  const clock = fakeClock(), service = await pushService({ now: clock.now });
  after(service.close);
  const hub = await startHub({ clock, ...more }), one = await readyPhone(hub), device = service.phone();
  const { ring } = hub.parts, id = one.saved.deviceId;
  one.send({ type: 'pushOn', ...device.subscription });
  assert.equal((await one.until('ring')).phone, 'here');
  const away = async (who = one) => { who.send({ type: 'looking', on: false }); await nap(30); };
  const here = (run) => ({ ...hub.parts, signal: new AbortController().signal, waiting() {}, run: { id: randomId(), room: 'main', message: { id: randomId() }, outside: false, roomOutside: false, said: [], declines: 0, ...run } });
  /** Opens a real card for a command. verdict: what became of it. */
  const card = async (run) => { const verdict = hub.parts.allow.check({ name: 'run_command', rule: runRule }, { command: 'rm notes.txt' }, here(run)); return { ...(await one.until('ask')).card, verdict }; };
  const question = async () => { const said = hub.parts.allow.question({ question: 'Which one?' }, here()); return { ...(await one.until('ask')).card, said }; };
  /** Lets time pass, and gives the network its real moment. */
  const pass = async (ms) => { await clock.advance(ms); await nap(60); };
  return { clock, service, hub, one, device, ring, id, away, card, question, pass, parts: hub.parts };
}

test('a card rings when nobody looks, three seconds later, once, with a no that works without the app', async () => {
  const { one, device, away, card, pass, parts, hub, id } = await world();
  await away();
  const { id: cardId, expires, verdict } = await card();
  await pass(2000);
  assert.equal(device.got.length, 0);
  await pass(1000);
  assert.deepEqual(device.got.map(({ no, ...rest }) => rest), [{ v: 1, id: cardId, kind: 'ask', title: 'Test PC', body: 'Needs your answer.', until: expires }]);
  await pass(10 * 60_000);
  assert.equal(device.got.length, 1);
  const no = (body, more) => fetch(`${hub.origin}/push/no`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...more }).then(({ status }) => status);
  const [{ no: token }] = device.got;
  assert.equal(await no({ id: 'another', token }), 403);
  assert.equal(await no({ id: cardId, token: `${token.slice(1)}A` }), 403);
  for (const wrong of ['', 'x', '[]', 'null', { id: cardId }, { id: 5, token }, { id: cardId, token: ['a'] }]) assert.equal(await no(wrong), 400, JSON.stringify(wrong));
  assert.equal(await no('x'.repeat(200_000)).catch(() => 400), 400); // It may be cut off before the answer.
  assert.equal(await no(undefined, { method: 'GET', body: undefined }).then((status) => status !== 204), true);
  assert.equal(parts.allow.cards().length, 1);
  assert.equal(await no({ id: cardId, token }), 204);
  assert.equal((await verdict).ok, false);
  assert.equal((await one.until('asked')).outcome, 'no');
  assert.equal(await no({ id: cardId, token }), 410);
  // The token of another phone, and of a phone that was removed.
  const next = await card();
  assert.equal(await no({ id: next.id, token }), 403);
  await pass(3000);
  parts.store.removeDevice?.(id);
  if (!parts.store.device(id)) assert.equal(await no({ id: next.id, token: device.got[1].no }), 403);
});
test('nothing rings while somebody looks, and the card rings later when it was seen but not answered', async () => {
  const { device, one, away, card, pass } = await world();
  await card();
  await pass(60_000);
  assert.equal(device.got.length, 0);
  await away();
  await pass(59_000);
  assert.equal(device.got.length, 0);
  await pass(1000);
  assert.equal(device.got.length, 1);
  one.send({ type: 'looking', on: true });
  await away();
  await pass(120_000);
  assert.equal(device.got.length, 1); // Once is enough.
});
test('a phone that vanishes in the middle rings after three seconds', async () => {
  const { device, one, card, pass } = await world();
  await card();
  one.close();
  await nap(80);
  await pass(3000);
  assert.equal(device.got.length, 1);
});
test('a card that was answered after two seconds does not ring, and an answer stops the next try', async () => {
  const { device, service, one, away, card, pass } = await world();
  await away();
  const first = await card();
  await pass(2000);
  one.send({ type: 'answer', id: first.id, choice: 'no' });
  await one.until('asked');
  await pass(60_000);
  assert.equal(service.asked(), 0);
  service.answers.push({ status: 429, headers: { 'retry-after': '30' } }, { status: 503 });
  const second = await card();
  await pass(3000);
  assert.equal(service.asked(), 1);
  await pass(29_000);
  assert.equal(service.asked(), 1);
  await pass(1000);
  assert.equal(service.asked(), 2);
  one.send({ type: 'answer', id: second.id, choice: 'no' });
  await one.until('asked');
  await pass(3_600_000);
  assert.deepEqual([service.asked(), device.got.length], [2, 0]);
});
test('three tries, and then a line in the log', async (t) => {
  const { device, service, away, card, pass } = await world(), log = t.mock.method(console, 'error', () => {});
  await away();
  service.answers.push(...Array(5).fill({ status: 500 }));
  await card();
  for (let n = 0; n < 8; n++) await pass(60_000);
  assert.deepEqual([service.asked(), device.got.length], [3, 0]);
  assert.deepEqual(log.mock.calls.map(({ arguments: [line] }) => line), ['Test phone did not ring: its push service answered with 500.']);
});
test('404 and 410: this phone is forgotten, the others still ring', async () => {
  for (const status of [404, 410]) {
    const { service, hub, one, id, away, card, pass, ring } = await world(), two = await readyPhone(hub, undefined, 'Second'), other = service.phone();
    two.send({ type: 'pushOn', ...other.subscription });
    await two.until('ring');
    await away(); await away(two);
    service.answers.push({ status });
    await card();
    await pass(3000);
    assert.deepEqual([service.asked(), other.got.length], [2, 1]);
    assert.equal(ring.view(id).phone, 'other');
    assert.equal((await one.until('ring', (message) => message.phone === 'other')).phone, 'other');
  }
});
test('a question has no "No", and "Show what it is about" is off until the person turns it on', async () => {
  const { device, one, away, card, question, pass } = await world();
  await away();
  await question();
  await pass(3000);
  assert.deepEqual([device.got[0].no, device.got[0].body], [undefined, 'Needs your answer.']);
  one.send({ type: 'pushOn', ...device.subscription, words: true });
  assert.equal((await one.until('ring', (message) => message.words)).phone, 'here');
  const { title } = await card();
  await pass(3000);
  assert.equal(device.got[1].body, title);
});
test('a task that took longer than 20 seconds says so, a short one, a stopped one and a failed one do not say "done"', async () => {
  const { device, away, pass, parts, clock } = await world();
  await away();
  const done = async (seconds, more) => { parts.sendAll({ type: 'done', message: { id: randomId(), role: 'assistant', text: 'The logs are rotated.', at: clock.now() - seconds * 1000, ended: clock.now(), ...more } }); await pass(3000); return device.got.splice(0).map(({ kind, body }) => `${kind}: ${body}`); };
  assert.deepEqual(await done(21), ['result: A task is done.']);
  assert.deepEqual(await done(5), []);
  assert.deepEqual(await done(300, { status: 'stopped' }), []);
  assert.deepEqual(await done(300, { status: 'error', error: 'The AI did not answer.' }), ['stopped: A task has stopped.']);
  assert.deepEqual(await done(300, { why: 'I look around.' }), []);
  assert.deepEqual(await done(0, { from: { job: 'j1', name: 'Bins' } }), ['news: There is something new.']);
});
test('other parts ring too: tell(kind, id), once for each message', async () => {
  const { device, away, pass, parts, ring, one, id } = await world();
  await away();
  for (const [kind, body] of [['alarm', 'Needs attention.'], ['brief', 'The morning brief is ready.'], ['news', 'There is something new.']]) {
    const said = parts.say({ text: 'The disk is full.', why: 'I look around every 5 minutes.' });
    ring.tell(kind, said.id); ring.tell(kind, said.id);
    await pass(3000);
    assert.deepEqual(device.got.splice(0).map((message) => [message.id, message.kind, message.body]), [[said.id, kind, body]]);
  }
  one.send({ type: 'pushOn', ...device.subscription, words: true });
  await one.until('ring', (message) => message.words);
  ring.tell('alarm', parts.say({ text: 'The disk is full.', why: 'I look around every 5 minutes.' }).id);
  await pass(3000);
  assert.equal(device.got.splice(0)[0].body, 'The disk is full.');
  // Nobody needs to be told on the phone that did it, and the others hear of it although this one is open.
  one.send({ type: 'looking', on: true });
  await nap(30);
  ring.tell('alarm', 'x1', { except: id });
  ring.tell('alarm', 'x2');
  await pass(3000);
  assert.equal(device.got.length, 0);
});
test('what one phone changes rings on the others, once for several things, and not on the one that did it', async () => {
  const { device, service, hub, one, away, pass, parts } = await world(), two = await readyPhone(hub, undefined, 'Second'), other = service.phone();
  two.send({ type: 'pushOn', ...other.subscription });
  await two.until('ring', ({ phone }) => phone === 'here');
  await away(two);
  const changer = parts.connected().find(({ deviceId }) => deviceId === one.saved.deviceId);
  parts.told('connected a mailbox', changer); // The first phone still has the app in front.
  await pass(1000);
  parts.told('turned a helper on', changer);
  await pass(3000);
  assert.deepEqual([other.got.splice(0).map(({ id, kind, body }) => [id, kind, body]), device.got.length], [[['told', 'alarm', 'Needs attention.']], 0]);
  two.send({ type: 'looking', on: true });
  await nap(30);
  parts.told('connected a calendar', changer);
  await pass(3000);
  assert.equal(service.asked(), 1, 'whoever has the app open reads it there');
  one.close(); two.close();
});
test('a schedule rings in a browser, but the phone app rings by itself for a reminder it knows', async () => {
  const { device, service, hub, one, away, pass, parts, clock } = await world(), two = await readyPhone(hub, undefined, 'App'), app = service.phone();
  two.send({ type: 'pushOn', ...app.subscription, app: true });
  await two.until('ring', ({ phone }) => phone === 'here');
  two.send({ type: 'looking', on: true });
  const at = new Date(clock.now() + 3_600_000);
  assert.ok(parts.schedule.add({ kind: 'reminder', name: 'Bins', what: 'Take out the bins.', at: `${at.toISOString().slice(0, 10)}T${at.toISOString().slice(11, 16)}` }).ok);
  await two.until('jobs', ({ jobs }) => jobs.length === 1);
  await away(); await away(two);
  await pass(3_600_000 + 5000);
  assert.deepEqual([device.got.map(({ body }) => body), app.got.length], [['There is something new.'], 0]);
  one.close(); two.close();
});
test('turning off, a phone that was removed, and one subscription for one phone', async () => {
  const { device, service, hub, one, id, away, card, pass, ring, parts } = await world(), two = await readyPhone(hub, undefined, 'Second');
  two.send({ type: 'pushOn', ...device.subscription }); // The same browser, connected once more.
  await one.until('ring', ({ phone }) => phone === 'other');
  assert.deepEqual([ring.view(id).phone, ring.view(two.saved.deviceId).phone], ['other', 'here']);
  two.send({ type: 'pushOff' });
  await one.until('ring', ({ phone }) => phone === 'none');
  await away(); await away(two);
  await card();
  await pass(5000);
  assert.equal(service.asked(), 0);
  two.send({ type: 'pushOn', ...device.subscription });
  await two.until('ring', ({ phone }) => phone === 'here');
  one.send({ type: 'removePhone', id: two.saved.deviceId });
  await nap(80);
  assert.equal(ring.view(two.saved.deviceId).phone, 'none');
  assert.ok(!JSON.stringify(parts.store.read('push.json', null)).includes(device.subscription.auth));
});
test('"Test ringing" rings after five seconds, also while somebody looks, and says when it could not', async (t) => {
  const { device, service, one, pass } = await world();
  one.send({ type: 'pushOn', ...device.subscription, try: true });
  await one.until('ring'); await nap(30);
  await pass(4000);
  assert.equal(device.got.length, 0);
  await pass(1000);
  assert.deepEqual(device.got.map(({ kind, body }) => [kind, body]), [['test', 'This is a test.']]);
  t.mock.method(console, 'error', () => {});
  service.answers.push({ status: 403 });
  one.send({ type: 'pushOn', ...device.subscription, try: true });
  await one.until('ring'); await nap(30);
  await pass(5000);
  const { about, error } = await one.until('settingsError');
  assert.equal(about, 'push');
  assert.match(error, /\(403\)/);
});
test('an address in the private network is refused on the page, and the keys and all phones live through a restart', async () => {
  const { device, service, hub, one, away, pass, ring } = await world();
  one.send({ type: 'pushOn', ...device.subscription, endpoint: 'https://192.168.1.1/x' });
  const { about, error } = await one.until('settingsError');
  assert.deepEqual([about, error], ['push', 'This phone gave an address for ringing that is inside a private network.']);
  const key = ring.key();
  assert.equal(one.seen.find((message) => message.type === 'ready').settings.push.key, key);
  assert.equal(hub.parts.store.read('push.json', null).keys.publicKey, key);
  await away();
  hub.stop();
  const again = await startHub({ home: hub.home, clock: fakeClock() });
  assert.equal(again.parts.ring.key(), key);
  again.parts.ring.tell('alarm', 'x');
  await again.parts.clock.advance(3000);
  await service.took(1);
  assert.equal(device.got[0].body, 'Needs attention.');
  again.close();
});

// ---- Several phones, many things, the night, and a server that was off ----

/** A second phone that rings too. */
async function second({ service, hub }, name = 'Second') {
  const two = await readyPhone(hub, undefined, name), device = service.phone();
  two.send({ type: 'pushOn', ...device.subscription });
  await two.until('ring', ({ phone }) => phone === 'here');
  return { two, device };
}
const no = (hub, { id, no: token }) => fetch(`${hub.origin}/push/no`, { method: 'POST', body: JSON.stringify({ id, token }) }).then(({ status }) => status);

test('a question that was answered on one phone does not go on asking on the locked screen of the other', async () => {
  const w = await world(), { device, hub, one, away, card, pass } = w, { two, device: other } = await second(w);
  await away(); await away(two);
  const first = await card();
  await pass(3000);
  assert.deepEqual([device.got.length, other.got.length], [1, 1]);
  assert.equal(await no(hub, device.got[0]), 204);
  await nap(80);
  assert.equal(device.got.length, 1, 'whoever said no hears nothing more');
  assert.deepEqual([other.got[1].id, other.got[1].kind, other.got[1].body, 'no' in other.got[1]], [first.id, 'over', 'This question is answered already.', false]);
  // Nobody answers for four hours: both say so, where before "Needs your answer." stayed for ever.
  const late = await card();
  await pass(3000);
  await pass(4 * 3_600_000);
  assert.deepEqual([device, other].map(({ got }) => [got.at(-1).id, got.at(-1).body]), Array(2).fill([late.id, 'A question has ended without an answer.']));
  // The phone that has the app in front takes its own notifications away.
  const third = await card();
  await pass(3000);
  one.send({ type: 'looking', on: true });
  one.send({ type: 'answer', id: third.id, choice: 'no' });
  await nap(100);
  assert.deepEqual([device.got.at(-1).kind, other.got.at(-1).kind], ['ask', 'over']);
  one.close(); two.close();
});
test('a phone that is taken away stops showing the question, and hears nothing more', async () => {
  const w = await world(), { hub, one, id, away, card, pass, ring } = w, { two, device: other } = await second(w);
  await away(); await away(two);
  const open = await card();
  await pass(3000);
  assert.equal(other.got.length, 1);
  one.send({ type: 'removePhone', id: two.saved.deviceId });
  await nap(120);
  assert.deepEqual(other.got.slice(1).map((said) => [said.id, said.kind, said.body, 'no' in said]), [[open.id, 'over', 'This phone was removed.', false]]);
  assert.equal(await no(hub, other.got[0]), 403, 'its old "No" counts no more');
  assert.equal(hub.parts.allow.cards().length, 1, 'the question itself still waits for the owner');
  assert.deepEqual([ring.view(two.saved.deviceId).phone, ring.view(id).phone], ['other', 'here']);
  hub.parts.allow.refuse(open.id);
  await card(); await pass(3000);
  assert.equal(other.got.length, 2);
  one.close();
});
test('a flood rings five times, then one notification counts the rest, until somebody looks', async () => {
  const { device, hub, one, away, card, pass, ring } = await world();
  await away();
  for (let n = 0; n < 9; n++) { // An AI that asks again after each no.
    const { id } = await card();
    await pass(3000);
    if (n < 5) assert.equal(await no(hub, device.got.at(-1)), 204); else hub.parts.allow.refuse(id);
  }
  assert.deepEqual(device.got.map(({ kind }) => kind), [...Array(5).fill('ask'), ...Array(4).fill('many')]);
  assert.deepEqual([...new Set(device.got.slice(5).map(({ id }) => id))], ['many'], 'one notification, which changes without a sound');
  assert.deepEqual([device.got[5].body, device.got.at(-1).body], ['One more thing waits for you.', '4 more things wait for you.']);
  assert.ok(device.got.slice(5).every((message) => !('no' in message)));
  // What matters for safety still rings.
  device.got.length = 0;
  ring.tell('alarm', 'a1');
  await pass(3000);
  assert.deepEqual(device.got.map(({ kind }) => kind), ['alarm']);
  one.send({ type: 'looking', on: true });
  await away();
  await card();
  await pass(3000);
  assert.equal(device.got.at(-1).kind, 'ask');
});
test('in the quiet hours a phone rings for the own jobs only while the person is still up, and at once for an alarm', async () => {
  const { device, away, card, pass, parts, clock, ring } = await world(); // It is 9:14.
  parts.store.changeOptions({ zone: 'UTC', quiet: { from: '09:00', to: '13:00' } });
  await away();
  const done = () => parts.sendAll({ type: 'done', message: { id: randomId(), role: 'assistant', text: 'The backup is made.', at: clock.now() - 3_600_000, ended: clock.now() } });
  await pass(30 * 60_000);
  done(); await pass(3000);
  assert.equal(device.got.splice(0).length, 1, 'half an hour after the app was open they are up');
  await pass(40 * 60_000);
  done(); await card(); await pass(60 * 60_000);
  assert.equal(device.got.length, 0);
  ring.tell('alarm', 'a1'); await pass(3000);
  assert.deepEqual(device.got.splice(0).map(({ kind }) => kind), ['alarm']);
  await pass(2 * 3_600_000);
  assert.deepEqual(device.got.map(({ kind }) => kind).sort(), ['ask', 'result'], 'in the morning');
});
test('a new phone rings on the others, although whoever holds it is looking at the app', async () => {
  const { device, hub, away, pass } = await world();
  await away();
  for (const name of ['A stranger', 'Test phone']) { // The second one has the same name as the phone that has to ring.
    const two = await readyPhone(hub, undefined, name);
    await pass(3000);
    assert.deepEqual(device.got.splice(0).map(({ id, kind, body }) => [id, kind, body]), [['told', 'alarm', 'Needs attention.']], name);
    two.close(); await nap(30);
  }
});
test('a server that was off in the middle of a job says so when it is back', async () => {
  const ai = await fakeAI(), { hub, one, device, clock, away } = await world();
  hub.store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  ai.script.push({ calls: [['run_command', { why: 'Tidy up', command: 'rm -r old' }]] });
  one.say('Tidy up the backups');
  const { card } = await one.until('ask');
  await away();
  await clock.advance(3000); await nap(60);
  assert.deepEqual(device.got.map(({ id }) => id), [card.id]);
  // The power goes: nothing is closed in order.
  const { cpSync, mkdtempSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path'), home = mkdtempSync(join(tmpdir(), 'beeko-off-'));
  cpSync(hub.home, home, { recursive: true });
  hub.stop();
  const again = await startHub({ home, clock: fakeClock(clock.now() + 60_000) });
  await again.parts.clock.advance(19_000); await nap(60);
  assert.equal(device.got.length, 1, 'an app that is open gets a moment to come back');
  await again.parts.clock.advance(1000); await nap(100);
  assert.deepEqual(device.got.slice(1).map(({ kind, body }) => [kind, body]), [['stopped', 'A task has stopped.']]);
  assert.equal(await no(again, device.got[0]), 410, 'the old question is over');
  again.close(); ai.close();
});
test('a server without internet goes on trying, but not for what was seen since', async (t) => {
  const { device, service, ring, one, away, card, pass } = await world();
  t.mock.method(console, 'error', () => {});
  await away();
  // Half an hour without a line: nobody answers, where before three tries within two minutes were all.
  const { id } = await card();
  service.close();
  await pass(3000);
  for (let n = 0; n < 6; n++) await pass(5 * 60_000);
  await service.open();
  for (let n = 0; n < 3 && !device.got.length; n++) await pass(5 * 60_000);
  assert.deepEqual(device.got.splice(0).map((message) => [message.id, message.body]), [[id, 'Needs your answer.']]);
  ring.tell('news', 'n1');
  service.close();
  await pass(3000);
  one.send({ type: 'looking', on: true }); await nap(30); await away();
  await service.open();
  await pass(30 * 60_000);
  assert.ok(!device.got.some((message) => message.id === 'n1'), 'the person has had the app open since');
  one.close();
});
test('a full disk keeps no phone out, and says that it is full', async (t) => {
  t.mock.method(console, 'error', () => {});
  const hub = await startHub({ clock: fakeClock() }), { store } = hub.parts, write = store.write, service = await pushService({ now: hub.parts.clock.now });
  let full = true;
  store.write = (name, value) => { if (full && name === 'push.json') throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); return write.call(store, name, value); };
  const one = await readyPhone(hub), { key } = one.seen.find(({ type }) => type === 'ready').settings.push;
  one.send({ type: 'pushOn', ...service.phone().subscription });
  assert.equal((await one.until('settingsError')).error, 'The disk of Test PC is full, so nothing was changed. Make some room and try again.');
  full = false;
  one.send({ type: 'pushOn', ...service.phone().subscription });
  assert.equal((await one.until('ring')).phone, 'here');
  assert.equal(store.read('push.json', null).keys.publicKey, key, 'the phone has asked its browser with this key');
  one.close(); hub.close(); service.close();
});
