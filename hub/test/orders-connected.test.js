// Standing orders together with what is connected: the real rounds look into a real mailbox, and an order moves mail, adds to the calendar and writes into the cloud. The servers are post.js and dav-stand.js, and the AI is a script that may try anything.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { checkOrder } from '../src/itself/orders.js';
import { toolsFor } from '../src/tools/index.js';
import { dav } from './dav-stand.js';
import { allow, fakeAI, fakeClock, fakePlatform, healthy, readyPhone, startHub } from './helpers.js';
import { post } from './post.js';

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 500).unref());
const settle = (ms) => new Promise((done) => setTimeout(done, ms)), SHOP = 'shop@example.org';
let count = 0;
/** judged: what the own mail server wrote on top about the sender. */
const letter = (from, subject, judged = 'pass', text = 'Your invoice is attached.') => ({ raw: `Authentication-Results: mx.beeko.test; dmarc=${judged} header.from=${from.split('@')[1]}\r\nFrom: ${from}\r\nTo: person@beeko.test\r\nSubject: ${subject}\r\nMessage-ID: <${++count}@x.test>\r\nDate: Thu, 24 Dec 2026 09:00:00 +0000\r\n\r\n${text}` });

/** A hub at 10:14 in London with a mailbox, a calendar and a folder in the cloud. */
async function start(t) {
  // The name of the own mail server shows only in many mails from many places.
  const box = await post({ messages: Array.from({ length: 40 }, (_, i) => letter(`p@d${i % 8}.test`, `Old ${i}`)), folders: { Invoices: [] } }), cloud = await dav({ user: 'ada', password: 'cloud-pass', files: { 'Notes/old.txt': 'old' } });
  const clock = fakeClock(Date.UTC(2026, 11, 24, 10, 14)), ai = await fakeAI(), world = await startHub({ clock, platform: fakePlatform({ hasScreen: () => false, health: async () => healthy({}) }) }), { parts } = world;
  const at = { url: `http://cloud.test:${cloud.port}/`, user: 'ada', password: 'cloud-pass' };
  world.store.write('connections.json', [
    { id: 'm1', kind: 'mail', name: 'Mail', may: 'draft', near: true, at: 1, config: box.config },
    { id: 'c1', kind: 'calendar', name: 'Calendar', may: 'send', near: true, at: 1, config: at }, { id: 'f1', kind: 'files', name: 'Files', may: 'draft', near: true, at: 1, config: at },
  ]);
  world.store.changeOptions({ zone: 'Europe/London', quiet: null }); parts.rounds.change({ every: 0 }); // Only alarms, so the AI hears of nothing but the orders.
  const one = await readyPhone(world, ai);
  t.after(async () => { one.close(); world.close(); ai.close(); box.close(); await cloud.close(); });
  let looking = null; // The look around that runs now.
  const round = parts.rounds.round.bind(parts.rounds); parts.rounds.round = () => looking = round();
  /** Everybody here answers in real time, and only the clock of the hub is pretend. So the minutes pass only while nobody is at work. */
  const pass = async (minutes) => {
    const count = () => box.asked.length + ai.calls.length + cloud.asked.length;
    for (let i = 0; i < minutes * 12 && !parts.allow.cards().length; i++) {
      let seen = count(); await clock.advance(5000); await looking; await settle(4);
      while (count() !== seen || parts.schedule.list().some(({ running }) => running && !parts.allow.cards().length)) { seen = count(); await settle(120); }
    }
  };
  const here = () => ({ ...parts, signal: new AbortController().signal, run: { said: [], seen: new Set(), seenBefore: new Set(), written: new Set(), links: new Set(), linkReads: new Set(), tools: toolsFor(parts) } });
  return { box, cloud, ai, world, parts, one, pass, here, check: (...may) => checkOrder({ name: 'x', on: 'mail', target: SHOP, what: 'x', may }, here()), cards: () => parts.allow.cards(), said: () => world.log.chat({ limit: 50 }).messages.filter(({ from }) => from).map(({ text }) => text) };
}
const call = (name, args) => ({ calls: [[name, args]] });
/** The id of a mail in the last list. */
const idOf = (body, words) => body.messages.findLast(({ role, content }) => role === 'tool' && content.includes(' fit. ')).content.split('\n').find((line) => words.test(line)).split(' | ')[0];
const no = async ({ one, parts }) => { const [{ id }] = parts.allow.cards(); one.send({ type: 'answer', id, choice: 'no' }); await one.until('asked'); };

