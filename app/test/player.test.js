// The player with a stand-in for the sound card: one that plays, one that stays closed as on an iPhone after a phone call, and one that opens when it is asked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { player } from '../src/player.js';
import { card } from './sound-card.js';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const sound = (seconds) => new Float32Array(Math.round(seconds * 1000)).fill(0.1);
function make(how) { card(how); const seen = [], it = player(1000, { over: (id, stopped) => seen.push(['over', id, stopped]), closed: () => seen.push('closed') }); return { it, seen }; }

test('a card that plays: the end is told once, and nobody is asked to tap', async () => {
  const { it, seen } = make(); it.add(1, sound(0.3)); it.add(1, sound(0.3), true); await wait(1400); assert.deepEqual(seen, [['over', 1, false]]); it.close();
});
test('a card that stays closed: within a second it is known', async () => {
  const { it, seen } = make({ state: 'suspended', resumes: false }); it.add(1, sound(1.2), true); await wait(700); assert.deepEqual(seen, []); await wait(350); assert.deepEqual(seen, ['closed']); assert.equal(it.context.asked, 1); it.close();
});
test('a card that opens when it is asked goes on by itself', async () => {
  const { it, seen } = make({ state: 'suspended' }); it.add(1, sound(0.3), true); await wait(1300); assert.deepEqual(seen, [['over', 1, false]]); it.close();
});
test('a phone call in the middle of a sentence', async () => {
  const { it, seen } = make({ resumes: false }); it.add(1, sound(3), true); await wait(400); it.context.to('interrupted'); await wait(1000); assert.deepEqual(seen, ['closed']); it.stop(); it.close();
});
test('the end is told when it was heard: by what the browser says, and 0.4 seconds later when it says nothing', async () => {
  for (const [late, least] of [[0.25, 440], [null, 590]]) { const { it, seen } = make({ late }), at = performance.now(); it.add(1, sound(0.15), true); while (!seen.length) await wait(5); assert.ok(performance.now() - at >= least, `${late}: ${performance.now() - at}`); it.close(); }
});
test('a tap is quiet at once, without waiting for the output', async () => { const { it, seen } = make({ late: null }); it.add(1, sound(2), true); await wait(50); it.stop(); await wait(60); assert.deepEqual(seen, [['over', 1, true]]); it.close(); });
test('a sentence that is not wanted any more leaves no hole, and the one before is heard to its end', async () => {
  const { it, seen } = make(), first = it.add(1, sound(0.3), true); it.add(2, sound(5), true); assert.ok(it.ahead > 5); it.drop(2); const third = it.add(3, sound(0.2), true);
  assert.ok(Math.abs(third - first - 0.3) < 0.001, `${third - first}`); while (seen.length < 2) await wait(10); assert.deepEqual(seen, [['over', 1, false], ['over', 3, false]]); it.close();
});
test('at rest between two conversations: the card is closed, nobody is told, and the next tap opens it', async () => {
  const { it, seen } = make(); it.rest(); await wait(1000); assert.equal(it.context.state, 'suspended'); assert.deepEqual(seen, []); await it.wake(); assert.equal(it.context.state, 'running'); it.add(1, sound(0.1), true); await wait(400); assert.deepEqual(seen, [['over', 1, false]]); it.close();
});
