// What the phone sees of a screen: the picture itself, and what is let through from another machine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jpegOf } from '../src/screen/jpeg.js';
import { around, isPicture, NO_PICTURE, packed, shrink, View, viewFrom } from '../src/screen/view.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const plain = (width, height, [r, g, b] = [255, 255, 255]) => { const pixels = Buffer.alloc(width * height * 4); for (let at = 0; at < pixels.length; at += 4) { pixels[at] = b; pixels[at + 1] = g; pixels[at + 2] = r; } return { x: 0, y: 0, width, height, pixels }; };
const noise = (width, height) => { let last = 7; const one = plain(width, height); for (let at = 0; at < one.pixels.length; at++) one.pixels[at] = last = (last * 1103515245 + 12345) & 0x7fffffff; return one; };
/** The size that stands in a JPEG. */
const sizeIn = (data) => { const bytes = Buffer.from(data, 'base64'), at = bytes.indexOf(Buffer.from([0xff, 0xc0])); return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]; };

test('a picture is a whole JPEG of the right size, and one that is hard to pack still fits', async () => {
  const bytes = await jpegOf(plain(37, 21, [139, 69, 240]));
  assert.deepEqual([bytes.readUInt16BE(0), bytes.readUInt16BE(bytes.length - 2), ...sizeIn(bytes.toString('base64'))], [0xffd8, 0xffd9, 37, 21]);
  const small = shrink(plain(2400, 1200, [10, 20, 30]), 2);
  assert.deepEqual([small.width, small.height, ...small.pixels.subarray(0, 3)], [1200, 600, 30, 20, 10]);
  const hard = await packed(noise(1600, 900));
  assert.ok(isPicture(hard.data), `${hard.data.length} letters`);
  assert.deepEqual(sizeIn(hard.data), [hard.width, hard.height]);
});

test('the picture on a card fits into a card, also when the button lies at the edge or outside', async () => {
  for (const place of [{ x: 0, y: 0, width: 40, height: 20 }, { x: 1580, y: 890, width: 60, height: 30 }, { x: -500, y: 4000, width: 10, height: 10 }, null]) {
    const data = await around(noise(1600, 900), place);
    assert.ok(isPicture(data) && data.length < 80_000, JSON.stringify(place));
  }
  assert.equal(await around(null, null), undefined);
});

test('from another machine only what a phone knows comes through', () => {
  const data = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString('base64'), good = { n: 3, width: 40, height: 30, data, says: 'Press "Save"', did: true, at: [0.1, 0.2, 0.3, 0.4] };
  assert.deepEqual(viewFrom({ ...good, more: '<b>', none: '' }), good);
  for (const bad of [{ data: '<svg onload=x>' }, { data: 'x'.repeat(200_000) }, { data: 5 }, { width: 1e9 }, { n: 'a' }, { height: undefined }]) assert.equal(viewFrom({ ...good, ...bad }), null, JSON.stringify(bad).slice(0, 40));
  assert.deepEqual(viewFrom({ says: 'a\u202eb\nc', at: [1, 2, 3], did: 'yes' }), { says: 'a b c' });
  assert.deepEqual(viewFrom({ says: 'x'.repeat(900) }).says.length, 400);
  for (const nothing of [undefined, null, 7, 'x']) assert.deepEqual(viewFrom(nothing), {});
});

test('only while somebody watches, only when something changed, and a cursor that blinks waits', async () => {
  const sent = [], view = new View((message) => sent.push(message)), window = plain(100, 80);
  let looks = 0;
  view.begin(async () => { looks++; return { ...window, pixels: Buffer.from(window.pixels) }; });
  await wait(900); assert.deepEqual([looks, sent.length], [0, 0], 'nobody watches');
  view.watch(true); await wait(200);
  assert.deepEqual([sent.length, sent[0].n, sent[0].width], [1, 1, 100]);
  view.seen(1); await wait(1500); assert.ok(looks > 2); assert.equal(sent.length, 1, 'it looks the same');
  window.pixels.fill(0, 0, 4 * 20); await wait(900); assert.equal(sent.length, 1, 'a few dots can wait');
  view.mark({ says: 'Press "Save"', place: { x: 10, y: 20, width: 30, height: 8 }, did: true }); await wait(200);
  assert.deepEqual(sent.slice(1).map(({ n, at, did }) => [n, at, did]), [[undefined, [0.1, 0.25, 0.3, 0.1], true], [2, [0.1, 0.25, 0.3, 0.1], true]], 'but not after a step');
  view.watch(false); const before = looks; window.pixels.fill(0); await wait(900);
  assert.deepEqual([looks, sent.length], [before, 3]);
  view.end();
});

test('where a desktop gives no picture, the phone still reads each step', async () => {
  const sent = [], view = new View((message) => sent.push(message));
  view.watch(true); view.begin(async () => null); await wait(100);
  view.mark({ says: 'Press "Save"', place: null }); view.mark({ says: 'Pressed "Save"', place: null, did: true }); await wait(100);
  assert.deepEqual(sent, [{ none: NO_PICTURE }, { none: NO_PICTURE, says: 'Press "Save"' }, { none: NO_PICTURE, says: 'Pressed "Save"', did: true }]);
  view.end();
});
