// What the app makes of every message, and that no words get lost.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BROKEN, conversation, createHub, empty, reduce } from '../src/hub.js';
import { names } from '../../shared/from-hub/index.js';
import { checkFromPhone } from '../../shared/from-phone.js';
import { MAX_TEXT, toBase64, VERSION } from '../../shared/protocol.js';
import { checkToPhone, TYPES } from './shapes.js';

const settings = { baseUrl: 'https://api.example.com', model: 'one', ready: true, thinking: false, tools: 'native', images: false, local: false, zone: 'UTC', home: null, quiet: null, checkIn: [], names: { person: 'Ada', beeko: 'Beeko' }, webSearch: false };
const ready = (more = {}) => ({ type: 'ready', version: VERSION, hubName: 'atlas', settings, history: [], more: false, busy: false, status: null, cards: [], jobs: [], upcoming: [], ...more });
const user = (id, text = 'Hi', more) => ({ id, role: 'user', text, at: 1, ...more }), beeko = (id, text = '', more) => ({ id, role: 'assistant', text, at: 2, ...more });
const card = (id, more) => ({ id, kind: 'allow', at: 5, messageId: 'a1', title: 'Send a.txt?', expires: 99, ...more });
const job = { id: 'j1', kind: 'reminder', name: 'Tea', what: 'make tea', words: 'Every day at 16:00', on: true, running: false, next: 9 };
const tried = new Set();
/** Plays messages, and checks that each is one the server could send. */
const play = (messages, state = empty, when) => messages.reduce((now, message) => { checkToPhone(message); tried.add(message.type); return reduce(now, message, when); }, state);

test('a whole reply, from the first word to the end', () => {
  let state = play([ready(), { type: 'message', message: user('u1') }, { type: 'message', message: beeko('a1') }]);
  assert.deepEqual([state.busy, state.reply, state.status.verb], [true, 'a1', 'thinking']);
  const step = { id: 's1', verb: 'reading', text: 'Reading a.txt', state: 'open', at: 3 };
  state = play([
    { type: 'delta', id: 'a1', text: 'Let me ' }, { type: 'delta', id: 'a1', text: 'look.' }, { type: 'aside', id: 'a1', step: { id: 's0', verb: 'thinking', text: 'Let me look.', state: 'done', at: 3 } },
    { type: 'status', id: 'a1', verb: 'reading', text: 'a.txt' }, { type: 'step', id: 'a1', step }, { type: 'step', id: 'a1', step: { ...step, state: 'done', ended: 4 } },
    { type: 'plan', id: 'a1', steps: [{ text: 'Read', state: 'doing', started: 1 }] }, { type: 'file', id: 'a1', file: { id: 'f1', name: 'a.txt', type: 'text/plain', size: 3, until: 9 } }, { type: 'delta', id: 'a1', text: 'Done.' },
  ], state);
  const reply = state.messages[1];
  assert.equal(reply.text, 'Done.', 'the words before a step went into the step');
  assert.deepEqual(reply.steps.map(({ id, state: how }) => [id, how]), [['s0', 'done'], ['s1', 'done']]);
  assert.equal(reply.files[0].name, 'a.txt'); assert.equal(reply.plan[0].state, 'doing'); assert.deepEqual(state.status, { id: 'a1', verb: 'reading', text: 'a.txt' });
  state = play([{ type: 'done', message: beeko('a1', 'Done.') }], state);
  assert.deepEqual([state.busy, state.reply, state.status, state.messages.length], [false, null, null, 2]);
  assert.equal(state.messages[1].steps, undefined, 'the finished message replaces the open one');
});

test('the phone knows how far its clock is from that of the server', () => {
  const sent = play([ready({ now: 1_000 })], empty, { at: 5_000 });
  assert.equal(sent.ahead, 4_000); assert.equal(play([ready()], empty, { at: 5_000 }).ahead, 0, 'an older server says nothing of its clock');
});

