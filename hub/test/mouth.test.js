// The speaking process, with a stand-in for it: it ends, hangs, is slow, has no memory, and is not waited for when nobody wants what it makes.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Mouth } from '../src/voice/mouth.js';

const child = fileURLToPath(new URL('./mouth-child-stand.js', import.meta.url)), GB = 1024 ** 3;
const made = []; after(() => Promise.all(made.map((mouth) => mouth.close()))); // Also when a test fails, or its process would keep the tests running.
function make(more = {}) {
  const it = { time: 0, free: 4 * GB, came: [], failed: [], wake: () => {} };
  const mouth = it.mouth = new Mouth({ folder: '/none', child, free: () => it.free, now: () => performance.now() + it.time, onsound: (s) => { it.came.push({ ...s, at: performance.now() }); it.wake(); }, onfail: (ids, why) => { it.failed.push([ids, why]); it.wake(); }, ...more });
  made.push(mouth); it.until = async (test) => { while (!test()) await new Promise((done) => { it.wake = done; }); };
  return Object.assign(it, { say: (id, text, first) => mouth.say({ id, text, first }) });
}

test('in order, the first ones quicker, and the process gets no key', async () => {
  process.env.SECRET = 'k'; const it = make(); it.say(1, 'One.', true); it.say(2, 'Two.'); await it.until(() => it.came.length === 2); delete process.env.SECRET;
  assert.deepEqual(it.came.map(({ id }) => id), [1, 2]); await it.mouth.close();
});
test('nobody waits for a piece that nobody wants: it starts again, and that is no crash', async () => {
  const it = make(), long = `work 6000 sound 9 ${'a'.repeat(150)}`; it.say(1, 'One.'); await it.until(() => it.came.length === 1);
  for (let id = 2; id < 10; id += 2) { it.say(id, long); await new Promise((done) => setTimeout(done, 30)); it.mouth.stop(); const from = performance.now(); it.say(id + 1, 'Yes?', true); await it.until(() => it.came.at(-1).id === id + 1); assert.ok(performance.now() - from < 3000); }
  assert.equal(it.mouth.broken, false); assert.deepEqual(it.came.map(({ id }) => id), [1, 3, 5, 7, 9]); assert.deepEqual(it.failed, []); await it.mouth.close();
});
test('a short piece that nobody wants is left to end, that is quicker than starting again', async () => {
  const it = make(); it.say(1, 'One.'); await it.until(() => it.came.length === 1); const { pid } = it.mouth;
  it.say(2, 'work 200 sound 1'); it.mouth.stop(); it.say(3, 'Yes?'); await it.until(() => it.came.at(-1).id === 3); assert.equal(it.mouth.pid, pid); await it.mouth.close();
});
test('an interruption while the voice is still loading does not load it twice', async () => {
  const it = make(); it.say(1, 'work 2000 sound 5'); const { pid } = it.mouth; it.mouth.stop(); it.say(2, 'Yes?'); await it.until(() => it.came.length === 1); assert.deepEqual([it.came[0].id, it.mouth.pid], [2, pid]); await it.mouth.close();
});
test('three ends within ten minutes, and the phone speaks', async () => {
  const ended = [], it = make({ onended: (...all) => ended.push(all) }); for (const id of [1, 2, 3, 4]) it.say(id, 'die'); await it.until(() => it.failed.length === 4);
  assert.deepEqual(ended.map(([, gaveUp]) => gaveUp), [false, false, true], 'the page and the log hear of it');
  assert.deepEqual(it.failed.map(([ids]) => ids[0]), [1, 2, 3, 4]); assert.equal(it.failed[3][1], 'broken'); it.time += 11 * 60_000; assert.equal(it.mouth.broken, false); await it.mouth.close();
});
test('only a server that is far behind is too slow, and ten minutes later it is tried again', async () => {
  const it = make(); let id = 0; const all = async (took, n) => { while (n--) { it.say(++id, `work 5 sound 1 took ${took}`, true); const mine = id; await it.until(() => it.came.at(-1)?.id === mine); } }; // 24 characters should take 0.95 seconds.
  await all(1.7, 8); assert.equal(it.mouth.slow, false); await all(3, 5); assert.equal(it.mouth.slow, true);
  it.time += 11 * 60_000; assert.equal(it.mouth.slow, false); await all(0.8, 1); await it.mouth.close();
});
test('Japanese, Korean, Arabic and numbers are not slow: what counts is how much sound came out, not how many letters went in', async () => {
  // Letters, seconds of sound and seconds of work, measured with the real voice on a server that is quick enough.
  const real = { en: [[46, 2.2, 1.38], [81, 4.6, 2.07]], ja: [[23, 2.9, 1.56], [53, 9.4, 3.71]], ko: [[22, 2.4, 1.34], [60, 7.7, 2.76]], hi: [[48, 2.7, 1.52]], ar: [[48, 3.6, 2]], ru: [[53, 3.7, 1.65]], numbers: [[39, 6.1, 2.36]] };
  for (const [lang, pieces] of Object.entries(real)) for (const [times, slow] of [[1, false], [2.6, true]]) {
    const it = make(); for (let id = 1; id < 6; id++) { const [letters, sound, took] = pieces[id % pieces.length]; it.mouth.say({ id, lang, first: true, text: `work 5 sound ${sound} took ${took * times} `.padEnd(letters, 'a').slice(0, Math.max(letters, 32)) }); await it.until(() => it.came.at(-1)?.id === id); }
    if (!slow) assert.ok(it.mouth.pace > 0.5 && it.mouth.pace < 0.8, `${lang} ${it.mouth.pace}`); assert.equal(it.mouth.slow, slow, `${lang}, ${times} times the work`); await it.mouth.close();
  }
});
test('twenty Japanese letters are a long piece: when nobody wants it, nobody waits for its end', async () => {
  const it = make(); it.say(1, 'One.'); await it.until(() => it.came.length === 1); const { pid } = it.mouth;
  it.mouth.say({ id: 2, lang: 'ja', first: true, text: 'work 9000 sound 3 aa' }); it.mouth.stop(); it.say(3, 'Yes?'); await it.until(() => it.came.at(-1).id === 3); assert.notEqual(it.mouth.pid, pid); await it.mouth.close();
});
test('memory is asked for each time it starts, and given back when others need it', async () => {
  const it = make(); it.free = 600 * 1024 ** 2; assert.equal(await it.mouth.wake(), false); it.say(1, 'One.'); assert.deepEqual(it.failed, [[[1], 'memory']]);
  it.free = 3 * GB; it.say(2, 'Two.'); await it.until(() => it.came.length === 1);             // More is free now, so it speaks. Nothing was remembered.
  it.free = 500 * 1024 ** 2; it.say(3, 'Three.'); await it.until(() => it.came.length === 2);  // Its own use of memory does not count against it.
  it.free = 150 * 1024 ** 2; it.say(4, 'Four.'); await it.until(() => it.came.length === 3); assert.equal(it.mouth.pid, undefined); assert.equal(it.mouth.broken, false); // Now it goes.
});
test('close() waits until the process is gone', async () => { const it = make(); assert.equal(await it.mouth.wake(), true); const { pid } = it.mouth; await it.mouth.close(); assert.throws(() => process.kill(pid, 0)); });
test('ended in the middle: whoever asked is told, and nobody else', async () => {
  const it = make(); it.say(1, 'work 60000 sound 1'); it.say(2, 'Two.'); await it.mouth.wake(); await it.mouth.close(); assert.deepEqual(it.failed, [[[1, 2], 'closed']]);
  it.say(3, 'work 60000 sound 1'); await it.mouth.wake(); it.mouth.stop(); await it.mouth.close(); assert.equal(it.failed.length, 1); assert.equal(it.mouth.broken, false);
});
test('the trial says how quick this server is, and takes nothing from a conversation', async () => {
  const it = make(); it.say(1, 'work 60 sound 1'); const result = await it.mouth.test(['work 5 sound 1 took 0.5', 'work 5 sound 1 took 0.5'], { first: true });
  assert.equal(result.good, true); assert.ok(result.pace > 0.2 && result.pace < 0.6, `${result.pace}`); assert.deepEqual(it.came.map(({ id }) => id), [1]); it.say(2, 'Two.'); await it.until(() => it.came.length === 2);
  it.free = 1; await it.mouth.close(); assert.deepEqual(await it.mouth.test(['One.'], {}), { good: false, why: 'memory' });
});
