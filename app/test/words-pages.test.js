// On the pages it says "Beeko", in its own answers in the chat and in a conversation "I". Two ways on one page read as two speakers.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import './still.js';

const FOLDER = join(import.meta.dirname, '../src/pages');
/** What may stay, each with the reason. */
const STAYS = [
  [/^(What matters in my mail today\?|What is new in my files\?|Text Dan that I am ten minutes late|Wake me when the server fails|I am on call on weekdays|Remind me every Sunday.*|When nginx fails, restart it and tell me\.|Every Friday at 17:00, tell me .*|I come from OpenClaw\. .*|(Set up|Change) my (order|skill) .*)$/, 'the person says it'],
  [/^I renewed it$/, 'the person presses it'], [/^You make it in Portainer under My account, /, 'the name of a page of Portainer'],
  [/^(I answer in writing|My voice is (on its way|almost ready).*|The last time I looked.*)$/, 'Beeko says it in a conversation'],
];
const LATER = ['house.js', 'lights.js']; // The smart home is not part of this version.
const PIECE = /\/\*[^]*?\*\/|(?<![:\\])\/\/.*|'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\[^])*)`/g;
/** The texts of a page in which Beeko says "I", "me" or "my". Names in ${} are code. */
export const saysI = (code) => [...code.matchAll(PIECE)].map(([, one, two, three]) => one ?? two ?? three ?? '').filter((text) => / /.test(text) && /(^|[^\w-])(I|I'm|I'll|me|my|My)(?![\w-])/.test(text.replace(/\$\{\w+\}/g, 'x')) && !STAYS.some(([may]) => may.test(text)));

test('no page says "I" for Beeko', async () => {
  assert.deepEqual(saysI("a('I ask you each time.'); // I am a comment\nb(`${me} asks you`, 'My day is long')"), ['I ask you each time.', 'My day is long']);
  const wrong = readdirSync(FOLDER, { recursive: true }).map(String).filter((name) => name.endsWith('.js') && !LATER.some((later) => name.endsWith(later))).flatMap((name) => saysI(readFileSync(join(FOLDER, name), 'utf8')).map((text) => `${name}: ${text}`));
  assert.deepEqual(wrong, []);
  const { lost, whyNot } = await import('../../shared/voices.js'); // The server sends these sentences, and only pages show them.
  for (const say of [...Object.values(whyNot), ...Object.values(lost)]) { const text = say({ mb: 300, took: 1.6 }); assert.deepEqual(saysI(`'${text}'`), [], text); }
});
test('no two rows or pages of Connections have the same name', async () => {
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
  await import('./paper.js');
  const { linesOf } = await import('../src/pages/parts/connect.js'), { homesOf, machinesOf, servicesOf } = await import('../src/pages/parts/machines.js');
  const names = [...linesOf([]), ...servicesOf([]), ...homesOf([]), ...machinesOf([], 'atlas')].map(({ title }) => title);
  assert.equal(new Set(names).size, names.length, names.join(', ')); assert.equal(new Set(homesOf([]).map(({ text }) => text)).size, 6, 'and no two services read the same');
});
test('the page Skills says what a skill still needs, and only when that is known', async () => {
  const { lacksFor, skillName } = await import('../src/pages/words.js'), home = (name) => ({ connections: { connections: [{ kind: 'home', name }] } }), none = { connections: { connections: [] }, browser: { state: 'none' } };
  assert.equal(lacksFor({ name: 'portainer' }, none), 'Needs Portainer under Connections.'); assert.equal(lacksFor({ name: 'portainer' }, home('Portainer')), ''); assert.equal(lacksFor({ name: 'portainer' }), '');
  assert.equal(lacksFor({ name: 'inbox-zero' }, none), 'Needs your mail under Connections.'); assert.equal(lacksFor({ name: 'inbox-zero' }, { connections: { connections: [{ kind: 'mail' }] } }), '');
  assert.equal(lacksFor({ name: 'book-it' }, none), 'Needs the browser under Connections.'); assert.equal(lacksFor({ name: 'book-it' }, { browser: { state: 'ready' } }), '');
  assert.equal(lacksFor({ name: 'portainer', mine: true }, none), '', 'nothing is known about a skill of the person'); assert.equal(lacksFor({ name: 'server-check' }, none), '');
  assert.equal(skillName('adguard'), 'AdGuard Home');
});
test('what "Always allow" means is one sentence, and all of it stands there', async () => {
  const { lastingSays } = await import('../src/card-sheet.js');
  assert.equal(lastingSays('Read, send and open everything in ~/Documents'), '"Always allow" means that this needs no yes any more: read, send and open everything in ~/Documents.');
});
test('the question for a program on another machine is read like a sentence, and what is typed there keeps its numbers', async () => {
  const { paper } = await import('./paper.js'); paper();
  const { exactBox } = await import('../src/exact.js'), look = (text) => exactBox(text, { about: 'screen' }).box.className;
  assert.match(look('Look at its window\n\nBeeko may click and type in Mousepad for 10 minutes.'), /exact-talk/); assert.doesNotMatch(look('Look at its window\n\nBeeko may click.'), /exact-many/);
  for (const text of ['Type "a\nb" into "Name"', 'Look at its window\n\nBeeko may click.\nPress "Delete"']) assert.match(look(text), /exact-many/, text);
});
