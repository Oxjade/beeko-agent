// The made-up server sends only messages that a real one could send, and every story ends.
import '../../hub/test/smart-home.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { pass } from './still.js';
import { paper } from './paper.js';
import { checkToPhone } from './shapes.js';
import { leansOn } from '../../hub/src/used.js';
import { spoken } from '../../shared/lines.js';
import { inClock } from '../src/parts.js';

paper();
const { Pretend } = await import('../src/demo.js');
const { jobs, lastTime, nextTime, scenes } = await import('../src/demo-world.js');
const { createHub, conversation } = await import('../src/hub.js');
const { workOf } = await import('../src/work-state.js');
const { storyFor } = await import('../src/demo-stories.js');
const sentences = { ...(await import('../src/home.js')).sentences, ...(await import('../src/home-own.js')).sentences };
const { spentOn } = await import('../src/chat-steps.js');

async function start(scene) {
  const hub = createHub({ lang: 'en' });
  let pretend;
  hub.connect((onLink, onMessage) => (pretend = new Pretend({ scene }, onLink, (message) => { checkToPhone(message); onMessage(message); })));
  await pass(50);
  return { hub, pretend };
}
/** Lets time pass and answers every card, until nothing is going on. */
async function finish(hub, choice = 'once') {
  for (let i = 0; i < 400; i++) {
    await pass(200);
    const [card] = hub.state.cards;
    if (card) await hub.answer(card.id, card.kind === 'question' ? { text: card.options[0] } : { choice: choice === 'always' && !card.always ? 'once' : choice });
    else if (!hub.state.busy && !hub.state.messages.some((message) => message.state)) return;
  }
  assert.fail('it did not end');
}

for (const scene of Object.keys(scenes)) test(`scene ${scene}`, async () => {
  const { hub, pretend } = await start(scene);
  assert.equal(hub.state.loaded, true);
  if (scene === 'asleep') { await pass(400); assert.equal(hub.state.link, 'offline'); hub.wake(); await pass(600); assert.equal(hub.state.link, 'online'); }
  await finish(hub);
  if (scene !== 'error') assert.ok(!hub.state.messages.some((message) => message.status));
  pretend.close();
});

test('every schedule ran last when its own words say so', () => {
  for (const day of [3, 9, 10, 11, 12]) for (const hour of [6, 7.6, 9.9, 23]) {
    const at = new Date(2026, 4, day, hour, 0).getTime();
    for (const { name, words, last, next } of jobs(at)) {
      const then = new Date(last.at), [, clock] = /at (\d\d:\d\d)$/.exec(words) ?? [];
      assert.ok(last.at < at && next > at, name);
      if (clock) assert.equal(then.toTimeString().slice(0, 5), clock, name);
      if (/^Weekdays/.test(words)) assert.ok(then.getDay() % 6, `${name} ran on a ${then}`);
      if (/^Sunday/.test(words)) assert.equal(then.getDay(), 0, name);
      if (words === 'Every hour') assert.equal(next - last.at, 3_600_000);
    }
  }
  const noon = new Date(2026, 4, 5, 12, 0).getTime();
  assert.deepEqual([lastTime('Every day at 12:00', noon), nextTime('Every day at 12:00', noon)].map((at) => new Date(at).getDate()), [4, 6], 'not now');
  assert.equal(lastTime('Once', noon), null);
});

test('words before a step stay with what was done', async () => {
  const { hub, pretend } = await start('internet');
  await finish(hub);
  const { steps, text } = hub.state.messages.at(-1);
  assert.deepEqual(steps.map((step) => step.verb), ['thinking', 'checking', 'thinking', 'checking']);
  assert.ok(steps[0].text && !text.includes(steps[0].text), 'said once');

  pretend.close();
});

