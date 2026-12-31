// A row that opens. A browser draws it in the flows, and here is only what must hold while it moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pass } from './still.js';
import { paper } from './paper.js';

paper();
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };
const { el } = await import('../src/dom.js');
const Element = el('p').constructor;
Object.defineProperties(Element.prototype, { offsetHeight: { get: () => 60 }, clientWidth: { get: () => 350 } });
Object.assign(Element.prototype, { contains: () => false, closest: () => null });
const { row } = await import('../src/parts.js'), { living } = await import('../src/pages/living.js');

test('a row that is shut and opened again before it has come to rest can still be used', async () => {
  const one = living(row({ title: 'Browser', onclick() {} }), { inside: () => ({ el: el('div.inside', {}, el('button', {}, 'Install the browser')) }) }), drawer = one.el.querySelector('.drawer');
  one.come(); await pass(2000); // It has its place.
  one.open(); await pass(100);
  one.shut(); await pass(100);
  assert.equal(drawer.inert, true, 'what is leaving takes no tap');
  one.open(); await pass(2000);
  assert.ok(one.opened);
  assert.equal(drawer.inert, false, 'or its buttons would be dead for good');
  one.end();
});