test('words before a step stay whole, also when the server cuts them short', () => {
  const long = 'I look at the files one after the other. '.repeat(8), step = { id: 's0', verb: 'thinking', text: long.slice(0, 160), state: 'done', at: 3 };
  let state = play([ready(), { type: 'message', message: user('u1') }, { type: 'message', message: beeko('a1') }, { type: 'delta', id: 'a1', text: long }, { type: 'aside', id: 'a1', step }]);
  assert.equal(state.messages[1].steps[0].text, long);
  state = play([{ type: 'done', message: beeko('a1', 'Done.', { steps: [step] }) }], state);
  assert.equal(state.messages[1].steps[0].text, long);
  assert.equal(play([{ type: 'done', message: beeko('a1', 'Done.', { steps: [step] }) }]).messages[0].steps[0].text, step.text, 'after a new start there is only what the server has');
});

test('the facts a reply used and its check stay with the reply', () => {
  const open = play([ready(), { type: 'message', message: user('u1') }, { type: 'message', message: beeko('a1') }]), facts = [{ id: 'f1', text: 'Is vegetarian' }];
  let state = play([{ type: 'check', id: 'a1', check: { state: 'open', text: 'Looking at what I did.', looked: [] } }, { type: 'used', id: 'a1', facts: [] }, { type: 'used', id: 'a1', facts }], open);
  assert.deepEqual([state.messages[1].used, state.messages[1].check.state, state.busy], [facts, 'open', true]);
  state = play([{ type: 'check', id: 'a1', check: { state: 'done', text: 'All of it is there.', looked: ['report.txt is there, 2 KB'] } }], state);
  assert.deepEqual(state.messages[1].check.looked, ['report.txt is there, 2 KB'], 'the last one counts');
  assert.deepEqual(state.messages[1].used, facts);
  for (const lost of [{ type: 'used', id: 'gone', facts }, { type: 'check', id: 'gone', check: { state: 'done', text: 'Fine.', looked: [] } }]) assert.equal(play([lost], state), state);
});

test('something Beeko says by itself does not end the reply', () => {
  const open = play([ready(), { type: 'message', message: beeko('a1') }]), said = beeko('r1', 'Time for tea.', { from: { job: 'j1', name: 'Tea' } });
  let state = play([{ type: 'message', message: said }], open);
  assert.equal(state.reply, 'a1');
  state = play([{ type: 'done', message: said }], state);
  assert.deepEqual([state.busy, state.reply, state.messages.length], [true, 'a1', 2]);
});

test('repeated messages, and ones for a reply that is gone, change nothing', () => {
  const state = play([ready(), { type: 'message', message: user('u1') }]);
  assert.equal(play([{ type: 'message', message: user('u1') }], state).messages.length, 1);
  for (const lost of [{ type: 'delta', id: 'gone', text: 'x' }, { type: 'aside', id: 'gone' }, { type: 'plan', id: 'gone', steps: [] }]) assert.equal(play([lost], state), state);
  assert.equal(reduce(state, { type: 'from-the-future', x: 1 }), state);
  const once = play([{ type: 'ask', card: card('c1') }, { type: 'ask', card: card('c1') }], state);
  assert.equal(once.cards.length, 1);
  assert.equal(play([{ type: 'asked', id: 'c1', outcome: 'once' }, { type: 'asked', id: 'c1', outcome: 'closed' }], once).cards.length, 0);
  const waits = play([{ type: 'status', id: 'a1', verb: 'waiting' }], once), other = play([{ type: 'ask', card: card('c2', { messageId: 'a1' }) }], waits);
  assert.deepEqual([waits.status?.verb, play([{ type: 'asked', id: 'c1', outcome: 'once' }], waits).status?.verb, play([{ type: 'asked', id: 'c1', outcome: 'once' }], other).status?.verb], ['waiting', 'thinking', 'waiting'], 'nobody is waited for once all is answered');
});

test('waiting messages lose their mark when Beeko has read them', () => {
  const state = play([ready(), { type: 'message', message: user('u1', 'Hi', { state: 'waiting' }) }, { type: 'message', message: user('u2', 'Oh', { state: 'waiting' }) }, { type: 'seen', ids: ['u1'] }]);
  assert.deepEqual(state.messages.map((message) => message.state), [undefined, 'waiting']);
});