test('cleaning up the disk uses facts, works in three places and is checked', async () => {
  const { hub, pretend } = await start('plan'), seen = new Set(), signs = new Set();
  const off = hub.watch(({ messages, status, reply, cards }) => {
    const message = messages.at(-1);
    if (message.role !== 'assistant' || !message.steps) return;
    const work = workOf(message, { live: reply === message.id, status, asking: cards[0] });
    seen.add(work.world);
    for (const sign of work.signs) signs.add(`${sign.key} ${sign.state}`);
  });
  await finish(hub);
  off();
  const message = hub.state.messages.at(-1);
  assert.deepEqual([message.used.length, message.check.state, message.check.looked.length, message.plan.every(({ state }) => state === 'done')], [1, 'done', 4, true]);
  assert.deepEqual([...seen].sort(), ['brain', 'globe', 'laptop']);
  for (const sign of ['remembers told', 'plans done', 'does now', 'does wait', 'does done', 'checks now', 'checks done']) assert.ok(signs.has(sign), sign);
  pretend.close();
});

test('what the demo says it remembered really stands in the answer, by the rule of a real server', async () => {
  for (const [scene, asked] of [['plan', 'Clean up the disk'], ['packing', 'Write down the disk use and check it every Monday']]) {
    const { hub, pretend } = await start(scene);
    await finish(hub);
    const { used, text } = hub.state.messages.at(-1);
    assert.ok(used?.length, scene);
    for (const fact of used) assert.ok(leansOn({ text: fact.text, close: true }, text, asked), `${scene}: ${fact.text}`);
    pretend.close();
  }
});

test('the time for the answer of the person is noted by the made-up server too', async () => {
  const { hub, pretend } = await start('plan');
  await finish(hub);
  const { steps, at, ended } = hub.state.messages.at(-1), asked = steps.find(({ verb }) => verb === 'waiting');
  assert.ok(asked.waited > 0 && asked.waited <= asked.ended - asked.at);
  assert.equal(spentOn(hub.state.messages.at(-1)), (ended - at - steps.reduce((sum, { waited = 0 }) => sum + waited, 0)) / 1000, 'neither the question nor the command counts');
  pretend.close();
});

test('the check finds what is missing and does it', async () => {
  const { hub, pretend } = await start('packing'), texts = new Set();
  const off = hub.watch(({ messages }) => { const { check, text } = messages.at(-1); if (check?.state === 'open') texts.add(text); });
  await finish(hub);
  off();
  const message = hub.state.messages.at(-1);
  assert.equal(message.check.state, 'fixed');
  assert.equal(texts.size, 1, 'the answer stays as it is while it is checked');
  assert.ok(message.text.startsWith([...texts][0]) && message.text.length > [...texts][0].length, 'the better one comes at the end');
  assert.ok(hub.state.jobs.some(({ name }) => name === 'Disk check'));
  await hub.loadMemory(); await hub.forgetFact(message.used[0].id);
  hub.say('Write down the disk use');
  await finish(hub);
  assert.equal(hub.state.messages.at(-1).used, undefined, 'a forgotten fact is not used any more');
  assert.match(hub.state.messages.at(-1).text, /~\/Beeko\/disk-use\.txt/);
  pretend.close();
});

test('the first message says that it is a demo', async () => {
  const { hub, pretend } = await start('fresh');
  assert.match(hub.state.messages[0].text, /demo: atlas is a made-up server/);
  pretend.close();
});

test('a file arrives whole', async () => {
  const { hub, pretend } = await start('chat');
  hub.say('Send me the network diagram');
  await finish(hub, 'always');
  const [file] = hub.state.messages.at(-1).files, parts = [];
  for (let from = 0; ;) { const asked = hub.part(file.id, from); await pass(200); const part = await asked; assert.ok(part.ok); parts.push(part.bytes); from += part.bytes.length; if (part.last) break; }
  assert.equal(Buffer.concat(parts).length, file.size);
  assert.equal(Buffer.concat(parts).subarray(0, 2).toString(), 'BM');
  assert.equal((await Promise.all([hub.loadAllowed(), pass(50)]))[0].ok, true);
  assert.equal(hub.state.allowed.at(-1).label, '~/docs/network-diagram.bmp');
  pretend.close();
});

