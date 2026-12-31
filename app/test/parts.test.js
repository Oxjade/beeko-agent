// The licences of the parts that other people made.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { needed } from '../../server/packages.mjs';
import { buildApp } from '../../scripts/build-app.mjs';
import { FILE, IN_APP, notices } from '../../scripts/notices.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('PARTS.txt has the licence of every part, and the app brings it along', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'beeko-parts-')); t.after(() => rmSync(folder, { recursive: true, force: true }));
  const text = readFileSync(FILE, 'utf8'), built = await buildApp(folder, { quiet: true });
  assert.ok(text === notices(), 'A package has changed. Run: node scripts/notices.mjs');
  assert.equal(readFileSync(join(folder, 'licenses.txt'), 'utf8'), text);
  assert.ok(built.packages.includes('three')); for (const name of built.packages) assert.ok(IN_APP.includes(name), `${name} is in the app, but not in IN_APP in scripts/notices.mjs`);
  for (const name of Object.keys(JSON.parse(read('app/package.json')).dependencies)) if (name !== '@beeko/shared') assert.ok(IN_APP.includes(name), name);
  const { packages } = JSON.parse(read('package-lock.json'));
  for (const path of needed(packages)) assert.ok(text.includes(`\n${path.split('node_modules/').at(-1)} ${packages[path].version}\n`), path);
  for (const words of ['Mozilla Public License', 'https://github.com/kewisch/ical.js', 'Apache License', 'libphonenumber', 'sherpa-onnx', 'Open RAIL-M', 'Silero', 'Moonshine', 'Copyright (c) 2019 Amazon', 'SIL OPEN FONT LICENSE']) assert.ok(text.includes(words), words);
});

test('as long as Beeko has no licence, README.md says so', () => {
  const open = !existsSync(new URL('../../LICENSE', import.meta.url));
  assert.equal(/licence Beeko itself gets is not chosen yet/.test(read('README.md')), open); assert.equal(/licence of Beeko itself is not chosen yet/.test(read('PARTS.txt')), open);
});
