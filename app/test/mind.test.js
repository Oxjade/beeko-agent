// The lights in the brain: everything Beeko knows has a place of its own and keeps it. And the way from one thing to another.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, Quaternion, Scene, Vector3 } from 'three';
import { mountMarks } from '../../look/marks.js';
import { brainSpot, order, spotCount } from '../../look/shapes.js';
import { Straight } from '../../look/straight.js';

function lights() {
  const corner = new BufferAttribute(new Float32Array(9), 3), block = { place: corner, out: corner, index: { array: [0, 1, 2] } }, waves = [];
  const uniforms = { uLit: { value: new Float32Array(spotCount) }, uTurn: { value: Array(5).fill(new Quaternion()) }, uMove: { value: Array(5).fill(new Vector3()) }, uScene: { value: new Quaternion() }, uFar: { value: 7 } };
  const marks = mountMarks({ scene: new Scene(), uniforms, shared: '', block, pulse: (at) => waves.push(at) });
  const run = (seconds) => { for (let t = 0; t < seconds; t += 1 / 120) marks.move(1 / 120, 1); };
  return { marks, waves, run, lit: () => [...uniforms.uLit.value].filter((v) => v > 0.5).length };
}
const facts = (n) => Array.from({ length: n }, (_, i) => ({ id: `fact ${i * 31}` }));

test('the places on the brain are far enough apart for a finger', () => {
  const all = Array.from({ length: spotCount }, (_, i) => brainSpot(i).p), gaps = all.flatMap((a, i) => all.slice(i + 1).map((b) => Math.hypot(...a.map((v, k) => v - b[k]))));
  assert.equal(spotCount, 60);
  assert.ok(Math.min(...gaps) > 0.2, `closest ${Math.min(...gaps)}`);
});

test('a light has the same place on every visit, whatever comes and goes around it', () => {
  const one = lights(), list = facts(30);
  one.marks.set(list);
  const first = one.marks.spots();
  assert.equal(new Set(Object.values(first)).size, 30);
  const other = lights();
  other.marks.set(list);
  assert.deepEqual(other.marks.spots(), first);
  one.marks.set(facts(45).slice(5)); one.marks.set(facts(90));
  assert.deepEqual(Object.fromEntries(list.map(({ id }) => [id, one.marks.spots()[id]])), first);
  assert.equal(new Set(Object.values(one.marks.spots())).size, 60);
});

test('a few lights stand all over the brain, and not in one corner of it', () => {
  for (const n of [6, 10, 14]) for (const start of [0, 7, 100]) {
    const { marks } = lights();
    marks.set(Array.from({ length: n }, (_, i) => ({ id: `line ${start + i * 13}` })));
    const all = Object.values(marks.spots()).map((spot) => brainSpot(spot).p), wide = (k) => Math.max(...all.map((p) => p[k])) - Math.min(...all.map((p) => p[k]));
    const closest = Math.min(...all.flatMap((a, i) => all.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))));
    assert.ok(wide(0) > 1.7 && wide(1) > 1 && closest > 0.25, `${n} from ${start}: ${wide(0).toFixed(2)} wide, ${wide(1).toFixed(2)} high, ${closest.toFixed(2)} apart`);
    for (const side of [-1, 1]) assert.ok(all.filter((p) => Math.sign(p[0]) === side).length >= n * 0.25, 'both halves have some');
  }
});

test('what is forgotten leaves while it still glows, and loses its light on the way down', () => {
  const { marks, run } = lights();
  marks.set(facts(5)); run(4);
  const leaving = () => { const { lamp, at } = marks.mesh.geometry.attributes, i = Array.from({ length: marks.mesh.geometry.instanceCount }, (_, n) => n).find((n) => lamp.getZ(n) === 2); return { lit: lamp.getX(i), y: at.getY(i), size: at.getW(i) }; };
  marks.set(facts(5).slice(1)); run(0.05);
  const first = leaving();
  assert.ok(first.lit > 0.9 && first.size > 0.045, 'it goes at once, as bright as one that comes');
  run(0.75);
  const later = leaving();
  assert.ok(later.y < first.y - 0.2 && later.lit > 0.3 && later.lit < 0.9, `${(first.y - later.y).toFixed(2)} lower it shines with ${later.lit.toFixed(2)}`);
  run(3); assert.equal(marks.mesh.geometry.instanceCount, 4);
});

test('a place that was remembered counts more than the one an id would get', () => {
  const { marks } = lights();
  marks.set([{ id: 'a', spot: 41 }, { id: 'b', spot: 41 }, { id: 'c', spot: 999 }]);
  const spots = marks.spots();
  assert.equal(spots.a, 41); assert.notEqual(spots.b, 41); assert.ok(spots.c < 60);
});

test('the first lights are simply there, a new one flies in, a forgotten one goes out', () => {
  const { marks, waves, run, lit } = lights();
  marks.set(facts(6)); run(4);
  assert.equal(lit(), 6); assert.equal(waves.length, 0); assert.equal(marks.busy, false);
  marks.set(facts(7)); run(0.3); assert.equal(lit(), 6); run(4);
  assert.equal(lit(), 7); assert.equal(waves.length, 1);
  marks.set(facts(7).slice(1)); run(4);
  assert.equal(lit(), 6); assert.equal(marks.busy, false);
});

test('new words for the same thing keep its light, and searching only dims', () => {
  const { marks, waves, run, lit } = lights(), list = facts(4);
  marks.set(list); run(4);
  const { [list[2].id]: place } = marks.spots();
  marks.set(list.map((item, i) => (i === 2 ? { id: 'changed', was: item.id } : item))); run(4);
  assert.equal(marks.spots().changed, place); assert.equal(lit(), 4); assert.equal(waves.length, 0);
  marks.set(list.map((item, i) => (i === 2 ? { id: 'changed', lit: 1 } : { ...item, lit: 0.1 }))); run(4);
  assert.equal(lit(), 1);
});

test('the blocks get from every thing to every other, and from a change of mind too', () => {
  const run = (way, seconds) => { for (let t = 0; t < seconds; t += 1 / 120) way.move(1 / 120); };
  for (const from of order.keys()) for (const to of order.keys()) for (const third of order.keys()) for (const when of [0.1, 0.4, 0.8, 1.1]) {
    const way = new Straight(from, () => true);
    way.wanted = to; run(way, when);
    way.wanted = third; run(way, 4);
    assert.ok(way.still && way.near(third) > 0.99, `${from} to ${to}, then ${third} after ${when} s`);
  }
});

test('while a thing is not ready the blocks wait where they are', () => {
  let ready = false;
  const way = new Straight(1, (i) => i !== 4 || ready), run = (seconds) => { for (let t = 0; t < seconds; t += 1 / 120) way.move(1 / 120); };
  way.wanted = 4; run(2); assert.equal(way.near(1), 1);
  ready = true; run(3); assert.ok(way.near(4) > 0.99);
});
