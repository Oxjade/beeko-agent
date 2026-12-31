// The line between phone and server when somebody listens, lies or cuts it, and when it dies without a word.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { WebSocket as RawSocket, WebSocketServer } from 'ws';
import { pair } from '../../shared/connection.js';
import { commandFor } from '../src/says.js';
import { fitsPhone } from '../../shared/from-hub.js';
import { Channel, freshKey, fromBase64, open, parsePairLink, randomId, seal, sharedKey, VERSION } from '../../shared/protocol.js';
import { checked, fakeAI, fakeClock, phone, readyPhone, startHub } from './helpers.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let ai;
const ends = [];
before(async () => { ai = await fakeAI(); });
after(() => { ai.close(); for (const end of ends) end(); });

/** Someone on the network between the phones and the hub. frames holds all that passed. With still set to true nothing passes any more, with 'answers' nothing from the hub, and nobody is told.
 *  say(socket): what it answers by itself instead of the hub. */
async function between(hub) {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' }), tap = { frames: [], still: false, say: null };
  await new Promise((resolve) => server.on('listening', resolve));
  server.on('connection', (near) => {
    if (tap.say) return void tap.say(near);
    const far = new RawSocket(`${hub.origin.replace('http', 'ws')}/connect`), early = [];
    const pass = (to, answer) => (data) => { if (tap.still === true || (answer && tap.still)) return; tap.frames.push(String(data)); to(String(data)); };
    near.on('message', pass((text) => (far.readyState === 1 ? far.send(text) : early.push(text)))).on('error', () => {}).on('close', () => tap.still || far.close());
    far.on('open', () => { for (const text of early) far.send(text); }).on('message', pass((text) => near.send(text), true)).on('error', () => {}).on('close', () => tap.still || near.close());
  });
  ends.push(() => { for (const socket of server.clients) socket.terminate(); server.close(); });
  tap.origin = `http://127.0.0.1:${server.address().port}`;
  tap.link = () => hub.link().replace(hub.origin, tap.origin);
  return tap;
}
const boxesIn = (frames) => frames.map((text) => JSON.parse(text)).filter((envelope) => envelope.box).map((envelope) => envelope.box);

test('recorded traffic stays closed, also when the link and the key of the phone are found out later', async () => {
  const own = await startHub(), tap = await between(own), link = tap.link();
  const saved = await pair(link, 'Phone');
  const one = phone(saved);
  await one.until('ready');
  one.close();
  const secrets = [parsePairLink(link).secret, saved.key], halves = tap.frames.map((text) => JSON.parse(text).key).filter(Boolean);
  assert.equal(new Set(halves).size, 4); // Two connections, and each side made a new half for each.
  for (const box of boxesIn(tap.frames)) {
    for (const secret of secrets) {
      assert.equal(open(fromBase64(secret), box), null);
      for (const half of halves) for (const side of ['hub', 'phone']) assert.equal(open(sharedKey(secret, freshKey(), half, side), box), null);
    }
  }
  assert.doesNotMatch(tap.frames.join(), new RegExp(`Test PC|${saved.key}|${secrets[0]}`));
  own.close();
});

test('both sides get the same key only when they know the same secret, and nothing else is taken for a key', () => {
  const [hub, mobile] = [freshKey(), freshKey()], known = randomId(32);
  const key = sharedKey(known, hub, mobile.half, 'hub');
  assert.deepEqual(sharedKey(known, mobile, hub.half, 'phone'), key);
  assert.notDeepEqual(sharedKey(randomId(32), mobile, hub.half, 'phone'), key);
  for (const wrong of [undefined, null, 5, '', 'x', randomId(31), randomId(33), `${randomId(32)}=`]) {
    assert.equal(sharedKey(known, hub, wrong, 'hub'), null);
    assert.equal(sharedKey(wrong, hub, mobile.half, 'hub'), null);
  }
});

test('nobody but the computer can make a phone forget it', async () => {
  const own = await startHub(), tap = await between(own);
  own.store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  const one = phone(await pair(tap.link(), 'Phone'));
  await one.until('ready');
  // The line is cut, and someone else answers at the same address.
  tap.say = (socket) => { socket.on('message', () => {}); for (const text of ['no envelope', '[', '{"t":"box","box":"x"}', '{"t":"removed"}', JSON.stringify({ t: 'denied', reason: 'device' })]) socket.send(text); };
  tap.still = true;
  one.connection.wake();
  await one.link('offline');
  while (one.whys.at(-1) !== 'unknown') { one.connection.wake(); await pause(100); }
  assert.ok(!one.links.includes('denied'));
  // The real one is back. The same key still opens it.
  tap.say = null; tap.still = false;
  one.connection.wake();
  await one.link('online');
  one.close();
  own.close();
});

