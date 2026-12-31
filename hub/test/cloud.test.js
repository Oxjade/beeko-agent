// Files in a cloud folder with the tools for files: from the phone, over its encrypted line, to a small server on 127.0.0.1.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Dav } from '../src/connect/dav.js';
import { toolsFor } from '../src/tools/index.js';
import { dav } from './dav-stand.js';
import { allow, fakeAI, readyPhone, startHub, testNet } from './helpers.js';

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300));
const MB = 1024 ** 2, LEASE = Buffer.concat([Buffer.from('%PDF-1.7 the lease '), Buffer.alloc(5 * MB, 7)]);
const FILES = { 'Documents/Lease 2024.pdf': LEASE, 'Documents/notes.txt': 'milk\nbread\neggs\n', 'Documents/old/Lease 2019.pdf': 'old', 'film.mp4': { size: 60 * MB }, 'big.txt': 'a line\n'.repeat(400_000), 'my passwords.txt': 'hunter2', '.hidden/key.pem': 'x', 'Übersicht.md': 'all' };
/** A hub with a phone and a connected folder. do(text, call, ...) gives the results of the calls. */
async function world({ files = FILES, address = '', may = 'draft' } = {}) {
  const stand = await dav({ user: 'ada', password: 'files-pass', files }), ai = await fakeAI(), here = await startHub(), one = await readyPhone(here, ai);
  one.send({ type: 'setConnection', kind: 'files', address: `http://cloud.test:${stand.port}${address}`, user: 'ada', password: 'files-pass', may }); await one.until('connections', ({ connections }) => connections.length);
  return {
    stand, ai, here, one, cards: () => one.seen.filter((message) => message.type === 'ask').map(({ card }) => card), text: (path) => stand.files.get(path)?.toString(),
    async do(text, ...calls) {
      ai.script = [...calls.map((call) => { const run = (body) => ({ calls: [typeof call === 'function' ? call(body) : call] }); return run; }), { text: 'Understood.' }]; one.say(text);
      return async () => { const { check } = await one.until('done'); return { all: ai.calls.at(-1).body.messages.filter((message) => message.role === 'tool').map(({ content }) => content).slice(-calls.length), check }; };
    },
    async close() { one.close(); here.close(); ai.close(); await stand.close(); },
  };
}
/** Loads a file on the phone, as the app does, part by part. */
async function load(one, file) {
  const parts = [];
  for (let from = 0, last = false; !last;) { one.send({ type: 'getFile', id: file.id, from }); const part = await one.until('filePart', (message) => message.id === file.id); parts.push(Buffer.from(part.data, 'base64url')); from += parts.at(-1).length; last = part.last; }
  return Buffer.concat(parts);
}

