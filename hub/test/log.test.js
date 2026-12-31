// The private files and the database.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { Log } from '../src/log.js';
import { forgetGone, madeAs, madeIn, MOST, noteMade } from '../src/made.js';
import { DEFAULT_MODEL, Store, writePrivate } from '../src/store.js';

const DAY = 86_400_000;
let folder;
let store;
let log;
let now;
const reopen = () => { log?.close(); log = new Log(folder, () => now); };
beforeEach(() => { folder = join(mkdtempSync(join(tmpdir(), 'beeko-log-')), 'private'); store = new Store(folder); now = Date.UTC(2026, 11, 24); reopen(); });
afterEach(() => { log.close(); rmSync(join(folder, '..'), { recursive: true, force: true }); });

const person = (id, text, at = now, more) => ({ id, role: 'user', text, at, ...more });
const beeko = (id, text, at = now, more) => ({ id, role: 'assistant', text, at, ...more });
const ids = (messages) => messages.map((message) => message.id);
const refs = (hits) => hits.map((hit) => hit.ref);

test('settings files have defaults, keep what was set, and say when one is damaged', () => {
  assert.deepEqual(store.model(), DEFAULT_MODEL);
  assert.equal(store.model().model, 'deepseek-flash');
  store.changeModel({ context: 1000 });
  assert.equal(store.model().context, 1000);
  assert.equal(store.model().baseUrl, DEFAULT_MODEL.baseUrl);
  assert.equal(store.options().webSearch, false);
  store.changeOptions({ checkIn: ['09:00'] });
  assert.deepEqual([store.options().checkIn, store.options().thinking], [['09:00'], true]);
  assert.deepEqual([store.home(), store.schedules(), store.allowed()], [null, [], []]);
  assert.equal(store.text('memory.md'), null);
  store.setText('notes/2026-12-24.md', 'Hi');
  assert.equal(store.text('notes/2026-12-24.md'), 'Hi');
  assert.ok(!readdirSync(folder).some((name) => name.endsWith('.tmp')));
  writeFileSync(join(folder, 'model.json'), '{"baseUrl":');
  assert.throws(() => store.model(), /model\.json is damaged/);
});

test('a failed write leaves the old file as it was', () => {
  store.setText('memory.md', 'old');
  mkdirSync(join(folder, `memory.md.${process.pid}.tmp`)); // The new file cannot be written.
  assert.throws(() => writePrivate(join(folder, 'memory.md'), 'new'));
  assert.equal(store.text('memory.md'), 'old');
});

test('old results and copies are removed, newer ones stay', () => {
  for (const [name, days] of [['outputs/old.txt', 8], ['outputs/new.txt', 6], ['replaced/old.txt', 31], ['replaced/new.txt', 29]]) {
    store.setText(name, 'x');
    const at = (now - days * DAY) / 1000;
    utimesSync(join(folder, name), at, at);
  }
  store.prune(now);
  assert.deepEqual([readdirSync(join(folder, 'outputs')), readdirSync(join(folder, 'replaced'))], [['new.txt'], ['new.txt']]);
});

test('the chat comes back in order and in pages', () => {
  // The reply began before the waiting message, but is saved after it.
  log.saveMessage(person('p1', 'one', 1));
  log.saveMessage(person('p2', 'two', 3, { state: 'waiting' }));
  log.saveMessage(beeko('b1', 'answer', 2));
  for (let i = 0; i < 5; i++) log.saveMessage(beeko(`s${i}`, 'same moment', 4));
  assert.deepEqual(ids(log.waiting()), ['p2']);
  assert.deepEqual(ids(log.chat().messages), ['p1', 'b1', 'p2', 's0', 's1', 's2', 's3', 's4']);
  assert.equal(log.chat().more, false);
  const page = log.chat({ limit: 3 });
  assert.deepEqual([ids(page.messages), page.more], [['s2', 's3', 's4'], true]);
  assert.deepEqual(ids(log.chat({ limit: 3, before: 's2' }).messages), ['p2', 's0', 's1']);
  assert.deepEqual(log.chat({ limit: 3, before: 'p1' }), { messages: [], more: false });
  assert.deepEqual(log.chat({ before: 'unknown' }), { messages: [], more: false });
  assert.deepEqual(ids(log.around('p2', 1)), ['b1', 'p2', 's0']);
  log.saveMessage(person('p2', 'two', 3));
  assert.deepEqual(ids(log.chat({ limit: 6 }).messages)[0], 'p2');
  reopen();
  assert.equal(log.message('p2').state, undefined);
  assert.equal(log.message('nothing'), null);
});