test('a phone that was removed is told so by the computer itself, now or when it comes back', async () => {
  const clock = fakeClock(), own = await startHub({ clock });
  const [here, away] = [await readyPhone(own), await pair(own.link(), 'Away')];
  for (const { deviceId } of [here.saved, away]) own.hub.removePhone(deviceId);
  await here.link('denied');
  assert.deepEqual(here.links, ['online', 'denied']);
  here.connection.wake();
  await pause(50);
  assert.deepEqual(here.links, ['online', 'denied']); // It does not try again.
  const back = phone(away);
  await back.link('denied');
  assert.equal(back.seen.length, 0);
  // Someone who only knows its id learns nothing.
  const other = phone({ ...away, key: randomId(32) });
  await other.link('offline');
  assert.equal(other.whys.at(-1), undefined);
  // After 90 days the computer has forgotten the key too, so it can prove nothing.
  await clock.jump(91 * 86_400_000);
  const late = phone(away);
  await late.link('offline');
  assert.equal(late.whys.at(-1), 'unknown');
  for (const one of [here, back, other, late]) one.close();
  own.close();
});

test('a line that died without a word is noticed within 8 seconds, and what was sent into it arrives once', async () => {
  const own = await startHub(), tap = await between(own);
  own.store.changeModel({ baseUrl: ai.url, model: 'fake', key: 'sk-good' });
  const one = phone(await pair(tap.link(), 'Phone'));
  await one.until('ready');
  // The first message is lost. The second one arrives, and only its confirmation is lost.
  for (const [still, round] of [[true, 1], ['answers', 2]]) {
    tap.still = still;
    const text = `Are you there? ${round}`, from = Date.now(), id = one.say(text);
    await one.link('offline');
    const took = Date.now() - from;
    assert.ok(took > 7000 && took < 9500, `${took} ms`);
    tap.still = false;
    one.connection.wake();
    await one.link('online');
    one.say(text, { id }); // As the app does with every message that was not confirmed. The same id counts once.
    one.send({ type: 'getPhones' });
    await one.until('phones');
    assert.equal(own.log.chat().messages.filter((message) => message.id === id).length, 1);
    assert.equal(own.log.rows('main').filter((row) => row.json.chatId === id).length, 1);
  }
  one.close();
  own.close();
});

test('waking up tries a line that looks open, and it stays when the computer answers', async () => {
  const own = await startHub(), tap = await between(own);
  const one = phone(await pair(tap.link(), 'Phone'));
  await one.until('ready');
  one.connection.wake();
  await pause(4300);
  assert.deepEqual(one.links, ['online']);
  tap.still = true;
  const from = Date.now();
  one.connection.wake();
  await one.link('offline');
  assert.ok(Date.now() - from < 5500, `${Date.now() - from} ms`);
  one.close();
  own.close();
});

test('messages without their fields are dropped, and the line stays', async () => {
  const own = await startHub(), one = await readyPhone(own), count = one.seen.length;
  checked.on = false;
  const wrong = [
    { type: 'message' }, { type: 'message', message: { id: 'a', role: 'assistant' } }, { type: 'done', message: null }, { type: 'delta', id: 'a' }, { type: 'step', id: 'a', step: { id: 'b' } }, { type: 'seen' },
    { type: 'ask', card: { id: 'c', kind: 'allow' } }, { type: 'history', messages: [{}], more: false }, { type: 'jobs', jobs: {} }, { type: 'memory', facts: [{ id: 'x' }] }, { type: 'settings', settings: {} },
    { type: 'phones' }, { type: 'filePart', id: 'f' }, { type: 5 }, { nothing: true }, { type: 'ready' }, { type: 'plan', id: 'a', steps: 'all' }, { type: 'used', id: 'a' }, { type: 'check', id: 'a', check: { state: 'open' } },
  ];
  for (const message of wrong) { assert.equal(fitsPhone(message), false, JSON.stringify(message)); own.parts.sendAll(message); }
  own.parts.sendAll({ type: 'later', from: 'a newer computer' });
  own.parts.sendAll({ type: 'delta', id: 'a', text: 'Hi', more: 'unknown' });
  checked.on = true;
  await one.until('delta');
  assert.deepEqual(one.seen.slice(count), [{ type: 'later', from: 'a newer computer' }, { type: 'delta', id: 'a', text: 'Hi', more: 'unknown' }]);
  assert.deepEqual(one.links, ['online']);
  one.close();
  own.close();
});

test('the answer to a code cannot change the address, and one that makes no sense is refused', async () => {
  const own = await startHub(), tap = await between(own), link = tap.link(), { secret } = parsePairLink(link);
  let reply;
  tap.say = (socket) => {
    const mine = freshKey();
    socket.send(JSON.stringify({ t: 'challenge', v: VERSION, key: mine.half }));
    socket.on('message', (data) => socket.send(JSON.stringify({ t: 'paired', box: seal(sharedKey(secret, mine, JSON.parse(data).key, 'hub'), reply) })));
  };
  reply = { origin: 'http://evil.test', deviceId: 'd1', key: randomId(32), hubName: 'PC', extra: 1 };
  assert.deepEqual(await pair(link, 'Phone'), { origin: tap.origin, deviceId: 'd1', key: reply.key, hubName: 'PC' });
  for (const change of [{ key: 'short' }, { deviceId: '../x' }, { hubName: 5 }]) {
    reply = { deviceId: 'd1', key: randomId(32), hubName: 'PC', ...change };
    await assert.rejects(pair(link, 'Phone'), /could not prove/);
  }
  own.close();
});