test('a no counts at once, and Beeko goes on when the reason has come', async () => {
  const { hub, pretend } = await start('chat');
  hub.say('Send me the backup report');
  for (let i = 0; i < 60 && !hub.state.cards.length; i++) await pass(200);
  const [{ id }] = hub.state.cards;
  assert.deepEqual(await hub.answer(id, { choice: 'no', more: true }), { ok: true, outcome: 'no' });
  assert.equal(hub.state.cards.length, 0);
  await pass(5000);
  assert.equal(hub.state.busy, true, 'it waits for the reason');
  assert.deepEqual(await hub.answer(id, { choice: 'no', note: 'Not now' }), { ok: true, outcome: 'no' });
  await finish(hub);
  assert.equal(hub.state.messages.at(-1).files, undefined);
  assert.equal((await hub.answer(id, { choice: 'no' })).ok, false, 'after that it is over');
  pretend.close();
});

test('a phone gets another name', async () => {
  const { hub, pretend } = await start('chat');
  await Promise.all([hub.loadPhones(), pass(50)]);
  assert.match((await hub.renamePhone('demo-tablet', 'My phone')).error, /already has that name/);
  assert.equal((await hub.renamePhone('demo-tablet', ' Tablet by the stove ')).ok, true);
  assert.ok(hub.state.phones.some(({ name }) => name === 'Tablet by the stove'));
  pretend.close();
});

test('no is respected, a reply can be stopped, and other words wait', async () => {
  const { hub, pretend } = await start('chat');
  hub.say('Send me the backup report');
  await finish(hub, 'no');
  assert.equal(hub.state.messages.at(-1).files, undefined);
  hub.say('Clean up the disk'); hub.say('How is my server?');
  await pass(1500);
  assert.equal(conversation(hub.state).at(-1).state, 'waiting');
  hub.stop();
  assert.ok(hub.state.messages.some((message) => message.status === 'stopped' && message.plan));
  await finish(hub);
  assert.match(hub.state.messages.at(-1).text, /\*\*atlas\*\* needs attention/);
  pretend.close();
});

test('memory, schedules, phones and settings can be changed and undone', async () => {
  const { hub, pretend } = await start('chat');
  await hub.loadMemory();
  const before = hub.state.memory.facts.length;
  await hub.forgetFact(hub.state.memory.facts[0].id);
  assert.equal(hub.state.memory.facts.length, before - 1);
  await hub.undo(hub.state.changes.at(-1).undo);
  assert.equal(hub.state.memory.facts.length, before);
  hub.say('Remember that I like tea.');
  await finish(hub);
  assert.equal(hub.state.memory.facts.at(-1).text, 'I like tea');
  hub.say('Remind me at six to rotate the keys');
  await finish(hub);
  assert.deepEqual([hub.state.jobs.at(-1).name, hub.state.upcoming.some(({ text }) => text === 'Rotate the keys')], ['Rotate the keys', true]);
  await hub.switchJob(hub.state.jobs[0].id, false);
  assert.deepEqual([hub.state.jobs[0].on, hub.state.jobs[0].next], [false, null]);
  await hub.removeJob(hub.state.jobs[0].id);
  await hub.undo(hub.state.changes.at(-1).undo);
  hub.runJob(hub.state.jobs[0].id);
  await pass(3000);
  assert.ok(hub.state.messages.at(-1).from.job);
  const bad = hub.setModel({ baseUrl: 'https://api.example.com', model: 'x', key: 'short' });
  await pass(2500);
  assert.match((await bad).error, /did not accept/);
  await hub.loadPhones(); await hub.removePhone(hub.state.phones[1].id);
  assert.equal(hub.state.phones.length, 1);
  await hub.clear();
  assert.equal(hub.state.messages.length, 0);
  pretend.close();
});

