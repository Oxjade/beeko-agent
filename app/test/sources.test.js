// The line below an answer that says where it comes from: its words, and what has to be looked at.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './still.js';
import { paper } from './paper.js';

paper();
const { shortAddress, sourcesFold, sourceSays, sourcesSum } = await import('../src/chat-sources.js');
const one = (host, how = 'read', more) => ({ url: `https://${host}/prices`, title: host, how, ...more });

test('the line counts the pages behind the answer, and says when one needs a look', () => {
  assert.deepEqual(sourcesSum([one('a.example')]), { text: '1 source', more: 'a.example', list: ['a.example'], state: 'told' });
  assert.deepEqual(sourcesSum([one('www.a.example'), one('b.example', 'before'), one('c.example', 'also')]), { text: '2 sources', more: 'a.example, b.example', list: ['a.example', 'b.example'], state: 'told' });
  const { text, state } = sourcesSum([one('a.example'), one('b.example', 'none'), one('c.example', 'found'), one('d.example', 'read', { doubts: ['USD 5'] })]);
  assert.deepEqual([text, state], ['4 sources, 3 to check', 'unsure']);
});
test('each page says how it was read, and which price is not on it', () => {
  assert.deepEqual(sourceSays(one('a.example')), ['', false]);
  assert.deepEqual(sourceSays(one('a.example', 'none')), ['I did not open this page.', true]);
  assert.deepEqual(sourceSays(one('a.example', 'read', { doubts: ['USD 5.40'] })), ['USD 5.40 does not stand on this page.', true]);
  assert.deepEqual(sourceSays(one('a.example', 'found', { doubts: ['USD 5', 'USD 6', 'USD 7'] })), ['USD 5, USD 6 and USD 7 do not stand on this page.', true]);
  assert.deepEqual(sourceSays(one('a.example', 'a word of a newer server')), ['', false]);
});
test('the site always stands there in full, and only the rest is cut', () => {
  assert.equal(shortAddress('https://www.a.example/'), 'a.example');
  assert.equal(shortAddress('http://a.example:8080/x?y=1'), 'a.example:8080/x?y=1');
  assert.equal(shortAddress(`https://a.example/${'x'.repeat(300)}`).length, 91);
  const host = `${'long.'.repeat(40)}evil.example`;
  assert.ok(shortAddress(`https://${host}/a`).startsWith(host));
});
test('what is no web address is no source', () => {
  const chat = { move: { change: (work) => work() }, follow() {} };
  assert.equal(sourcesFold(chat, { sources: [{ url: 'javascript:alert(1)', how: 'read' }, { url: 'x', how: 'read' }] }), null);
});
