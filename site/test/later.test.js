// What comes with a later version (shared/later.js) is promised nowhere as if it worked today.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { later } from '../../shared/later.js';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('lights, heating, plugs and locks are only named as something that comes later', { skip: later.smartHome }, () => {
  const { now, untried, next } = JSON.parse(read('src/today.json')), fits = /\blights?\b|heating|\bplugs?\b|\block(s|ing)?\b a door|\blocks\b|home assistant|unlock\w* a door/i;
  assert.deepEqual([...now, ...untried].filter((line) => fits.test(line)), []);
  assert.equal(next.filter((line) => fits.test(line)).length, 1);
  for (const name of ['src/index.html', 'src/guide.html', '../README.md']) for (const line of read(name).split('\n')) if (fits.test(line) && !line.includes('<output>')) assert.match(line, /\blater\b/i, `${name}: ${line.trim().slice(0, 160)}`);
  // The scene of the house stays as it is, with its line <output>. The tag beside its headline says when.
  assert.match(read('src/index.html'), /of your home\. <em class="tag">Coming later<\/em>/);
  assert.match(read('src/menu.js'), /name: 'Your home', line: 'Coming later/);
});
