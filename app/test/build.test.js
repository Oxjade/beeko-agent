// The build, the names in brand.json, and what the server sends along with the app's files.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import brand from '../../brand.json' with { type: 'json' };
import { startHub } from '../../hub/test/helpers.js';
import { buildApp } from '../../scripts/build-app.mjs';

test('the pictures draw with shaders of their own, because the build leaves out the ones of three.js', () => {
  for (const folder of ['../src/', '../../look/']) for (const name of readdirSync(new URL(folder, import.meta.url), { recursive: true }).filter((file) => file.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(new URL(`${folder}${name}`, import.meta.url), 'utf8'), /#include <|\b(?:Mesh\w+|Points|Sprite|Line\w+|Shadow)Material\b|\.shadowMap\b|\.background = new /, `${name} needs them, see "shaders" in scripts/build-app.mjs`);
  }
});

test('the style of one page leaves the parts of the other pages alone', () => {
  // All styles are in one file for the phone. "list" on one page once hid the marks on another page that has a "list" too.
  // pages.css is for all pages. These few are meant: the light of a waiting card is on the bar of a call too, and the rest say the same in both places.
  const shared = new Set(['pages.css', 'app.css']), meant = new Set(['card-lamp', 'caption', 'how-far', 'out']), folder = new URL('../src/', import.meta.url), bare = new Map(), within = [];
  for (const name of readdirSync(folder).filter((file) => file.endsWith('.css'))) {
    for (const [, all] of readFileSync(new URL(name, folder), 'utf8').replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const one of all.split(/,(?![^(]*\))/).map((text) => text.trim())) {
      const alone = /^\.app \.([\w-]+)$/.exec(one)?.[1], part = /^\.(?!app \.[\w-]+$).*[ >]\.([\w-]+)$/.exec(one)?.[1];
      if (alone && !shared.has(name)) bare.set(alone, name); else if (part) within.push({ part, name, one });
    }
  }
  assert.ok(bare.size > 20 && within.length > 200, `${bare.size} ${within.length}`);
  assert.deepEqual(within.filter(({ part, name }) => bare.has(part) && bare.get(part) !== name && !meant.has(part)).map(({ part, name, one }) => `${bare.get(part)} dresses .${part}, and so does ${name}: ${one}`), []);
});

test('the app is built, small, and served safely', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'beeko-build-'));
  const built = await buildApp(folder, { quiet: true });
  assert.ok(built.firstLoad < 220, `the first load is ${built.firstLoad} KB`);
  // What every paired phone loads after that, in a quiet moment. Without a limit of its own it would grow unseen.
  assert.ok(built.after.length > 5 && built.afterLoad < 110, `after the start ${built.afterLoad} KB more are loaded`);
  const page = readFileSync(join(folder, 'index.html'), 'utf8');
  assert.match(page, new RegExp(`<title>${brand.name}</title>`));
  assert.doesNotMatch(page, /\{\{|src="\/|href="\//);
  assert.ok(built.files.some((name) => /jsQR/i.test(name)) && ![built.script, ...built.first].some((name) => readFileSync(join(folder, name), 'utf8').includes('inversionAttempts:"attemptBoth"') && /jsQR/i.test(name)));
  // What only somebody who listens needs comes when it is needed, each known by something that stands in no other part.
  const now = [built.script, ...built.first].map((name) => readFileSync(join(folder, name), 'utf8')).join('\n'), all = built.files.filter((name) => name.endsWith('.js')).map((name) => readFileSync(join(folder, name), 'utf8')).join('\n');
  for (const mark of ['latencyHint', 'so your phone speaks', 'wakeLock', 'bash|shell|zsh']) { assert.ok(all.includes(mark), `${mark} is somewhere`); assert.ok(!now.includes(mark), `${mark} is not in the first load`); }
  for (const [mark, there] of [['totalEmissiveRadiance', false], ['sRGBTransferOETF', true]]) assert.equal(now.includes(mark), there, `${mark} of three.js`);
  const own = await startHub({ appFolder: folder });
  const get = (path, headers) => fetch(`${own.origin}/${path}`, { headers });
  const first = await get('');
  assert.equal(first.headers.get('cache-control'), 'no-cache');
  assert.match(first.headers.get('content-security-policy'), new RegExp(`connect-src 'self' ws://${new URL(own.origin).host} wss:`));
  const script = await get(built.script);
  assert.match(script.headers.get('cache-control'), /immutable/);
  assert.equal(script.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.deepEqual([script.headers.get('content-encoding'), script.headers.get('vary')], ['gzip', 'accept-encoding']);
  assert.equal(await script.text(), readFileSync(join(folder, built.script), 'utf8'));
  const plain = await get(built.script, { 'accept-encoding': 'identity' });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.equal((await plain.arrayBuffer()).byteLength, readFileSync(join(folder, built.script)).length);
  // What the browser has already is only asked for, not loaded again: the page and a voice, but not in the other form.
  const voice = built.files.find((name) => name.startsWith('voices/'));
  for (const name of ['', voice]) {
    const had = await get(name), mark = had.headers.get('etag'); assert.ok((await had.arrayBuffer()).byteLength > 100); assert.match(mark, /^"[\w-]{16}"$/);
    const again = await get(name, { 'if-none-match': `"other", W/${mark}` }); assert.deepEqual([again.status, (await again.arrayBuffer()).byteLength, again.headers.get('etag'), again.headers.get('cache-control')], [304, 0, mark, 'no-cache']); assert.ok(again.headers.get('content-security-policy'));
    assert.equal((await get(name, { 'if-none-match': '"other"' })).status, 200);
  }
  assert.equal((await get('', { 'if-none-match': first.headers.get('etag'), 'accept-encoding': 'identity' })).status, 200);
  writeFileSync(join(folder, voice), readFileSync(join(folder, voice)).fill(1, 0, 1)); const old = (await get(voice, { 'if-none-match': 'x' })).headers.get('etag'); await new Promise((done) => setTimeout(done, 20)); writeFileSync(join(folder, voice), readFileSync(join(folder, voice)).fill(2, 0, 1));
  assert.equal((await get(voice, { 'if-none-match': old })).status, 200, 'as long as before, and still another one');
  assert.equal((await get('app.webmanifest')).headers.get('content-type'), 'application/manifest+json');
  await own.close();
  rmSync(folder, { recursive: true });
});

test('nothing but the first screen loads with the start: the rest waits for the quiet moment, and the build counts it', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8'), main = read('../src/main.js'), end = main.slice(main.indexOf('window.ready = true;')), [soon] = /quiet\.then\(\(\) => \{[^\n]*\}\);/.exec(end) ?? [''], rest = end.replace(soon, '');
  assert.match(soon, /cards\.load\(\).*talk\.load\(\).*push\.js.*question\(\)/); assert.doesNotMatch(rest, /\.load\(\)|push\.js|question\(\)/);
  const listed = /const QUIET = (\[[^\]]*\])/.exec(read('../../scripts/build-app.mjs'))[1];
  for (const name of ['talk.js', 'card-sheet.js', 'push.js', 'sign.js', 'welcome-link.js']) assert.ok(listed.includes(`'${name}'`), name);
});
