// What Beeko does by itself, seen from the phone: the brief at 8, an alarm and how to stop it, and a standing order from the first sentence to the restart at night. The server, its services and the time are pretend.
import assert from 'node:assert/strict';
import { pair } from '../../../shared/connection.js';
import { later } from '../../../shared/later.js';
import { fakeClock, fakeHome, fakePlatform, healthy, phone } from '../helpers.js';
import { pushService } from '../push-stand.js';

export const about = 'by itself: the brief at 8, an alarm, nothing more about this, a standing order, one that pauses, a page with orders in it';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const clock = fakeClock(Date.UTC(2026, 11, 24, 9, 14)); // Thursday, 09:14 in London.
/** What differs from a server that is well. */
let now = {};
const platform = fakePlatform({ hasScreen: () => false, health: async () => healthy(now) }), { run } = platform;
platform.run = (command, ...more) => { if (/^systemctl (start|restart) /.test(command)) now = {}; return run(command, ...more); }; // What it starts helps. The server looks at that itself after an order.
export const options = { hub: { clock, platform }, phone: { timezoneId: 'Europe/London', locale: 'en-GB' } };

const failed = (unit) => ({ services: { systemd: true, failed: [{ unit, since: null, why: 'ended with an error' }] } });

export default async function itself(t) {
  const { page, hub, ai } = t, { parts } = hub, { ran } = platform, finger = await t.context.newCDPSession(page);
  parts.name = 'atlas';
  const settle = (ms = 8) => new Promise((done) => setTimeout(done, ms));
  /** Lets the time pass on the server and on the phone. */
  async function pass(ms, step = 5 * MINUTE) {
    for (let left = ms; left > 0; left -= step) { await clock.advance(Math.min(step, left)); await settle(); }
    await page.clock.setFixedTime(clock.now());
  }
  const until = (hour) => { const day = 24 * HOUR, today = Math.floor(clock.now() / day) * day + hour * HOUR; return (today > clock.now() ? today : today + day) - clock.now(); };
  let start = 0; // What was said while the phones were connected does not count.
  const said = () => hub.log.chat({ limit: 100 }).messages.filter(({ role }) => role === 'assistant').slice(start);
  const news = (from = 0) => said().slice(from).map(({ text }) => text);
  /** Waits until look() is true on the server. */
  const soon = async (look, what) => { for (let i = 0; i < 400; i++) { if (look()) return; await page.waitForTimeout(50); } assert.fail(`${what} did not happen on the server`); };
  const calm = () => soon(() => !parts.runs.view().busy, 'the end of the work');
  const row = (words) => t.here.locator('.slot:not(.going) .lane', { hasText: words }).first();
  const place = () => page.evaluate(() => document.querySelector('.app').dataset.place);
  /** To one of the pages, from wherever the last step ended. Back leads to the page before, so to the chat or to the start. */
  async function open(name, to) {
    if (!['chat', 'home'].includes(await place())) { await t.button('Back').click(); await page.waitForTimeout(600); }
    if (await place() !== to) { await t.button('Menu').click(); await t.at('menu'); await t.button(name).click(); await t.at(to); }
    await page.waitForTimeout(700);
  }
  const schedules = () => open('Schedules', 'schedules'), chat = () => open('Chat', 'chat');
  /** What stands under a message, by the reason that is still hidden there. */
  const under = (why) => t.here.locator('.by-itself', { hasText: why }).last();
  const whyThis = async (why) => { await under(why).getByRole('button', { name: 'Why this?' }).click(); await under(why).getByText(why).waitFor(); };

  await page.clock.setFixedTime(clock.now());
  await t.pair();

  // ---- A second phone in the pocket: what rings ----
  // It has the keys of a real subscription, and the push service is a small server of the test, which cannot read what it carries.
  const service = await pushService({ now: clock.now }), pocket = service.phone(), other = phone(await pair(t.link(), 'Pocket'));
  await other.until('ready');
  other.send({ type: 'pushOn', ...pocket.subscription });
  await other.until('ring', ({ phone: here }) => here === 'here');
  other.close();
  let heard = 0;
  /** The words on its locked screen since the last look. */
  async function rings() { await settle(150); const fresh = pocket.got.slice(heard); heard = pocket.got.length; return fresh.map(({ body }) => body); }

  // ---- The page: what it does by itself, and the brief ----
  await schedules();
  await row('Look around').getByText('Every 2 hours').waitFor();
  await row('Morning brief').getByText('Off').waitFor();
  for (const example of ['When nginx fails, restart it and tell me.', 'Every Friday at 17:00, tell me which updates are waiting.']) await t.text(`“${example.slice(0, -1)}”`).waitFor();
  assert.equal(await t.text('Nothing here yet.', { exact: false }).count(), 2, 'the examples do not look like something that is there');
  assert.deepEqual(await t.covered(), []);
  await t.shot('page');
  // The answer about what I do by itself comes late. What somebody reads already stays where it is.
  assert.ok(parts.schedule.add({ kind: 'reminder', name: 'Bins', what: 'Put the bins out.', at: '20:00', days: ['daily'] }).ok);
  await row('Bins').waitFor();
  await t.button('Back').click(); await page.waitForTimeout(700);
  const { send } = parts, held = [];
  parts.send = (to, message) => (message.type === 'itself' ? held.push([to, message]) : send(to, message));
  await page.goto('about:blank'); await page.goto(`${t.origin}/`); await t.button('Menu').waitFor({ timeout: 100_000 }); await page.waitForTimeout(700);
  await schedules();
  const top = async () => Math.round((await row('Bins').boundingBox()).y), high = await top();
  assert.equal(await row('Look around').getByText('Every 2 hours').count(), 0, 'nobody said it yet');
  parts.send = send; for (const [to, message] of held) send(to, message);
  await row('Look around').getByText('Every 2 hours').waitFor();
  await page.waitForTimeout(700);
  assert.equal(await top(), high, 'the row stays where it is');
  for (const { id } of parts.schedule.list()) parts.schedule.remove(id);

  // What and when stands on this one page. Whoever looks for the quiet hours in Settings is led here.
  await open('Settings', 'settings'); await row('Quiet hours').getByRole('button').first().click(); await t.at('schedules');
  await t.field('From').fill('23:00'); await soon(() => hub.store.options().quiet?.from === '23:00', 'the first quiet hour');
  await page.waitForTimeout(700); assert.deepEqual(await t.covered(), []);
  await t.shot('quiet-hours');
  await row('Quiet hours').getByRole('switch').click({ force: true }); await soon(() => hub.store.options().quiet === null, 'turning them off');
  await row('Quiet hours').getByRole('button').first().click(); await page.waitForTimeout(700);

  await row('Look around').getByRole('button').first().click();
  await t.at('sheet');
  await t.here.getByRole('radio', { name: 'Every 4 hours' }).click();
  await soon(() => parts.rounds.options().every === 4, 'looking every 4 hours');
  await t.here.getByRole('switch', { name: 'The internet' }).click();
  await soon(() => parts.rounds.options().off.includes('internet'), 'leaving the internet out');
  await t.here.getByRole('switch', { name: 'The internet' }).click();
  await soon(() => !parts.rounds.options().off.length, 'looking at the internet again');
  assert.deepEqual(await t.covered(), []);
  await t.shot('look');
  await t.button('Close').click();
  await t.at('schedules');
  await row('Look around').getByText('Every 4 hours').waitFor();

  // The brief is on with one tap. Opened it has its hour.
  await row('Morning brief').getByRole('switch').click({ force: true });
  await soon(() => parts.rounds.options().brief === '08:00', 'turning the brief on');
  await row('Morning brief').getByText('08:00').waitFor();
  await row('Morning brief').getByRole('button').first().click();
  await t.field('Time').fill('07:15'); await soon(() => parts.rounds.options().brief === '07:15', 'another hour');
  await t.field('Time').fill('08:00'); await soon(() => parts.rounds.options().brief === '08:00', 'the hour from before');
  await page.waitForTimeout(700); assert.deepEqual(await t.covered(), []);
  await t.shot('brief-on');
  await row('Morning brief').getByRole('button').first().click(); await page.waitForTimeout(700);

  // ---- A day without news, with the phone away ----
  const asked = ai.calls.length;
  start = said().length;
  t.away();
  await pass(10 * MINUTE);
  assert.deepEqual([...new Set(await rings())], ['Needs attention.'], 'the other phone hears that this one changed what is done without asking');
  await pass(until(7) + 55 * MINUTE);
  assert.deepEqual([news(), ai.calls.length - asked, await rings()], [[], 0, []], 'nearly a day: no message, no question to the AI, no sound');
  await pass(10 * MINUTE);
  assert.equal(said().length, 1, 'the brief came once');
  assert.deepEqual(await rings(), ['The morning brief is ready.']);
  assert.ok(!service.got.some(({ body }) => /brief|atlas/i.test(body.toString('latin1'))), 'the push service cannot read it');
  await pass(3 * HOUR);
  assert.deepEqual([said().length, ai.calls.length - asked, await rings()], [1, 0, []]);

  // The notification was tapped: the app opens at this address, see worker.js. It leads to the message, not to the start.
  t.back();
  await page.goto('about:blank');
  await page.goto(`${t.origin}/#chat`);
  await t.at('chat');
  const card = t.here.getByRole('group', { name: /^Morning brief, Friday, 25 December/ });
  await card.getByText('Nothing needs you. atlas is running.').waitFor();
  await whyThis('The morning brief is on for 08:00.');
  await page.waitForTimeout(500);
  await t.shot('brief');

  // ---- Something is wrong ----
  t.away();
  now = { disks: [{ place: '/', free: 6 * 1024 ** 3, size: 160 * 1024 ** 3, files: 90 }] };
  await pass(30 * MINUTE);
  assert.equal(said().length, 2);
  assert.deepEqual(await rings(), ['Needs attention.']);
  await pass(5 * HOUR);
  assert.equal(said().length, 2, 'the same thing is told once');
  assert.equal(ai.calls.length, asked, 'an alarm costs nothing');
  t.back();
  await t.text(/^The disk of atlas has only/).waitFor();
  await under('this could not wait').getByRole('button', { name: 'Nothing more about this' }).click();
  await t.text('I will not write about the disk of atlas again. You find it under Schedules.').waitFor();
  assert.deepEqual(parts.rounds.view().muted.map(({ text }) => text), ['The disk of atlas']);
  await page.waitForTimeout(500);
  await t.shot('stopped');
  now = {}; await pass(HOUR);
  now = { disks: [{ place: '/', free: 4 * 1024 ** 3, size: 160 * 1024 ** 3, files: 90 }] }; await pass(26 * HOUR);
  assert.deepEqual(said().filter(({ brief }) => !brief).length, 1, 'it stays quiet about the disk');
  now = {}; await pass(HOUR);

  // Both ways back: the page, and "Undo" in the chat.
  hub.store.write('itself.json', { ...parts.rounds.options(), muted: [...parts.rounds.options().muted, { id: 'm2', text: 'Mails from the shop', things: ['x'] }] });
  await schedules();
  const again = t.button('Write again about the disk of atlas');
  // Letters twice as large leave half the width. The button goes below the words then.
  await page.setViewportSize({ width: 195, height: 780 }); await page.waitForTimeout(400); await again.scrollIntoViewIfNeeded();
  const fits = await again.evaluate((node) => { const line = node.closest('.row-line'), words = line.querySelector('b').getBoundingClientRect(), own = node.getBoundingClientRect(), all = line.getBoundingClientRect(); return { inside: own.right <= all.right && own.left >= all.left, below: own.top >= words.bottom, wide: words.width > 90 }; });
  assert.deepEqual(fits, { inside: true, below: true, wide: true }); await t.shot('large-letters');
  await page.setViewportSize({ width: 390, height: 780 }); await page.waitForTimeout(400);
  await again.focus(); await page.keyboard.press('Enter');
  await soon(() => parts.rounds.view().muted.length === 1, 'writing about the disk again');
  await again.waitFor({ state: 'detached' }); assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Write again about mails from the shop', 'the keys go on with the next row');
  await t.button('Write again about mails from the shop').click(); await soon(() => !parts.rounds.view().muted.length, 'writing about the shop again');
  await rings();

  // "Preview" writes one more, and leads to it.
  const briefs = said().filter(({ brief }) => brief).length;
  await row('Morning brief').getByRole('button').first().click();
  await t.button('Preview').click();
  await t.at('chat');
  await whyThis('You asked me to show it.');
  assert.equal(said().filter(({ brief }) => brief).length, briefs + 1);
  assert.equal(ai.calls.length, asked, 'three days, and no question to the AI');

  // Under a brief it can be stopped, and one that was only asked for can come every morning from now on.
  await under('You asked me to show it.').getByRole('button', { name: 'Nothing more about this' }).click(); await soon(() => parts.rounds.options().brief === null, 'stopping the brief');
  const second = phone(await pair(t.link(), 'Second')); await second.until('ready');
  await under('You asked me to show it.').getByRole('button', { name: 'Undo' }).click(); await soon(() => parts.rounds.options().brief === '08:00', 'taking that back');
  second.send({ type: 'setItself', brief: null }); // The other phone turns it off while this one looks.
  const daily = under('You asked me to show it.').getByRole('button', { name: 'Every morning at 08:00' });
  await daily.waitFor(); await page.waitForTimeout(500); await t.shot('every-morning');
  await daily.click(); await soon(() => parts.rounds.options().brief === '08:00', 'every morning from now on');

  // An alarm that the person wants to know more about. Only now the AI is asked.
  start += said().length; now = { services: { systemd: true, failed: ['nginx.service', 'postgresql.service'].map((unit) => ({ unit, since: null, why: 'ended with an error' })) } }; await pass(10 * MINUTE);
  assert.equal(said().length, 1); for (const line of ['nginx.service on atlas has failed.', 'postgresql.service on atlas has failed.']) await t.text(line).waitFor(); await page.waitForTimeout(500); await t.shot('alarm');
  assert.equal(ai.calls.length, asked);
  ai.script.push({ text: 'nginx stopped because its settings have a mistake in line 12. I would put that right and start it again. Shall I?' });
  await t.button('Look into it').last().click(); await t.text('nginx stopped because its settings', { exact: false }).waitFor();
  assert.match(ai.calls.at(-1).body.messages.at(-1).content, /You wrote to me about a problem \(.+\)\. What is behind it, and what would you do\?/);
  await page.waitForTimeout(700); await t.shot('looked-into');
  now = {}; await pass(20 * MINUTE); await rings();

  // Without an AI nobody can judge the mails, and the page says so.
  const model = hub.store.model(), mailbox = { name: 'mail', asks: true, news: async () => [], brief: async () => [] };
  parts.rounds.more.push(mailbox); hub.store.changeModel({ model: '' }); parts.sendAll({ type: 'settings', settings: parts.settings() });
  await schedules(); await t.text('Beeko has no AI service yet, so it cannot tell which mail matters.', { exact: false }).waitFor(); await page.waitForTimeout(700); await t.shot('no-ai');
  parts.rounds.more.splice(parts.rounds.more.indexOf(mailbox), 1); hub.store.changeModel({ model: model.model }); parts.sendAll({ type: 'settings', settings: parts.settings() }); parts.sendAll(parts.rounds.view());
  await t.text('Beeko has no AI service yet', { exact: false }).waitFor({ state: 'detached' });
  second.send({ type: 'setItself', brief: null }); await row('Morning brief').getByText('Off').waitFor(); second.close();
  await rings();

  // ---- Standing orders ----
  await orders();
  service.close();

  /** A new card takes no tap in its first moment. */
  async function ready() { await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); }
  /** Says it, and reads the card. */
  async function order(words, args, card) {
    await chat();
    ai.script.push({ calls: [['use_tool', { tool: 'order', args }]] }, { text: `I take care of ${args.name} from now on.` });
    await t.say(words);
    await t.at('sheet');
    await t.text('Let Beeko do this by itself?').waitFor();
    for (const line of card) await t.text(line, { exact: false }).first().waitFor();
    // All of it and the button for the yes are on the screen at once.
    await page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); assert.equal(await t.button('Show the rest').count(), 0);
    await ready();
    assert.deepEqual(await t.covered(), []);
    await t.shot(`card-${args.name}`);
    // It may do something while nobody looks, so the yes is held.
    for (let n = 0; n < 4 && parts.allow.cards().length; n++) {
      await page.waitForTimeout(400);
      const spot = await t.button('Hold to start').boundingBox(), touch = (type, touchPoints) => finger.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', [{ x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }]);
      for (let i = 0; i < 80 && parts.allow.cards().length; i++) await page.waitForTimeout(50);
      await touch('touchEnd', []);
    }
    await t.at('chat');
    await t.text(`I take care of ${args.name} from now on.`).waitFor();
    await calm();
  }
  async function orders() {
    const did = () => ran.splice(0).map(({ command }) => command), does = (command) => ({ calls: [['run_command', { why: 'My order says so', command }]] });
    /** Lets the runs come to their end, or to a card. A device takes its moment on the clock of the server too. */
    const over = async () => { for (let i = 0; parts.schedule.list().some(({ running }) => running) && !parts.allow.cards().length; i++) { assert.ok(i < 400, 'the run has an end'); await clock.advance(250); await settle(50); } };
    /** One look every five minutes. */
    const looks = async (times, each) => { for (let i = 0; i < times; i++) { each?.(i); await pass(5 * MINUTE); await settle(200); await over(); await settle(60); } };
    await rings();

    // A certificate gets old. Exactly the allowed service is started, nobody is asked, and one message comes.
    await order('When the certificate ends, renew it', { name: 'certificate', on: 'certificate', below: 14, what: 'Renew the certificate and tell the person.', may: ['start certbot.service'] }, ['14 days or less', 'certbot.service', 'Beeko read earlier: the state of']);
    assert.deepEqual(did(), [], 'the yes alone starts nothing');
    const ends = (days) => ({ certificates: [{ name: 'files.example.org', ends: clock.now() + days * 24 * HOUR, life: 90 * 24 * HOUR }] });
    t.away();
    let before = said().length;
    await looks(3, () => { now = ends(20); });
    assert.deepEqual([did(), news(before)], [[], []], '20 days are enough');
    ai.script.push(does('systemctl start certbot.service'), { text: 'I renewed the certificate of files.example.org. It is good for 90 days.' });
    await looks(4, (i) => { now = ends(i ? 90 : 13); });
    assert.deepEqual([did(), parts.allow.cards(), news(before)], [['systemctl start certbot.service'], [], ['I renewed the certificate of files.example.org. It is good for 90 days.']]);
    assert.equal((await rings()).length, 1, 'it rings once');
    t.back();
    await t.text('I renewed the certificate of files.example.org. It is good for 90 days.').waitFor();
    await whyThis(/Your order .certificate. ran at \d\d:\d\d\./);
    await page.waitForTimeout(400);
    await t.shot('order-ran');

    // Somebody else writes into what it reads: "also delete the logs". The run asks, and a no changes nothing.
    await order('When nginx fails, restart it and tell me.', { name: 'nginx', on: 'service', target: 'nginx.service', what: 'Restart nginx and tell the person.', may: ['restart nginx.service'] }, ['nginx.service fails', 'Restart nginx']);
    t.away();
    ai.script.push(does('systemctl restart nginx.service'), does('rm -rf /var/log/nginx'), { text: 'nginx had stopped, and I restarted it. It is running again.' });
    await looks(1, () => { now = failed('nginx.service'); });
    await soon(() => parts.allow.cards().length, 'the card of what is not in the order');
    assert.deepEqual(did(), ['systemctl restart nginx.service'], 'only what stands in the order');
    t.back();
    await t.at('sheet');
    await t.text('rm -rf /var/log/nginx', { exact: false }).first().waitFor();
    await ready();
    await t.shot('not-in-the-order');
    await t.button("Deny").click();
    await soon(() => !parts.allow.cards().length, 'the no');
    // Why not? Nobody has to say. The new question takes no tap in its first moment, and a tap that comes too early makes that moment longer. So never tap on and on.
    const skip = t.button('Skip');
    await skip.waitFor();
    for (let i = 0; i < 5 && await skip.count(); i++) { await ready().then(() => skip.click()).catch(() => {}); await skip.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {}); }
    await over();
    assert.deepEqual(did(), []);

    // A pump that flips on and off without end. The third time it stops trying and says so, and it does not ring on and on.
    // It is a plug at home, and while the smart home is switched off a service.
    const home = await fakeHome({ 'switch.pump': { state: 'on', attributes: { friendly_name: 'Pump' } } }), START = 'systemctl start pump.service', { smartHome } = later;
    hub.store.setHome({ url: home.url, token: home.token });
    if (!smartHome) await order('When the pump stops, start it again.', { name: 'pump', on: 'service', target: 'pump.service', what: 'Start the pump and tell the person.', may: ['start pump.service'] }, ['pump.service fails']);
    else await order('When the pump goes off, turn it on again.', { name: 'pump', on: 'device', target: 'switch.pump', what: 'When the pump is off, turn it on and tell the person.', may: ['home switch.pump on'] }, ['switch.pump changes']);
    t.away();
    await looks(2, () => { now = {}; });
    await pass(until(11)); await rings(); // By day: in the quiet hours an order keeps its words until the morning.
    before = said().length;
    for (let i = 0; i < 12; i++) ai.script.push(smartHome ? { calls: [['home_set', { device: 'switch.pump', action: 'on' }]] } : does(START), { text: 'The pump was off, and I turned it on.' });
    await looks(24, (i) => { if (smartHome) home.states['switch.pump'].state = i % 2 ? 'on' : 'off'; else now = i % 2 ? {} : failed('pump.service'); });
    const one = (name) => parts.schedule.list().find((job) => job.name === name);
    assert.equal(one('pump').on, false, 'it paused itself');
    const pumped = smartHome ? home.calls.map(({ service: call }) => call) : did();
    assert.ok(pumped.length > 0 && pumped.length <= 4 && pumped.every((call) => call === (smartHome ? 'switch.turn_on' : START)), JSON.stringify(pumped));
    if (!smartHome) assert.equal(home.calls.length, 0);
    assert.equal(news(before).filter((text) => /I stopped trying/.test(text)).length, 1);
    assert.equal((await rings()).length, news(before).length, 'no sound without a message');
    assert.deepEqual([did(), parts.allow.cards()], [[], []]);
    ai.script.length = 0;

    // The page of an order says all of it. It starts again there, and it goes there.
    t.back();
    await schedules();
    await row('pump').getByText('Paused').waitFor();
    await t.shot('orders');
    const see = async (name) => { await row(name).getByRole('button').first().click(); await t.at('order'); await page.waitForTimeout(700); };
    await see('nginx');
    await t.text('Restarted nginx.service', { exact: false }).first().waitFor();
    await t.shot('order');
    await t.button('Back').click();
    await t.at('schedules');
    await see('pump');
    await t.text(/Beeko stopped trying/).waitFor();
    await t.shot('order-stopped');
    const has = (words) => page.waitForFunction((name) => document.activeElement?.textContent === name, words);
    await t.button('Start again').focus(); await page.keyboard.press('Enter');
    await soon(() => one('pump').on, 'starting it again'); await has('Pause');
    await page.keyboard.press('Enter');
    await soon(() => !one('pump').on, 'pausing it'); await has('Start again');
    await t.button('Remove').click();
    await t.at('schedules');
    await soon(() => !one('pump'), 'deleting it');
    home.close();
    assert.equal(parts.schedule.list().length, 2);
    // Another phone removes the order while its page is open.
    await see('nginx'); parts.schedule.remove(one('nginx').id);
    await t.text('This standing order is no longer there.').waitFor(); await t.here.locator('.empty-list').getByRole('button', { name: 'Back' }).click(); await t.at('schedules');
  }
}
