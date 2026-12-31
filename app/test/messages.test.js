// Every message of the abilities, as the server sends it and as the app reads it.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { names } from '../../shared/from-hub/index.js';
import { fitsPhone } from '../../shared/from-hub.js';
import { checkToPhone } from './shapes.js';

const folder = new URL('./examples/', import.meta.url), all = {};
for (const file of readdirSync(folder)) all[file] = (await import(new URL(file, folder))).examples;

test('each example fits, for the strict tests and for the app', () => {
  for (const [file, examples] of Object.entries(all)) for (const message of examples) { checkToPhone(message); assert.ok(fitsPhone(message), `${file}: the app would drop ${JSON.stringify(message).slice(0, 200)}`); }
});

test('no message of an ability is without an example', () => {
  const shown = new Set(Object.values(all).flat().map(({ type }) => type));
  assert.deepEqual(names.filter((name) => !shown.has(name)), []);
});

test('two files never describe the same message, setting or field', async () => {
  const at = new URL('../../shared/from-hub/', import.meta.url), kit = new Proxy({}, { get: () => () => true }), taken = new Map();
  for (const file of readdirSync(at).filter((name) => name !== 'index.js')) {
    const one = await import(new URL(file, at));
    for (const part of ['messages', 'settings', 'chat', 'card', 'job']) for (const key of Object.keys(one[part]?.(kit) ?? {})) { const name = `${part} ${key.replace('?', '')}`; assert.equal(taken.get(name), undefined, `${name}: ${file} and ${taken.get(name)}`); taken.set(name, file); }
  }
});

test('a card and a message open only what they may open', () => {
  const card = (hand) => fitsPhone({ type: 'ask', card: { id: 'k1', kind: 'allow', at: 1, title: 'Open it?', expires: 9, hand: { copy: [], ...hand } } }), open = (url) => card({ open: [{ label: 'Open', url }] });
  for (const url of ['sms:+491712345678?body=Hi', 'sms:?body=Hi%20Mia', 'tel:+12125550142', 'https://wa.me/491712345678?text=Hi']) assert.ok(open(url), url);
  for (const url of ['javascript:alert(1)', 'http://atlas.example/', 'tel:*737*2#', 'sms:+491712345678?body=Hi&x=1', 'sms:+491712345678', 'data:text/html,x', 'https://a b', 'upi://pay?pa=ada@bank', 7]) assert.ok(!open(url), String(url));
  assert.ok(card({ copy: [['Number', '+12125550142']] })); assert.ok(!card({ copy: [['Number']] }));
  assert.ok(!card({ open: { label: 'Open', url: 'tel:+12125550142' } }), 'open is a list');
  assert.ok(!fitsPhone({ type: 'message', message: { id: 'p1', role: 'assistant', text: 'Ready.', at: 1, open: { title: 'Text to Mia', links: [{ label: 'Open', url: 'javascript:alert(1)' }] } } }));
});