test('older messages come in pages', async () => {
  const { hub, pretend } = await start('long');
  let count = hub.state.messages.length;
  while (hub.state.more) { await hub.older(); assert.ok(hub.state.messages.length > count); count = hub.state.messages.length; }
  assert.equal(new Set(hub.state.messages.map(({ id }) => id)).size, count);
  assert.deepEqual(hub.state.messages.map(({ at }) => at), hub.state.messages.map(({ at }) => at).sort((a, b) => a - b).map((at) => at));
  pretend.close();
});

/** The steps of the last answer, its words, and what it asked. */
async function play(hub, words, choice) {
  const cards = [], off = hub.watch(({ cards: [card] }) => { if (card && !cards.some(({ id }) => id === card.id)) cards.push(card); });
  hub.say(words);
  await finish(hub, choice);
  off();
  return { ...conversation(hub.state).at(-1), cards };
}

test('every suggestion, every example in the app and the sentences people try find the right answer', () => {
  const is = (words, mark) => assert.ok(storyFor(words).toString().includes(mark), `${words} should find ${mark}`);
  for (const [words, mark] of [
    ['Server status', 'Checking atlas'], ['How is my server doing?', 'Checking atlas'], ['How is my computer?', 'Checking atlas'], ['uptime', 'Checking atlas'],
    ['Failed services', 'Checking 84 services'], ['Why is postgres down?', 'Checking 84 services'], ['Restart the database', 'Which service'], ['Restart the backup', 'Checking 84 services'], ['Is everything fine with the services?', 'Checking 84 services'],
    ['Disk space', 'Measuring the disk'], ['Is the disk full?', 'Measuring the disk'], ['Clean up the disk', 'Measure the folders'], ['Free up some space', 'Measure the folders'], ['Remove unused images', 'Measure the folders'], ['Remove unused Docker images', 'Measure the folders'],
    ['Containers', 'Checking 6 containers'], ['Is Docker running?', 'Checking 6 containers'], ['Network diagnostics', 'Testing the network'], ['Is DNS slow?', 'Testing the network'], ['Check my internet', 'Testing the network'],
    ['Certificates', 'Checking 3 certificates'], ['Check when the certificates expire', 'Checking 3 certificates'], ['Update packages', 'Looking for updates'], ['Install the updates', 'Looking for updates'],
    ['Restart the server', 'systemctl reboot'], ['Reboot', 'systemctl reboot'], ['Restart nginx', 'Which service'], ['Restart the nginx service', 'Which service'], ['Delete the old backups', '2023-*.tar.gz'],
    ['Did the backup run?', 'The last backup did not finish'], ['Send me the backup report.', "looking: 'backup report'"], ['Send me the network diagram', "looking: 'network diagram'"], ['Show me the logs', 'journalctl'], ['What is in the error log?', 'journalctl'],
    ['Raise the limit of immich-ml in compose.yaml', 'Reading compose.yaml'], ['Write down the disk use and check it every Monday', 'disk-use.txt'], ['What is on the screen?', 'has no screen'], ['What is on my screen?', 'has no screen'],
    ['Remind me at six to rotate the keys.', 'in your schedules'], ['Remind me every Sunday at 10 to check the backups', 'in your schedules'], ['Every morning at 8, check the server and report only what is wrong', 'in your schedules'],
    ['Turn off the lights', 'Looking at the lights'], ['Read example.org for me', 'do not open real pages'], ['Show me what an error looks like', 'AI service'], ['Go to sleep for a moment', 'offline for a few seconds'],
    ['Remember that I like tea', 'I will remember that'], ['What do you remember?', 'This is what I remember'], ['Hi', 'What do you need done'], ['Thank you. That is all for now.', 'You are welcome'], ['Write me a poem', 'fixed answers'],
  ]) is(words, mark);
  for (const [chip, whole] of Object.entries(sentences)) assert.equal(storyFor(whole), storyFor(chip), `${chip} and what it sends`);
});