test('cards of the chat come before those of schedules, each oldest first', () => {
  const state = play([ready(), { type: 'ask', card: card('job', { at: 1, messageId: undefined, job: { id: 'j1', name: 'Tea' } }) }, { type: 'ask', card: card('late', { at: 9 }) }, { type: 'ask', card: card('early', { at: 4 }) }]);
  assert.deepEqual(state.cards.map(({ id }) => id), ['early', 'late', 'job']);
  assert.deepEqual(play([{ type: 'cleared' }], state).cards.map(({ id }) => id), ['job'], 'clearing the chat leaves the schedules alone');
});

test('older messages stay when the connection comes back', () => {
  let state = play([ready({ history: [user('m3'), beeko('m4', 'x')], more: true }), { type: 'history', messages: [user('m1'), beeko('m2', 'x')], more: false }]);
  assert.deepEqual(state.messages.map(({ id }) => id), ['m1', 'm2', 'm3', 'm4']);
  state = play([ready({ history: [user('m3'), beeko('m4', 'x'), user('m5')], more: true })], state);
  assert.deepEqual([state.messages.map(({ id }) => id), state.more], [['m1', 'm2', 'm3', 'm4', 'm5'], false]);
  state = play([ready({ history: [user('m9')], more: true })], state);
  assert.deepEqual([state.messages.map(({ id }) => id), state.more], [['m9'], true], 'with a hole in between, only the new list counts');
  state = play([ready({ history: [user('m9'), beeko('a1', 'Half')], busy: true, status: { id: 'a1', verb: 'writing' }, cards: [card('c1')] })], state);
  assert.deepEqual([state.busy, state.reply, state.status.verb, state.cards.length], [true, 'a1', 'writing', 1]);
});

test('lists, settings and errors', () => {
  const facts = [{ id: 'f1', file: 'you', date: '2026-05-01', text: 'Likes tea', when: [] }];
  let state = play([
    ready(), { type: 'memory', facts, full: true, changed: { id: 'f1', how: 'saved', text: 'Likes tea', undo: 'x1' } }, { type: 'jobs', jobs: [job], upcoming: [{ id: 'j1', at: 9, text: 'Tea' }], changed: { id: 'j1', undo: 'x2' } },
    { type: 'phones', phones: [] }, { type: 'allowed', entries: [] }, { type: 'skills', skills: [] }, { type: 'settingsError', about: 'model', error: 'No.' },
  ], empty, { at: 7 });
  assert.deepEqual(state.changes, [{ about: 'memory', id: 'f1', how: 'saved', text: 'Likes tea', undo: 'x1', at: 7, mine: false }, { about: 'job', how: 'saved', text: 'Tea', when: job.words, id: 'j1', undo: 'x2', at: 7, mine: false }]);
  assert.deepEqual([state.memory, state.settingsError.error, state.phones, state.upcoming.length], [{ facts, full: true }, 'No.', [], 1]);
  assert.equal(play([ready(), { type: 'jobs', jobs: [{ ...job, order: { when: 'x', does: 'x', may: [], asks: 'x', tells: 'x', ends: 'x', since: 1, runs: [] } }], upcoming: [], changed: { id: 'j1' } }]).changes.at(-1).order, true, 'a standing order is no schedule');
  state = play([{ type: 'settings', settings }, { type: 'jobs', jobs: [], upcoming: [], changed: { id: 'j1' } }], state);
  assert.deepEqual([state.settingsError, state.changes.at(-1).how, state.changes.at(-1).text], [null, 'forgotten', 'Tea']);
  state = play([{ type: 'filePart', id: 'f', from: 0, data: toBase64(new Uint8Array(100)), last: false }], state);
  assert.deepEqual(state.files.f, { have: 100, last: false });
  assert.equal(play([{ type: 'filePart', id: 'f', from: 100, error: 'Gone.' }], state).files.f.error, 'Gone.');
});

