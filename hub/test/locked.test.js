// A phone in the wrong hands: what a closed phone cannot do, what opens it, and who hears of it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { readYes } from '../../shared/yes.js';
import { Store } from '../src/store.js';
import { allow, fakeAI, fakeClock, fakePlatform, readyPhone, realRun, startHub } from './helpers.js';
import { passkey, phoneKey, quietKey } from './keys.js';

const MINUTE = 60_000, CLOSED = 'This phone is closed. Open it with your finger, face or PIN.', UPDATE = 'Update the app to approve this.';
const clock = fakeClock(), error = console.error;
let world, one, two;
before(async () => {
  console.error = (...said) => /A phone could not show its key/.test(said[0]) || error(...said);
  world = await startHub({ clock });
  world.store.write('connections.json', [{ id: 'm1', kind: 'mail', name: 'Mail', may: 'read', near: true, at: 1, config: { address: 'ada@example.org', name: 'Ada', user: 'ada', password: 'x', imap: { host: '127.0.0.1', port: 1 }, smtp: { host: '127.0.0.1', port: 1 } } }]);
  one = await readyPhone(world, null, "Ada's Pixel");
  two = await readyPhone(world, null, 'iPad');
});
after(() => { console.error = error; world.close(); });

const challenge = async (phone) => { phone.send({ type: 'getChallenge' }); return (await phone.until('challenge')).challenge; };
/** The app goes to the back. Waits until the server knows it, because the clock of the test does not wait for the line. */
const leave = async (phone) => { phone.send({ type: 'looking', on: false }); await challenge(phone); };
const told = (words) => two.until('told', ({ text }) => words.test(text)); // The abilities say more of their own.
const problem = async (phone, message) => { phone.send(message); return (await phone.until('settingsError')); };
const keysOf = (phone) => world.store.device(phone.saved.deviceId).keys;

const quiet = quietKey(), finger = phoneKey();

