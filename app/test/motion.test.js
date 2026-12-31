// The clock: every frame is used up at once, whatever the screen, so nothing trembles at 90 or 144 pictures a second.
import assert from 'node:assert/strict';
import test from 'node:test';
import './still.js';

const { now, onMove, Spring } = await import('../../look/motion.js');

test('a movement at constant speed goes the same way in every frame', () => {
  let at = 0, longest = 0;
  const off = onMove((dt) => { at += dt; longest = Math.max(longest, dt); });
  for (const hertz of [48, 60, 72, 85, 90, 120, 144, 240]) for (let i = 0; i < 50; i++) {
    const from = at, begun = now();
    window.step(1000 / hertz);
    assert.ok(Math.abs(at - from - 1 / hertz) < 1e-9 && Math.abs(now() - begun - 1 / hertz) < 1e-9, `${hertz} pictures a second`);
  }
  assert.ok(longest <= 1.25 / 120 + 1e-9, 'no step is long enough to make a quick spring shake');
  off();
});

test('the quickest spring settles at every rate and never shoots over', () => {
  for (const hertz of [60, 72, 85, 90, 120, 144]) {
    const spring = new Spring(0, { time: 0.09 });
    let top = 0;
    spring.to = 1;
    const off = onMove((dt) => { top = Math.max(top, spring.move(dt)); });
    for (let i = 0; i < hertz / 2; i++) window.step(1000 / hertz);
    off();
    assert.ok(top < 1.001 && Math.abs(spring.value - 1) < 1e-3, `${hertz}: ${top}`);
  }
});

test('a seat that has no width for a moment, as while a window gets narrow, does not make Beeko disappear for good', async () => {
  const { flyingOrb } = await import('../src/flight.js'), layer = { add: () => () => {}, fade() {} };
  const beeko = flyingOrb({ renderer: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } }, layer: () => layer, add: () => () => {} });
  const seat = (x, w) => () => ({ x, y: 40, w, h: w, ribbon: false }), pause = () => { for (let i = 0; i < 180; i++) window.step(1000 / 60); };
  beeko.to(seat(400, 300)); pause();
  beeko.to(seat(0, 0)); window.step(16); beeko.to(seat(60, 46)); pause();
  const { x, w } = beeko.box;
  assert.ok(Math.abs(x - 60) < 1 && Math.abs(w - 46) < 1, `${x}, ${w}`);
  beeko.remove();
});
