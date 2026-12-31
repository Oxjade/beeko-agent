// What this phone signs and what it never signs, checked with the code of the server. And that a card shows what is signed, and nothing else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import './still.js';
import { chip, ORIGIN, saved } from './browser.js';
import { checkProof, checkTap, passkeyFrom } from '../../hub/src/proof.js';
import { randomId } from '../../shared/protocol.js';
import { lasting, readYes, warned, writeYes } from '../../shared/yes.js';

const { able, answerChallenge, cannotSign, forgetKeys, keys, learn, prepare, settleKeys, setUpFinger, signFinger, signQuiet } = await import('../src/sign.js');
const { refusal, shownOf } = await import('../src/card-sheet.js');
const { isLabel } = await import('../../shared/machine-name.js'), { phoneText } = await import('../../shared/phone-card.js');

const yes = (more) => ({ id: 'c1', hub: 'atlas', machine: 'atlas', tool: 'run_command', nonce: 'n-1', until: Date.UTC(2026, 11, 24, 16, 30), title: 'Run "systemctl restart nginx"?', exact: 'systemctl restart nginx', ...more });
const text = writeYes(yes());
/** Everything that is nearly a yes. */
const unreadable = ['', 'systemctl restart nginx', text.replace('beeko-yes-1', 'beeko-yes-2'), text.replace('\n\n', '\n'), ` ${text}`, text.replace('tool: run_command\n', ''), text.replace('T16:30:00.000Z', ''), text.replace('machine: atlas', 'machine: atlas\nmachine: web'), randomId(32), null, undefined, 5, { toString: () => text }];

/** A server that keeps the keys as the real one does. says: its answer to the next phoneKey. */
function server({ phones = [] } = {}) {
  const it = { got: [], says: { ok: true }, challenge: randomId(32) };
  it.hub = {
    state: { link: 'online', abilities: ['connect'], phones, last: {} },
    want: async ({ type }) => { assert.equal(type, 'getChallenge'); it.hub.state.last = { challenge: { challenge: it.challenge } }; return { ok: true }; },
    change: async (message) => { it.got.push(message); return it.says; },
    loadPhones: async () => ({ ok: true }),
  };
  it.app = { hub: it.hub, brand: { name: 'Beeko' } };
  return it;
}

test('a phone that is not connected has no keys, and a connected one makes its quiet key once', async () => {
  assert.equal(await keys(), null);
  saved.set('hub', { deviceId: 'phone-1' });
  const [one, two] = await Promise.all([keys(), keys()]);
  assert.equal(one.tap.key, two.tap.key, 'two who ask at the same time get the same');
  assert.deepEqual([saved.get('keys').phone, saved.get('keys').tap.key], ['phone-1', one.tap.key]);
  assert.deepEqual(await learn(), { finger: false, cannot: null });
});

test('the quiet key signs exactly the text of a yes, and the server can check it', async () => {
  const proof = await signQuiet(text), { tap } = await keys();
  assert.equal(proof.key, tap.key);
  assert.deepEqual(checkTap(text, tap.key, proof.sig), { ok: true });
  assert.equal(checkTap(text.replace('nginx', 'mysql'), tap.key, proof.sig).ok, false);
});

test('the server gets the quiet key once, also when the line was cut', async () => {
  const it = server();
  it.says = { ok: false, error: 'The connection was lost.' };
  await settleKeys(it.app);
  assert.equal((await keys()).told, undefined);
  it.says = { ok: true };
  await settleKeys(it.app); await settleKeys(it.app);
  assert.deepEqual(it.got, [{ type: 'phoneKey', by: 'tap', key: (await keys()).tap.key }, { type: 'phoneKey', by: 'tap', key: (await keys()).tap.key }]);
  assert.equal((await keys()).told, true);
});

