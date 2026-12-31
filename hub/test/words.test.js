// The words that a person or the AI reads: the general word for the machine is "server", and it is called by its name. This test reads every text between quotes in the hub.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** Every text between quotes in a program, without its comments. Good enough for our own code, and not for every program. */
export function textsIn(code) {
  const found = [];
  const piece = /\/\*[^]*?\*\/|(?<![:\\])\/\/.*|(?<=[=(,:[!&|?{};]\s*)\/(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/|'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\[^])*)`/g;
  for (const { index, 1: single, 2: double, 3: long } of code.matchAll(piece)) {
    const text = single ?? double ?? long;
    if (text) found.push({ text, line: code.slice(0, index).split('\n').length });
  }
  return found;
}
/** Each with the reason why it may stay. A text has to be one of these as a whole, or fit the pattern. One sign by itself is data, such as the names for signs in web.js. */
const STAYS = [
  ['computer_status', 'the name of a tool, which old chats hold'], ['computer', 'a word between hub and app for where a step works'], ['old computer', 'a word between hub and app'], [/^\.\.?\/[\w./-]*computer\.js$/, 'the name of a file'],
  [/wifi|Wi-Fi signal|'Wi-Fi'|Wi-Fi, not the provider/, 'said only by a machine that has Wi-Fi'],
];
const WORDS = [[/\bcomputers?\b(?! (?:program|voice)\b)/i, 'say server, or its name'], [/\blaptop\b/i, 'say server or PC'], [/\bwi-?fi\b/i, 'say local network'], [/same network as your PC/i, 'a server is seldom in the same network'], [/[\u2013\u2014\u00b7\u2192]/, 'no long dashes, dots in the middle or arrows'], [/\p{Extended_Pictographic}/u, 'no emoji']];
export function wrongIn(code) {
  return textsIn(code).flatMap(({ text, line }) => {
    if ([...text].length === 1 || STAYS.some(([stays]) => (typeof stays === 'string' ? text === stays : stays.test(text)))) return [];
    return WORDS.filter(([word]) => word.test(text)).map(([, why]) => `line ${line}: ${why}: ${text.slice(0, 160)}`);
  });
}
const list = (folder, ending) => readdirSync(join(ROOT, folder), { recursive: true }).map((name) => join(folder, String(name)).replaceAll('\\', '/')).filter((name) => name.endsWith(ending)).sort();
const check = (files, find = wrongIn) => assert.deepEqual(files.flatMap((file) => find(readFileSync(join(ROOT, file), 'utf8')).map((wrong) => `${file}, ${wrong}`)), []);

/** The part of the hub that speaks through the terminal and the connection. */
const DOOR = /^hub\/src\/(start|network|main|server|phones|hosts|window|commands|store|devices|way|guard|control|cli|doors|says)\.js$/;
/** How answers are said out loud: patterns that look for these signs in what the AI wrote, to say them as words. */
const HEARD = /^shared\/say(-other)?\.js$/;
const all = list('hub/src', '.js');
test('the agent, its tools and its rules say server and not computer', () => check(all.filter((file) => !DOOR.test(file))));
test('so do the terminal, the connection and what hub and app share', () => check([...all.filter((file) => DOOR.test(file)), ...list('shared', '.js').filter((file) => !HEARD.test(file))]));
test('so do the skills', () => check(list('hub/skills', 'SKILL.md'), (text) => WORDS.filter(([word]) => word.test(text.replace(/computer_status|Wi-Fi off and on|With Wi-Fi/g, ''))).map(([, why]) => why)));

test('the reader of texts sees what it should', () => {
  assert.deepEqual(textsIn("// 'a'\nconst x = 'b'; /* 'c' */ f(\"d\", `e ${1}\nf`); const url = 'https://g.test//h';").map(({ text }) => text), ['b', 'd', 'e ${1}\nf', 'https://g.test//h']);
  assert.equal(wrongIn("say('Your computer is off.')").length, 1);
  assert.equal(wrongIn("say('Ready \u2014 go')").length, 1);
  assert.deepEqual(wrongIn("import './tools/computer.js'; where = 'computer'; // your computer"), []);
});
