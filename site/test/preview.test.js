// The card that chats and X show for a link: every address in it is a full one, and the picture is there, whole and light.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url)), folder = mkdtempSync(join(tmpdir(), 'beeko-preview-'));
after(() => rmSync(folder, { recursive: true, force: true }));
execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(root, 'scripts/build-site.mjs'), folder], { cwd: root });
const { site } = JSON.parse(readFileSync(join(root, 'brand.json'), 'utf8'));
const tags = (page) => Object.fromEntries([...readFileSync(join(folder, page), 'utf8').split('</head>')[0].matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)">/g)].map(([, name, value]) => [name, value]));

/** Width and height, as the file itself has them. */
function size(jpeg) {
  for (let at = 2; at < jpeg.length; at += 2 + jpeg.readUInt16BE(at + 2)) if ([0xc0, 0xc1, 0xc2].includes(jpeg[at + 1])) return [jpeg.readUInt16BE(at + 7), jpeg.readUInt16BE(at + 5)];
}

for (const [page, path] of [['index.html', '/'], ['guide.html', '/guide.html']]) test(`a link to ${page} has a whole preview`, () => {
  const card = tags(page);
  assert.match(site, /^https:\/\/[\w.-]+$/, 'brand.json holds the address of the website, without a path');
  assert.equal(card['og:url'], site + path);
  for (const name of ['og:image', 'twitter:image']) assert.equal(card[name], `${site}/preview.jpg`, 'a file name alone shows no picture on X');
  assert.equal(card['twitter:card'], 'summary_large_image');
  assert.ok(card['og:title'].length <= 70 && card['og:description'].length <= 160, 'longer words are cut off');
  assert.ok(card['twitter:title'].length <= 12, 'on X a longer one covers the eyes');
  const picture = readFileSync(join(folder, 'preview.jpg'));
  assert.deepEqual(size(picture), [Number(card['og:image:width']), Number(card['og:image:height'])]);
  assert.ok(picture.length < 300 * 1024, 'WhatsApp leaves out a picture that is too heavy');
});