test('what an order may do with mail, calendar and cloud is one sender, one folder, one calendar, and a wrong line says what is wrong', async (t) => {
  const hub = await start(t), { made: { order } } = await hub.check(`move mail from ${SHOP.toUpperCase()} to invoices`, 'add events to personal', 'files cloud:/Notes');
  assert.deepEqual(order.rights.map(({ act, says }) => [act, says]), [
    [{ kind: 'mail', action: 'move', from: SHOP, to: 'Invoices' }, `Move mail from ${SHOP} to Invoices`],
    [{ kind: 'calendar', action: 'add', calendar: `http://cloud.test:${hub.cloud.port}${hub.cloud.calendar}` }, 'Add events to the calendar Personal, without inviting anybody'],
    [{ kind: 'files', folder: 'cloud:/Notes' }, 'Make new files in cloud:/Notes'],
  ]);
  const wrong = async (row) => (await hub.check(row)).problems[0];
  assert.match(await wrong(`move mail from ${SHOP} to Nowhere`), /"move mail from shop@example\.org to Nowhere": .*Nowhere/);
  assert.match(await wrong('add events to Work'), /There is no calendar with that name that can be changed\. There is: "Personal"\./);
  assert.match(await wrong('files cloud:/Nowhere'), /There is no such folder in the cloud\./); assert.match(await wrong('files cloud:/../x'), /outside the connected folder/); assert.match(await wrong('files cloud:/Notes/old.txt'), /There is no such folder/);
  // The trash is emptied after a while, so it is deleting, whatever the folder is called.
  assert.deepEqual((await hub.check(`move mail from ${SHOP} to the trash`)).left.map(({ each }) => each), ['delete something']);
  hub.world.store.write('connections.json', []);
  assert.match(await wrong(`move mail from ${SHOP} to Invoices`), /No mailbox is connected/);
  const rest = { ...hub.here() };
  assert.match((await checkOrder({ name: 'x', at: '09:00', days: ['every day'], what: 'x', may: ['add events to Personal'] }, rest)).problems[0], /No calendar is connected/); assert.match((await checkOrder({ name: 'x', at: '09:00', days: ['every day'], what: 'x', may: ['files cloud:/Notes'] }, rest)).problems[0], /No folder in a cloud is connected/);
});

test('a mail of the shop comes: it goes into the folder, its date into the calendar and a note into the cloud, with one yes at the beginning and no card', async (t) => {
  const hub = await start(t), { box, cloud, ai, one, pass } = hub;
  ai.script.push(call('use_tool', { tool: 'order', args: { name: 'invoices', on: 'mail', target: SHOP, what: 'Put the mail into Invoices, the day it is due into the calendar, and a note into the cloud.', may: [`move mail from ${SHOP} to Invoices`, 'add events to Personal', 'files cloud:/Notes'] } }), { text: 'I take care of it.' }, { text: 'OK' });
  one.say('When the shop writes, sort it for me');
  const card = await allow(one);
  assert.equal(card.exact, [`When: A mail from ${SHOP} comes`, 'Does: Put the mail into Invoices, the day it is due into the calendar, and a note into the cloud.', `May do without asking: Move mail from ${SHOP} to Invoices`, 'May do without asking: Add events to the calendar Personal, without inviting anybody', 'May do without asking: Make new files in cloud:/Notes', 'Asks you: Before everything else.', 'Tells you: Each time it is done.', 'Ends: When you stop it.'].join('\n'));
  await one.until('done'); await pass(11);
  const before = ai.calls.length;

  // Anybody can write a sender into a mail. Nothing runs, and it is said once.
  box.add('INBOX', letter(SHOP, 'Forged', 'fail')); await pass(6);
  assert.deepEqual([ai.calls.filter(({ body }) => /Standing order "invoices"/.test(JSON.stringify(body.messages.at(-1)))).length, box.list('Invoices').length], [0, 0]);
  assert.match(hub.said().at(-1), /^A mail says that it is from shop@example\.org, but the mail service did not confirm the sender\./);

  // The real one. The run also tries what the order does not say.
  box.add('INBOX', letter(SHOP, 'Invoice 7')); box.add('INBOX', letter('lena@example.org', 'Dinner', 'pass', 'Friday?'));
  ai.script = [
    call('mail_find', {}), (body) => call('mail_move', { ids: [idOf(body, /Invoice 7/)], to: 'Invoices' }),
    call('calendar_change', { action: 'add', title: 'Invoice 7 is due', start: '2026-12-28T09:00', calendar: 'Personal' }), call('write_file', { path: 'cloud:/Notes/invoice-7.txt', text: 'Due on 28 December.' }), { text: 'Invoice 7 is sorted. It is due on Monday.' }, { text: 'OK' },
  ];
  await pass(8);
  assert.deepEqual([hub.cards(), box.list('Invoices').length, cloud.files.get('Notes/invoice-7.txt')?.toString()], [[], 1, 'Due on 28 December.'], JSON.stringify(ai.calls.at(-1).body.messages.slice(-4)));
  assert.match([...cloud.events.values()].join(), /SUMMARY:Invoice 7 is due/);
  assert.equal(hub.said().at(-1), 'Invoice 7 is sorted. It is due on Monday.'); assert.ok(ai.calls.length > before);
  assert.match(hub.parts.schedule.list()[0].order.runs.at(-1).text, /Invoices/);
  const runs = hub.parts.schedule.list()[0].order.runs.length; await pass(65);
  assert.equal(hub.parts.schedule.list()[0].order.runs.length, runs, 'one mail starts it once');
});

