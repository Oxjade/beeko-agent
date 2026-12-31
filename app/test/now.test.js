// The first screen: its words, and the way through it in the demo.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pass } from './still.js';
import { checkToPhone } from './shapes.js';

const { Pretend } = await import('../src/demo.js');
const { createHub } = await import('../src/hub.js');
const { sinceText, siteLine, sizeText, titleOf } = await import('../src/now.js');
const MINUTE = 60_000, DAY = 86_400_000;

test('the large words count only what needs somebody', () => {
  const bad = { bad: true }, soon = { bad: false };
  assert.deepEqual([titleOf(null), titleOf({ problems: [] }), titleOf({ problems: [soon] }), titleOf({ problems: [bad, soon] }), titleOf({ problems: [bad, bad] })], ['Looking around', 'Everything works.', 'Everything works.', 'One thing needs you.', '2 things need you.']);
});
test('what stands under a website', () => {
  const at = 100 * DAY;
  assert.equal(siteLine({ up: null }, at), 'I am looking');
  assert.equal(siteLine({ up: true, ms: 310 }, at), 'Works, answers in 0.3 s'); assert.equal(siteLine({ up: true, ms: 12 }, at), 'Works, answers at once');
  assert.equal(siteLine({ up: true, ms: 310, ends: at + 5 * DAY }, at), 'Works. Its certificate ends in 5 days');
  assert.equal(siteLine({ up: false, since: at - 14 * MINUTE, why: 'It answers with error 502' }, at), 'Down for 14 minutes. It answers with error 502.');
  assert.deepEqual([sinceText(20_000), sinceText(MINUTE), sinceText(3 * 60 * MINUTE), sinceText(3 * DAY)], ['just now', '1 minute', '3 hours', '3 days']);
  assert.deepEqual([sizeText(52e9), sizeText(4e6), sizeText(10)], ['52.0 GB', '4 MB', '1 MB']);
});
test('in the demo: a repair asks first, and the list gets shorter after the yes', async () => {
  const hub = createHub({ lang: 'en' }), heard = []; let pretend;
  hub.connect((onLink, onMessage) => (pretend = new Pretend({}, onLink, (message) => { checkToPhone(message); onMessage(message); })));
  hub.hear('fixed', (told) => heard.push(told.text));
  await pass(50); hub.tell({ type: 'getNow' }); await pass(50);
  const before = hub.state.last.now.problems.length, { id } = hub.state.last.now.problems.find(({ fix }) => fix);
  for (const [choice, text] of [['no', 'Nothing was changed.'], ['once', 'backup is fine again.']]) {
    hub.tell({ type: 'fixNow', id }); await pass(300);
    const [card] = hub.state.cards; assert.deepEqual([card.title, card.exact], ['Restart backup?', 'systemctl restart backup.service']);
    await hub.answer(card.id, { choice }); await pass(3000); assert.equal(heard.at(-1), text);
  }
  assert.equal(hub.state.last.now.problems.length, before - 1);
  hub.tell({ type: 'addSite', address: 'shop.example' }); await pass(2000);
  assert.equal(hub.state.last.now.sites.at(-1).name, 'shop.example');
  pretend.close();
});
