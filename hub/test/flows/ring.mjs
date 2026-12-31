// The phone rings while the app is closed: from the question to the notification, the tap and the no. A real worker in Chromium, the real hub, and a pretend push service on this machine.
// Chromium has no push service here, so two things stand in for the browser: the address it would give, and the click on a notification. What the worker asks for in return is then done as the browser does it.
import assert from 'node:assert/strict';
import { randomId } from '../../../shared/protocol.js';
import { ringPhone } from '../ring-phone.js';

export const about = 'ringing: asked once, a card while the app is closed, the tap, the no from the locked screen, Connections';
export const options = { whole: true }; // The small Chromium refuses notifications.

const run = (command) => ({ calls: [['run_command', { why: 'Try something', command }]] });

export default async function ring(t) {
  const { page, context, ai, hub, origin } = t, { ran } = hub.platform;
  const { service, device, phone, deliver, shown, until, notification, press } = await ringPhone(t);

  // ---- Nobody is asked at the start. The first card waits, and then Beeko asks, once ----
  await t.pair();
  await page.waitForTimeout(1500);
  const question = t.here.getByRole('heading', { name: 'Should your phone ring when Beeko needs an answer?' });
  assert.equal(await question.count(), 0);
  assert.equal(context.serviceWorkers().length, 0, 'the worker is only loaded when somebody wants to be rung');
  const begin = async (command) => { ai.script.push(run(command)); await t.say('Please do it'); };
  const card = async (command) => { await t.text(command, { exact: false }).first().waitFor(); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); };
  await begin('echo first');
  await card('echo first');
  await page.waitForTimeout(5500);
  assert.equal(await question.count(), 0, 'it does not lie over the card');
  await t.button('Run').tap();
  await question.waitFor();
  await page.waitForTimeout(600);
  assert.deepEqual(await t.covered(), []);
  await t.shot('question');
  await t.button('Yes, ring').tap();
  await page.getByText('This phone rings now.').waitFor();
  assert.equal(service.asked(), 0);
  await t.shot('turned-on');

  // ---- The app is closed. A card comes, and the push service gets one message that it cannot read ----
  for (let n = 0; n < 200 && hub.parts.runs.view().busy; n++) await page.waitForTimeout(50);
  const open = () => until(() => hub.parts.allow.cards()[0], 'a card');
  ai.script.push({ text: 'I look at the folder first, and I ask you before I change anything in it.', every: 250, ...run('rm -r old-backups') });
  await t.say('Tidy up the backups');
  await t.button('Stop').waitFor();
  await page.goto('about:blank'); // The person puts the phone away while Beeko works.
  await until(() => !hub.parts.connected().length, 'the phone is gone');
  assert.deepEqual(hub.parts.allow.cards(), []);
  const first = await open(), started = Date.now();
  await service.took(1);
  assert.ok(Date.now() - started >= 2500, 'it waits for somebody who has the app open');
  await phone.waitForTimeout(1000);
  assert.equal(service.asked(), 1, 'exactly one');
  const [{ body, headers }] = service.got;
  for (const word of ['old-backups', 'answer', 'Test PC', first.id]) assert.ok(!body.includes(word) && !JSON.stringify(headers).includes(word), `the push service can read "${word}"`);
  assert.deepEqual(await notification(first.id), { title: 'Test PC', body: 'Needs your answer.', id: first.id, actions: ['Look at it', 'No'] });

  // ---- The tap: the app starts, connects, and the card is there ----
  const address = await press(first.id);
  assert.equal(address, `./#card=${first.id}`);
  await page.goto(new URL(address, `${origin}/`).href);
  await card('rm -r old-backups');
  assert.equal(page.url(), `${origin}/`);
  await t.shot('card-after-the-tap');
  assert.deepEqual(await shown(), []);
  assert.deepEqual(ran.map(({ command }) => command), ['echo first'], 'nothing ran by itself');
  await t.button('Hold to run', { exact: false }).or(t.button('Run')).first().waitFor();
  await t.button("Deny").tap();
  await until(() => !hub.parts.allow.cards().length, 'the no');
  await page.waitForTimeout(3500);
  assert.equal(service.asked(), 1, 'nothing rings while the app is in front');
  assert.equal(await question.count(), 0, 'it asks only once');

  // ---- No from the locked screen, without opening the app ----
  await page.goto('about:blank');
  await until(() => !hub.parts.connected().length, 'the phone is gone');
  for (let n = 0; n < 200 && hub.parts.runs.view().busy; n++) await phone.waitForTimeout(50);
  ai.script.push(run('rm -r new-backups'));
  hub.parts.runs.accept({ id: randomId(), text: 'And the new ones?' }); // From another phone.
  const second = await open();
  await notification(second.id);
  assert.equal(await press(second.id, 'no'), null, 'the app stays closed');
  await until(() => !hub.parts.allow.cards().length, 'the no from the locked screen');
  await until(() => /The person said no/.test(JSON.stringify(ai.calls.at(-1).body)), 'Beeko hears of the no');
  assert.ok(!(await shown()).some(({ id }) => id === second.id)); // On a slow machine "A task is done." may be there already.
  assert.deepEqual(ran.map(({ command }) => command), ['echo first']);
  // The same no once more, as from an old notification: it is told that this is over.
  await deliver(device.got.at(-1));
  await notification(second.id);
  await press(second.id, 'no');
  assert.equal((await notification(second.id)).body, 'This question is over already.');
  // A card that came too late for an answer, a message of a newer server, and one that is broken: something is said, and nothing can be answered.
  await deliver({ ...device.got.at(-1), id: 'late', until: Date.now() - 1000 });
  assert.deepEqual([(await notification('late')).body, (await notification('late')).actions], ['A question has ended without an answer.', []]);
  await deliver('not for this app');
  assert.equal((await notification('news')).body, 'There is something new.');

  // ---- The page Connections ----
  /** The page has come in and nothing moves any more. */
  const still = async (what) => { let last = ''; await until(async () => { const box = await what.boundingBox(), now = JSON.stringify(box), same = now === last; last = now; await page.waitForTimeout(150); return same && box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 780; }, 'the page stands still'); };
  await page.goto(origin);
  await t.at('chat');
  await until(async () => !(await shown()).length, 'the old notifications go when the app is opened');
  await page.evaluate(() => { document.activeElement?.blur(); });
  await t.button('Menu').click(); await t.at('menu');
  await t.button('Connections').click(); await t.at('connections');
  const flip = t.here.getByRole('switch', { name: 'Ring on this phone' }), say = t.here.getByRole('switch', { name: 'Show what it is about' });
  await t.text('On', { exact: true }).waitFor();
  assert.equal(await flip.isChecked(), true); assert.equal(await say.isChecked(), false);
  await still(say);
  await t.shot('connections-on');
  assert.deepEqual(await t.covered(), []);
  await say.click({ force: true });
  await until(() => hub.parts.ring.view(Object.keys(hub.parts.store.read('push.json', null).phones)[0]).words === true, 'the words are shown');
  const before = service.got.length, pressed = Date.now();
  await t.button('Test ringing', { exact: false }).click();
  await service.took(before + 1);
  assert.ok(Date.now() - pressed >= 4900);
  assert.equal((await notification('test')).body, 'This is a test.');
  await flip.click({ force: true });
  await t.text('Off', { exact: true }).waitFor();
  await until(async () => !(await page.evaluate(() => localStorage.pretendKey)), 'the browser gives up the address');
  assert.deepEqual(hub.parts.store.read('push.json', null).phones, {});
  await still(flip);
  await t.shot('connections-off');
  await flip.click({ force: true });
  await t.text('On', { exact: true }).waitFor();

  // ---- The server has forgotten this phone: it says so by itself the next time ----
  hub.parts.ring.remove(Object.keys(hub.parts.store.read('push.json', null).phones)[0]);
  await page.goto('about:blank'); await page.goto(origin);
  await until(() => Object.keys(hub.parts.store.read('push.json', null).phones).length === 1, 'this phone is back');
  // A tap while the app is open leads to the newest message.
  await t.at('chat'); await t.button('Back').or(t.button('Menu')).first().waitFor();
  await page.evaluate(() => window.beeko?.go?.('home'));
  await deliver({ v: 1, id: 'm1', kind: 'news', title: 'Test PC', body: 'There is something new.' });
  await notification('m1');
  assert.equal(await press('m1'), null, 'no second window');
  await t.at('chat');

  // ---- Another phone has changed something that matters: this one rings, and a tap leads to where it stands ----
  await page.goto('about:blank');
  await until(() => !hub.parts.connected().length, 'the phone is gone');
  hub.parts.told('connected a mailbox', { deviceId: 'second' });
  assert.equal((await notification('told')).body, 'A phone connected a mailbox.'); // The person has turned on that it says what it is about.
  const list = await press('told');
  assert.equal(list, './#phones');
  await page.goto(new URL(list, `${origin}/`).href);
  await t.at('phones');
  await t.text('A phone connected a mailbox.').waitFor();
  assert.equal(page.url(), `${origin}/`);
  await page.waitForTimeout(700);
  await t.shot('what-changed');
  await phone.close(); service.close();
}