test('what was repaired on the made-up server stays repaired', async () => {
  const { hub, pretend } = await start('chat'), disk = async () => (await play(hub, 'Disk space')).text;
  assert.match((await play(hub, 'Server status')).text, /needs attention: 1 failed service, 1 container restarting, 1 certificate expires in 9\u00A0days\..*backup\.service, since 02:10.*61 of 160 GB free.*5 of 6 running, immich-ml keeps restarting.*files\.example\.org expires in 9\u00A0days.*18 waiting, 4 for security.*41 days/s);
  assert.match(await disk(), /^61 of 160 GB.*52 GB.*24 GB, of which 21 GB are unused.*4 GB.*19 GB/s);
  const said = await play(hub, 'Failed services', 'no');
  assert.match((await play(hub, 'Did the backup run?')).text, /^The last backup did not finish\. It stopped at 02:10/);
  assert.equal(said.text, 'I did not restart it. The last complete backup is from the day before.');
  assert.deepEqual([said.cards[0].exact, said.cards[0].serious], ['systemctl restart backup.service', true]);
  await play(hub, 'Failed services');
  assert.equal((await play(hub, 'Failed services')).text, 'No failed services. All 84 are fine.');
  assert.equal((await play(hub, 'Why is postgres down?')).text, 'The database is running. No failed services. All 84 are fine.');
  assert.match((await play(hub, 'Did the backup run?')).text, /^It is running now\./);
  assert.match((await play(hub, 'Server status')).text, /needs attention: 1 container restarting, 1 certificate/);
  assert.match((await play(hub, 'Containers')).text, /immich-ml is running/);
  assert.match((await play(hub, 'Server status')).text, /needs attention: 1 certificate expires in 9\u00A0days\./);
  const kept = await play(hub, 'Certificates', 'no');
  assert.match(kept.text, /^I renewed nothing\. \*\*files\.example\.org\*\* expires in 9/);
  assert.deepEqual([kept.cards[0].exact, kept.cards[0].serious], ['systemctl restart certbot.service', true]);
  assert.match((await play(hub, 'Certificates')).text, /is renewed and expires in 90\u00A0days/);
  assert.match((await play(hub, 'Certificates')).text, /^All three certificates have time/);
  assert.match((await play(hub, 'Server status')).text, /\*\*atlas\*\* is healthy.*6 of 6 running.*all 3 have time/s);
  assert.match((await play(hub, 'Clean up the disk')).text, /82 GB free now/);
  assert.match((await play(hub, 'Clean up the disk')).text, /nothing left to clean up. 82 of 160 GB/);
  assert.match((await play(hub, 'Delete the old backups')).text, /freed 19 GB/);
  assert.match(await disk(), /^101 of 160 GB.*33 GB.*3 GB/s);
  assert.doesNotMatch(await disk(), /Clean up the disk|unused/);
  await play(hub, 'Update packages');
  assert.match((await play(hub, 'Update packages')).text, /^Everything is up to date/);
  await play(hub, 'Restart the server');
  await pass(12000);
  assert.equal(hub.state.link, 'online');
  const { text } = await play(hub, 'Server status');
  assert.match(text, /\*\*Up:\*\* 1 minute$/);
  pretend.close();
});

test('no command of the demo asks for more than Beeko may do on a server', async () => {
  const { hub, pretend } = await start('chat');
  for (const words of ['Failed services', 'Containers', 'Certificates', 'Clean up the disk', 'Update packages', 'Delete the old backups', 'Show me the logs', 'Restart nginx', 'Reboot']) {
    const card = (await play(hub, words, 'no')).cards.at(-1);
    assert.deepEqual([card.about, card.title, card.detail], ['command', 'Run a command on atlas?', undefined], words);
    assert.doesNotMatch(card.exact, /sudo/, words);
    assert.equal(Boolean(card.serious), Boolean(card.warning), words);
  }
  pretend.close();
});