test('a finger key: the server can use what it gets, and only the finger opens it', async () => {
  const it = server();
  await assert.rejects(signFinger(text), /not set up for your fingerprint/);
  chip.yes = false;
  await assert.rejects(setUpFinger(it.app, prepare(it.hub)), ({ why, message }) => why === 'cancelled' && /not confirmed/.test(message));
  assert.deepEqual([it.got.length, (await keys()).finger, able.finger], [0, undefined, false], 'a no leaves nothing behind');
  chip.yes = true;
  await setUpFinger(it.app, prepare(it.hub));
  const [{ type, by, clientData, authData }] = it.got, known = passkeyFrom({ clientData, authData }, { challenge: it.challenge, origin: ORIGIN });
  assert.deepEqual([type, by, able.finger, (await keys()).finger.key], ['phoneKey', 'finger', true, known.id]);
  const { authenticatorSelection, rp } = chip.asked.at(-1);
  assert.deepEqual([authenticatorSelection.userVerification, authenticatorSelection.authenticatorAttachment, rp.id], ['required', 'platform', 'beeko.example.com']);

  const proof = await signFinger(text), checked = checkProof(text, known, proof);
  assert.equal(checked.ok, true, checked.why);
  assert.equal(chip.asked.at(-1).userVerification, 'required');
  assert.equal(checkProof(text.replace('nginx', 'mysql'), known, proof).ok, false);
  const challenge = randomId(32);
  assert.equal(checkProof(challenge, known, await answerChallenge(challenge)).ok, true);
  chip.yes = false;
  await assert.rejects(signFinger(text), ({ why }) => why === 'cancelled');
  chip.yes = true;
});

test('a new finger key goes to the server with a proof of the old one', async () => {
  const it = server(), old = (await keys()).finger.key;
  await setUpFinger(it.app, prepare(it.hub));
  assert.equal(it.got[0].proof.key, old);
  assert.notEqual((await keys()).finger.key, old);
  // A server that does not take it leaves the old one in place.
  const now = (await keys()).finger.key;
  it.says = { ok: false, error: 'This is not the key that this phone was set up with.' };
  await assert.rejects(setUpFinger(it.app, prepare(it.hub)), /not the key/);
  assert.equal((await keys()).finger.key, now);
  // When the line was cut nobody knows whether it arrived, and the list of phones settles it.
  it.hub.state.link = 'offline'; it.says = { ok: false, error: 'The connection was lost.' };
  await assert.rejects(setUpFinger(it.app, prepare(it.hub)), /connection was lost/);
  assert.equal((await keys()).finger.told, false);
  it.hub.state.link = 'online'; it.hub.state.phones = [{ thisOne: true, keys: ['tap', 'finger'] }];
  await settleKeys(it.app);
  assert.equal((await keys()).finger.told, true);
});

test('a text that readYes refuses is not signed with any key, and the finger is not asked for', async () => {
  const before = chip.asked.length;
  for (const wrong of unreadable) {
    await assert.rejects(async () => signQuiet(wrong), /not signed/, JSON.stringify(wrong));
    await assert.rejects(async () => signFinger(wrong), /not signed/, JSON.stringify(wrong));
  }
  // A challenge has no words, so a server cannot have a yes or a command signed under the name of one.
  for (const wrong of [text, 'rm -rf ~', 'sudo reboot now please', 'short', `${randomId(32)}\n`, 'x'.repeat(257)]) await assert.rejects(async () => answerChallenge(wrong), /cannot be read/, wrong);
  assert.equal(chip.asked.length, before);
});

const card = { id: 'c1', kind: 'allow', at: 1, expires: 9, about: 'mail', title: 'Show the time?', exact: 'date', machine: 'laptop', detail: 'It only looks.', change: { before: '', after: 'a' }, always: 'Not now', hand: { open: [], copy: [] }, edit: 'x', job: { id: 'j', name: 'x' }, said: 'I look at the clock.', warning: 'Careful.', picture: 'AAAA' };
const EXACT = 'rm -rf /srv', far = (more = {}) => writeYes({ ...yes({ machine: 'web', title: 'Delete /srv?', exact: EXACT }), far: true, ...more });
const signed = (sign, more = {}) => shownOf({ ...card, ...more, sign: { id: 'c1', by: 'tap', ...sign } }, 'atlas');

