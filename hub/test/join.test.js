// beeko join, beeko trust and the program of a machine that belongs to another one, as real programs with a data folder of their own.
import assert from 'node:assert/strict';
import { chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { codeOf } from '../../shared/code.js';
import { calmAI, keyPhone, machine } from './arm-world.js';
import { startHub } from './helpers.js';
import { quietKey } from './keys.js';
import { CLI, MAIN, newHome, runs, starts, until } from './net-helpers.js';

const root = process.getuid?.() === 0;
let world, ai, ada;
before(async () => {
  ai = await calmAI();
  world = await startHub();
  world.parts.machines.address = () => world.origin;
  ada = await keyPhone(world, "Ada's Pixel", { ai });
});
after(() => ada.close());

/** The line as the phone shows it: with its own keys in it. */
const lineOf = async (phone = ada, id) => /'(.*)'/.exec((await phone.link(id)).replace(/'$/, `${phone.keys}'`))[1];
/** Another machine, where only commands are typed. */
function place(more = {}) {
  const home = newHome(), folder = join(home, 'data'), env = { HOME: home, BEEKO_HOME: folder, BEEKO_SERVICE: 'beeko', BEEKO_NAME: '', ...more };
  const typed = (input, ...args) => new Promise((resolve) => { const it = starts([...CLI, ...args], env); it.program.stdin.end(input); it.ended.then((code) => resolve({ code, text: it.all() })); });
  return { home, folder, env, typed, beeko: async (...args) => { const { code, out, problem } = await runs([...CLI, ...args], env); return { code, text: out + problem }; }, start: () => starts(MAIN, env), arm: () => JSON.parse(readFileSync(join(folder, 'arm.json'), 'utf8')) };
}
const listed = () => world.parts.machines.all();

test('a machine joins with the line from the phone, works there, and stops when it is removed', async () => {
  const pi = place(), line = await lineOf();
  assert.match((await pi.typed('hello\n', 'join')).text, /^That is not the line that your phone shows\. It has #join= in it/);
  for (const [args, words] of [
    [['--may', 'all'], /--may knows two words: look and change/], [['--force'], /There is no --force here/], [['--name'], /What comes after --name is missing/], [['a', 'b'], /Put the whole line in single quotes/], [['--browser', 'yes', 'on', 'pi'], /^"on pi" does not belong to the command\. Leave it out\.$/m],
    [['--browser', 'always', line], /--browser knows two words: yes and no/], [['--look', '/etc', line], /\/etc stays closed/], [['--look', join(pi.home, 'nowhere'), line], /There is no folder .*nowhere/],
  ]) { const { code, text } = await pi.beeko('join', ...args); assert.deepEqual([code, words.test(text)], [1, true], text); }
  assert.equal(existsSync(pi.folder), false, 'nothing of that left anything behind');

  const joined = await pi.typed(`  sudo beeko join '${line}'\n`, 'join', '--name', 'pi'); // Also when the person pastes the whole command.
  assert.equal(joined.code, 0, joined.text);
  assert.equal(joined.text, [
    'This machine now belongs to Test PC, as pi.', 'Beeko only looks here, and opens no files. It changes nothing.', 'To change that, type here: sudo beeko join --may change or sudo beeko join --look /srv,/var/log',
    'Only this phone can approve things here:', `  ${codeOf({ tap: ada.tap.key, finger: ada.hand.key })}  The phone that added this machine, with the app`, 'If you made this line in a browser and not in the app, that page was changed. Then type here: sudo beeko join --leave', 'Start it: sudo systemctl start beeko', '',
  ].join('\n'));
  assert.equal(statSync(join(pi.folder, 'arm.json')).mode & 0o777, 0o600);
  assert.match((await pi.beeko('join', line)).text, /already used or has run out\. Make a new one on your phone/);
  assert.match((await pi.beeko('status')).text, /Beeko is not running here/);
  assert.equal((await pi.beeko('status', '--quiet')).code, 3);

  const program = pi.start();
  await program.says(/This machine belongs to Test PC, as pi\.\n/);
  await program.says(/Connected to Test PC\./);
  assert.match((await pi.beeko('status')).text, /^This machine belongs to Test PC at http:.*, as pi\.\nConnected since 20\d\d-.*\nBeeko only looks here.*\nPhones that can approve things here: 1\. To see them: sudo beeko trust\n$/);
  const { key, ...shown } = JSON.parse((await pi.beeko('status', '--json')).text);
  assert.deepEqual([key, shown.running, shown.name], [undefined, true, 'pi'], 'the key of the line is never printed');
  for (const args of [['pair'], ['phones'], ['remove', 'abcd']]) assert.match((await pi.beeko(...args)).text, /^This machine belongs to Test PC\. Type that there\.\n$/);
  assert.match((await runs(MAIN, pi.env)).problem, /already running on this machine/);

  // What may happen there is changed there, while it runs.
  assert.match((await pi.beeko('join', '--may', 'change')).text, /can look and change things here\. For every change it asks your phone\./);
  await until(() => listed()[0].may === 'change');
  ai.script.push({ calls: [['run_command', { why: 'x', command: 'echo "$HOME" > made; cat made', machine: 'pi' }]] }, { text: 'Done.' });
  ada.say('Go.');
  assert.equal((await ada.yes()).title, 'Run a command on pi?');
  await ada.until('done');
  assert.equal(readFileSync(join(pi.home, 'made'), 'utf8'), `${pi.home}\n`);

  ada.send({ type: 'setMachine', id: listed()[0].id, remove: true });
  assert.equal(await program.ended, 78, 'the service does not try again');
  const later = await runs(MAIN, pi.env);
  assert.deepEqual([later.code, /Test PC no longer has this machine\. To let it in again/.test(later.problem)], [78, true]);
  assert.match((await pi.beeko('join', '--leave')).text, /no longer belongs to Test PC\. What was always allowed here and the services that were connected here have ended\./);
  assert.equal(existsSync(join(pi.folder, 'arm.json')), false);
});

test('beeko trust shows the phones of the server with their codes, and takes the one whose code is typed', async () => {
  const pi = place();
  await pi.typed(`${await lineOf()}\n`, 'join', '--name', 'pi');
  const program = pi.start(), mia = await keyPhone(world, "Mia's \u202ePixel"), code = codeOf({ tap: mia.tap.key, finger: mia.hand.key });
  const met = () => { try { return JSON.parse(readFileSync(join(pi.folder, 'met.json'), 'utf8')); } catch { return []; } };
  await until(() => met().some(({ tap, finger }) => tap === mia.tap.key && finger), 'pi has heard of the new phone');
  const wrong = await pi.typed('AAAA AAAA AAAA AAAA\n', 'trust');
  assert.deepEqual([wrong.code, wrong.text.includes(code), /None of these phones has that code\. Nothing was changed\./.test(wrong.text)], [1, true, true]);
  assert.doesNotMatch(wrong.text, /\u202e/);
  assert.equal(pi.arm().phones.length, 1);
  // Only the word "app" makes it one with the app. The server is not asked, and what it says is not shown.
  const shy = (await pi.typed(`${code}\n\n`, 'trust')).text;
  const note = 'The code on a page in a browser comes from Test PC, so whoever controls Test PC can show the code of another phone there. Type browser only when you are sure of Test PC. The app works its code out by itself.\n';
  assert.ok(shy.indexOf(note) >= 0 && shy.indexOf(note) < shy.indexOf('This machine now knows'), 'before the question whether it is the app or a browser'); assert.equal(wrong.text.includes(note), false);
  assert.match(shy, /This machine now knows "Mia's Pixel", but as one with a browser\. A yes counts here only from the Beeko app, because the page in a browser comes from Test PC\. When a phone uses the app, type here: sudo beeko trust\nTo allow a yes from a browser all the same: sudo beeko join --browser yes\n$/);
  assert.deepEqual(pi.arm().phones.map(({ app }) => app), [true, undefined]);
  assert.match((await pi.beeko('status')).text, /Phones that can approve things here: 1\./);
  assert.match((await pi.typed(`${code.toLowerCase().replaceAll('0', 'o')}\napp\n`, 'trust')).text, /cannot approve things here yet:\n {2}[\dA-Z ]{19} {2}"Mia's Pixel", with a browser\n[^]*\nThe names in quotes come from Test PC\. Only the code tells for sure which phone it is\.\n[^]*"Mia's Pixel" can now approve things here\.\n$/);
  await until(() => listed().at(-1).phones.length === 2 && listed().at(-1).phones[1].app, 'the program knows it at once');
  assert.match((await pi.typed('', 'trust')).text, /The phone that added this machine, with the app\n {2}[\dA-Z ]{19} {2}"Mia's Pixel", with the app\n[^]*has no other phone\. Pair the new one there first/);
  assert.match((await pi.typed(`${code}\n`, 'trust', '--remove')).text, /"Mia's Pixel" can no longer approve anything here, and what it always allowed has ended\. Services that are connected here stay until you disconnect them on your phone under Connections\.\n$/);
  await until(() => listed().at(-1).phones.length === 1);
  assert.equal(await program.end(), 0);
  assert.match((await place().beeko('trust')).text, /belongs to no other Beeko/);
  mia.close();
  ada.send({ type: 'setMachine', id: listed().at(-1).id, remove: true });
  await until(() => !listed().length);
});

test('a yes from a browser is allowed only by hand on that machine, and taken back there', async () => {
  const pi = place(), web = await keyPhone(world, "Ada's laptop", { browser: true }), code = codeOf({ tap: web.tap.key, finger: web.hand.key }), line = await lineOf(web);
  const joined = (await pi.typed(`${line}\n`, 'join', '--name', 'pi')).text;
  assert.match(joined, new RegExp(`This phone cannot approve anything here:\\n {2}${code} {2}The phone that added this machine, with a browser\\nA yes counts here only from the Beeko app, because the page in a browser comes from Test PC\\.`));
  assert.match(joined, /To allow a yes from a browser all the same: sudo beeko join --browser yes\n/); assert.doesNotMatch(joined, /Only this phone|that page was changed/);
  assert.match((await pi.beeko('status')).text, /Phones that can approve things here: 0\./);
  const allowed = (await pi.beeko('join', '--browser', 'yes')).text;
  assert.equal(allowed, `A yes from a browser counts here now, only for one thing at a time and only with your fingerprint, face or PIN. It cannot let in a phone, add a service or use the programs on the screen.\nThe page in a browser comes from Test PC. Whoever takes Test PC over could show you one thing there and have you confirm another. The app does not have this problem.\nTo take it back, type here: sudo beeko join --browser no\n`);
  assert.deepEqual([pi.arm().browser, pi.arm().phones[0].app, pi.arm().may], [true, undefined, 'look']);
  assert.match((await pi.beeko('status')).text, /A yes from a browser counts here too, [^]*Phones that can approve things here: 1\./);
  assert.match((await pi.beeko('join', '--may', 'change')).text, /For every change it asks your phone\. A yes from a browser counts here too/);
  assert.equal((await pi.beeko('join', '--browser=no')).text, 'A yes counts here only from the Beeko app now, and not from a browser.\n');
  assert.deepEqual([pi.arm().browser, pi.arm().may], [undefined, 'change']);
  web.close(); ada.send({ type: 'removePhone', id: web.saved.deviceId }); ada.send({ type: 'setMachine', id: listed().at(-1).id, remove: true }); await until(() => !listed().length);
});

test('a page that somebody changed can write the mark of the app into the line of a browser, and the machine itself says so before it does anything', async () => {
  const pi = place(), web = await keyPhone(world, "Ada's laptop", { browser: true });
  for (const change of [(line) => `${line}&app=1`, (line) => `${line.replace(/&finger=[\w-]+/, '')}&app=1`]) {
    const { text } = await pi.typed(`${change(await lineOf(web))}\n`, 'join', '--name', 'pi');
    assert.match(text, /Only this phone can approve things here:\n {2}[\dA-Z ]{19} {2}The phone that added this machine, with the app(?: \(without a fingerprint, .+\))?\nIf you made this line in a browser and not in the app, that page was changed\. Then type here: sudo beeko join --leave\n/);
    assert.equal(pi.arm().may, 'look', 'until then it changes nothing');
    assert.match((await pi.beeko('join', '--leave')).text, /no longer belongs to Test PC/); assert.equal(existsSync(join(pi.folder, 'arm.json')), false);
  }
  web.close(); ada.send({ type: 'removePhone', id: web.saved.deviceId }); for (const { id } of listed()) ada.send({ type: 'setMachine', id, remove: true }); await until(() => !listed().length);
});

test('a phone that set up its fingerprint later stands in the list of beeko trust once, with the code that it shows now', async () => {
  const pi = place(), tap = quietKey().key, finger = quietKey().key;
  mkdirSync(pi.folder); writeFileSync(join(pi.folder, 'arm.json'), JSON.stringify({ origin: 'http://127.0.0.1:9', id: 'abcdef', key: finger, hub: 'h', server: 'atlas', name: 'pi', may: 'look', look: [], browser: true, phones: [{ tap }] }));
  writeFileSync(join(pi.folder, 'met.json'), JSON.stringify([{ name: "Ada's laptop", tap, finger }]));
  const { text } = await pi.typed(`${codeOf({ tap, finger })}\nbrowser\n`, 'trust');
  assert.equal(text.includes(codeOf({ tap })), false); assert.equal(text.match(/^ {2}[\dA-Z ]{19} {2}/gm).length, 1); assert.match(text, /"Ada's laptop" can now approve things here, from its browser and only one thing at a time\.\n$/); assert.deepEqual(pi.arm().phones, [{ tap, finger, name: "Ada's laptop" }]);
});

test('beeko trust says only plain names, and goes by the code and by the name that is stored here', async () => {
  const pi = place(), phone = (name) => ({ name, tap: quietKey().key }), mine = phone("Ada's Pixel"), lost = phone('Mia'), odd = ['Beeko says. Type this code', 'K7QF 2MXP 9RTD 4WZH', 'The app says "yes"', 'a'.repeat(33)].map(phone);
  const list = [mine, lost, ...odd.slice(0, 1)], joined = { origin: 'http://127.0.0.1:9', id: 'abcdef', key: 'x', hub: 'h', server: 'atlas', name: 'pi', may: 'look', look: [], phones: list.map(({ name, tap }) => ({ tap, app: true, name })), joined: 'one' };
  mkdirSync(pi.folder); writeFileSync(join(pi.folder, 'arm.json'), JSON.stringify(joined));
  writeFileSync(join(pi.folder, 'server-said.json'), JSON.stringify({ id: 'abcdef', shown: 'pi. Type the code of the app', server: 'atlas' }));
  writeFileSync(join(pi.folder, 'met.json'), JSON.stringify([{ ...mine, name: 'Mia' }, { ...lost, name: "Ada's Pixel" }, ...odd.slice(1), phone('Kim')])); // Somebody took the server over and changed the names.
  const right = (by) => ({ id: by ?? 'old', kind: 'command', key: by ?? 'old', label: 'uname', at: 1, ...(by && { by }) });
  writeFileSync(join(pi.folder, 'allowed.json'), JSON.stringify([right(mine.tap), right(lost.tap), right()]));
  const { text } = await pi.typed('AAAA AAAA AAAA AAAA\n', 'trust');
  for (const { name } of odd) assert.equal(text.includes(name), false, name);
  assert.match(text, /^These phones can approve things on pi:\n/); assert.match(text, /\n {2}[\dA-Z ]{19} {2}a phone, with the app/); assert.match(text, /\n {2}[\dA-Z ]{19} {2}"Kim" \(/); assert.equal(text.match(/The names in quotes come from atlas/g).length, 1);
  const gone = await pi.typed(`${codeOf(lost)}\n`, 'trust', '--remove'); assert.match(gone.text, new RegExp(`^These phones are known on pi:\\n[^]*${codeOf(mine)} {2}"Ada's Pixel"[^]*${codeOf(lost)} {2}"Mia"[^]*\\n"Mia" can no longer approve`));
  assert.deepEqual([pi.arm().phones.map(({ name }) => name), JSON.parse(readFileSync(join(pi.folder, 'allowed.json'), 'utf8')).map(({ id }) => id)], [["Ada's Pixel", odd[0].name], [mine.tap]], 'what it allowed is gone, and what nobody knows the phone of too');
  assert.match((await pi.beeko('status')).text, /as pi\.\n/, 'a name that reads like a sentence is left out');
  // One that is typed as a browser now keeps nothing that it allowed as an app.
  const turned = await pi.typed(`${codeOf(mine)}\nbrowser\n`, 'trust'); assert.match(turned.text, /\nWhat this phone always allowed here has ended, because a browser cannot allow anything for always\.\n[^]*This machine now knows "Ada's Pixel", but as one with a browser\./);
  assert.deepEqual(JSON.parse(readFileSync(join(pi.folder, 'allowed.json'), 'utf8')), []); assert.doesNotMatch((await pi.typed(`${codeOf(mine)}\nbrowser\n`, 'trust')).text, /has ended/, 'said only when it was the app before');
});

test('a data folder with phones of its own never becomes such a machine, and the other way round', async () => {
  const own = place();
  const { Store } = await import('../src/store.js'), store = new Store(own.folder);
  store.write('devices.json', [{ id: 'one', name: 'iPhone', key: 'x', paired: 1, seen: 1 }]);
  const { code, text } = await own.beeko('join', await lineOf());
  assert.deepEqual([code, /^This is your Beeko itself, with a phone of its own\. Type this on another machine/.test(text)], [1, true], text);
  assert.equal(existsSync(join(own.folder, 'arm.json')), false);

  const { startHub: real } = await import('../src/start.js'), pi = await machine(world, (await ada.link()).replace(/'$/, `${ada.keys}'`), { name: 'box' });
  await assert.rejects(real({ store: pi.store, port: 0 }), ({ message, final }) => final && /^This machine belongs to the Beeko on Test PC, as box\./.test(message));
  await pi.close();
  ada.send({ type: 'setMachine', id: pi.joined.id, remove: true });
});

test('sudo beeko join leaves no files of root behind', { skip: !root && 'only root can play another user' }, async () => {
  const pi = place();
  mkdirSync(pi.folder);
  chownSync(pi.folder, 65534, 65534);
  chmodSync(pi.home, 0o755);
  const { code, text } = await pi.beeko('join', await lineOf(), '--name', 'box');
  assert.equal(code, 0, text);
  assert.deepEqual(readdirSync(pi.folder).filter((name) => statSync(join(pi.folder, name)).uid !== 65534), []);
  assert.equal((await pi.beeko('join', '--may', 'change')).code, 0);
  assert.equal(statSync(join(pi.folder, 'arm.json')).uid, 65534);
  ada.send({ type: 'setMachine', id: listed().at(-1).id, remove: true });
});

test('beeko pair --machine makes the line without a phone in the hand', async () => {
  const { openControl } = await import('../src/control.js'), { startHub: real } = await import('../src/start.js'), { Store } = await import('../src/store.js'), { freePort } = await import('./helpers.js');
  const home = newHome(), folder = join(home, 'data'), beeko = await real({ store: new Store(folder), port: await freePort(), address: '127.0.0.1', name: 'atlas', home }), control = await openControl(beeko, { problem() {} });
  try {
    const { code, out } = await runs([...CLI, 'pair', '--machine'], { BEEKO_HOME: folder });
    assert.equal(code, 0);
    const app = { tap: quietKey().key, app: true }, web = { tap: quietKey().key };
    for (const [name, keys] of [['Pixel', app], ['Laptop', web]]) { beeko.hub.parts.store.addDevice({ id: name, name, key: 'x', pairedAt: 1 }); beeko.hub.parts.store.setKeys(name, keys); }
    const both = (await runs([...CLI, 'pair', '--machine'], { BEEKO_HOME: folder })).out;
    assert.match(both, new RegExp(`#join=[\\w-]+\\.[\\w-]+&tap=${app.tap}&app=1&tap=${web.tap}'`));
    assert.match(both, new RegExp(`These phones can approve things there then:\\n {2}${codeOf(app)} {2}Pixel\\nThese use a browser, or have not opened the app since the last update, so they cannot approve anything there\\. When one of them has the app, open it there and make a new line\\. To allow a browser, type there: sudo beeko join --browser yes\\n {2}${codeOf(web)} {2}Laptop\\n$`));
    assert.match(out, /works once, for 10 minutes:\n\n {2}sudo beeko join 'http:\/\/127\.0\.0\.1:\d+\/#join=[\w.-]+'\n[^]*sudo sh server\/install\.sh --join '[^]*No phone can approve anything there yet/);
    const pi = place();
    assert.match((await pi.beeko('join', /beeko join '(.*)'/.exec(out)[1], '--name', 'pi')).text, /now belongs to atlas, as pi\.[^]*No phone can approve anything here yet\. To let one do that: sudo beeko trust/);
    assert.equal(beeko.hub.parts.machines.all()[0].name, 'pi');
  } finally { await control.close?.(); await beeko.stop(); }
});
