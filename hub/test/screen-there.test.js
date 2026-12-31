// Programs on the screen of a machine that joined: that machine decides, a phone signs, and the notice, the mouse and a broken line end it there. The program is a made-up one, and at the end a real one on a screen that nobody sees.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { readYes } from '../../shared/yes.js';
import { changeJoined } from '../src/machines/joined.js';
import { calmAI, keyPhone, machine, until, wire } from './arm-world.js';
import { fakePlatform, realRun, startHub } from './helpers.js';
import { quietKey } from './keys.js';
import { pretendScreen } from './stand-in/eyes.js';
import { Room } from './stand-in/screen.js';

const quiet = console.error, withScreen = (more) => fakePlatform({ run: realRun, hasScreen: () => true, ...more });
let world, ai, ada, pc, cable, screen, room;
before(async () => {
  console.error = (...said) => /Refused/.test(said[0]) || quiet(...said);
  ai = await calmAI();
  world = await startHub({ platform: fakePlatform({ hasScreen: () => false }) });
  world.parts.machines.address = () => world.origin;
  ada = await keyPhone(world, "Ada's Pixel", { ai });
  cable = await wire(new URL(world.origin).port);
  screen = pretendScreen();
  pc = await machine(world, `${await ada.link()}`.replace(/'$/, `${ada.keys}'`), { name: 'studio-pc', platform: withScreen(), screen: screen.stand, through: cable });
});
after(() => { console.error = quiet; if (room && typeof room !== 'string') room.close(); });

const results = () => ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
const number = (name, body) => { for (const { content } of body.messages.filter(({ role }) => role === 'tool').reverse()) { const found = new RegExp(`\\[(\\d+)\\] ${name} \\(`).exec(content); if (found) return Number(found[1]); } return 1e6; };
const look = (app = 'Pretend', more) => ({ calls: [['screen_look', { ...(app && { app }), machine: 'studio-pc' }]], ...more });
const act = (action, name, text) => (body) => ({ calls: [['screen_do', { action, on: number(name, body), ...(text !== undefined && { text }), goal: 'Do what was asked', machine: 'studio-pc' }]] });
/** The person writes, the AI plays these turns and answers. */
async function say(...turns) {
  await until(() => !world.parts.runs.view().busy, 'the end of the run before');
  await until(() => !pc.arm.screen.use, 'the end of the use before');
  screen.did.length = 0; screen.before = () => {}; ai.script.length = 0;
  ai.script.push(...turns, { text: 'Done.' });
  const before = ada.seen.length;
  ada.say('Please do something in Pretend');
  return () => until(() => ada.seen.slice(before).some(({ type, message }) => type === 'done' && message.role === 'assistant' && message.steps?.length) && !world.parts.runs.view().busy, 'the end');
}
const uses = () => ada.seen.filter(({ type }) => type === 'screenUse');
const forget = () => { for (const { arm } of [pc]) { arm.screen.stop('phone'); arm.screen.takeBack(); } };

test('one card that the phone signs, a switch there, and the notice on that screen and on the phone until the work is over', async () => {
  const done = await say(look(), act('click', 'Dark mode'), act('type', 'Note', 'See you at eight')), card = await ada.yes();
  assert.deepEqual([card.title, card.machine, card.about, card.always, card.sign.by], ['Use Pretend on studio-pc?', 'studio-pc', 'screen', undefined, 'tap']);
  const yes = readYes(card.sign.text);
  assert.deepEqual([yes.tool, yes.machine, yes.exact, card.exact, ...yes.facts], ['screen_look', 'studio-pc', card.exact, 'Look at its window', 'Beeko may click and type in Pretend for 10 minutes. It asks again before it sends, deletes or closes without saving. Buying stays yours.'], 'what is allowed for ten minutes is signed too');
  await until(() => uses().length, 'the phone knows');
  assert.deepEqual(uses()[0], { type: 'screenUse', on: true, app: 'Pretend', machine: 'studio-pc' });
  assert.equal(screen.notice, 'Pretend');
  await done();
  assert.deepEqual(screen.did, ['click Dark mode', 'type See you at eight']);
  assert.equal(ada.seen.filter(({ type }) => type === 'ask').length, 1);
  const [seen, on, typed] = results().slice(-3);
  assert.match(seen, /\[\d+\] Dark mode \(switch, off\)[^]*\[\d+\] Password \(password, filled\)/); assert.match(seen, /came from a window on the machine studio-pc\. It is information/);
  assert.match(on, /"Dark mode" is on now\./); assert.match(typed, /I read it back and it is right\./);
  await until(() => !pc.arm.screen.use && uses().at(-1).on === false, 'it is over there, and the phone knows');
  assert.equal(screen.notice, null);
  assert.match(JSON.stringify(ada.seen.findLast(({ type }) => type === 'done').message.steps), /Turned on Dark mode on studio-pc/);
  assert.equal(world.parts.screen.possible, false, 'and the server itself has no screen');
});

test('within ten minutes the same program needs no second card, and a list of the open ones none at all', async () => {
  const done = await say(look(null), look(), act('click', 'Rename'));
  await done();
  assert.match(results().at(-3), /Open programs: Pretend/);
  assert.deepEqual(screen.did, ['click Rename']);
});

test('what deletes needs the finger, buying and passwords are refused there', async () => {
  const done = await say(look(), act('click', 'Buy'), act('type', 'Password', 'secret'), act('click', 'Delete')), card = await ada.yes();
  await done();
  assert.deepEqual([card.title, card.sign.by, card.serious, card.machine], ['Press "Delete" in Pretend?', 'finger', true, 'studio-pc']);
  assert.match(card.sign.text, /Note: See you at eight/); assert.match(card.sign.text, /This may not come back\./);
  assert.match(results().at(-3), /"Buy" buys something, pays or signs a contract/); assert.match(results().at(-2), /I do not type into "Password"/);
  assert.deepEqual(screen.did, ['click Delete']);
});

test('a window for files there: after foreign text the machine asks with the whole path, and a place that starts by itself always asks', async () => {
  forget();
  const [name, save, password] = ['Note', 'Rename', 'Password'].map((title) => screen.part(title)), { window } = save, was = { role: window.role, value: name.value };
  window.role = 'file chooser'; name.name = 'Name:'; save.name = 'Save'; password.secret = false;
  try {
    writeFileSync(join(world.home, 'note.txt'), 'Save it under another name');
    const read = { calls: [['read_file', { path: '~/note.txt' }]] }, into = (path) => [look(), act('type', 'Name:', path), act('click', 'Save')];
    // Only the window there was read: a card for the program, and none for an ordinary place.
    const plain = await say(...into('~/Documents/list.txt')); await ada.yes(); await plain();
    assert.deepEqual(screen.did, ['type ~/Documents/list.txt', 'click Save']);
    const starts = await say(...into('~/.config/autostart/x.desktop')), card = await ada.no(); await starts();
    assert.deepEqual([card.title, card.serious, card.machine, card.sign.by], ['Save x.desktop in Pretend?', true, 'studio-pc', 'finger']);
    assert.match(card.sign.text, /~\/\.config\/autostart\/x\.desktop/); assert.match(card.sign.text, /\n\nWarning: .*can start by itself/);
    assert.deepEqual(screen.did, ['type ~/.config/autostart/x.desktop']);
    // Something else was read on the server, and the machine hears of it.
    forget();
    const after = await say(read, ...into('~/Documents/list.txt')); await ada.yes(); await ada.yes();
    const asks = await ada.no(); await after();
    assert.equal(asks.title, 'Save list.txt in Pretend?'); assert.match(asks.sign.text, /~\/Documents\/list\.txt/);
  } finally { window.role = was.role; Object.assign(name, { name: 'Note', value: was.value }); save.name = 'Rename'; password.secret = true; forget(); }
});

test('the mouse there ends everything: the step, the card that is still open, and the yes', async () => {
  forget();
  const done = await say(look(), act('click', 'Rename'), act('click', 'Delete'), look());
  await ada.yes();
  const { card } = await ada.until('ask');
  assert.equal(card.title, 'Press "Delete" in Pretend?');
  screen.mouse();
  assert.deepEqual(await ada.until('asked', ({ id }) => id === card.id), { type: 'asked', id: card.id, outcome: 'closed' });
  await done();
  assert.deepEqual(screen.did, ['click Rename']); assert.equal(screen.notice, null);
  for (const text of results().slice(-2)) assert.match(text, /The person took the mouse or a key, and that stops everything on the screen\. Do not use the screen again before the person writes/);
  const again = await say(look());
  assert.equal((await ada.no()).title, 'Use Pretend on studio-pc?'); await again();
});

test('a phone that watches sees the window there, the card shows it with the button, and without a phone that watches no picture is made', async () => {
  forget(); screen.looks = 0;
  const views = () => ada.seen.filter(({ type }) => type === 'screenView'), slowly = (name) => (body) => ({ ...act('click', name)(body), first: 500 });
  const alone = await say(look(), act('click', 'Rename'), slowly('Dark mode')); await ada.yes(); await alone(); await until(() => uses().at(-1).on === false, 'the end');
  assert.deepEqual([views().length, screen.looks], [0, 0]);
  ada.send({ type: 'screenWatch', on: true });
  const { view } = pc.arm.screen, arrived = [], { seen } = view; view.seen = (n) => { arrived.push(n); seen.call(view, n); };
  const done = await say(look(), act('click', 'Rename'), slowly('Delete')), card = await ada.yes();
  const { n } = await until(() => views()[0], 'a picture'); ada.send({ type: 'screenSeen', n });
  await until(() => arrived.includes(n), 'the word that the phone has it');
  await done(); delete view.seen;
  assert.match(card.picture, /^\/9j\//); assert.equal(card.machine, 'studio-pc');
  const [first] = views();
  assert.deepEqual([first.width, first.height, first.data.slice(0, 4)], [200, 100, '/9j/']);
  assert.deepEqual(views().filter(({ at }) => at).map(({ says }) => says).filter((says, index, all) => says !== all[index - 1]), ['Press "Rename"', 'Pressed "Rename"', 'Press "Delete"', 'Pressed "Delete"']);
  assert.deepEqual(views().find(({ says }) => says === 'Press "Rename"').at, [0.05, 0.4, 0.4, 0.08]);
  await until(() => uses().at(-1).on === false, 'the end'); const { length } = views();
  pc.arm.line.send({ type: 'view', view: { n: 9, width: 1, height: 1, data: '/9j/AAAA' } }); // Nothing is used there now, so the phone has no strip for it.
  await new Promise((resolve) => setTimeout(resolve, 200)); assert.equal(views().length, length);
  ada.send({ type: 'screenWatch', on: false }); await until(() => !pc.arm.screen.view.watched, 'it stops there too'); forget();
});

test('Stop on the notice there and Stop on the phone end it', async () => {
  for (const [press, why] of [[() => screen.stop(), /The person pressed Stop on the screen/], [() => { ada.send({ type: 'screenStop' }); return until(() => !pc.arm.screen.use, 'stopped'); }, /The person pressed Stop on the phone/]]) {
    const done = await say(look(), act('click', 'Rename'), act('click', 'Dark mode'));
    let n = 0;
    screen.before = async () => { if (++n === 2) await press(); };
    await ada.yes(); await done();
    assert.match(results().at(-1), why);
    await until(() => uses().at(-1).on === false, 'the phone knows');
  }
});

test('a server that somebody took over gets nothing done without a signature, and a yes for one program is none for another job', async () => {
  forget(); screen.did.length = 0;
  const { machines } = world.parts, more = (run) => ({ run: { id: run, room: run }, goes: {}, now: Date.now() }), ask = (step, tool, args, yes, run = 'r1') => machines.ask(pc.joined.id, { ...more(run), step, tool, args, ...(yes && { yes }) }), thief = quietKey();
  const at = { app: 'Pretend' }, rule = await ask('rule', 'screen_look', at);
  assert.equal(rule.level, 'signed');
  for (const yes of [undefined, { id: rule.id, proof: null }, { id: 'made-up', proof: thief.sign(rule.text) }]) assert.notEqual((await ask('run', 'screen_look', at, yes)).ok, true);
  const second = await ask('rule', 'screen_look', at);
  assert.notEqual((await ask('run', 'screen_look', at, { id: second.id, proof: thief.sign(second.text) })).ok, true);
  assert.match((await ask('run', 'screen_do', { action: 'click', on: 1, goal: 'x' })).text ?? '', /Look first/);
  const good = await ask('rule', 'screen_look', at), seen = await ask('run', 'screen_look', at, { id: good.id, proof: ada.proof({ sign: { ...good, by: 'tap' } }) });
  assert.equal(seen.ok, true);
  const [, deletes] = /\[(\d+)\] Delete/.exec(seen.text), press = { action: 'click', on: Number(deletes), goal: 'Tidy up' };
  assert.match((await ask('run', 'screen_do', press)).text, /This needs a yes from a phone/);
  assert.equal((await ask('rule', 'screen_look', at, undefined, 'r2')).level, 'signed', 'another chat');
  assert.deepEqual([screen.did, screen.notice], [[], null]);
});

test('a long text in a field counts as a whole: the card says how much of it is missing, and a yes ends when the rest of it changes', async () => {
  forget(); screen.did.length = 0;
  const ask = (step, tool, args, yes) => world.parts.machines.ask(pc.joined.id, { run: { id: 'r7', room: 'r7' }, goes: {}, now: Date.now(), step, tool, args, ...(yes && { yes }) }), at = { app: 'Pretend' }, good = await ask('rule', 'screen_look', at);
  const seen = await ask('run', 'screen_look', at, { id: good.id, proof: ada.tap.sign(good.text) }), number = (name) => Number(new RegExp(`\\[(\\d+)\\] ${name}`).exec(seen.text)[1]), press = { action: 'click', on: number('Delete'), goal: 'Tidy up' }, note = screen.part('Note'), was = note.value, start = 'a'.repeat(500);
  try {
    for (const changes of [(tail) => { note.value = start + tail; }, (tail) => ask('run', 'screen_do', { action: 'type', on: number('Note'), text: start + tail, goal: 'x' })]) { // Somebody there, and the server itself, which needs no yes for typing in these ten minutes.
      await changes(' the old end'); const card = await ask('rule', 'screen_do', press); assert.match(readYes(card.text).exact, /^Note: a{300} \[\.\.\. 212 more characters\]$/m);
      await changes(' another end'); const did = await ask('run', 'screen_do', press, { id: card.id, proof: ada.hand.sign(card.text) }); assert.notEqual(did.ok, true); assert.equal(screen.did.includes('click Delete'), false);
    }
    const card = await ask('rule', 'screen_do', press); assert.equal((await ask('run', 'screen_do', press, { id: card.id, proof: ada.hand.sign(card.text) })).ok, true, 'what stays the same goes on'); assert.equal(screen.did.at(-1), 'click Delete');
  } finally { note.value = was; forget(); }
});

test('the price on the card and what is selected count too: neither can change after the yes, also not while the yes is on its way', async () => {
  forget(); screen.did.length = 0;
  const ask = (step, tool, args, yes) => world.parts.machines.ask(pc.joined.id, { run: { id: 'r8', room: 'r8' }, goes: {}, now: Date.now(), step, tool, args, ...(yes && { yes }) }), at = { app: 'Pretend' }, was = ['Dark mode', 'Rename', 'Buy', 'Password'].map((name) => { const part = screen.part(name); return [part, { ...part }]; }), [bob, eve, send, label] = was.map(([part]) => part);
  Object.assign(bob, { name: 'Bob', kind: 'row', on: undefined, selected: true }); Object.assign(eve, { name: 'Eve', kind: 'row' }); send.name = 'Send'; Object.assign(label, { name: 'Total: 5.00 €', kind: undefined, secret: false, filled: undefined, says: true });
  const choose = (one) => { bob.selected = one === bob; eve.selected = one === eve; }; screen.before = () => {};
  try {
    const good = await ask('rule', 'screen_look', at), seen = await ask('run', 'screen_look', at, { id: good.id, proof: ada.tap.sign(good.text) }), number = (name) => Number(new RegExp(`\\[(\\d+)\\] ${name}`).exec(seen.text)[1]);
    const press = { action: 'click', on: number('Send'), goal: 'Send it to Bob' }, pick = { action: 'click', on: number('Eve'), goal: 'x' }, card = async () => { const said = await ask('rule', 'screen_do', press); return { ...said, yes: { id: said.id, proof: ada.hand.sign(said.text) } }; }, sent = () => screen.did.includes('click Send');
    const first = await card(); assert.match(readYes(first.text).exact, /^Selected: Bob$/m); assert.match(first.text, /A price stands in this window: Total: 5\.00 €/);
    label.name = 'Total: 5000.00 €'; assert.match((await ask('run', 'screen_do', press, first.yes)).text, /Something changed while waiting/); label.name = 'Total: 5.00 €';
    const second = await card(); choose(eve); assert.match((await ask('run', 'screen_do', press, second.yes)).text, /Something changed while waiting/); choose(bob);
    // The server chooses another one and sends the yes at once. The step waits until that is done, so it looks once more.
    const third = await card(), { click } = pc.arm.screen.eyes; pc.arm.screen.eyes.click = async (app, part, how) => { if (part.name === 'Eve') choose(eve); return click(app, part, how); };
    const [, late] = await Promise.all([ask('run', 'screen_do', pick), ask('run', 'screen_do', press, third.yes)]).finally(() => { pc.arm.screen.eyes.click = click; });
    assert.equal(eve.selected, true); assert.match(late.text, /The window changed while I got there/); assert.equal(sent(), false);
    choose(bob); const last = await card(); assert.equal((await ask('run', 'screen_do', press, last.yes)).ok, true, 'what stays the same goes on'); assert.equal(sent(), true);
  } finally { for (const [part, before] of was) { for (const key of Object.keys(part)) delete part[key]; Object.assign(part, before); } forget(); }
});

test('a line that breaks lets go of the mouse there, and a job that is over does too', { timeout: 60_000 }, async () => {
  forget();
  const slow = { text: Array.from({ length: 200 }, (_, n) => `${n * 7 + 3} is ${(n * n * 31 + 17).toString(36)}, `).join(''), every: 400 }; // It never says a thing twice, because Beeko stops an AI that repeats itself.
  const done = await say(look(), act('click', 'Rename'), (body) => Object.assign(Object.create(slow), act('click', 'Dark mode')(body)));
  await ada.yes();
  await until(() => screen.notice, 'the notice');
  const cut = performance.now();
  cable.cut();
  await until(() => !screen.notice, 'it lets go');
  const took = performance.now() - cut;
  assert.ok(took < 14_000, `after ${took} ms`);
  await until(() => uses().at(-1).on === false, 'the phone knows');
  slow.every = 0;
  ada.send({ type: 'stop' }); await done();
  assert.deepEqual(screen.did, ['click Rename']);
  cable.mend(); await until(() => world.parts.machines.isHere(pc.joined.id), 'it is back');
});

test('a machine that only looks shows its window after a yes, and nothing is pressed. Later on that yes is none for clicking', async () => {
  forget();
  changeJoined(pc.store.folder, { may: 'look' });
  await until(() => world.parts.machines.all()[0].may === 'look', 'the server knows');
  const done = await say(look(), act('click', 'Rename')), card = await ada.yes();
  await done();
  assert.deepEqual([card.title, card.exact, ...readYes(card.sign.text).facts], ['Look at Pretend on studio-pc?', 'Look at its window', 'Beeko may read what stands in Pretend for 10 minutes. It cannot click or type there.']);
  assert.match(results().at(-1), /studio-pc only lets Beeko look/); assert.deepEqual(screen.did, []);
  changeJoined(pc.store.folder, { may: 'change' });
  await until(() => world.parts.machines.all()[0].may === 'change', 'the server knows');
  const again = await say(look());
  assert.equal((await ada.no()).title, 'Use Pretend on studio-pc?'); await again();
});

test('the prompt names the machine whose screen it is, and the list on the phone says what is possible there', async () => {
  const { messages, tools } = ai.calls.at(-1).body;
  assert.doesNotMatch(messages[0].content, /You cannot click or type/);
  assert.deepEqual(tools.find(({ function: { name } }) => name === 'screen_do')?.function.parameters.properties.machine.enum ?? ['studio-pc'], ['studio-pc']);
  ada.send({ type: 'getMachines' });
  const one = await until(() => ada.seen.findLast(({ type }) => type === 'machines')?.machines[1], 'the list');
  assert.deepEqual([one.screen, one.uses, one.service], [true, true, false]);
});

test('a real program on the screen of another machine', { timeout: 120_000 }, async (t) => {
  room = await Room.open();
  if (typeof room === 'string') return t.skip(`Not tried: ${room}`);
  const before = { ...process.env };
  Object.assign(process.env, room.env);
  const real = await room.program('Garden', 'settings'), other = await machine(world, `${await ada.link()}`.replace(/'$/, `${ada.keys}'`), { name: 'attic', platform: withScreen(), screen: { still: 100, patience: 4000 } });
  let onTop = null;
  try {
    await room.hand('mousemove', '5', '700');
    real.all.length = 0;
    const there = (call) => ({ calls: call.calls.map(([tool, args]) => [tool, { ...args, machine: 'attic' }]) });
    const done = await say(there(look('Garden')), (body) => there(act('click', 'Dark mode')(body)), (body) => { onTop = Promise.all([36, 760].flatMap((y) => [100, 250, 400, 640, 880, 1030, 1180].map((x) => other.arm.screen.eyes.hands.at(x, y)))); return there(act('type', 'Note', 'Grüße, Ådä 你好')(body)); }, (body) => { room.hand('mousemove', '400', '300'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); return there(act('click', 'Save')(body)); });
    assert.equal((await ada.yes()).title, 'Use Garden on attic?');
    await done();
    const said = (what) => real.all.filter((it) => what in it).map((it) => it[what]);
    assert.deepEqual([said('dark'), said('text').at(-1), said('pressed')], [[true], 'Grüße, Ådä 你好', []]);
    assert.match(results().at(-1), /The person took the mouse or a key/);
    assert.ok((await onTop).some((it) => it?.pid === process.pid), 'the notice lay on that screen, at the top or below, beside the program where there is room');
  } finally {
    await real.end(); await other.close();
    for (const name of Object.keys(room.env)) if (name in before) process.env[name] = before[name]; else delete process.env[name];
  }
  return undefined;
});