test('a new phone is told why it was turned away, and a server without a name is one too', async () => {
  const own = await startHub(), tap = await between(own), link = tap.link(), { secret } = parsePairLink(link);
  for (const [reason, says] of [['code', /already used or has run out.*sudo beeko pair$/], ['wait', /Too many wrong codes.*Try again in 10 minutes\.$/], ['something new', /already used/]]) {
    tap.say = (socket) => { socket.send(JSON.stringify({ t: 'challenge', v: VERSION, key: freshKey().half })); socket.on('message', () => socket.send(JSON.stringify({ t: 'denied', reason }))); };
    await assert.rejects(pair(link, 'Phone'), says, reason);
  }
  tap.say = (socket) => {
    const mine = freshKey();
    socket.send(JSON.stringify({ t: 'challenge', v: VERSION, key: mine.half }));
    socket.on('message', (data) => socket.send(JSON.stringify({ t: 'paired', box: seal(sharedKey(secret, mine, JSON.parse(data).key, 'hub'), { deviceId: 'd1', key: randomId(32), hubName: '' }) })));
  };
  assert.equal((await pair(link, 'Phone')).hubName, '');
  tap.say = (socket) => socket.close();
  await assert.rejects(pair(link, 'Phone'), /^Error: Could not reach your server\./);
  own.close();
});

test('a computer or an app from before is noticed, and nothing is deleted', async () => {
  const own = await startHub(), tap = await between(own), saved = await pair(own.link(), 'Phone');
  tap.say = (socket) => socket.send(JSON.stringify({ t: 'challenge', nonce: 'x' }));
  const old = phone({ ...saved, origin: tap.origin });
  await old.link('offline');
  assert.equal(old.whys.at(-1), 'old computer');
  await assert.rejects(pair(tap.link(), 'Phone'), /Update Beeko on your server first/);
  tap.say = (socket) => socket.send(JSON.stringify({ t: 'challenge', v: VERSION + 1 }));
  old.connection.wake();
  while (old.whys.at(-1) !== 'old app') await pause(20);
  // A page from before the update says hello in the old way. It is let go, not told that it was removed.
  const socket = new RawSocket(`${own.origin.replace('http', 'ws')}/connect`), got = [];
  socket.on('message', (data) => { got.push(JSON.parse(data).t); socket.send(JSON.stringify({ t: 'hello', device: saved.deviceId, nonce: randomId(24), box: 'x' })); });
  await new Promise((resolve) => socket.on('close', resolve));
  assert.deepEqual(got, ['challenge']);
  old.close();
  own.close();
});

test('two phones of the same kind can be told apart, and a phone can be renamed', async () => {
  const own = await startHub();
  const [one, two] = [await readyPhone(own, null, 'iPhone, Safari'), await readyPhone(own, null, 'iPhone, Safari')];
  await pair(own.link(), 'x'.repeat(60)); await pair(own.link(), 'x'.repeat(60));
  one.send({ type: 'getPhones' });
  const { phones } = await one.until('phones');
  assert.deepEqual(phones.map((item) => item.name), ['iPhone, Safari', 'iPhone, Safari 2', 'x'.repeat(40), `${'x'.repeat(36)} 2`]);
  one.send({ type: 'renamePhone', id: two.saved.deviceId, name: '  Mara <b>phone</b> ' });
  for (const each of [one, two]) assert.equal((await each.until('phones', (message) => message.phones[1].name !== 'iPhone, Safari 2')).phones[1].name, 'Mara bphoneb');
  one.send({ type: 'renamePhone', id: two.saved.deviceId, name: "Mara's phone" });
  assert.equal((await one.until('phones')).phones[1].name, "Mara's phone");
  const refused = async (message) => { one.send({ type: 'renamePhone', ...message }); return (await one.until('refused')).error; };
  assert.match(await refused({ id: one.saved.deviceId, name: "Mara's phone" }), /already has that name/);
  assert.match(await refused({ id: 'nobody', name: 'x' }), /already gone/);
  assert.match(await refused({ id: one.saved.deviceId, name: '<>' }), /letters or numbers/);
  assert.match(await refused({ id: one.saved.deviceId, name: 'Turned \u202E around' }), /not written correctly/);
  // The name lives in a file of its own, so it can never bring back a phone that was removed meanwhile.
  own.store.removeDevice(two.saved.deviceId);
  own.store.renameDevice(one.saved.deviceId, 'Mine');
  assert.deepEqual(own.store.devices().map((device) => device.name).slice(0, 1), ['Mine']);
  assert.equal(own.store.device(two.saved.deviceId), undefined);
  one.close(); two.close();
  own.close();
});

test('the server tells its phones the command for a new code and where it keeps what Beeko knows', async () => {
  const own = await startHub(), one = phone(await pair(own.link(), 'Phone')), ready = await one.until('ready');
  assert.deepEqual([ready.pair, ready.folder], [commandFor('pair'), own.store.folder]);
  one.close();
  await own.stop();
});
