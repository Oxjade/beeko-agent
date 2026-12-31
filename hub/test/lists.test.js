// The lists that several rules go by: each stands in one place, and none has lost an entry.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { sendRule } from '../src/connect/rules.js';
import { JOINED, PACKED, TELLING } from '../src/lists.js';

test('Each list stands only in lists.js, so no rule knows less than another', () => {
  const src = new URL('../src/', import.meta.url), files = readdirSync(src, { recursive: true }).filter((name) => name.endsWith('.js') && name !== 'lists.js');
  for (const name of files) assert.doesNotMatch(readFileSync(new URL(name, src), 'utf8'), /Script=(?:Han|Thai|Hangul)\}|\|xlsx\?\|ods\||password\|passwd\|/, `${name} has a list of its own, take the one from lists.js`);
  for (const name of ['browser/words.js', 'screen/rules.js', 'connect/rules.js', 'allow.js', 'memory.js']) assert.match(readFileSync(new URL(name, src), 'utf8'), /import \{[^}]*\bJOINED\b[^}]*\} from '\.{1,2}\/lists\.js'/, name);
});

test('They hold everything that stood in any copy', () => {
  for (const word of ['删除', 'ひらがな', 'カタカナ', '삭제', 'ลบ', 'ລຶບ', 'លុប', 'ဖျက်']) assert.ok(JOINED.test(word), word);
  for (const word of ['delete', 'удалить', 'διαγραφή', 'حذف', 'sil']) assert.ok(!JOINED.test(word), word);
  for (const ending of 'pdf doc docx odt pages xls xlsx ods numbers ppt pptx key jpg jpeg png heic gif webp tif tiff mp3 mp4 mov zip gz'.split(' ')) assert.ok(PACKED.test(ending), ending);
  for (const ending of ['txt', 'md', 'csv', 'html']) assert.ok(!PACKED.test(ending), ending);
  for (const name of ['Passwords.txt', 'passwd', 'my secret.md', 'recovery codes', 'seed-phrase', 'private_key', 'Seedphrase']) assert.ok(TELLING.test(name), name);
});

test('A name in Thai, Khmer or Korean counts as named only when the whole word was written, not one letter of it', async () => {
  const row = { kind: 'result', outside: true, json: { seen: ['a page'], text: 'x' } };
  const warns = async (name, said) => /did not name/.test((await sendRule({ kind: 'mail', from: 'me@home.test', to: ['a1@office.test'], title: 'Hi', text: 'Hi' }, { before: async () => true, names: async () => [name] }, { run: { room: 'main', said: [said] }, log: { rows: () => [row] }, store: { agentName: () => 'Beeko' } })).card.warning ?? '');
  for (const [name, named, other] of [['สมชาย', 'เขียนถึงสมชายหน่อย', 'เขียนอีเมลสั้นๆ'], ['សុខា', 'សូមសរសេរទៅសុខាផង', 'សូមសរសេរអ៊ីមែល'], ['민수', '민수에게 메일을 써 줘', '메일을 써 줘']]) {
    assert.equal(await warns(name, named), false, `${name} is named`); assert.equal(await warns(name, other), true, `${name} is not named`);
  }
});