test('search finds accents and beginnings, best first, and carries the mark', () => {
  log.saveMessage(person('p1', 'We met at the Café Müller', 1));
  log.saveMessage(beeko('b1', 'The plumber is called Musa', 2, { outside: true }));
  log.saveMessage(person('p2', 'plumbers', 3, { state: 'waiting' }));
  assert.deepEqual(refs(log.search('"cafe"')), ['p1']);
  assert.deepEqual(refs(log.search('"plumb"*')), ['b1']); // The waiting one is not there yet.
  assert.deepEqual([log.search('"musa"')[0].outside, log.search('"cafe"')[0].outside], [true, false]);
  log.saveMessage(person('p2', 'plumbers', 3));
  log.saveMessage(person('p2', 'plumbers', 3));
  assert.deepEqual(refs(log.search('"plumb"*')).sort(), ['b1', 'p2']);
  log.index('memory.md', [{ text: 'Ada is allergic to nuts', kind: 'memory', at: 4 }, { text: 'アレルギーがある', kind: 'memory', at: 5 }]);
  assert.equal(log.search('"nuts"')[0].kind, 'memory');
  assert.deepEqual(refs(log.searchPlain('ルギー')), ['memory.md']);
  assert.deepEqual(log.searchPlain('100%'), []);
  log.index('memory.md', []);
  assert.deepEqual(log.search('"nuts"'), []);
});

test('without a search index the plain search still finds the chat', () => {
  log.saveMessage(person('p1', 'The plumber', 1));
  log.saveMessage(person('p2', 'Plumber two', 2, { state: 'waiting' }));
  log.searchable = false;
  log.saveMessage(beeko('b1', 'Your plumber', 3, { outside: true }));
  assert.deepEqual(log.search('"plumber"'), []);
  assert.deepEqual(log.searchPlain('plumber').map(({ ref, kind, outside }) => [ref, kind, outside]), [['b1', 'beeko', true], ['p1', 'person', false]]);
});

test('rows for the model start where the context starts, and each room has its own', () => {
  const row = (room, text, outside) => log.addRow({ room, run: 'r1', kind: 'person', json: { text }, outside });
  row('main', 'a');
  const second = row('main', 'b', true);
  row('job:x:1', 'c');
  assert.deepEqual(log.rows('main').map((item) => [item.json.text, item.outside, item.at]), [['a', false, now], ['b', true, now]]);
  log.setStart('main', second);
  assert.deepEqual(log.rows('main').map((item) => item.json.text), ['b']);
  assert.deepEqual(log.rows('job:x:1').map((item) => item.json.text), ['c']);
  assert.throws(() => log.together(() => { row('main', 'lost'); log.setState('tag', 'x'); throw new Error('stop'); }), /stop/);
  assert.equal(log.rows('main').length, 1);
  assert.equal(log.state('tag'), null);
});

test('small values can be listed by the start of their name', () => {
  log.setState('open:1', { id: '1' });
  log.setState('open:2', { id: '2' });
  log.setState('opened', 1);
  assert.deepEqual(log.states('open:').map((item) => item.value.id), ['1', '2']);
  log.setState('open:1', null);
  assert.deepEqual(log.states('open:').map((item) => item.name), ['open:2']);
  assert.equal(log.state('missing', 5), 5);
});