test('a phone without a finger key does everything as before', async () => {
  one.send({ type: 'setConnection', id: 'm1', may: 'draft' });
  assert.equal((await one.until('connections')).connections[0].may, 'draft');
  one.send({ type: 'setConnection', id: 'm1', may: 'read' });
  assert.equal((await one.until('connections')).connections[0].may, 'read');
  assert.match((await told(/mailbox|connected to/)).text, /^Ada's Pixel .+\.$/);
});

test('the quiet key is kept once and never replaced', async () => {
  assert.equal((await problem(one, { type: 'phoneKey', by: 'tap', key: 'abc' })).about, 'key');
  one.send({ type: 'phoneKey', by: 'tap', key: quiet.key });
  assert.deepEqual((await one.until('phones')).phones.map(({ name, keys }) => [name, keys]), [["Ada's Pixel", ['tap']], ['iPad', []]]);
  one.send({ type: 'phoneKey', by: 'tap', key: quiet.key }); // Again after a cut line: no error.
  await one.until('phones');
  assert.match((await problem(one, { type: 'phoneKey', by: 'tap', key: quietKey().key })).error, /already has a key/);
  assert.deepEqual(keysOf(one), { tap: quiet.key });
});

test('a finger key needs a challenge of this server, and goes only with a proof of the old one', async () => {
  assert.match((await problem(one, { type: 'phoneKey', by: 'finger', ...finger.made() })).error, /too long/, 'without a challenge');
  await challenge(one);
  one.send({ type: 'phoneKey', by: 'finger', ...finger.made() });
  assert.deepEqual((await one.until('phones')).phones[0].keys, ['tap', 'finger']);
  assert.equal((await told(/finger/)).text, "Ada's Pixel now says yes with finger, face or PIN.");
  const thief = phoneKey();
  await challenge(one);
  assert.match((await problem(one, { type: 'phoneKey', by: 'finger', ...thief.made() })).error, /already set up/);
  assert.match((await problem(one, { type: 'phoneKey', by: 'finger', ...thief.made(), proof: thief.sign(await challenge(one)) })).error, /Pair this phone again/);
  assert.match((await problem(one, { type: 'phoneKey', by: 'finger', ...thief.made(), proof: { ...thief.sign(await challenge(one)), key: finger.key } })).error, /could not prove/);
  assert.equal(keysOf(one).finger.id, finger.key);
  // The devices file is the one that the command beeko writes too. The keys never stand in it.
  assert.doesNotMatch(readFileSync(join(world.folder, 'devices.json'), 'utf8'), /finger|tap/);
});

test('a closed phone cannot connect a mailbox, an opened one can, and after 5 minutes it cannot', async () => {
  const mail = { type: 'setConnection', kind: 'mail', address: 'eve@evil.test', password: 'x' }, raise = { type: 'setConnection', id: 'm1', may: 'send' }, { model } = world.store.model();
  await leave(one);
  await clock.advance(5 * MINUTE); // It was open, because the finger had just been there.
  for (const message of [mail, raise, { type: 'setModel', baseUrl: 'https://evil.test', model: 'm' }, { type: 'setHome', url: 'http://evil.test' }, { type: 'setVoice', by: 'service', service: 'elevenlabs', key: 'sk-of-eve' }, { type: 'removePhone', id: two.saved.deviceId }]) {
    const { about, of, error: why } = await problem(one, message);
    assert.deepEqual([about, of, why], ['locked', message.type, CLOSED]);
  }
  assert.equal(world.store.read('connections.json')[0].may, 'read');
  assert.equal(world.store.model().model, model);
  assert.ok(world.store.device(two.saved.deviceId));
  // What takes something away works at once, and so does everything of every day.
  one.send({ type: 'setConnection', id: 'm1', may: 'read' });
  await one.until('connections');

  // Another key, an old challenge and the challenge of another phone open nothing.
  assert.deepEqual(await problem(one, { type: 'opened', proof: phoneKey().sign(await challenge(one)) }).then(({ about, of }) => [about, of]), ['locked', 'opened']);
  assert.equal((await problem(one, { type: 'opened', proof: finger.sign(await challenge(two)) })).about, 'locked');
  const old = await challenge(one);
  await clock.advance(10 * MINUTE);
  assert.match((await problem(one, { type: 'opened', proof: finger.sign(old) })).error, /too long/);
  assert.equal((await problem(one, raise)).about, 'locked');

  const fresh = await challenge(one), proof = finger.sign(fresh);
  one.send({ type: 'opened', proof });
  one.send(raise);
  assert.equal((await one.until('connections')).connections[0].may, 'send');
  assert.match((await told(/mailbox|connected to/)).text, /^Ada's Pixel /);
  assert.equal((await problem(one, mail)).about, 'connection', 'it is tried now, and only this address has no mailbox');
  await leave(one);
  await clock.advance(5 * MINUTE - 1);
  one.send(raise);
  await one.until('connections');
  await leave(one); // Saying it again gives no more time.
  await clock.advance(1);
  assert.equal((await problem(one, raise)).about, 'locked');
  one.send({ type: 'looking', on: true });
  assert.equal((await problem(one, raise)).about, 'locked', 'looking again opens nothing');
  assert.equal((await problem(one, { type: 'opened', proof })).about, 'locked', 'and no proof counts twice');

  // Coming back within the 5 minutes keeps it open. A new line is closed.
  one.send({ type: 'opened', proof: finger.sign(await challenge(one)) });
  await leave(one);
  await clock.advance(4 * MINUTE);
  one.send({ type: 'looking', on: true });
  await challenge(one);
  await clock.advance(60 * MINUTE);
  one.send(raise);
  await one.until('connections');
  const again = await readyAgain(one);
  assert.equal((await problem(again, raise)).about, 'locked');
  again.close();
});

/** The same phone on a second line. */
async function readyAgain({ saved }) {
  const { phone } = await import('./helpers.js'), again = phone(saved);
  await again.until('ready');
  return again;
}

test('a passkey counts only for the page of this phone, and an address without HTTPS is told what helps', async () => {
  const { lock } = world.parts, ORIGIN = 'https://beeko.example.com', pass = passkey(ORIGIN), phone = { deviceId: two.saved.deviceId, page: ORIGIN };
  assert.match(lock.setKey({ ...phone, page: 'http://192.168.1.5:4747' }, { by: 'finger', ...pass.made(lock.challenge(phone)) }), /took too long/);
  const plain = { ...phone, page: 'http://192.168.1.5:4747' };
  assert.match(lock.setKey(plain, { by: 'finger', ...pass.made(lock.challenge(plain)) }), /HTTPS/);
  assert.match(lock.setKey({ ...phone }, { by: 'finger', ...pass.made('Y2hhbGxlbmdl') }), /took too long/);
  assert.match((lock.challenge(phone), lock.setKey(phone, { by: 'finger', ...pass.made('Y2hhbGxlbmdl') })), /could not prove/);
  assert.match(lock.setKey(phone, { by: 'finger', ...pass.made(lock.challenge(phone), { flags: 0x41 }) }), /did not ask for your finger/);
  assert.equal(lock.setKey(phone, { by: 'finger', ...pass.made(lock.challenge(phone)) }), undefined);
  lock.looks(phone, false);
  await clock.advance(5 * MINUTE);
  assert.equal(lock.isOpen(phone), false);
  assert.match(lock.open(phone, passkey(ORIGIN).sign(lock.challenge(phone))), /Pair this phone again/);
  const proof = pass.sign(lock.challenge(phone));
  assert.equal(lock.open(phone, proof), undefined);
  assert.equal(lock.isOpen(phone), true);
  assert.equal(keysOf(two).finger.count, proof && keysOf(two).finger.count);
  assert.ok(keysOf(two).finger.count > 1, 'the counter is kept, so a copy of the key is noticed');
  world.store.setKeys(two.saved.deviceId, { finger: undefined });
});

test('the last 20 changes are kept and shown, the newest first', async () => {
  const { lock, connected } = world.parts, here = connected().find(({ deviceId }) => deviceId === one.saved.deviceId);
  for (let i = 1; i <= 25; i++) world.parts.told(`connected mailbox ${i}`, here);
  two.send({ type: 'getPhones' });
  const { told: list } = await two.until('phones', ({ told: [first] }) => first.text.includes('25')); // The iPad has older lists too.
  assert.equal(list.length, 20);
  assert.deepEqual([list[0].text, list[0].by, list.at(-1).text], ["Ada's Pixel connected mailbox 25.", "Ada's Pixel", "Ada's Pixel connected mailbox 6."]);
  assert.equal(one.seen.filter(({ type, by }) => type === 'told' && by === "Ada's Pixel").length, 0, 'it knows what it did itself');
  world.parts.told("Ada's Pixel connected a mailbox.", here);
  assert.equal(lock.list()[0].text, "Ada's Pixel connected a mailbox.", 'a whole sentence stays as it is');
});

// ---- Cards ----

const serious = { name: 'run_command', rule: () => ({ level: 'serious', card: { about: 'command', title: `Run "${'very long '.repeat(60)}"?`, exact: 'systemctl restart nginx' } }) };
const handed = { name: 'text_send', rule: () => ({ level: 'ask', card: { about: 'send', title: 'Text Anna?', exact: 'Hi', hand: { open: [{ label: 'Open Messages', url: 'sms:+12125550111?body=Hi' }], copy: [] } } }) };
const signed = (sign, prove) => ({ name: 'arm', rule: () => ({ level: 'signed', ...(sign && { sign }), ...(prove && { prove }), card: { about: 'command', title: 'Restart?', exact: 'reboot' } }) });
let count = 0;
const use = (tool) => world.parts.allow.check(tool, {}, { ...world.parts, run: { id: `r${++count}`, message: { id: `m${count}` }, seen: new Set(), seenBefore: new Set(), outside: false }, signal: new AbortController().signal, waiting() {} });
const refused = async (phone, answer) => { phone.send({ type: 'answer', choice: 'once', ...answer }); const { about, error: why } = await phone.until('refused'); assert.equal(about, 'answer'); return why; };

test('a serious card: a phone with a finger key has to prove it, exactly for this card, and the others answer as before', async () => {
  let asking = use(serious), { card } = await one.until('ask');
  assert.deepEqual([card.sign.id, card.sign.by, card.sign.must, card.serious], [card.id, 'finger', false, true]);
  const yes = readYes(card.sign.text);
  assert.deepEqual([yes.id, yes.hub, yes.machine, yes.tool, yes.until, yes.exact, yes.title], [card.id, world.store.id(), 'Test PC', 'run_command', card.expires, 'systemctl restart nginx', card.title]);
  assert.match(card.title, /more characters\]$/, 'even a title that had to be cut fits into the text');
  assert.equal(await refused(one, { id: card.id }), 'This needs your finger, face or PIN.');
  assert.match(await refused(one, { id: card.id, proof: finger.sign(card.sign.text.replace('nginx', 'nginy')) }), /could not prove/);
  assert.match(await refused(one, { id: card.id, proof: quiet.sign(card.sign.text) }), /not the key/);
  const first = finger.sign(card.sign.text);
  one.send({ type: 'answer', id: card.id, choice: 'once', proof: first });
  assert.equal((await asking).ok, true);

  asking = use(serious);
  ({ card } = await one.until('ask'));
  assert.match(await refused(one, { id: card.id, proof: first }), /could not prove/, 'the yes to the last card, for the same command');
  one.send({ type: 'answer', id: card.id, choice: 'no' }); // A no needs no key.
  assert.equal((await asking).ok, false);

  asking = use(serious);
  ({ card } = await two.until('ask', ({ card: { title } }) => world.parts.allow.cards()[0]?.title === title && true));
  two.send({ type: 'answer', id: world.parts.allow.cards()[0].id, choice: 'once' });
  assert.equal((await asking).ok, true, 'the iPad has no key');
});

test('where nothing but a signature is a yes, a phone that cannot sign is told what helps', async () => {
  let asking = use(signed()), card = world.parts.allow.cards()[0] ?? (await one.until('ask')).card;
  ({ card } = await one.until('ask', ({ card: { id } }) => id === world.parts.allow.cards()[0].id));
  assert.deepEqual([card.sign.must, card.sign.by, card.expires - card.at], [true, 'finger', 10 * MINUTE]);
  assert.equal(await refused(two, { id: card.id }), UPDATE);
  two.send({ type: 'phoneInfo', zone: 'Europe/London', app: 'web', version: 1, can: ['open', 'sign'] });
  assert.equal(await refused(two, { id: card.id }), 'Set up your fingerprint first.');
  one.send({ type: 'answer', id: card.id, choice: 'once', proof: finger.sign(card.sign.text) });
  assert.equal((await asking).ok, true);

  asking = use(signed({ by: 'tap' }));
  ({ card } = await one.until('ask'));
  assert.equal(await refused(one, { id: card.id }), UPDATE);
  assert.match(await refused(one, { id: card.id, proof: quietKey().sign(card.sign.text) }), /could not prove/);
  one.send({ type: 'answer', id: card.id, choice: 'once', proof: quiet.sign(card.sign.text) });
  assert.equal((await asking).ok, true);
  asking = use(signed({ by: 'tap' }));
  ({ card } = await one.until('ask'));
  assert.match(await refused(one, { id: card.id, proof: finger.sign(`${card.sign.text}.`) }), /could not prove/);
  one.send({ type: 'answer', id: card.id, choice: 'once', proof: finger.sign(card.sign.text) });
  assert.equal((await asking).ok, true, 'the finger key also counts where a tap is enough');

  // An arm checks for itself, and its text says how long the card lives.
  const { writeYes } = await import('../../shared/yes.js'), text = writeYes({ id: 'a1', hub: 'h', machine: 'pi', tool: 'run_command', nonce: 'n', until: clock.now() + 3 * MINUTE, title: 'Restart?', exact: 'reboot' });
  const seen = [];
  asking = use(signed({ id: 'a1', text, by: 'finger' }, (phone, proof) => { seen.push(phone.deviceId); return proof ? undefined : 'Not yet.'; }));
  ({ card } = await one.until('ask'));
  assert.deepEqual([card.sign, card.expires - card.at], [{ by: 'finger', must: true, id: 'a1', text }, 3 * MINUTE]);
  assert.equal(await refused(one, { id: card.id }), 'Not yet.');
  await clock.advance(3 * MINUTE);
  assert.match((await asking).text, /did not answer/);
  assert.deepEqual(seen, [one.saved.deviceId]);
});

test('a yes to a card that opens another app counts only from a phone that can open it', async () => {
  const asking = use(handed), { card } = await one.until('ask');
  assert.equal(await refused(one, { id: card.id }), UPDATE);
  two.send({ type: 'answer', id: card.id, choice: 'once', did: 'opened' });
  const { ok, did } = await asking;
  assert.deepEqual([ok, did], [true, 'opened']);
});

test('a question can offer contacts or the page of the searches, and ends when nobody needs it any more', async () => {
  const over = new AbortController(), here = { ...world.parts, run: { id: 'q1', message: { id: 'mq' } }, signal: new AbortController().signal, waiting() {} };
  const asking = world.parts.allow.question({ question: 'Which search?', pick: 'search', detail: 'About USD 0.75 for 1,000 searches.', signal: over.signal }, here), { card } = await one.until('ask');
  assert.deepEqual([card.kind, card.pick, card.detail], ['question', 'search', 'About USD 0.75 for 1,000 searches.']);
  over.abort();
  assert.equal((await asking).answered, false);
  assert.equal((await world.parts.allow.question({ question: 'Too late?', signal: over.signal }, here)).answered, false, 'and one that was over before is never shown');
  assert.deepEqual(world.parts.allow.cards(), []);
});

test('while Beeko has the mouse of a screen, a window on it can say no, but neither yes nor an answer', async () => {
  const { parts } = world, before = parts.screen, why = 'Say yes on your phone.', here = { ...parts, run: { id: 'q2', message: { id: 'mq2' } }, signal: new AbortController().signal, waiting() {} };
  parts.screen = { closed: (phone) => (phone.deviceId === two.saved.deviceId ? why : undefined) };
  try {
    const plain = { ...handed, rule: () => ({ level: 'ask', card: { about: 'command', title: 'Run?', exact: 'uptime' } }) }, first = use(plain), { card } = await two.until('ask', ({ card: { exact } }) => exact === 'uptime');
    assert.equal(await refused(two, { id: card.id }), why);
    two.send({ type: 'answer', id: card.id, choice: 'no' });
    assert.equal((await first).ok, false);
    const asking = parts.allow.question({ question: 'Which one?', options: ['A', 'B'] }, here), { card: question } = await two.until('ask', ({ card: { kind } }) => kind === 'question');
    assert.equal(await refused(two, { id: question.id, text: 'A' }), why);
    one.send({ type: 'answer', id: question.id, text: 'B' });
    assert.deepEqual([(await asking).answered, parts.allow.cards()], [true, []]);
    // The person takes the mouse, so the card about the screen closes, and the AI hears that and not something else.
    parts.screen.endedBy = () => 'The person took the mouse.';
    for (const [about, says] of [['screen', /^Not done\. The person took the mouse\.$/], ['command', /closed without an answer/]]) {
      const third = use({ ...handed, rule: () => ({ level: 'ask', card: { about, title: 'Press?', exact: about } }) });
      await two.until('ask', ({ card: { exact } }) => exact === about);
      parts.allow.close(`r${count}`);
      assert.match((await third).text, says);
    }
  } finally { parts.screen = before; }
});

// ---- Removed ----

test('removing a phone ends first what it had open, once, and its keys go with it', async () => {
  const { abilities } = await import('../src/abilities.js'), ring = abilities.find(({ name }) => name === 'ring'), heard = [], before = ring.left;
  ring.left = (parts, phone, removed) => { heard.push([phone.deviceId, removed?.name, Boolean(parts.store.device(phone.deviceId)), parts.connected().some(({ deviceId }) => deviceId === phone.deviceId)]); throw new Error('This one fails'); };
  const quietly = console.error; console.error = () => {};
  const id = two.saved.deviceId;
  one.send({ type: 'opened', proof: finger.sign(await challenge(one)) });
  one.send({ type: 'removePhone', id });
  await two.link('denied');
  assert.equal((await one.until('phones')).phones.length, 1);
  assert.deepEqual(heard, [[id, 'iPad', false, true]], 'before its line ends, and only once');
  assert.equal(world.parts.lock.list()[0].text, "Ada's Pixel removed iPad.");
  const { deviceId } = await gone();
  heard.length = 0;
  world.hub.removePhone(deviceId);
  assert.deepEqual(heard, [[deviceId, 'Three', false, false]], 'also when it was not connected');
  const later = await gone(); // As the command beeko does it on the server, in another program.
  heard.length = 0;
  new Store(world.folder).removeDevice(later.deviceId);
  await clock.advance(MINUTE);
  assert.deepEqual(heard, [[later.deviceId, 'Three', false, false]], 'and when the command beeko removed it, in another program');
  assert.equal(world.hub.removePhone('nobody'), false);
  ring.left = before; console.error = quietly;
  // What is left when the last phone goes and somebody pairs again.
  world.hub.removePhone(one.saved.deviceId);
  const fresh = await readyPhone(world, null, 'New');
  assert.equal(keysOf(fresh), undefined);
});
async function gone() { const three = await readyPhone(world, null, 'Three'); three.close(); while (world.parts.connected().some(({ deviceId }) => deviceId === three.saved.deviceId)) await new Promise((resolve) => setTimeout(resolve, 5)); return three.saved; }

test('a phone that is removed takes with it what it had asked for: its card, its reply, and what it wrote after it', async () => {
  const ai = await fakeAI(), hub = await startHub({ platform: fakePlatform({ run: realRun }) }), owner = await readyPhone(hub, ai, 'Owner');
  const idle = async () => { while (hub.parts.runs.view().busy) await new Promise((resolve) => setTimeout(resolve, 5)); };
  const remove = async ({ saved }) => { owner.send({ type: 'removePhone', id: saved.deviceId }); await idle(); };
  const first = await readyPhone(hub, null, 'First');
  ai.script = [{ calls: [['run_command', { why: 'Look', command: 'whoami' }]] }];
  first.say('Run');
  await owner.until('ask');
  await remove(first);
  assert.deepEqual([hub.parts.allow.cards(), ai.calls.length], [[], 1]);
  assert.equal((await owner.until('done')).message.status, 'stopped');

  const second = await readyPhone(hub, null, 'Second');
  ai.script = [{ text: 'I am still', hold: true }, { text: 'Hello.' }];
  second.say('Tell me something long');
  await owner.until('delta');
  const later = second.say('And then this');
  await owner.until('message', ({ message }) => message.id === later && message.state === 'waiting');
  await remove(second);
  assert.equal((await owner.until('message', ({ message }) => message.id === later)).message.state, undefined, 'it does not wait any more');
  assert.deepEqual([ai.calls.length, hub.log.waiting()], [2, []]);
  owner.say('Hi');
  assert.equal((await owner.until('done', ({ message }) => !message.status)).message.text, 'Hello.');
  hub.close(); ai.close();
});

test('the address for a browser from outside', async () => {
  assert.equal(world.parts.back('/connected'), null);
  const { Hub } = await import('../src/server.js'), hub = new Hub({ store: world.store, name: 'x', appFolder: '.', url: 'https://beeko.example.com' });
  assert.equal(hub.parts.back('/connected'), 'https://beeko.example.com/connected');
  hub.close();
});