/** A pretend connection that writes down what is sent. */
function line({ online = true, ...more } = {}) {
  const sent = [], kept = [];
  const hub = createHub({ lang: 'en', keep: (name, value) => kept.push([name, value]), ...more });
  const it = { hub, sent, kept, online, hear: null, link: null };
  it.connect = (saved) => hub.connect((onLink, onMessage) => { it.link = onLink; it.hear = onMessage; return { send: (message) => { if (it.online) { assert.ok(checkFromPhone(message)?.message, JSON.stringify(message)); sent.push(message); } return it.online; }, wake() {}, close() {} }; }, saved);
  it.connect();
  return it;
}

test('a message is shown at once and goes out again until the server has it', () => {
  const it = line({ online: false });
  it.link('offline');
  assert.ok(it.hub.say('Hello').ok);
  assert.deepEqual(conversation(it.hub.state).map(({ text, state }) => [text, state]), [['Hello', 'kept']]);
  assert.equal(it.kept.at(-1)[1][0].text, 'Hello', 'it is saved for a restart of the app');
  it.online = true;
  it.hear(ready());
  assert.deepEqual(it.sent.map(({ type }) => type), ['phoneInfo', 'send']);
  assert.equal(conversation(it.hub.state)[0].state, 'sending');
  const { id } = it.sent[1];
  it.hear(ready()); // The connection broke before the answer: the same id again counts once.
  assert.equal(it.sent.at(-1).id, id);
  it.hear({ type: 'message', message: user(id, 'Hello') });
  assert.deepEqual([it.hub.state.kept, conversation(it.hub.state).length], [[], 1]);
  it.hub.say('One'); it.hear(ready({ history: [user(it.sent.at(-1).id, 'One')] }));
  assert.equal(it.hub.state.kept.length, 0, 'the history shows that it arrived');
});

test('a message that is turned down gives its words back', () => {
  const it = line();
  it.hear(ready());
  const { id } = it.hub.say('Do it');
  it.hear({ type: 'refused', id, about: 'send', error: 'Choose an AI service first.' });
  tried.add('refused');
  assert.deepEqual([it.hub.state.refused, it.hub.state.kept], [{ id, error: 'Choose an AI service first.', about: 'send', text: 'Do it' }, []]);
  assert.equal(it.hub.say('   ').ok, false);
  assert.match(it.hub.say('x'.repeat(MAX_TEXT + 1)).error, /too long/);
  assert.equal(it.hub.state.kept.length, 0);
});

test('messages kept by an earlier start of the app are sent', () => {
  const it = line();
  it.connect({ kept: [{ id: 'old', text: 'From before', at: 1 }], hubName: 'atlas' });
  assert.equal(it.hub.state.hubName, 'atlas');
  it.hear(ready());
  assert.deepEqual(it.sent.at(-1), { type: 'send', id: 'old', text: 'From before' });
});

test('actions say how they went', async () => {
  const it = line();
  it.hear(ready());
  const model = it.hub.setModel({ baseUrl: 'https://api.example.com', model: 'one', key: 'bad' });
  it.hear({ type: 'settingsError', about: 'model', error: 'Wrong key.' });
  assert.deepEqual(await model, { ok: false, error: 'Wrong key.' });
  const gone = it.hub.answer('c1', { choice: 'once' });
  it.hear({ type: 'refused', id: 'c1', about: 'answer', error: 'Too late.' });
  assert.deepEqual(await gone, { ok: false, error: 'Too late.', theirs: true }, 'and whose words these are');
  const answer = it.hub.answer('c2', { choice: 'always' });
  it.hear({ type: 'asked', id: 'other', outcome: 'no' }); it.hear({ type: 'asked', id: 'c2', outcome: 'always' });
  assert.deepEqual(await answer, { ok: true, outcome: 'always' });
  const no = it.hub.answer('c3', { choice: 'no', more: true });
  assert.deepEqual(it.sent.at(-1), { type: 'answer', id: 'c3', choice: 'no', more: true });
  it.hear({ type: 'asked', id: 'c3', outcome: 'no' });
  assert.deepEqual(await no, { ok: true, outcome: 'no' });
  const rename = it.hub.renamePhone('p1', 'My phone');
  it.hear({ type: 'refused', id: 'p1', about: 'phone', error: 'Another phone already has that name.' });
  assert.deepEqual(await rename, { ok: false, error: 'Another phone already has that name.', theirs: true });
  const part = it.hub.part('f1', 0);
  it.hear({ type: 'filePart', id: 'f1', from: 0, data: toBase64(new Uint8Array([1, 2, 3])), last: true });
  assert.deepEqual(await part, { ok: true, bytes: new Uint8Array([1, 2, 3]), last: true });
  for (const data of [undefined, 7, 'a', '*']) { // The server never sends these. The app must still say something.
    const bad = it.hub.part('f1', 3);
    it.hear({ type: 'filePart', id: 'f1', from: 3, ...(data !== undefined && { data }), last: true });
    assert.deepEqual(await bad, { ok: false, error: BROKEN });
  }
  const forget = it.hub.forgetFact('f1');
  assert.deepEqual(it.sent.at(-1), { type: 'editFact', id: 'f1', text: '' });
  it.link('offline');
  assert.match((await forget).error, /connection was lost/);
  it.online = false;
  assert.match((await it.hub.loadMemory()).error, /^atlas is offline\. Try again/);
});