test('an offered file ends after 7 days, and old rows go once no context needs them', () => {
  const file = log.addFile({ path: '/x/a.pdf', name: 'a.pdf', type: 'application/pdf', size: 5, changed: 1.5 });
  assert.deepEqual(file, { id: file.id, name: 'a.pdf', type: 'application/pdf', size: 5, until: now + 7 * DAY });
  assert.equal(log.file(file.id).path, '/x/a.pdf');
  const row = (room, text) => log.addRow({ room, run: 'r', kind: 'person', json: { text } });
  row('main', 'before');
  row('job:x:1', 'job');
  log.setStart('main', row('main', 'needed'));
  now += 91 * DAY;
  assert.equal(log.file(file.id), null);
  log.prune();
  const left = log.db.prepare('SELECT json FROM log').all().map((item) => JSON.parse(item.json).text);
  assert.deepEqual(left, ['needed']);
  assert.equal(log.db.prepare('SELECT count(*) AS n FROM files').get().n, 0);
});

test('deleting the chat removes the words from the disk, and keeps memory and a working task', () => {
  log.saveMessage(person('p1', 'zebracrossing', 1));
  log.addRow({ room: 'main', run: 'p1', kind: 'person', json: { text: 'zebracrossing' } });
  log.addRow({ room: 'job:x:1', run: 'j1', kind: 'person', json: { text: 'task' } });
  log.setState('open:j1', { id: 'j1', room: 'job:x:1' });
  log.setState('prompt', { text: 'zebracrossing' });
  log.setState('made', { '/a': 'hash' });
  log.index('memory.md', [{ text: 'Ada is allergic to nuts', kind: 'memory', at: 1 }]);
  store.setText('outputs/1.txt', 'zebracrossing');
  store.setText('memory.md', '- Ada is allergic to nuts.');
  log.clear();
  assert.deepEqual([log.chat().messages, log.rows('main'), log.state('prompt'), log.search('"zebracrossing"')], [[], [], null, []]);
  assert.equal(log.rows('job:x:1').length, 1);
  assert.deepEqual(log.state('made'), { '/a': 'hash' });
  assert.equal(log.search('"nuts"').length, 1);
  assert.equal(store.text('memory.md'), '- Ada is allergic to nuts.');
  assert.ok(!existsSync(join(folder, 'outputs')));
  for (const name of readdirSync(folder)) assert.ok(!readFileSync(join(folder, name)).includes('zebracrossing'), name);
});

test('a row that is replaced or removed leaves no words in the file, also a long one', () => {
  const holds = (word) => readFileSync(join(folder, 'beeko.db')).includes(word), many = Array.from({ length: 400 }, (_, i) => `zebracrossing ${i}`);
  log.setState('rounds:ask', { waits: many }); log.setState('mail:m1', { subject: 'zebracrossing' }); log.setState('made', { '/a': 'hash' });
  assert.ok(holds('zebracrossing')); log.setState('rounds:ask', { waits: [] }); log.setState('mail:m1', null);
  assert.ok(!holds('zebracrossing')); assert.ok(holds('hash'));
});

test('the chat of the first version is taken over once', () => {
  const old = [person('q1-abcdef', 'Hello', 1), beeko('a1', 'Hi Sam', 2), person('q2-abcdef', 'And then', 3), beeko('a2', '', 4, { status: 'error', error: 'No credit' })];
  const importOld = () => { writeFileSync(join(folder, 'chat.json'), JSON.stringify(old)); reopen(); };
  importOld();
  assert.deepEqual(log.chat().messages, old);
  const rows = log.rows('main').map(({ run, kind, at, json }) => [run, kind, at, json.text]);
  assert.deepEqual(rows, [['q1-abcdef', 'person', 1, 'Hello'], ['q1-abcdef', 'beeko', 2, 'Hi Sam'], ['q2-abcdef', 'person', 3, 'And then']]);
  assert.deepEqual(refs(log.search('"sam"')), ['a1']);
  assert.ok(!existsSync(join(folder, 'chat.json')) && existsSync(join(folder, 'chat.json.old')));
  importOld(); // As if the computer stopped just before the file was renamed.
  assert.equal(log.chat().messages.length, 4);
  assert.equal(log.rows('main').length, 3);
  assert.equal(log.search('"sam"').length, 1);
});