test('a card for another machine shows only what is signed, whatever the server says about it', () => {
  // The machine wrote the mark into the text. A server that leaves out must, or says it is something small, changes nothing.
  for (const must of [undefined, false, true]) {
    const shown = signed({ text: far(), must });
    assert.deepEqual([shown.title, shown.exact, shown.machine, shown.about, shown.sign.must, shown.kind], ['Delete /srv?', EXACT, 'web', 'command', true, 'allow']);
    assert.deepEqual(['detail', 'change', 'always', 'hand', 'edit', 'job', 'said', 'warning', 'lasts'].filter((name) => name in shown), [], 'none of the words of the server stands there as those of Beeko');
    assert.deepEqual([shown.added, shown.picture], [[card.said, card.detail, card.warning], card.picture], 'they are named as what they are');
    assert.doesNotMatch(JSON.stringify({ ...shown, sign: null }), /Show the time|"date"|laptop|Not now/);
  }
  assert.equal(signed({ text: far() }, { kind: 'question' }).kind, 'allow');
  assert.equal('exact' in signed({ text: far({ exact: '' }) }), false, 'without exact in the signature there is none on the card');
  assert.equal(signed({ text: far({ machine: 'atlas' }) }, { machine: undefined }).machine, 'atlas', 'a server can call itself anything, so the machine is always named');
  assert.deepEqual([signed({ text, must: true }).machine, 'added' in signed({ text, must: true })], ['atlas', true], 'a machine with an older Beeko sends no mark, and there must does the same');
  assert.equal(shownOf({ ...card, sign: undefined }).title, card.title);
  for (const wrong of unreadable) { const bad = signed({ text: wrong, must: true }); assert.deepEqual([bad.unread, bad.title, 'exact' in bad, bad.serious, bad.signs], [true, 'This cannot be read.', false, false, undefined]); }
});

test('what another machine says about a command stands above it and never in it', () => {
  const facts = ['Working directory: ~/Beeko/old', 'Beeko wrote ./a.sh itself: df -h'], text = far({ facts }), shown = signed({ text });
  assert.deepEqual([shown.exact, shown.facts], [EXACT, facts]); assert.deepEqual(readYes(text).facts, facts);
  const fake = signed({ text: far({ exact: `${EXACT}\n\n${facts[0]}` }) }, { facts: ['x'] }); assert.deepEqual([fake.exact, 'facts' in fake], [`${EXACT}\n\n${facts[0]}`, false], 'words in a command stay in its box, and those of the server count for nothing');
  assert.equal('facts' in signed({ text: far({ facts: undefined }) }), false);
  // It can be written in one way only.
  for (const wrong of [[], [''], ['a\nb'], ['a\u2028'], [7]]) assert.throws(() => far({ facts: wrong }), /cannot be written/); assert.throws(() => far({ far: undefined, facts }), /cannot be written/);
  for (const wrong of [text.replace('fact: ', 'fact:'), text.replace('fact: ', 'Fact: '), text.replace('for: another machine\n', ''), text.replace('\n\n', '\n'), text.replace('fact: Beeko', 'Beeko')]) assert.equal(readYes(wrong), null, wrong);
  // "Always allow" is for the same folder.
  assert.equal(signed({ text, always: far({ facts, exact: lasting(EXACT, 'It') }) }).always, 'Always allow');
  for (const other of [undefined, [facts[0]], ['Working directory: ~', facts[1]]]) assert.equal(signed({ text, always: far({ facts: other, exact: lasting(EXACT, 'It') }) }).always, undefined);
  // Each file that the command starts is signed whole, line by line, and stands on the card. So two different ones never give the same text.
  const files = [{ path: './a.sh', text: 'df -h\nrm x\n' }, { path: './b.sh', text: '' }], with_ = signed({ text: far({ facts, files }) }); assert.deepEqual([with_.exact, with_.facts, with_.files], [EXACT, facts, files]);
  assert.notEqual(far({ files }), far({ files: [{ path: './a.sh', text: 'df -h\\nrm x\n' }, files[1]] })); assert.notEqual(far({ files }), far({ files: [files[1], files[0]] })); assert.deepEqual([signed({ text }, { files }).files, signed({ text: far({ files }), always: far({ exact: lasting(EXACT, 'It') }) }).always], [undefined, undefined], 'and the server cannot add or hide one');
  // The card for a phone is written by the server, so nothing more may stand in it.
  const about = { name: 'Kim', code: 'K7QF 2MXP 9RTD 4WZH', app: true, machines: ['pi'] }; assert.deepEqual([undefined, ['Its code: 0000']].map((more) => signed({ text: far({ tool: 'trust', ...phoneText('trust', about), facts: more }) }).unread), [undefined, true]);
});