test('From the phone: "Get me the lease from the Nextcloud", and the file is on the phone', async () => {
  const w = await world(), done = await w.do('Get me the lease from the Nextcloud', ['find_files', { words: 'lease', folder: 'cloud:/' }], ['send_file', { path: 'cloud:/Documents/Lease 2024.pdf' }]), { all: [found, sent] } = await done();
  assert.match(found, /Found 2 files for "lease" in cloud:\//); assert.match(found, /cloud:\/Documents\/Lease 2024\.pdf \| 5\.0 MB \| 23 Dec 2026/); assert.match(sent, /^Sent Lease 2024\.pdf \(5\.0 MB\) to the phone\./); assert.equal(w.cards().length, 0, 'whoever connected the folder has allowed reading in it');
  const { file } = await w.one.until('file').catch(() => w.one.seen.find(({ type }) => type === 'file')); assert.equal(file.type, 'application/pdf'); assert.ok((await load(w.one, file)).equals(LEASE));
  const loads = w.stand.asked.filter(({ method }) => method === 'GET'); assert.equal(loads.length, 2, 'in parts of 4 MB'); assert.doesNotMatch(JSON.stringify(w.ai.calls), /files-pass/);
  assert.match(JSON.stringify(w.ai.calls[0].body.tools), /The person's files at cloud\.test:\d+ are in the folder cloud:\//); await w.close();
});
test('A file of 60 MB is refused with its size, and not one byte of it is loaded', async () => {
  const w = await world(), { all: [text] } = await (await w.do('Send me the film', ['send_file', { path: 'cloud:/film.mp4' }]))();
  assert.match(text, /^Not sent\. film\.mp4 is 60 MB, and the limit is 50 MB\./); assert.ok(!w.stand.asked.some(({ method }) => method === 'GET')); await w.close();
});
test('No path leads out of the connected folder, to a key or to a hidden file', async () => {
  const w = await world(), before = w.stand.asked.length, paths = ['cloud:/../secret.txt', 'cloud:/Documents/../../other/file.txt', 'cloud:/Documents/..\\..\\file.txt', 'cloud:/.hidden/key.pem', 'cloud:/server.key'];
  for (const name of ['read_file', 'send_file']) { const { all } = await (await w.do('Look', ...paths.map((path) => [name, { path }])))(); all.slice(0, 3).forEach((text) => assert.match(text, /That is outside the connected folder\./)); all.slice(3).forEach((text) => assert.match(text, /does not open keys and hidden files/)); }
  const { all } = await (await w.do('Look', ['write_file', { path: 'cloud:/../x.txt', text: 'x' }], ['find_files', { folder: 'cloud:/..' }], ['find_files', { folder: 'cloud:/', words: 'key' }]))(); assert.match(all[0], /outside the connected folder/); assert.match(all[1], /outside the connected folder/); assert.match(all[2], /Found no files for "key"/);
  assert.ok(!w.stand.asked.slice(before).some(({ path }) => /secret|other|\.\.|key/.test(path))); assert.equal(w.cards().length, 0); await w.close();
});
test('Reading: in parts, only the first 2 MB of a large text, and a name that tells of a password asks', async () => {
  const w = await world(), { all: [notes, big, umlaut, none] } = await (await w.do('Read', ['read_file', { path: 'cloud:/documents/Notes.txt' }], ['read_file', { path: 'cloud:/big.txt', lines: 3 }], ['read_file', { path: 'cloud:/Ubersicht.md' }], ['read_file', { path: 'cloud:/nothing.txt' }]))();
  assert.match(notes, /Lines 1 to 3 of 3\.\nmilk\nbread\neggs/); assert.match(big, /Only the first 2 MB were read/); assert.match(umlaut, /\nall/); assert.match(none, /There is no such file in the cloud/);
  const done = await w.do('Read the passwords', ['read_file', { path: 'cloud:/my passwords.txt' }]), card = await allow(w.one, 'no'); assert.match(card.warning, /may hold a password or a key/); assert.equal(card.exact, 'cloud:/my passwords.txt'); assert.equal(card.always, undefined); assert.doesNotMatch((await done()).all[0], /hunter2/); await w.close();
});
test('A new file and a file that is there already: each asks, and the old one is kept', async () => {
  const w = await world(), fresh = await w.do('Write a list', ['write_file', { path: 'cloud:/Documents/list.md', text: 'one\ntwo\n' }]), made = await allow(w.one), { all: [text], check } = await fresh();
  assert.match(made.title, /^Create list\.md at cloud\.test:\d+\?$/); assert.equal(made.exact, 'cloud:/Documents/list.md'); assert.equal(made.change.after, 'one\ntwo'); assert.equal(made.always, undefined); assert.match(text, /^Saved cloud:\/Documents\/list\.md/); assert.equal(w.text('Documents/list.md'), 'one\ntwo\n'); assert.doesNotMatch(JSON.stringify(check ?? {}), /could not look/);
  // Without reading it first nothing is replaced, and nobody is asked.
  assert.match((await (await w.do('Empty my notes', ['write_file', { path: 'cloud:/Documents/notes.txt', text: 'gone' }]))()).all[0], /^Not saved\. Read the file first\.|failed: Not saved\. Read the file first\./m); assert.equal(w.cards().length, 1);
  const over = await w.do('New notes', ['read_file', { path: 'cloud:/Documents/notes.txt' }], ['write_file', { path: 'cloud:/Documents/notes.txt', text: 'milk\nbutter\n' }]), card = await allow(w.one); await over();
  assert.match(card.title, /^Change notes\.txt at cloud\.test:\d+\?$/); assert.match(card.detail, /^There is such a file already, and this takes its place\. A copy of the old one is kept on your server for 30 days\.$/); assert.deepEqual([card.change.before, card.change.after], ['bread\neggs', 'butter']); assert.equal(w.text('Documents/notes.txt'), 'milk\nbutter\n');
  const [kept] = readdirSync(join(w.here.folder, 'replaced')); assert.equal(readFileSync(join(w.here.folder, 'replaced', kept), 'utf8'), 'milk\nbread\neggs\n');
  const part = await w.do('Tea for butter', ['read_file', { path: 'cloud:/Documents/notes.txt' }], ['write_file', { path: 'cloud:/Documents/notes.txt', find: 'butter', text: 'tea' }]); await allow(w.one, 'no'); await part(); assert.equal(w.text('Documents/notes.txt'), 'milk\nbutter\n');
  assert.match((await (await w.do('Elsewhere', ['write_file', { path: 'cloud:/Nowhere/x.txt', text: 'x' }]))()).all[0], /That folder does not exist in the cloud/); await w.close();
});
test('Somebody else changes the file, or makes one with that name', async () => {
  const w = await world(), put = ['write_file', { path: 'cloud:/Documents/notes.txt', text: 'mine\n' }], open = await w.do('New notes', ['read_file', { path: 'cloud:/Documents/notes.txt' }], put), { card } = await w.one.until('ask');
  w.stand.files.set('Documents/notes.txt', Buffer.from('theirs\n')); w.one.send({ type: 'answer', id: card.id, choice: 'once' }); assert.match((await open()).all[1], /not how it is now|The file changed while waiting/); assert.equal(w.text('Documents/notes.txt'), 'theirs\n');
  let late = 0; w.stand.before = (method, path) => { if (method === 'PUT' && !late++) w.stand.files.set(path.split('/ada/')[1], Buffer.from('faster\n')); };
  const last = await w.do('A list', ['write_file', { path: 'cloud:/list.txt', text: 'mine\n' }]); await allow(w.one); assert.match((await last()).all[0], /^Not saved\. Somebody made a file with this name in the meantime/); assert.equal(w.text('list.txt'), 'faster\n'); await w.close();
});
test('Only reading allowed, no cloud at all, and a file on another machine', async () => {
  const w = await world({ may: 'read' }); assert.match((await (await w.do('Write', ['write_file', { path: 'cloud:/x.txt', text: 'x' }]))()).all[0], /Beeko may only read the files at cloud\.test/); assert.equal(w.cards().length, 0);
  // What names another machine goes on as it is, and so does everything on this server.
  const seen = [], { wrap } = await import('../src/connect/cloud.js'), tool = wrap({ name: 'read_file', description: 'Read.', seconds: 5, title: () => 'theirs', rule: (args) => { seen.push(args); return { level: 'free' }; }, run: (args) => { seen.push(args); return { ok: true, text: 'theirs' }; } }, w.here.parts), args = { path: 'cloud:/Documents/notes.txt', machine: 'laptop' };
  assert.equal(tool.title(args), 'theirs'); await tool.rule(args, w.here.parts); assert.equal((await tool.run(args, { ...w.here.parts, signal: AbortSignal.timeout(5000) })).text, 'theirs'); assert.ok(seen.every((one) => one === args));
  writeFileSync(join(w.here.home, 'local.txt'), 'here'); const local = await w.do('Read', ['read_file', { path: '~/local.txt' }]); await allow(w.one); assert.match((await local()).all[0], /\nhere/);
  w.here.parts.connections.all().forEach(({ id }) => w.here.parts.connections.remove(id)); assert.match((await (await w.do('Read', ['read_file', { path: 'cloud:/x.txt' }]))()).all[0], /No folder in a cloud is connected/); assert.ok(!toolsFor(w.here.parts).some(({ description }) => /cloud/.test(description))); await w.close();
});
test('The address of the cloud is enough, and another folder of it too', async () => {
  const stand = await dav({ user: 'ada', password: 'files-pass', files: FILES });
  for (const [path, first] of [['', 'Documents'], ['/index.php/apps/files/?dir=/', 'Documents'], ['/remote.php/dav/', 'Documents'], ['/remote.php/dav/files/ada/Documents/', 'Lease 2024.pdf']]) {
    const files = await new Dav({ config: { url: `http://cloud.test:${stand.port}${path}`, user: 'ada', password: 'files-pass' }, net: testNet }).files(); assert.ok(files.some(({ name }) => name === first), path);
  }
  await stand.close();
});