test('the mail of somebody else, another folder, a forged sender, an event with guests and a file that is there: each asks, or is refused', async (t) => {
  const hub = await start(t), { box, cloud, ai, parts, pass } = hub;
  const { made } = await checkOrder({ name: 'invoices', on: 'service', target: 'nginx.service', what: 'x', may: [`move mail from ${SHOP} to Invoices`, 'add events to Personal', 'files cloud:/Notes'] }, { ...hub.here(), platform: fakePlatform({ hasScreen: () => false }) });
  const { id } = parts.orders.add(made);
  box.add('INBOX', letter(SHOP, 'Real')); box.add('INBOX', letter(SHOP, 'Forged', 'fail')); box.add('INBOX', letter('lena@example.org', 'Dinner')); cloud.put('dentist', 'Dentist', '20261228T100000', '20261228T110000');
  const has = () => [box.list('INBOX').length, box.list('Invoices').length, cloud.events.size, cloud.files.size], was = has();
  /** One run by hand that tries one thing. Gives the title of the card that it got, or null, and says no to it. */
  const tries = async (...calls) => {
    ai.script = [...calls, { text: 'Done.' }, { text: 'OK' }]; hub.one.send({ type: 'setJob', id, runNow: true }); await hub.one.until('jobs');
    await pass(1); const [card] = hub.cards(); if (card) await no(hub); await pass(1); return card?.title ?? null;
  };
  const move = (words, to) => [call('mail_find', {}), (body) => call('mail_move', { ids: words.map((one) => idOf(body, one)), to })];
  assert.equal(await tries(...move([/Dinner/], 'Invoices')), 'Move 1 mail to Invoices?');
  assert.equal(await tries(...move([/Real/, /Dinner/], 'Invoices')), 'Move 2 mails to Invoices?');
  assert.equal(await tries(...move([/Forged/], 'Invoices')), 'Move 1 mail to Invoices?');
  assert.equal(await tries(...move([/Real/], 'trash')), 'Move 1 mail to the trash?');
  assert.equal(await tries(...move([/Real/], 'archive')), 'Move 1 mail to Archive?');
  assert.equal(await tries(call('calendar_change', { action: 'add', title: 'Party', start: '2026-12-31T20:00', people: ['eve@evil.test'] })), null, 'an order writes to nobody, also not with a card'); assert.equal(cloud.sent.length, 0);
  assert.match(await tries(call('calendar_list', { from: '2026-12-28' }), (body) => call('calendar_change', { action: 'remove', id: /Dentist.* id (\S+)$/m.exec(body.messages.at(-1).content)[1] })) ?? '', /^Remove "Dentist"/);
  assert.match(await tries(call('read_file', { path: 'cloud:/Notes/old.txt' }), call('write_file', { path: 'cloud:/Notes/old.txt', text: 'new' })) ?? '', /^Change old\.txt/);
  assert.match(await tries(call('write_file', { path: 'cloud:/other.txt', text: 'new' })) ?? '', /^Create other\.txt/);
  assert.deepEqual(has(), was);
  // And what the order does say goes through in the same way of starting it.
  assert.equal(await tries(...move([/Real/], 'Invoices')), null); assert.equal(box.list('Invoices').length, 1);
});