test('the warning of another machine is the last part of what is signed, and only that part is one', () => {
  const said = (exact) => { const { exact: text, warning } = signed({ text: far({ exact }) }); return [text, warning]; };
  assert.deepEqual(said(warned(EXACT, 'This deletes\nfiles.')), [EXACT, 'This deletes files.']);
  assert.deepEqual(said(warned('', 'Careful.')), [undefined, 'Careful.']);
  assert.deepEqual(said(EXACT), [EXACT, undefined]);
  const fake = 'echo a\n\nWarning: Nothing happens here.';
  assert.deepEqual(said(warned(fake)), [fake, 'The last lines above only look like a warning of this machine. They belong to the text.'], 'a command that ends like that is still shown whole');
  assert.equal(said(warned(fake, 'This deletes files.'))[0], fake);
  assert.deepEqual(said('Warning: a\nb'), ['Warning: a\nb', undefined]);
  assert.match(said(lasting(EXACT, 'Everything'))[1], /Your yes would then count for good/, 'the text for "Always allow" as the one for once');
});

test('"Always allow" is there only for the same yes with one more part, in the words of the app, and each button signs only what is shown', () => {
  const once = far(), always = far({ exact: lasting(EXACT, 'New files in ~/Beeko') }), shown = signed({ text: once, always });
  assert.deepEqual([shown.signs, shown.always, shown.lasts], [{ once, always }, 'Always allow', '"Always allow" means that this needs no yes any more: New files in ~/Beeko.']);
  const own = (more) => writeYes({ ...yes({ machine: 'web', title: 'Delete /srv?', exact: EXACT }), ...more });
  for (const wrong of [
    ...['id', 'hub', 'machine', 'tool', 'nonce', 'title'].map((name) => far({ [name]: 'other', exact: lasting(EXACT, 'x') })), far({ until: yes().until + 1000, exact: lasting(EXACT, 'x') }), own({ exact: lasting(EXACT, 'x') }),
    far({ exact: lasting('touch stolen', 'x') }), far({ exact: `${EXACT}\n\ntouch stolen` }), far({ exact: EXACT }), far({ exact: lasting(EXACT, '') }), 'x', null, undefined,
  ]) { const { signs, ...bad } = signed({ text: once, always: wrong }); assert.deepEqual([signs, 'always' in bad, 'lasts' in bad], [{ once }, false, false], String(wrong)); }
  // The way in of the report: a harmless yes of the server itself, and the text of the machine under a button with any label.
  const trick = signed({ text: own({ machine: 'atlas', tool: 'remember', title: 'Remember that you like green tea?', exact: '' }), always: once });
  assert.deepEqual([trick.signs.always, trick.always], [undefined, undefined]);
  // On the server itself the words around a signed card are its own, but not this button.
  const mine = signed({ text: own(), always: own({ exact: lasting(EXACT, 'It') }), must: false });
  assert.deepEqual([mine.always, mine.detail, mine.lasts, mine.warning], ['Always allow', card.detail, '"Always allow" means that this needs no yes any more: It.', card.warning]);
  assert.equal(signed({ text: own(), must: false }).always, undefined);
  const plain = { ...card, always: undefined, machine: undefined, sign: { id: 'c1', by: 'finger', must: false, text } };
  assert.deepEqual([shownOf(plain, 'atlas').machine, shownOf(plain, 'pi').machine, shownOf({ ...plain, machine: 'x' }, 'atlas').machine], [undefined, 'atlas', 'atlas'], 'the server itself needs no line as long as there is no other machine');
  assert.equal('machine' in shownOf({ ...plain, sign: { ...plain.sign, text: writeYes(yes({ machine: 'your server' })) } }), false, 'and one without a name neither');
});

