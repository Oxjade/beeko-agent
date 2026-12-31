// Standing orders from the phone: from the empty page to the signed card, the night when the certificate is renewed, one that did not work, everything stopped with one tap, and the last day. The server, its certificate and the time are pretend.
import assert from 'node:assert/strict';
import { pair } from '../../../shared/connection.js';
import { fakeClock, fakePlatform, healthy, phone } from '../helpers.js';

export const about = 'standing orders: the empty page, a card held once, a night, the record, a renewal that did not work, all stopped with one tap and back, a lost connection, a second phone, the last day';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const clock = fakeClock(Date.UTC(2026, 11, 24, 9, 14)); // Thursday, 09:14 in London.
let now = {}, days = 90, renews = true; // What the pretend server says, and whether certbot does its work.
const ran = [];
const platform = fakePlatform({
  hasScreen: () => false,
  health: async () => healthy({ certificates: [{ name: 'files.example.org', ends: clock.now() + days * DAY + HOUR, life: 90 * DAY }], ...now }),
  run: async (command) => { ran.push(command); if (/start certbot/.test(command) && renews) days = 90; if (/restart nginx/.test(command)) now = {}; return { code: 0, output: '', ended: 'done' }; },
});
export const options = { hub: { clock, platform }, phone: { timezoneId: 'Europe/London', locale: 'en-GB', viewport: { width: 390, height: 844 } } };

const CERTBOT = 'systemctl start certbot.service', NGINX = 'systemctl restart nginx.service';
const failed = { services: { systemd: true, failed: [{ unit: 'nginx.service', since: null, why: 'ended with an error' }] } };