test('this phone is not told about itself, and all the others are', () => {
  const it = line(), greeting = (name) => ({ id: `new-${name}`, role: 'assistant', text: `A new phone can now use Beeko: ${name}. If that was not you, remove it under Phones in the menu.`, phone: name, at: 3 });
  it.connect({ hubName: 'atlas' });
  it.hear(ready({ history: [user('u1'), greeting('Ada, iPhone')] }));
  it.hub.own('Ada, iPhone');
  assert.deepEqual(conversation(it.hub.state).map(({ id }) => id), ['u1']);
  it.hear({ type: 'message', message: greeting('Chrome on Windows') });
  assert.deepEqual(conversation(it.hub.state).map(({ id }) => id), ['u1', 'new-Chrome on Windows'], 'a phone that comes later is told');
  const { own } = it.hub.state;
  const other = line(); // The same phone after a restart of the app, and one that was there before.
  other.connect({ own, hubName: 'atlas' }); other.hear(ready({ history: [user('u1'), greeting('Ada, iPhone')] }));
  assert.equal(conversation(other.hub.state).length, 1);
  other.connect({ hubName: 'atlas' }); other.hear(ready({ history: [user('u1'), greeting('Ada, iPhone')] }));
  assert.equal(conversation(other.hub.state).length, 2);
});

test('changes this phone asked for are marked as its own', () => {
  const it = line(), changed = { id: 'f1', how: 'saved', text: 'Likes tea' };
  it.hear(ready());
  it.hear({ type: 'memory', facts: [], changed });
  it.hub.addFact('you', 'Likes tea');
  it.hear({ type: 'memory', facts: [], changed });
  assert.deepEqual(it.hub.state.changes.map(({ mine }) => mine), [false, true]);
});

test('the voice: how far its file is goes into the settings, sound and lists do not', () => {
  const voice = { by: 'own', voice: 'beeko', file: { state: 'loading', size: 100, got: 40 }, service: null };
  const state = play([ready(), { type: 'voice', voice }]);
  assert.deepEqual([state.settings.voice, state.settings.model], [voice, 'one']);
  assert.equal(play([{ type: 'voice', voice }]).settings, empty.settings, 'before the settings are there, nothing happens');
  for (const other of [{ type: 'sound', id: 'try-0001', data: 'AAA=' }, { type: 'voices', voices: [{ id: 'a', name: 'First' }] }]) assert.equal(play([other], state), state);
});

test('what other phones changed is kept once the list was asked for, the newest first', () => {
  const told = (n) => ({ type: 'told', text: `Ada's Pixel connected mailbox ${n}.`, by: "Ada's Pixel", at: n });
  assert.equal(play([ready(), told(1)]).told, null, 'nobody looked at it yet, and the list will come whole');
  const phones = [{ id: 'p1', name: 'My phone', pairedAt: 1, lastSeen: 2, here: true, thisOne: true, keys: ['tap'] }], list = Array.from({ length: 20 }, (_, i) => { const { type: _type, ...one } = told(20 - i); return one; });
  let state = play([ready(), { type: 'phones', phones, told: list }, told(21)]);
  assert.deepEqual([state.told.length, state.told[0].at, state.told.at(-1).at, 'type' in state.told[0]], [20, 21, 2, false]);
  state = play([{ type: 'phones', phones }], state);
  assert.equal(state.told.length, 20, 'an older server sends no list, and then the known one stays');
});