test('a schedule is set for the day and the time that was said', async () => {
  const { hub, pretend } = await start('chat');
  for (const [words, name, kind, when, answer] of [
    ['Remind me every Sunday at 10 to check the backups', 'Check the backups', 'reminder', 'Sunday at 10:00', 'I will remind you every Sunday at ' + inClock('10:00') + ' to check the backups.'],
    ['Every morning at 8, check the server and report only what is wrong', 'Check the server and report only what is wrong', 'watch', 'Every day at 08:00', 'I will check the server every day at ' + inClock('08:00') + ' and write only when something is wrong.'],
    ['Check the certificates every Monday at 7', 'Check the certificates', 'task', 'Monday at 07:00', 'I will check the certificates every Monday at ' + inClock('07:00') + '.'],
    ['Remind me every morning at 7 to read the logs', 'Read the logs', 'reminder', 'Every day at 07:00', 'I will remind you every day at ' + inClock('07:00') + ' to read the logs.'],
    ['Check the disk every hour', 'Check the disk', 'task', 'Every hour', 'I will check the disk every hour.'],
    ['Every evening at 6, tell me how my backups went', 'How my backups went', 'task', 'Every day at 18:00', 'I will tell you how your backups went every day at ' + inClock('18:00') + '.'],
  ]) {
    const { text } = await play(hub, words), job = hub.state.jobs.at(-1);
    assert.deepEqual([job.name, job.kind, job.words, text], [name, kind, when, answer]);
    assert.ok(job.next > pretend.at(), words);
  }
  hub.runJob('demo-morning');
  await pass(3000);
  assert.match(hub.state.messages.at(-1).text, /^\*\*atlas\*\* needs attention/);
  pretend.close();
});

test('a stopped plan does not go on, as on a real server', async () => {
  const { hub, pretend } = await start('command');
  await finish(hub, 'no');
  const { plan, text, ended } = hub.state.messages.at(-1);
  assert.deepEqual([plan.map(({ state }) => state), plan[1].ended, text], [['done', 'blocked', 'todo'], ended, 'I installed nothing. 18 updates are waiting, 4 of them for security.']);
  pretend.close();
});

/** One spoken turn: what the person says, what Beeko answers, and the cards on the way. */
async function talk(hub, words, choice = 'once') {
  const cards = [], off = hub.watch(({ cards: [card] }) => { if (card && !cards.some(({ id }) => id === card.id)) cards.push(card); });
  hub.say(words, { voice: true });
  await finish(hub, choice);
  off();
  return { ...conversation(hub.state).at(-1), cards };
}