export default async function orders(t) {
  const { page, hub, ai } = t, { parts } = hub, pause = (ms) => page.waitForTimeout(ms), finger = await t.context.newCDPSession(page);
  parts.name = 'atlas';
  const soon = async (look, what) => { for (let i = 0; i < 600; i++) { if (look()) return; await pause(50); } assert.fail(`${what} did not happen on the server`); };
  const one = (name) => parts.schedule.list().find((job) => job.name === name), did = () => ran.splice(0);
  const said = () => hub.log.chat({ limit: 100 }).messages.filter(({ role, from }) => role === 'assistant' && from).map(({ text }) => text);
  const over = async () => { for (let i = 0; parts.schedule.list().some(({ running }) => running) && !parts.allow.cards().length; i++) { assert.ok(i < 400, 'the run has an end'); await clock.advance(250); await pause(30); } };
  /** Lets time pass: a look every five minutes, and each run to its end. */
  async function pass(ms) {
    for (let left = ms; left > 0; left -= 5 * MINUTE) { await clock.advance(Math.min(left, 5 * MINUTE)); await pause(60); await over(); }
    await page.clock.setFixedTime(clock.now());
  }
  /** Many hours without anything on their way. */
  async function later(ms) { await clock.jump(ms); await pause(60); await pass(10 * MINUTE); }
  const row = (words) => t.here.locator('.slot:not(.going) .lane', { hasText: words }).first(), place = () => page.evaluate(() => document.querySelector('.app').dataset.place);
  async function open(name, to) {
    while (!['chat', 'home'].includes(await place())) { await t.button('Back').click(); await pause(700); }
    if (await place() !== to) { await t.button('Menu').click(); await t.at('menu'); await t.button(name).click(); await t.at(to); }
    await pause(700);
  }
  const schedules = () => open('Schedules', 'schedules'), chat = () => open('Chat', 'chat');
  const see = async (name) => { await row(name).getByRole('button').first().click(); await t.at('order'); await pause(700); };
  const ready = () => page.waitForFunction(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])'));
  const both = async (what) => {
    if (await place() !== 'chat') assert.deepEqual(await t.covered(), [], what); // The chat shows and hides its own way down.
    await t.shot(what);
    if (!process.env.SHOTS) return;
    await page.setViewportSize({ width: 1280, height: 800 }); await pause(900); await t.shot(`${what}-wide`); await page.setViewportSize({ width: 390, height: 844 }); await pause(900);
  };
  const touch = (type, touchPoints) => finger.send('Input.dispatchTouchEvent', { type, touchPoints });
  async function press(name, ms) {
    const spot = await t.button(name).boundingBox();
    await touch('touchStart', [{ x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }]);
    for (let i = 0; i < ms / 50 && parts.allow.cards().length; i++) await pause(50);
    await touch('touchEnd', []);
  }
  /** For what somebody started by hand: only as much time as the work itself needs. */
  const work = async (look, what) => { for (let i = 0; i < 400; i++) { if (look()) return; await clock.advance(250); await pause(40); } assert.fail(`${what} did not happen on the server`); };
  const deed = (command, text) => [{ calls: [['run_command', { why: 'My order says so', command }]] }, { text }, { text: 'OK' }];
  /** Says it in the chat and leaves the card open. */
  async function ask(words, args) {
    await chat();
    plan({ calls: [['use_tool', { tool: 'order', args }]] }, { text: `I take care of ${args.name} from now on.` }, { text: 'OK' });
    await t.say(words); await t.at('sheet'); await t.text('Let Beeko do this by itself?').waitFor();
    for (let n = 0; n < 40 && !await page.evaluate(() => document.querySelector('.place:not([inert]) .asking.is-ready:not([inert])')); n++) { const rest = t.button('Show the rest'); if (await rest.count()) await rest.tap({ timeout: 10_000 }).catch(() => {}); await pause(1400); }
    await ready();
  }
  async function hold(name) {
    for (let n = 0; n < 4 && parts.allow.cards().length; n++) { await pause(400); await press('Hold to start', 4000); }
    await t.at('chat'); await t.text(`I take care of ${name} from now on.`).waitFor(); await soon(() => !parts.runs.view().busy, 'the end of the work');
  }

  // Beside the work there are requests without tools, such as what of the chat is worth keeping. They take no answer that was meant for the work.
  const next = ai.next.bind(ai);
  ai.next = (key, body) => (body.tools?.length || JSON.stringify(body.messages.at(-1)).includes('reply with only: OK') ? next(key, body) : { text: 'none' });
  /** What the AI does next, and nothing that was left over. */
  const plan = (...turns) => { ai.script.length = 0; ai.script.push(...turns); };

  // ---- Nothing is set up yet ----
  await page.clock.setFixedTime(clock.now());
  await t.pair();
  await schedules();
  await t.text('Nothing here yet. Tell Beeko what to do, and when. It asks you once, then it does it alone.').waitFor();
  assert.equal(await t.button('Pause all').count(), 0, 'there is nothing to pause');
  await both('empty');
  await t.text('“When nginx fails, restart it and tell me”').click();
  await pause(900);
  assert.equal(await t.field('Message').inputValue(), 'When nginx fails, restart it and tell me.', 'an example goes into the message field, and nothing is sent');

  // ---- The card: what it may do, until when, and a finger that is held ----
  await ask('When the certificate ends in two weeks, renew it. Until the end of January.', { name: 'certificate', on: 'certificate', below: 14, what: 'Renew the certificate and tell the person.', may: ['start certbot.service'], until: '2027-01-31' });
  for (const line of ['A certificate ends in 14 days or less', 'Renew the certificate.', 'Start certbot.service', 'Before everything else.', 'Each time it is done.', 'On Sunday, 31 January 2027.']) await t.text(line).first().waitFor();
  await both('card'); await ready();
  await press('Hold to start', 120); await pause(500);
  assert.equal(parts.allow.cards().length, 1, 'a tap is not enough for something that runs while nobody looks');
  await ready(); await hold('certificate');
  assert.deepEqual([did(), one('certificate').on], [[], true], 'the yes alone starts nothing');
  await schedules(); await row('certificate').getByText('Not needed so far').waitFor();
  await see('certificate'); await t.text('It has not run yet.').waitFor(); await t.text('Today 09:', { exact: false }).first().waitFor(); await both('new');

  // ---- While the person sleeps ----
  t.away();
  await later(16 * HOUR); // Into the night.
  days = 13; plan(...deed(CERTBOT, 'I renewed the certificate of files.example.org. It is good for 90 days.'));
  await pass(HOUR);
  assert.deepEqual([did(), parts.allow.cards()], [[CERTBOT], []], 'exactly what was signed, and nobody was asked');
  await later(8 * HOUR);
  assert.deepEqual(said(), ['I renewed the certificate of files.example.org. It is good for 90 days.'], 'one message');
  t.back();
  await chat(); await t.text('I renewed the certificate of files.example.org. It is good for 90 days.').waitFor(); await pause(600);
  await both('morning');
  await schedules(); await see('certificate');
  await t.text('because the certificate of files.example.org had 13 days left', { exact: false }).waitFor();
  await both('record');

  // ---- certbot ends without an error and renews nothing, and the AI says "done" all the same ----
  renews = false; await later(13 * HOUR);
  plan(...deed(CERTBOT, 'I renewed the certificate.'));
  days = 9; await pass(20 * MINUTE);
  assert.deepEqual(did(), [CERTBOT]);
  await t.text('Started certbot.service. The certificate of files.example.org still ends in 9 days').waitFor();
  await t.shot('record-wrong');
  await t.button('Back').click(); await t.at('schedules'); await row('certificate').getByText('Something did not work', { exact: false }).waitFor();
  await later(9 * HOUR); // In the quiet hours it waits for the morning.
  await chat(); await t.text('I renewed the certificate.', { exact: true }).waitFor(); await t.text(/still ends in 9 days/).first().waitFor(); await pause(600);
  await t.text('The certificate of files.example.org expires in 9 days. Your standing order tried, and that did not help yet. It tries again.').waitFor();
  await both('not-done');
  plan(...deed(CERTBOT, 'I ran the renewal once more.')); await later(3 * HOUR); // Twelve hours after the first time.
  assert.deepEqual(did(), [CERTBOT]); await t.text('I ran the renewal once more.').waitFor();
  // "Try again" runs the order once more. It does not say the last words of the person again.
  const words = () => hub.log.chat({ limit: 100 }).messages.filter(({ role }) => role === 'user').length, spoken = words();
  renews = true; plan(...deed(CERTBOT, 'Now it is renewed.'));
  await t.button('Try again').click(); await work(() => ran.length && !one('certificate').running, 'the second try');
  await t.text('Now it is renewed.').waitFor(); assert.deepEqual([did(), words()], [[CERTBOT], spoken]);
  await pass(10 * MINUTE);

  // ---- A second one, and everything stopped with one tap ----
  await ask('When nginx fails, restart it and tell me.', { name: 'nginx', on: 'service', target: 'nginx.service', what: 'Restart nginx and tell the person.', may: ['restart nginx.service'] });
  await hold('nginx');
  await schedules(); await t.button('Pause all').waitFor(); await both('two');
  // Without the server it says so, and claims nothing.
  t.away(); await pause(1500); await t.button('Pause all').click();
  await page.locator('.toast', { hasText: 'is offline' }).first().waitFor(); await t.shot('pause-all-away');
  assert.ok(one('nginx').on && one('certificate').on);
  t.back(); await page.waitForFunction(() => document.querySelector('.place:not([inert]) .away').closest('.reveal').inert); await pause(700);
  // In the middle of its work: that stops too.
  const other = phone(await pair(t.link(), 'Tablet')); await other.until('ready');
  now = failed; plan({ text: '', hold: true });
  await clock.advance(5 * MINUTE); await row('nginx').getByText('Working on it now').waitFor(); await t.shot('working');
  await t.button('Pause all').click();
  await page.locator('.toast', { hasText: 'All standing orders are paused.' }).waitFor();
  await soon(() => parts.schedule.list().every(({ on, running }) => !on && !running), 'the end of all of it');
  await row('nginx').getByText('Paused').waitFor(); await pause(500); await both('all-paused');
  await other.until('told', ({ text }) => /paused all standing orders/.test(text));
  assert.deepEqual(did(), []);
  await later(3 * HOUR); assert.deepEqual(did(), [], 'nothing starts');
  // The other phone is slower with its no, and the first one starts one again.
  await see('nginx'); await t.button('Start again').click(); await soon(() => one('nginx').on, 'starting it again');
  plan(...deed(NGINX, 'nginx had failed, and I restarted it.')); await pass(10 * MINUTE);
  assert.deepEqual(did(), [NGINX]);
  await t.text('Restarted nginx.service', { exact: true }).waitFor(); await t.text('because nginx.service had failed', { exact: false }).first().waitFor();
  // Both on, both paused, and Undo.
  await t.button('Back').click(); await t.at('schedules'); await row('certificate').getByRole('switch').click({ force: true }); await soon(() => one('certificate').on, 'the switch');
  await t.button('Pause all').click(); await soon(() => !one('nginx').on && !one('certificate').on, 'pausing again');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click(); await soon(() => one('nginx').on && one('certificate').on, 'the way back');

  // ---- Try it now, and change it with words ----
  await see('nginx');
  plan({ calls: [['report', { outcome: 'done', message: 'nginx runs. There was nothing to do.' }]] });
  await t.button('Run now').click(); await page.locator('.toast', { hasText: 'The result comes in the chat.' }).getByRole('button', { name: 'Open' }).click(); await t.at('chat');
  await work(() => one('nginx').order.runs.at(-1).why === 'you started it', 'the try by hand'); await t.text('nginx runs. There was nothing to do.').waitFor();
  await schedules(); await see('nginx'); await t.text('because you started it', { exact: false }).waitFor(); await t.shot('ran-now');
  await t.button('Edit').click(); await pause(900);
  assert.equal(await t.field('Message').inputValue(), 'Change my order “nginx”: ');
  await t.field('Message').fill('');
  // Stopped with words. It needs no card, because it only takes something away.
  plan({ calls: [['use_tool', { tool: 'pause_orders', args: {} }]] }, { text: 'Both orders are paused.' }, { text: 'OK' });
  await t.say('Stop all orders'); await t.text('Both orders are paused.').waitFor(); await soon(() => !one('nginx').on && !one('certificate').on, 'the words');
  await soon(() => !parts.runs.view().busy, 'the end of the work');
  parts.schedule.change({ id: one('certificate').id, on: true });

  // ---- Its last day ----
  plan(); t.away();
  await later(37 * DAY); days = 5; const asked = () => ai.calls.filter(({ body }) => body.tools?.length).length, calls = asked();
  await later(12 * HOUR); await pass(HOUR);
  t.back();
  assert.deepEqual([did(), asked(), one('certificate').on, said().filter((text) => /has ended/.test(text))], [[], calls, false, ['Your order "certificate" has ended, because it was only for the time until Sunday, 31 January 2027. Tell me when you want it again.']]);
  await schedules(); await row('certificate').getByText('Ended on Sunday, 31 January 2027').waitFor(); await both('ended-list');
  await see('certificate'); await t.text('Ended', { exact: true }).waitFor();
  assert.equal(await t.button('Start again').count(), 0, 'it was signed until that day');
  await both('ended');
  await t.button('Edit').click(); await pause(900);
  assert.equal(await t.field('Message').inputValue(), 'Set up my order “certificate” again, until ');
  other.close();
}
