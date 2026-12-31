// Looking on while Beeko uses the browser: which picture goes to which phone, and when. The browser here is pretend.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { Watch } from '../src/browser/watch.js';

const soon = () => new Promise((done) => setTimeout(done, 5));
function pretend(t) {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const calls = [], page = { id: 'one', docs: 1, bare: 0 }, sent = [], browser = Object.assign(new EventEmitter(), { page, sessions: new Map([['one', {}], ['two', {}]]), cdp: Object.assign(new EventEmitter(), { call: async (method, params, id) => { calls.push([method, params.quality ?? '', id].filter((one) => one !== '').join(' ')); return {}; } }) });
  const watch = new Watch(browser, (phone, { n, data, width, height }) => sent.push([phone, n, data, width, height]));
  t.after(() => watch.stop());
  return { browser, watch, sent, calls, later: (ms) => { now += ms; }, frame: (data, sessionId = browser.page.id) => browser.cdp.emit('event', { method: 'Page.screencastFrame', sessionId, params: { data, sessionId: 7, metadata: { deviceWidth: 1280, deviceHeight: 900 } } }), took: () => sent.splice(0) };
}

test('a phone gets one picture at a time, and after each the newest one', async (t) => {
  const { watch, frame, took, calls } = pretend(t);
  await watch.add('ada');
  assert.deepEqual(calls, ['Page.startScreencast 50 one']);
  frame('a'); frame('b'); frame('c');
  assert.deepEqual(took(), [['ada', 1, 'a', 1280, 900]]);
  watch.shown('ada', 1);
  assert.deepEqual(took(), [['ada', 2, 'c', 1280, 900]], 'the one between is left out');
  watch.shown('ada', 1); watch.shown('ada', 2);
  assert.deepEqual(took(), [], 'nothing new, so nothing goes');
  await watch.add('lena');
  assert.deepEqual(took(), [['lena', 1, 'c', 1280, 900]], 'who comes later sees at once what is there');
  assert.equal(calls.length, 1, 'for two phones the browser draws once');
});

test('on a slow line the pictures get coarser, and one that was lost holds up nothing', async (t) => {
  const { watch, frame, took, calls, later } = pretend(t);
  await watch.add('ada');
  frame('a'); later(1500); watch.shown('ada', 1); await soon();
  assert.deepEqual(calls.filter((call) => /start/.test(call)), ['Page.startScreencast 50 one', 'Page.startScreencast 22 one']);
  frame('b'); frame('c');
  assert.deepEqual(took().map(([, n, data]) => [n, data]), [[1, 'a'], [2, 'b']]);
  later(6000); frame('d');
  assert.deepEqual(took().map(([, n, data]) => [n, data]), [[3, 'd']]);
});

test('a page on which the person has typed is not shown, and neither is one that Beeko has left', async (t) => {
  const { browser, watch, frame, took, calls } = pretend(t);
  browser.page.bare = 1;
  await watch.add('ada');
  frame('secret');
  assert.deepEqual(took(), []);
  browser.page = { id: 'two', docs: 1, bare: 0 }; browser.emit('page'); await soon();
  assert.deepEqual(calls, ['Page.startScreencast 50 one', 'Page.stopScreencast one', 'Page.startScreencast 50 two']);
  frame('old', 'one');
  assert.deepEqual(took(), []);
  frame('new');
  assert.deepEqual(took().map(([, , data]) => data), ['new']);
  assert.equal(watch.remove('ada'), true);
  await watch.stop();
  assert.equal(calls.at(-1), 'Page.stopScreencast two');
});
