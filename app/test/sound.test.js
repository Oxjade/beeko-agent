// The clips of the app in a browser that starts sound only inside a tap, as the one on an iPhone does. It lets a sound element play later only when that same element was played in a tap.
import './still.js';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { card } from './sound-card.js';

const { createSound } = await import('../src/sound.js'), wait = (ms) => new Promise((done) => setTimeout(done, ms));
let before = performance.now(); const beat = setInterval(() => { const at = performance.now(); window.step(Math.min(100, at - before)); before = at; }, 8); after(() => clearInterval(beat));
let tap = false, played = [], deaf = false;
const inTap = (fn) => { tap = true; try { return fn(); } finally { tap = false; } };
class PhoneAudio {
  constructor() { this.duration = 0.05; this.src = ''; this.free = false; this.from = null; }
  get currentTime() { return this.from === null || deaf ? 0 : Math.min(this.duration, (performance.now() - this.from) / 1000); }
  pause() { clearTimeout(this.soon); }
  play() {
    if (tap) this.free = true;
    if (!this.free) return Promise.reject(Object.assign(new Error('only in a tap'), { name: 'NotAllowedError' }));
    clearTimeout(this.soon); this.from = performance.now(); if (/voices/.test(this.src)) played.push(this.src);
    if (!deaf) this.soon = setTimeout(() => this.onended?.(), 50);
    return Promise.resolve();
  }
}
test.beforeEach(() => {
  card(); AudioContext.prototype.createAnalyser = () => ({ connect() {}, getFloatTimeDomainData() {} }); AudioContext.prototype.createMediaElementSource = () => ({ connect() {} });
  globalThis.Audio = PhoneAudio; played = []; deaf = false;
  globalThis.fetch = async (url) => ({ ok: !/missing/.test(url), blob: async () => url }); const make = URL.createObjectURL; URL.createObjectURL = (blob) => (typeof blob === 'string' ? `blob:${blob}` : make(blob));
});
const heard = (sound, url) => new Promise((done) => { const late = setTimeout(done, 10_000, 'nobody hears of an end'); sound.clip(url, { onend: (...how) => { clearTimeout(late); done(how); } }); });

test('clips that come long after the tap are heard, when the tap was told', async () => {
  const sound = createSound(); inTap(() => sound.wake()); await wait(80);
  for (const name of ['one', 'two']) { await sound.bring(`voices/${name}.mp3`); assert.deepEqual(await heard(sound, `voices/${name}.mp3`), [false, false]); await wait(20); }
  assert.deepEqual(played, ['blob:voices/one.mp3', 'blob:voices/two.mp3']);
});
test('a clip that has still to be fetched in the tap is heard, and the silence before it does not count as its end', async () => {
  const sound = createSound(); let early = false; globalThis.fetch = async (url) => { await wait(90); return { ok: true, blob: async () => url }; };
  const how = await inTap(() => new Promise((done) => sound.clip('voices/late.mp3', { onat: () => { early ||= !played.length; }, onend: (...all) => done([...all, played.length]) })));
  assert.deepEqual([...how, early], [false, false, 1, false]);
});
test('it says when nothing can be heard: without a tap, without the file, and when the browser only pretends to play', async () => {
  const sound = createSound(); await sound.bring('voices/one.mp3');
  assert.deepEqual(await heard(sound, 'voices/one.mp3'), [true, true]);
  inTap(() => sound.wake()); assert.deepEqual(await heard(sound, 'voices/missing.mp3'), [true, true]);
  deaf = true; assert.deepEqual(await heard(sound, 'voices/one.mp3'), [true, true]);
  deaf = false; const stopped = new Promise((done) => sound.clip('voices/one.mp3', { onend: (...how) => done(how) })); sound.stop(); assert.deepEqual(await stopped, [true, false], 'somebody who stops it is told nothing');
});