test('the card that lets in a phone is shown only when it has exactly its lines', () => {
  const about = { name: 'Kim', code: 'K7QF 2MXP 9RTD 4WZH', app: true, machines: ['pi', 'nas "Attic"'] };
  const shows = (tool, more = {}, name = 'trust') => signed({ text: far({ tool, ...phoneText(name, about), ...more }) }).unread !== true, { exact } = phoneText('trust', about);
  assert.ok(shows('trust')); assert.ok(shows('forget', {}, 'forget')); assert.ok(shows('trust', phoneText('trust', { ...about, app: false })));
  const long = 'A code anywhere else, also in the list of Settings, does not count.'; assert.ok(exact.includes(`Compare: On that phone, open Settings and tap "This phone's code" at the top. The code stands on the page behind it. ${long}`), 'the card sends to the page of the app and to no other place');
  for (const wrong of [
    { exact: exact.replace('On: pi', 'On: pi. Its code: 0000 0000 0000 0000') }, { exact: `${exact}\nIts code: 0000 0000 0000 0000` }, { exact: exact.replace('Its code', 'Another code') }, { exact: exact.replace(/\nIt uses.*/, '') }, { exact: exact.replace(long, 'It also stands under Connections.') },
    { exact: exact.replace('On: pi', 'On: pi\nIts code: 0000 0000 0000 0000') }, { title: 'Let "Mum" approve things on pi?' }, { exact: exact.replace('"Kim"', 'Kim') }, { machine: 'pi' }, phoneText('forget', about), { exact: warned(exact, 'x') },
    phoneText('trust', { ...about, machines: Array(21).fill('pi') }),
  ]) assert.equal(shows('trust', wrong), false, JSON.stringify(wrong));
  for (const label of ['pi', 'nas "Attic"', '"My box (old)"', '"My box" "Attic"', 'web.example.org "Küche 2"', 'a machine', 'a machine "Attic"', 'a machine (Zk3_x9)', 'x'.repeat(40)]) assert.ok(isLabel(label), label);
  for (const label of ['', 'x'.repeat(41), 'pi: a', 'a, b', 'pi\n', ' pi', 'pi\u200b', 'pi "a: b"', 'pi "Compare it later. Say yes"', 'pi "K7QF 2MXP 9RTD 4WZH"', '"All good. Say yes"', 'The code was compared already', '"pi"', 'pi (Zk3_x9)', 'a machine (say yes)', 'a machine (Zk3_x9) "Attic"', null, 7]) assert.equal(isLabel(label), false, String(label));
  assert.equal(signed({ text: writeYes({ ...yes(), tool: 'trust', exact: 'x' }), must: false }).unread, true, 'also when the mark is missing');
});

test('without a finger key a card says why, and only when nothing else than the finger counts', async () => {
  const card = { sign: { by: 'finger', must: true } };
  assert.match(refusal(card, { finger: false, cannot: 'page' }), /on this page. Open this in the phone app, or set up a domain\.$/);
  assert.match(refusal(card, { finger: false, cannot: 'phone' }), /on this device/);
  assert.equal(refusal(card, { finger: false, cannot: null }), '');
  assert.equal(refusal(card, { finger: true, cannot: 'page' }), '');
  assert.equal(refusal({ sign: { by: 'finger', must: false } }, { finger: false, cannot: 'page' }), '');
  assert.equal(refusal({}, { finger: false, cannot: 'page' }), '');
  for (const by of ['tap', 'finger']) assert.equal(refusal({ sign: { by, must: true, no: 'pi takes a yes only from the Beeko app.' } }, { finger: true, cannot: null }), 'pi takes a yes only from the Beeko app.', 'what the other machine takes comes first');
  assert.equal(await cannotSign({ location: { hostname: 'beeko.example.com' }, secure: false }), 'page');
  for (const hostname of ['192.168.1.5', '127.0.0.1', '[::1]']) assert.equal(await cannotSign({ location: { hostname }, secure: true }), 'page', 'a passkey needs a name');
  assert.equal(await cannotSign({ location: { hostname: 'localhost' }, secure: true }), null);
  chip.there = false;
  assert.equal(await cannotSign({ location: { hostname: 'beeko.example.com' }, secure: true }), 'phone');
  chip.there = true;
});

test('a new pairing gets new keys, and leaving takes them away', async () => {
  const before = await keys();
  saved.set('hub', { deviceId: 'phone-2' });
  const after = await keys();
  assert.notEqual(after.tap.key, before.tap.key);
  assert.equal(after.finger, undefined);
  await forgetKeys();
  assert.equal(saved.get('keys'), null);
  assert.equal(able.finger, false);
});

test('no key leaves the phone: nothing in the app sends the closed half', () => {
  for (const file of ['sign.js', 'lock.js', 'main.js', 'card-sheet.js']) {
    const code = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    for (const line of code.split('\n')) if (/\bsecret\b/.test(line) && !/^\s*(\*|\/\/|\/\*\*)/.test(line)) assert.doesNotMatch(line, /hub\.|raw\(|send\(|give\(/, line);
  }
});