test('a phone says what it can do and whether it is in front, but only to a server that knows the words', () => {
  const it = line({ can: () => ['sign', 'open'] }), info = () => it.sent.findLast(({ type }) => type === 'phoneInfo');
  it.hear(ready());
  assert.equal('can' in info(), false);
  assert.equal(it.hub.looking(true), false);
  it.hear(ready({ abilities: ['connect'] }));
  assert.deepEqual(info().can, ['sign', 'open']);
  it.hub.looking(true); it.hub.looking(false);
  assert.deepEqual(it.sent.slice(-2), [{ type: 'looking', on: true }, { type: 'looking', on: false }]);
});

test('an answer carries what the phone signed, and what became of a link to another app', () => {
  const it = line(), proof = { key: 'a'.repeat(43), sig: 'b'.repeat(86) };
  it.hear(ready());
  it.hub.answer('c1', { choice: 'once', proof });
  assert.deepEqual(it.sent.at(-1), { type: 'answer', id: 'c1', choice: 'once', proof });
  it.hub.answer('c2', { choice: 'once', did: 'opened' });
  assert.deepEqual(it.sent.at(-1), { type: 'answer', id: 'c2', choice: 'once', did: 'opened' });
});

test('a closed phone: the door comes, and then the same message goes out once more, and only once', async () => {
  const doors = [], it = line({ unlock: () => new Promise((done) => doors.push(done)) }), turn = () => new Promise((done) => setImmediate(done));
  const locked = (of) => it.hear({ type: 'settingsError', about: 'locked', of, error: 'This phone is closed. Open it with your finger, face or PIN.' }), out = (type) => it.sent.filter((message) => message.type === type).length;
  it.hear(ready({ abilities: ['connect'] }));
  // One that waits for its answer.
  const saved = it.hub.setModel({ baseUrl: 'https://api.example.com', model: 'one', key: 'k' });
  locked('setModel');
  assert.deepEqual([doors.length, out('setModel')], [1, 1]);
  doors.pop()(true); await turn();
  assert.equal(out('setModel'), 2);
  it.hear({ type: 'settings', settings });
  assert.deepEqual(await saved, { ok: true });
  // Refused again: no second door, and the person reads why.
  const again = it.hub.removePhone('p1');
  locked('removePhone'); doors.pop()(true); await turn(); locked('removePhone');
  assert.deepEqual([(await again).error, doors.length, out('removePhone')], ['This phone is closed. Open it with your finger, face or PIN.', 0, 2]);
  // The door stayed shut.
  const no = it.hub.removePhone('p1');
  locked('removePhone'); doors.pop()(false);
  assert.match((await no).error, /This phone is closed/);
  assert.equal(out('removePhone'), 3);
  // One that nobody waits for.
  it.hub.tell({ type: 'setBrowser', install: true });
  locked('setBrowser'); doors.pop()(true); await turn(); locked('setBrowser');
  assert.deepEqual([out('setBrowser'), doors.length], [2, 0]);
  // The server did not believe the finger. There is nothing to send again, and no second door.
  it.hub.opened({ key: 'a'.repeat(43), sig: 'b'.repeat(90) });
  locked('opened');
  assert.deepEqual([out('opened'), doors.length], [1, 0]);
  // Something else that this phone wants meanwhile is left alone.
  const facts = it.hub.loadMemory(), other = it.hub.removePhone('p1');
  locked('removePhone'); doors.pop()(false); await other;
  it.hear({ type: 'memory', facts: [] });
  assert.deepEqual(await facts, { ok: true });
});

test('every message of the protocol was tried', () => {
  assert.deepEqual(TYPES.filter((type) => !tried.has(type) && !names.includes(type)), []); // Those of the abilities are tried in a file of their own, see examples.js
});