test('saving and what waits do not read the whole chat, and a database from before is taken over', () => {
  const plan = (sql, ...args) => log.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args).map(({ detail }) => detail).join('; ');
  assert.match(plan(`SELECT json FROM chat WHERE json_extract(json, '$.state') = 'waiting' ORDER BY at, rowid`), /chat_waiting/);
  assert.doesNotMatch(plan('DELETE FROM search WHERE rowid IN (SELECT n FROM places WHERE ref = ?)', 'x'), /SCAN search VIRTUAL TABLE INDEX 0:(?!=)/);
  log.saveMessage(person('p1', 'zebra one')); log.saveMessage(beeko('b1', 'zebra two')); log.saveMessage(person('p1', 'giraffe')); log.index('memory.md', [{ text: 'zebra a', kind: 'memory', at: 1 }, { text: 'zebra b', kind: 'memory', at: 2 }]);
  assert.deepEqual([refs(log.search('"zebra"')).sort(), refs(log.search('"giraffe"'))], [['b1', 'memory.md', 'memory.md'], ['p1']]);
  // An earlier version wrote without the list, or with one that is old.
  log.db.exec(`DELETE FROM search WHERE ref = 'b1'; INSERT INTO search (text, kind, ref, at, outside) VALUES ('zebra old', 'beeko', 'b1', 1, 0), ('zebra three', 'beeko', 'b3', 1, 0)`);
  reopen(); log.saveMessage(beeko('b1', 'lion')); log.saveMessage(beeko('b3', 'tiger')); log.index('memory.md', []);
  assert.deepEqual([refs(log.search('"zebra"')), refs(log.search('"lion"'))], [[], ['b1']]);
  log.db.exec('DROP TABLE places'); reopen(); log.saveMessage(beeko('b1', 'panther')); assert.deepEqual(refs(log.search('"lion"')), []);
  log.index('memory.md', [{ text: 'zebra', kind: 'memory', at: 1 }]); log.clear(); assert.deepEqual(log.db.prepare('SELECT ref FROM places').all().map(({ ref }) => ref), ['memory.md']);
  log.saveMessage({ ...person('w1', 'later'), state: 'waiting' }); assert.deepEqual(ids(log.waiting()), ['w1']); log.saveMessage(person('w1', 'later')); assert.deepEqual(log.waiting(), []);
});

test('the list of files that Beeko wrote stays short to write, loses none that is there, and forgets those that are gone', () => {
  const home = join(folder, '..', 'home'), at = (name) => join(home, name); mkdirSync(home, { recursive: true });
  log.setState('made', Object.fromEntries(Array.from({ length: MOST }, (_, i) => [at(`${i}.sh`), `print ${i}`])));
  for (let i = MOST; i < MOST + 5; i++) noteMade(log, at(`${i}.sh`), `print ${i}`);
  assert.ok(Object.keys(log.state('made')).length <= MOST); assert.equal(Object.keys(madeIn(log)).length, MOST + 5); assert.equal(madeAs(log, at('0.sh')), 'print 0', 'the oldest is still known as its own');
  noteMade(log, at('0.sh'), 'new'); assert.equal(madeAs(log, at('0.sh')), 'new'); noteMade(log, at('1.sh'), null); assert.equal(madeAs(log, at('1.sh')), undefined);
  noteMade(log, '/no/such/disk/a.sh', 'print'); for (const name of ['0.sh', '7.sh', `${MOST + 4}.sh`]) writeFileSync(at(name), 'x');
  forgetGone(log); assert.deepEqual(Object.keys(madeIn(log)).sort(), [at('0.sh'), at('7.sh'), at(`${MOST + 4}.sh`), '/no/such/disk/a.sh'].sort());
});
