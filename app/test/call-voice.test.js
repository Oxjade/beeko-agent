// The file with the voice for calls on the page of the own number: what its panel says in every state, and the made-up server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pass } from './still.js';
import { paper } from './paper.js';

paper();
const { callPanel } = await import('../src/pages/parts/call-voice.js'), { hears } = await import('../src/demo/people.js');
const { checkFromPhone } = await import('../../shared/from-phone.js'), { checkFromHub } = await import('../../shared/from-hub.js').catch(() => ({})), size = 30_502_413;

test('the panel says what is missing, how much comes and what happens until then', () => {
  const none = callPanel({ state: 'none', size }); assert.equal(none.title, 'Calls need one download'); assert.deepEqual(none.act, ['Download 31 MB', 'load']); assert.match(none.text, /^31 MB for your server, from GitHub:/); assert.match(none.text, /your own phone app opens/);
  assert.match(callPanel({ state: 'none', size: size + 140_747_272 }).text, /^171 MB for your server, from GitHub and npm:/);
  const loading = callPanel({ state: 'loading', size, got: size / 2 }); assert.equal(loading.bar, 0.5); assert.deepEqual(loading.act, ['Stop', 'stop']); assert.match(loading.text, /^15 of 31 MB\./); assert.equal(callPanel({ state: 'loading', size: 0 }).bar, 0);
  assert.equal(callPanel({ state: 'trying', size }).bar, 1); assert.equal(callPanel({ state: 'ready', size: 0 }), null, 'then a row stands there');
  const lost = callPanel({ state: 'none', size, error: 'There is not enough space on your server.' }); assert.equal(lost.tone, 'bad'); assert.match(lost.text, /^There is not enough space on your server\. Until it is there,/); assert.deepEqual(lost.act, ['Try again', 'load']);
  const weak = callPanel({ state: 'none', size, weak: 'Your server is too slow for my voice.', error: 'x' }); assert.equal(weak.act, undefined, 'no button that cannot help'); assert.match(weak.text, /^Your server is too slow for my voice\. So/);
  assert.deepEqual(callPanel({ state: 'ready', size: 0, error: 'Your server could not delete the file.' }).act, ['Try again', 'remove']);
  for (const state of ['none', 'loading', 'trying', 'ready']) for (const more of [{}, { error: 'Something.' }, { weak: 'Something.' }]) { const words = Object.values(callPanel({ state, size, ...more }) ?? {}).join(' '); assert.doesNotMatch(words, /[\u2013\u2014\u2192\u00b7]|assistant|undefined|NaN/); }
});
test('the made-up server loads it, stops, and takes it away, and says nothing that the checks do not know', async () => {
  const sent = [], demo = { world: { facts: [1], settings: {} }, at: () => 1, tell: (message) => sent.push(message) }, lately = () => sent.at(-1).line, ask = (what) => { assert.ok(checkFromPhone({ type: 'callVoice', id: 'a', do: what })); hears.callVoice(demo, { do: what }); };
  hears.getLine(demo); assert.deepEqual([lately().voice, lately().callVoice.state], ['ready', 'ready']);
  ask('remove'); assert.deepEqual([lately().voice, lately().callVoice], ['none', { state: 'none', size }]);
  ask('load'); assert.equal(lately().callVoice.state, 'loading'); ask('stop'); assert.equal(lately().callVoice.state, 'none'); await pass(3000); assert.equal(lately().callVoice.state, 'none', 'stopped is stopped');
  ask('load'); await pass(6000); assert.deepEqual([lately().voice, lately().callVoice.state], ['ready', 'ready']); assert.ok(sent.some(({ line }) => line.callVoice.state === 'trying'));
  if (checkFromHub) for (const message of sent) checkFromHub(message);
});