test('the spoken conversation: the words of the plan, a card in the middle, and a clip for every sentence', async () => {
  const { lines, heardInDemo } = await import('../src/talk-demo.js'), { hub, pretend } = await start('chat');
  assert.deepEqual(lines, ['How is my server doing?', 'Yes, start it.', 'Send me the backup report.', 'Remind me at six to rotate the keys.', 'Thank you. That is all for now.']);
  const said = []; for (const words of lines) said.push(await talk(hub, words));
  assert.deepEqual(said.map(({ text }) => text), ['Atlas needs attention. The backup failed last night. One container keeps restarting. One certificate expires in nine days. Shall I start the backup again?', 'The backup is running again, and all other services are up.', 'The backup report is on your phone now.', 'I will remind you at six.', 'You are welcome.']);
  assert.deepEqual(said.map(({ cards }) => cards.map(({ title, serious }) => [title, serious])), [[], [['Restart backup.service?', true]], [], [], []]);
  const { begin, turn } = await import('../src/turns.js'), card = turn(begin(), { type: 'card', card: { kind: 'allow', ...said[1].cards[0] } }, 0).state.queue.map(({ text }) => text);
  assert.deepEqual([card, card.every(heardInDemo)], [['Please confirm this on the screen.', 'This can change how atlas works.'], true], 'the card has a clip for every sentence as well');
  assert.deepEqual([said[2].files[0].name, hub.state.jobs.at(-1).name], ['backup-report.pdf', 'Rotate the keys']);
  for (const { text } of said) assert.ok(heardInDemo(text), text);
  assert.equal((await talk(hub, lines[0])).text, 'Atlas needs attention. One container keeps restarting. One certificate expires in nine days.', 'what was repaired stays repaired');
  assert.match((await play(hub, 'Server status')).text, /needs attention: 1 container restarting, 1 certificate/, 'and the chat knows it too');
  for (const words of ['Containers', 'Certificates']) await play(hub, words);
  const well = (await talk(hub, lines[0])).text; assert.equal(well, 'Atlas is running well.'); assert.ok(heardInDemo(well));
  pretend.close();
});
test('a no in the spoken conversation is respected, and the chat keeps its longer answers', async () => {
  const { heardInDemo } = await import('../src/talk-demo.js'), { hub, pretend } = await start('chat');
  const { text } = await talk(hub, 'Yes, start it.', 'no');
  assert.equal(text, 'All right. I left it as it was.'); assert.ok(heardInDemo(text));
  const long = (await play(hub, 'How is my server doing?')).text;
  assert.match(long, /1 failed service.*backup\.service/s); assert.equal(heardInDemo(long), false, 'so there is no "Read aloud" at it');
  assert.equal((await talk(hub, 'Disk space')).text.startsWith('61 of 160 GB'), true, '?hear= with other words still gets an answer');
  pretend.close();
});
test('the person in the demo answers only a question that was heard, and asks in full words when Beeko was interrupted before it', async () => {
  const { demoVoice, lines } = await import('../src/talk-demo.js'), ends = [], old = globalThis.location, frozen = globalThis.beekoManual, { hub, pretend } = await start('chat');
  const app = { demo: true, prefs: { get: () => true }, talk: {}, toast() {}, hub: { state: { messages: [], cards: [] } }, sound: { wake() {}, bring() {}, clip: (_, on) => { ends.push(on.onend); return () => on.onend(true); } } };
  globalThis.location = { search: '' }; globalThis.beekoManual = undefined;
  const listen = async (voice) => { let words = null; voice.listen({ onend: (all) => { words = all; } }); for (let i = 0; i < 20 && words === null; i++) await pass(500); return words; }, answer = spoken('attention') + ' Shall I start the backup again?';
  try {
    for (const [far, wanted] of [['Shall I start the backup again?', 'Yes, start it.'], ['Atlas needs attention.', 'Start the backup again.']]) {
      const voice = demoVoice(app); app.hub.state.messages = []; assert.equal(await listen(voice), lines[0]);
      app.hub.state.messages = [{ role: 'assistant', text: answer }]; let over = false; voice.speak(far, { onend: () => { over = true; } }); ends.pop()(false); await pass(600); assert.ok(over);
      assert.equal(await listen(voice), wanted); assert.equal(await listen(voice), lines[2]);
    }
  } finally { globalThis.location = old; globalThis.beekoManual = frozen; }
  assert.equal((await talk(hub, 'Start the backup again.')).text, 'The backup is running again, and all other services are up.'); pretend.close();
});
test('the demo never uses the voice of the phone', async () => {
  const { demoVoice, demoReader } = await import('../src/talk-demo.js'), { SAMPLE, LINES } = await import('../../shared/lines.js'), played = [], brought = new Set(), ends = [];
  const phone = () => assert.fail('the phone speaks'), app = { demo: true, device: { canSpeak: true, speak: phone, voices: phone }, prefs: { get: (name) => (name === 'speed' ? 1 : true) }, talk: { stop() {}, active: false }, hub: { state: { messages: [], cards: [] } } };
  let wakes = 0; const toasts = []; app.toast = (text) => toasts.push(text); app.sound = { wake: () => { wakes += 1; }, bring: (url) => brought.add(url), clip(url, on) { played.push(url); on.onat?.(0.5); ends.push(() => on.onend(false)); return () => on.onend(true); } };
  const old = globalThis.location, frozen = globalThis.beekoManual; globalThis.location = { search: '' }; globalThis.beekoManual = undefined; // Only pictures in frozen time have no sound.
  try {
    const { speak } = demoVoice(app); let over = 0;
    speak('Atlas is running well.', { onend: (stopped) => { over += stopped ? 10 : 1; } });
    ends.shift()(); assert.equal(over, 0, 'a rest after the sentence'); await pass(500); assert.equal(over, 1);
    speak(LINES.gone, { onend: (stopped) => { over += stopped ? 10 : 1; } })(); assert.equal(over, 11, 'a tap ends it');
    let quiet = null; speak('Nobody has made a clip of this.', { onend: (stopped) => { quiet = stopped; } }); await pass(200); assert.equal(quiet, null, 'its words are shown as long as they would take'); await pass(6000); assert.equal(quiet, false);
    assert.deepEqual(played, ['voices/beeko-demo-well.mp3', 'voices/beeko-gone.mp3']); assert.ok(brought.has('voices/beeko-confirm.mp3'));
    const { ear } = await import('../src/chat-aloud.js'); await ear();
    const read = demoReader(app, {}); ends.length = played.length = 0;
    read.hear({ id: 'a', text: SAMPLE.repeat(2) }, true); assert.equal(played.length, 0, 'an answer without clips is not read');
    globalThis.document ??= {}; read.toggle({ id: 'b', text: 'All right. I left it as it was.' }); assert.equal(wakes, 1, 'the sound is opened in the tap, the clips come later'); ends.shift()(); await pass(500); ends.shift()();
    assert.deepEqual(played, ['voices/beeko-demo-no-1.mp3', 'voices/beeko-demo-no-2.mp3']);
    app.sound.clip = (url, on) => { queueMicrotask(() => on.onend(true, true)); return () => {}; }; // The browser keeps it quiet.
    const mute = demoVoice(app), words = [mute.speak('Atlas is running well.', {}), mute.speak('Atlas needs attention.', {})]; await pass(50); for (const stop of words) stop();
    assert.deepEqual(toasts, ['There is no sound here, so I write what I say.'], 'said once');
  } finally { globalThis.location = old; globalThis.beekoManual = frozen; }
});

test('the demo never says that all is well while something is wrong, not on a schedule either', async () => {
  const { hub, pretend } = await start('chat'), check = async () => { hub.runJob('demo-morning'); await pass(3000); return hub.state.jobs.find(({ id }) => id === 'demo-morning').last; };
  const well = /healthy|Nothing wrong/;
  for (const words of ['Server status', 'Failed services', 'Containers', 'Certificates']) {
    assert.doesNotMatch((await play(hub, 'Server status')).text, well, `before ${words}`);
    const { outcome, message } = await check();
    assert.deepEqual([outcome, well.test(message), well.test(hub.state.messages.at(-1).text)], ['done', false, false], `before ${words}`);
    await play(hub, words);
  }
  assert.match((await play(hub, 'Server status')).text, /is healthy/);
  assert.deepEqual([(await check()).outcome, (await check()).message], ['nothing_new', 'Nothing wrong on atlas']);
  for (const [hour, days] of [[2, 0], [6, 1], [12, 2], [23, 6]]) for (const { name, last } of jobs(new Date(2026, 4, 5 + days, hour).getTime())) if (name === 'Morning check') assert.match(last.message, /^atlas needs attention: .*1 certificate expires in (9|1\d)\u00A0days$/);
  pretend.close();
});

test('nothing in the demo says "pretend"', async () => {
  const { hub, pretend } = await start('chat');
  await Promise.all([hub.loadMemory(), hub.loadAllowed(), hub.loadSkills(), hub.loadPhones(), pass(100)]);
  for (const words of Object.values(sentences)) await play(hub, words);
  assert.equal((await Promise.all([hub.setModel({ baseUrl: 'https://api.example.com', key: 'sk-made-up-1' }), pass(2500)]))[0].ok, true);
  assert.equal(hub.state.settings.model, 'Simulated AI');
  assert.doesNotMatch(JSON.stringify(hub.state), /pretend/i);
  pretend.close();
});
