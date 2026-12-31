// The programs on a screen with Wayland, Windows or macOS. Wayland is real here: the desktop and the portal of GNOME, on a screen that nobody sees.
// Windows and the Mac are pretend. These tests hold what goes to them and what comes back, and not that a real one takes it: that shows only hub/test/screen-hand.mjs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { ability } from '../src/screen/ability.js';
import { tryIt } from './screen-hand.mjs';
import { command as onMac, Mac, ownCode as macCode, WHERE } from '../src/screen/mac.js';
import { Helper, isTried, kindOf, notTried, Person, png, setTried } from '../src/screen/others.js';
import { draw } from '../src/screen/notice.js';
import { judge, judgeKey, readKey, refusal } from '../src/screen/rules.js';
import { Wayland } from '../src/screen/wayland.js';
import { command as onWindows, ownCode as windowsCode, piecesOf, Windows } from '../src/screen/windows.js';
import { Store } from '../src/store.js';
import { allow, fakeAI, readyPhone, startHub } from './helpers.js';
import { WaylandRoom } from './stand-in/wayland.js';
import { calculator, EXAMPLE, PretendWindows } from './stand-in/windows.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(is) { for (let i = 0; i < 200; i++) { if (is()) return; await wait(20); } assert.fail('it did not happen'); }
/** Everything in this process stands still, so that another program has the time. */
const hold = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A phone and a hub with one of the systems, and an AI that uses the screen. */
async function stage(system, app, still = 100) {
  const ai = await fakeAI(), world = await startHub({ screen: { system, still, patience: 3000 } }), one = await readyPhone(world, ai);
  const results = () => ai.calls.at(-1).body.messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
  const number = (name, body) => { for (const { content } of body.messages.filter(({ role }) => role === 'tool').reverse()) { const found = new RegExp(`\\[(\\d+)\\] ${name} \\(`).exec(content); if (found) return Number(found[1]); } return 1e6; };
  const it = {
    ai, world, one, results, last: () => results().at(-1), done: (ms) => one.until('done', ms),
    look: (name = app, more) => ({ calls: [['screen_look', { app: name, ...more }]] }),
    act: (action, name, text) => (body) => ({ calls: [['screen_do', { action, ...(name && { on: number(name, body) }), ...(text !== undefined && { text }), goal: 'Do what was asked' }]] }),
    say(...turns) { ai.script.push(...turns, { text: 'Done.' }); one.say(`Please do something in ${app}`); },
    /** Only looks at the window with a yes, so that the next steps need none. */
    async begin() { it.say(it.look()); const card = await allow(one); await it.done(); return card; },
    close() { one.close(); world.close(); ai.close(); },
  };
  return it;
}

// ---- What is the same for all ----

const HARD = 'He said "hi", $(Remove-Item x) `$env:PATH; \'quit\' %PATH% \\\nGrüße 你好 🐝 \u2028 "@\r\n end';

test('a text with quotes, $() and a line break goes in as data, on one line of ASCII, and the command never changes', async () => {
  const echo = 'let all = ""; process.stdin.on("data", (data) => { all += data; for (let end; (end = all.indexOf("\\n")) >= 0;) { const line = all.slice(0, end); all = all.slice(end + 1); const asked = JSON.parse(line); console.log("noise of the system"); console.log(JSON.stringify({ id: asked.id, ok: { line, text: asked.text } })); } })';
  const helper = new Helper([process.execPath, '-e', echo]);
  const { line, text } = await helper.ask('type', { text: HARD });
  helper.close();
  assert.equal(text, HARD);
  assert.match(line, /^[ -~]+$/);
  for (const [command, run] of [[onWindows({}), 'powershell.exe'], [onMac(), 'osascript']]) {
    assert.ok(command[0].endsWith(run));
    assert.deepEqual(command, run === 'osascript' ? onMac() : onWindows({}));
    assert.ok(command.slice(1).every((word) => /^[ -~]+$/.test(word) && word.length < 600), 'nothing of a text or of the own code stands in the command');
  }
  assert.match(onWindows({ SystemRoot: 'D:\\Win' })[0], /^D:.*System32.*WindowsPowerShell.*powershell\.exe$/, 'not something else of that name');
  await assert.rejects(helper.ask('front'), /The line to the screen broke/);
});

test('real PowerShell builds the part for Windows and gives a hard text back as it was', { skip: pwsh() ? false : 'Not tried: PowerShell missing. BEEKO_TEST_PWSH is the path to one' }, async () => {
  const whole = windowsCode(), talk = whole.slice(whole.indexOf('namespace BeekoScreen'), whole.indexOf('  public static class Hand {'));
  const code = `${['System', 'System.Collections', 'System.Collections.Generic', 'System.Diagnostics', 'System.Globalization', 'System.IO', 'System.Text', 'System.Threading'].map((name) => `using ${name};`).join(' ')}\n${talk}${readFileSync(join(import.meta.dirname, 'stand-in', 'hand.cs'), 'utf8')}`;
  const uses = ['System.Runtime', 'System.Collections', 'System.Console', 'System.Threading', 'System.Threading.Thread', 'System.Runtime.Extensions', 'System.Text.Encoding.Extensions'];
  const eyes = await Windows.open(null, { run: [pwsh(), ...onWindows({}).slice(1).filter((word) => word !== '-MTA')], code, uses }), { helper } = eyes;
  try {
    const [app] = await eyes.programs();
    assert.deepEqual([app.windows[0].title, app.exe, app.pid, eyes.width, eyes.scale], ['Notes 你好 "a" \\ b', 'C:\\Program Files\\Notes\\Notes.exe', 4242, 1920, 1.25]);
    assert.equal(await helper.ask('do', { it: '42.1', how: 'fill', text: HARD }), true);
    assert.equal(await helper.ask('text', { it: '42.1' }), HARD);
    assert.equal((await eyes.look(app)).parts[0].length, HARD.length);
    assert.equal(await helper.ask('keys', { held: [17, 16], key: 0, sign: 's', pid: 4242 }), '17+16+0s');
    await assert.rejects(helper.ask('do', { it: '42.1', how: 'break' }), /The system of this machine did not let me do this/);
  } finally { eyes.close(); }
});
function pwsh() { const own = process.env.BEEKO_TEST_PWSH; if (own) return own; try { return execFileSync('sh', ['-c', 'command -v pwsh'], { encoding: 'utf8' }).trim() || null; } catch { return null; } }

test('who goes on with the mouse after something of our own is the person', async () => {
  let last = -1e6;
  const person = new Person(() => last, 20), touch = () => { last = performance.now(); };
  assert.equal(await person.moved(), false, 'nobody has begun yet');
  person.settle();
  assert.equal(await person.own(async () => { touch(); return 'did'; }), 'did');
  assert.equal(await person.moved(), false, 'that was ours');
  await wait(15); touch();
  assert.equal(await person.moved(), true);
  assert.equal(await person.own(async () => assert.fail('nothing may be pressed now')), 'moved');
  person.settle();
  const still = person.last;
  person.last = () => performance.now();
  assert.equal(await person.own(async () => 'did'), 'moved', 'somebody did not stop');
  person.last = still; touch();
  assert.equal(await person.moved(), true);
  person.settle(); await wait(10);
  assert.equal(await person.let(async () => { touch(); return 'yes'; }, 20, 500), 'yes');
  assert.equal(await person.moved(), false, 'the answer at the screen stops nothing');
});

test('a system that nobody has tried stays off, and I say so', () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-tried-')), before = process.env.BEEKO_HOME;
  process.env.BEEKO_HOME = home;
  try {
    const store = new Store(), kinds = [['darwin', {}, 'mac'], ['win32', {}, 'windows'], ['linux', { DISPLAY: ':0' }, 'x11'], ['linux', { WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, 'wayland gnome'], ['linux', { WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'KDE' }, 'wayland kde'], ['linux', { WAYLAND_DISPLAY: 'x' }, 'wayland other']];
    for (const [system, env, kind] of kinds) assert.equal(kindOf(system, env), kind);
    assert.deepEqual(kinds.map(([, , kind]) => isTried(store, kind)), [false, false, false, true, false, false]);
    assert.match(notTried(store, 'mac'), /"I can use programs on Linux\. On this Mac it is not tried yet\."/);
    assert.match(notTried(store, 'windows'), /On this Windows PC it is not tried yet\."/);
    assert.match(notTried(store, 'wayland kde'), /On this desktop \(Wayland\) it is not tried yet\."/);
    assert.deepEqual([notTried(store, 'x11'), notTried(store, 'wayland gnome')], [null, null]);
    setTried(store, 'mac', 'macOS 14');
    assert.deepEqual([isTried(store, 'mac'), isTried(store, 'windows'), notTried(store, 'mac')], [true, false, null]);
    assert.equal(ability.cannot({ has: (name) => name === 'screen_look', mode: 'native' }), null);
    assert.match(ability.cannot({ has: (name) => name === 'open_item', mode: 'native' }).says, /open_item still opens them\.$/);
  } finally { if (before === undefined) delete process.env.BEEKO_HOME; else process.env.BEEKO_HOME = before; rmSync(home, { recursive: true, force: true }); }
});

test('programs of Windows and the Mac that nobody should lend are refused by their names', () => {
  const is = (exe, names = [], more = {}) => refusal({ exe, args: [exe], names, user: 0, pid: 5, ...more }, { me: 0, has: () => true });
  for (const [exe, names, why] of [
    ['C:\\Windows\\System32\\cmd.exe', ['cmd'], /terminal/], ['C:\\Program Files\\WindowsApps\\Terminal\\WindowsTerminal.exe', ['WindowsTerminal'], /terminal/], ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell_ise.exe', ['Windows PowerShell ISE'], /terminal/], ['C:\\Program Files\\Git\\usr\\bin\\mintty.exe', ['mintty'], /terminal/],
    ['C:\\Windows\\System32\\Taskmgr.exe', ['Task Manager', 'Taskmgr'], /run commands/], ['C:\\Windows\\regedit.exe', ['Registry Editor'], /security settings/], ['C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe', ['Settings'], /security settings/], ['C:\\Windows\\System32\\control.exe', ['control'], /security settings/], ['C:\\Program Files\\WindowsApps\\SecHealthUI.exe', ['SecHealthUI'], /security settings/],
    ['C:\\Windows\\System32\\mstsc.exe', ['Remote Desktop Connection', 'mstsc'], /another machine/], ['C:\\Windows\\explorer.exe', ['Windows Explorer', 'explorer'], /starts other programs/], ['C:\\Windows\\System32\\consent.exe', ['consent'], /sign-in window/], ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['Google Chrome', 'chrome'], /browser/], ['C:\\Program Files\\Beeko\\Beeko.exe', ['Beeko'], /Beeko itself/],
    ['/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal', ['Terminal', 'com.apple.Terminal'], /terminal/], ['/System/Applications/System Settings.app/Contents/MacOS/System Settings', ['Systemeinstellungen', 'com.apple.systempreferences'], /security settings/], ['/System/Applications/Passwords.app/Contents/MacOS/Passwords', ['Passwords'], /passwords/], ['/System/Library/CoreServices/Applications/Keychain Access.app/Contents/MacOS/Keychain Access', ['Schlüsselbundverwaltung', 'com.apple.keychainaccess'], /passwords/],
    ['/System/Library/CoreServices/UserNotificationCenter.app/Contents/MacOS/UserNotificationCenter', ['UserNotificationCenter'], /sign-in window/], ['/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder', ['Finder', 'com.apple.finder'], /starts other programs/], ['/System/Applications/Utilities/Script Editor.app/Contents/MacOS/Script Editor', ['Skripteditor', 'com.apple.ScriptEditor2'], /run commands/], ['/System/Applications/Automator.app/Contents/MacOS/Automator', ['Automator'], /run commands/],
    ['/System/Library/CoreServices/Applications/Screen Sharing.app/Contents/MacOS/Screen Sharing', ['Bildschirmfreigabe', 'com.apple.ScreenSharing'], /another machine/], ['/Applications/Safari.app/Contents/MacOS/Safari', ['Safari'], /browser/], ['/Applications/Arc.app/Contents/MacOS/Arc', ['Arc'], /browser/],
  ]) assert.match(is(exe, names) ?? 'nothing', why, exe);
  for (const exe of ['C:\\Windows\\System32\\notepad.exe', 'C:\\Program Files\\WindowsApps\\CalculatorApp.exe', '/System/Applications/Calculator.app/Contents/MacOS/Calculator', '/System/Applications/Notes.app/Contents/MacOS/Notes']) assert.equal(is(exe, [exe.split(/[\\/]/).at(-1).replace('.exe', '')]), null, exe);
  assert.match(is('C:\\setup.exe', ['setup'], { user: -1 }), /somebody else/);
  assert.deepEqual(['Quit Pretend', 'Pretend beenden', 'Save'].map((words) => judge({ words, kind: 'menu item', alert: false, price: null }).level), ['serious', 'serious', 'free']);
  assert.deepEqual([readKey('cmd+s', true).says, judgeKey(readKey('cmd+q', true), {}).level, judgeKey(readKey('cmd+v', true), {}).level, judgeKey(readKey('cmd+Space', true), {}).level, judgeKey(readKey('cmd+shift+q', true), {}).level], ['cmd+s', 'serious', 'refuse', 'refuse', 'refuse']);
  assert.match(readKey('cmd+s', false), /belongs to the desktop/);
});

test('the notice is a picture with round ends that every system can read', () => {
  const picture = png(draw('Notes', 1));
  assert.equal(picture.toString('latin1', 1, 4), 'PNG');
  assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [draw('Notes', 1).width, 48]);
});

// ---- Windows ----

test('the saved answer of Windows becomes the same list as on Linux', async () => {
  const helper = new PretendWindows(), eyes = await Windows.open(null, { helper }), all = await eyes.programs(), { windows, parts } = await eyes.look(all[0]);
  assert.deepEqual(all.map(({ name, user }) => [name, user === (process.getuid?.() ?? 0)]), [['Pretend', true], ['Setup', false], ['Settings', true], ['Windows Command Processor', true]]);
  assert.deepEqual([windows.length, windows[0].name, windows[0].role, windows[0].isActive, windows[0].scrolls], [1, 'Pretend window', 'frame', true, true]);
  assert.deepEqual(parts.map(({ kind, says, name, value }) => [says ? 'words' : kind, name, value].filter(Boolean).join(' ')), ['button Close', 'switch Dark mode', 'field Note', 'password Password', 'field Letter Dear Ada, all is well.', 'slider Size 12', 'button Rename', 'button Buy', 'button Grey', 'row One', 'row Two', 'choice Large', 'menu File']);
  const of = (name) => parts.find((part) => part.name === name);
  assert.deepEqual([of('Dark mode').on, of('Large').on, of('Grey').off, of('Password').secret, of('Password').filled, of('Letter').lines, of('Size').least], [false, true, true, true, undefined, true, 8]);
  assert.equal(await eyes.textOf(of('Letter')), 'Dear Ada,\nall is well.');
  assert.equal(await eyes.textOf(of('Password')), null);
  assert.deepEqual(await eyes.lineOf(1), ['C:\\Python\\pythonw.exe', 'C:\\Program Files\\idle.pyw']);
  assert.deepEqual([piecesOf('a\nb'), piecesOf('🐝'.repeat(40)).map((piece) => [...piece].length), EXAMPLE.windows.length], [['a', '\n', 'b'], [32, 8], 5]);
});

test('from the phone to a pretend Windows: a switch, two texts, a number, a row, a key, and the person stops it', async () => {
  const helper = new PretendWindows(), on = await stage({ fits: () => true, open: (parts) => Windows.open(parts, { helper }) }, 'Pretend');
  try {
    on.say(on.look(), on.act('click', 'Dark mode'), on.act('type', 'Note', HARD.replace(/[\r\n\u2028]/g, ' ')), on.act('type', 'Letter', '\nSee you'), on.act('type', 'Size', '20'), on.act('click', 'Two'), on.act('key', '', 'ctrl+s'), on.act('type', 'Password', 'x'), on.act('click', 'Buy'), { calls: [['screen_look', { app: 'Command Prompt' }]] });
    assert.equal((await allow(on.one)).title, 'Use Pretend on Test PC?');
    assert.equal((await allow(on.one)).title, 'Type a command into "Note" in Pretend?', 'the text holds $(...)');
    await on.done();
    const [seen, dark, note, letter, size, two, key, password, buy, prompt] = on.results();
    assert.match(seen, /Window "Pretend window", in front/); assert.match(seen, /Password \(password\)/, 'Windows does not say whether something stands in it');
    assert.match(dark, /"Dark mode" is on now\./); assert.match(note, /I read it back and it is right/); assert.match(letter, /I read it back and it is right/); assert.match(size, /it is right/); assert.match(two, /Pressed "Two"/); assert.match(key, /Pressed ctrl\+s/);
    assert.match(password, /for the person alone/); assert.match(buy, /Buying stays yours/); assert.match(prompt, /It is a terminal/);
    assert.equal(helper.node('42.9').text, 'Dear Ada,\rall is well.\rSee you', 'what stood there stayed');
    assert.deepEqual(helper.said.filter(([does]) => does === 'keys').map(([, { held, key: code, sign }]) => [held, code, sign]), [[[17], 0x23, ''], [[16], 13, ''], [[17], 0, 's']], 'to the end, a line break that sends nothing, and the key');
    assert.deepEqual(helper.pressed, [270, 542]);
    await until(() => helper.notice === null);
    on.say(on.act('click', 'Rename'), (body) => { helper.person(); hold(100); return on.act('click', 'Rename')(body); });
    await on.done();
    assert.match(on.last(), /The person took the mouse or a key/);
    assert.equal(helper.said.filter(([does, more]) => does === 'do' && more.it === '42.11').length, 1);
  } finally { on.close(); }
});

test('the script for a person prints ten lines, and only when all went well the programs of this machine are switched on', async () => {
  const home = mkdtempSync(join(tmpdir(), 'beeko-hand-')), before = process.env.BEEKO_HOME;
  process.env.BEEKO_HOME = home;
  try {
    const store = new Store(), run = async (more) => { let text = ''; const went = await tryIt({ kind: 'windows', store, patience: 1500, begin: async () => () => {}, ...more, write: (some) => { text += some; more.heard?.(some); } }); return { went, lines: text.trim().split('\n') }; };
    const pretend = () => { const helper = new PretendWindows(); helper.nodes = calculator(); helper.windows[0].title = 'Rechner'; return { helper, open: () => Windows.open(null, { helper }) }; };
    const one = pretend(), good = await run({ open: one.open, heard: (text) => { if (/please press Stop/.test(text)) setTimeout(() => { one.helper.person(); one.helper.onEvent({ event: 'stop' }); }, 50); } });
    assert.equal(good.lines.length, 10);
    assert.deepEqual(good.lines.slice(4, 8).map((line) => line.replace(/ in \d+ ms/, '')), ['5. The first key: pressed "Vier"', '6. The second key: pressed "Zwei"', '7. The third key: pressed "Sieben"', '8. The result: reads 427, and 42 after the key Backspace']);
    assert.match(good.lines[8], /your mouse was seen, and Stop too$/); assert.match(good.lines[9], /^10\. It works here\./);
    assert.deepEqual([good.went, isTried(store, 'windows'), isTried(store, 'mac')], [true, true, false]);
    rmSync(join(home, 'screen-tried.json'));
    const nobody = await run({ open: pretend().open });
    assert.match(nobody.lines[8], /did not work: nobody pressed it$/);
    const shut = await run({ kind: 'mac', open: async () => { throw new Error(WHERE()); } });
    assert.match(shut.lines[1], /did not work: macOS does not let Beeko use other programs yet\./);
    assert.deepEqual([shut.lines.length, shut.lines[7], shut.lines[9].slice(0, 32)], [10, '8. The result: not tried', '10. It does not work here yet. B']);
    assert.deepEqual([nobody.went, shut.went, isTried(store, 'windows'), isTried(store, 'mac')], [false, false, false, false]);
  } finally { if (before === undefined) delete process.env.BEEKO_HOME; else process.env.BEEKO_HOME = before; rmSync(home, { recursive: true, force: true }); }
});

test('a Windows that forbids such a program is said in one sentence', async () => {
  await assert.rejects(Windows.open(null, { run: [process.execPath, '-e', 'console.error("Cannot add type. Constrained language mode."); process.exit(1)'] }), /Windows did not start the small program that I need for the screen\. Where a company looks after the PC, it may have forbidden such programs\./);
});

// ---- The Mac ----

/** The real mac.jxa in a pretend osascript. */
function pretendMac(env = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'beeko-mac-'));
  Object.assign(process.env, { PRETEND: folder, PRETEND_TRUST: 'yes', ...env });
  const said = () => (existsSync(join(folder, 'said')) ? readFileSync(join(folder, 'said'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  return { run: [process.execPath, join(import.meta.dirname, 'stand-in', 'osascript.mjs'), ...onMac().slice(1)], said, tell: (line) => writeFileSync(join(folder, 'do'), `${line}\n`), end: () => rmSync(folder, { recursive: true, force: true }) };
}

test('the saved answer of a Mac becomes the same list as on Linux, and a password never leaves the small program', async () => {
  const mac = pretendMac(), eyes = await Mac.open(null, { run: mac.run });
  try {
    const all = await eyes.programs(), { windows, parts } = await eyes.look(all[0]), raw = JSON.stringify(await eyes.helper.ask('look', { pid: all[0].pid }));
    assert.deepEqual(all.map(({ name }) => name), ['Pretend', 'Other']);
    assert.deepEqual([windows.length, windows[0].name, windows[0].isActive, windows[0].scrolls], [1, 'Pretend window', true, true]);
    assert.deepEqual(parts.map(({ kind, says, name, value }) => [says ? 'words' : kind, name, value].filter(Boolean).join(' ')), ['button Close', 'switch Dark mode', 'field Note', 'password Password', 'field Letter Dear Ada, all is well.', 'slider Size 12', 'button Rename', 'button Buy', 'button Grey', 'row One', 'row Two', 'menu File']);
    assert.ok(!raw.includes('hunter2') && parts.find(({ name }) => name === 'Password').filled);
    assert.equal(await eyes.helper.ask('text', { it: parts.find(({ name }) => name === 'Password').id }), null);
    const again = await eyes.look(all[0]);
    assert.deepEqual(again.parts.map(({ id }) => id), parts.map(({ id }) => id), 'the same part keeps its number, though macOS gives a new handle each time');
    assert.equal(new Set(parts.map(({ id }) => id)).size, parts.length);
  } finally { eyes.close(); mac.end(); }
});

test('from the phone to a pretend Mac: a switch, two texts, a key as a row of the menu, a question, and the person stops it', async () => {
  const mac = pretendMac(), on = await stage({ fits: () => true, open: (parts) => Mac.open(parts, { run: mac.run }) }, 'Pretend'), text = HARD.replace(/[\r\n\u2028]/g, ' ');
  try {
    on.say(on.look(), on.act('click', 'Dark mode'), on.act('type', 'Note', text), on.act('type', 'Letter', '\nSee you'), on.act('type', 'Size', '20'), on.act('click', 'Two'), on.act('key', '', 'ctrl+s'), on.act('key', '', 'shift+Tab'), { calls: [['screen_do', { action: 'scroll', text: 'down', goal: 'g' }]] }, on.act('type', 'Password', 'x'), on.act('click', 'Buy'));
    await allow(on.one); await allow(on.one); // The text holds $(...), so it asks as for a command.
    await on.done();
    const [, dark, note, letter, size, , , , , password, buy] = on.results(), all = mac.said(), of = (what) => all.filter((one) => what in one).map((one) => one[what]);
    assert.match(dark, /"Dark mode" is on now\./); assert.match(note, /I read it back and it is right/); assert.match(letter, /I read it back and it is right/); assert.match(size, /it is right/); assert.match(password, /for the person alone/); assert.match(buy, /Buying stays yours/);
    assert.deepEqual(of('dark'), [true]);
    assert.deepEqual(of('text'), [text, 'Dear Ada,\nall is well.\nSee you']);
    assert.deepEqual(of('pressed'), ['Save'], 'the right row of the menu, on every keyboard, and nothing was bought');
    assert.deepEqual([of('key'), of('flags')], [[48], [0x20000]]);
    assert.deepEqual(of('set'), ['Size', 'Two', 'AXScrollBar']);
    const [first] = of('notice');
    assert.deepEqual([first.origin.y, first.size.height, all.find(({ notice }) => notice).png], [815, 48, 'PNG'], 'below the bar of the menus');
    await until(() => mac.said().filter((one) => 'notice' in one).at(-1).notice === null);
    mac.tell('ask Delete all photos?');
    on.say(on.look(), on.act('click', 'Rename'), on.act('click', 'OK'));
    const card = await allow(on.one, 'no');
    await on.done();
    assert.match(on.results().at(-2), /Pretend asks something first/);
    assert.deepEqual([card.title, card.serious], ['Press "OK" in Pretend?', true]);
    assert.match(card.exact, /Delete all photos\?/);
  } finally { on.close(); mac.end(); }
});

test('the person at a Mac, another window in front and Stop on the notice end it', async () => {
  for (const [word, why] of [['person', /The person took the mouse or a key/], ['front Other', /A window of another program came to the front/], ['click-notice', /The person pressed Stop on the screen/]]) {
    const mac = pretendMac(), on = await stage({ fits: () => true, open: (parts) => Mac.open(parts, { run: mac.run }) }, 'Pretend');
    try {
      await on.begin();
      on.say(on.act('click', 'Rename'), (body) => { mac.tell(word); return { ...on.act('click', 'Rename')(body), text: 'I am going on now, and this takes a while.', every: 100 }; });
      await on.done();
      assert.match(on.last(), why, word);
      assert.deepEqual(mac.said().filter(({ pressed }) => pressed).length, 1, word);
    } finally { on.close(); mac.end(); }
  }
});

test('without the right of macOS I say where it is given, and the page of the machine can say it too', async () => {
  const mac = pretendMac({ PRETEND_TRUST: 'no' }), on = await stage({ fits: () => true, open: (parts) => Mac.open(parts, { run: mac.run }) }, 'Pretend');
  try {
    on.say(on.look());
    await on.done();
    assert.match(on.last(), /^Not done\. I cannot reach the screen of this machine: macOS does not let Beeko use other programs yet\. .*System Settings, Privacy & Security, Accessibility, and there switch on /);
    assert.equal(on.world.parts.screen.problem, WHERE());
    assert.match(WHERE({ TERM_PROGRAM: 'Apple_Terminal' }), /switch on Terminal\./);
    assert.ok(mac.said().every(({ prompt }) => prompt !== undefined), 'nothing else was tried');
  } finally { on.close(); mac.end(); }
});

test('the part for the Mac only binds functions that it uses, and says nothing about a missing one later', () => {
  const code = macCode(), names = [...code.slice(0, code.indexOf(']) ObjC.bindFunction')).matchAll(/\['(\w+)', '[\w ]+\*?', \[/g)].map(([, name]) => name).filter((name) => name !== 'getuid');
  assert.ok(names.length > 12);
  for (const name of names) assert.ok(code.includes(`$.${name}(`), name);
});

// ---- Wayland ----

const room = await WaylandRoom.open();
if (typeof room === 'string') test('programs on a desktop with Wayland', { skip: `Not tried: ${room}` }, () => {});
else {
  Object.assign(process.env, room.env);
  if (!room.whole) delete process.env.DISPLAY;
  describe('programs on a desktop with Wayland', { concurrency: false }, () => {
    let pretend, on;
    const said = (what) => pretend.all.filter((it) => what in it).map((it) => it[what]);
    const inFront = async (program) => { const eyes = await on.world.parts.screen.open(); for (const end = Date.now() + 10_000; Date.now() < end; await wait(50)) if ((await eyes.front())?.pid === program.pid) return; throw new Error('It did not come to the front.'); };
    before(async () => { pretend = await room.program('Pretend', 'settings'); });
    after(() => { on?.close(); room.close(); });
    /** A hub of its own for each test, so that no yes and no word of the portal of another one counts. */
    async function fresh() { on?.close(); on = await stage(Wayland, 'Pretend'); await inFront(pretend); pretend.all.length = 0; }

    test('from the phone: a switch, a text with signs of other languages, a number, and no password', async () => {
      await fresh();
      on.say(on.look(), on.act('click', 'Dark mode'), on.act('type', 'Note', 'Grüße, Ålesund & 你好 ñ €'), on.act('type', 'Size of the letters', '20'), on.act('type', 'Password', 'secret'), on.act('click', 'Buy'));
      const card = await allow(on.one);
      assert.equal(card.title, 'Use Pretend on Test PC?');
      assert.equal((await on.one.until('screenUse')).on, true);
      await on.done();
      const [seen, dark, note, size, password, buy] = on.results();
      assert.match(seen, /Pretend\nWindow "Pretend window", in front\n\[\d+\] Close \(button\)\nPretend window\n\[\d+\] Dark mode \(switch, off\)\n\[\d+\] Note \(field, empty\)/);
      assert.match(dark, /"Dark mode" is on now\./); assert.match(note, /I read it back and it is right\./); assert.match(size, /it is right/);
      assert.match(password, /Passwords, codes and keys are for the person alone\./); assert.match(buy, /Buying stays yours/);
      assert.deepEqual([said('dark'), said('text').at(-1), said('size'), said('pressed')], [[true], 'Grüße, Ålesund & 你好 ñ €', [20], []]);
      assert.ok(!JSON.stringify(on.ai.calls).includes('hunter2'));
    });

    test('for a key the desktop asks once at the screen, and never again after a yes', async () => {
      await fresh();
      await on.begin();
      on.say(on.act('type', 'Note', 'one'), on.act('click', 'Note'), on.act('key', '', 'ctrl+a'), on.act('key', '', 'Delete'));
      const words = await room.answer(true);
      assert.ok(words.includes('Allow Remote Interaction'), `${words}`);
      await on.done();
      assert.match(on.results().at(-2), /Pressed Ctrl\+A/i);
      assert.equal(said('text').at(-1), '', 'both keys arrived');
      const screen = on.world.parts.screen, word = on.world.parts.log.state('screen:portal');
      assert.ok(word);
      screen.close(); // The next one is a new line to the screen, as after a restart.
      await inFront(pretend);
      on.say(on.act('type', 'Note', 'two'), on.act('click', 'Note'), on.act('key', '', 'ctrl+a'), on.act('key', '', 'Delete'));
      await on.done();
      assert.equal(said('text').at(-1), '');
      assert.deepEqual(said('text').filter(Boolean), ['one', 'two']);
    });

    test('a no at the screen is said, and nothing is pressed', async () => {
      await fresh();
      await on.begin();
      on.say(on.act('type', 'Note', 'one'), on.act('click', 'Note'), on.act('key', '', 'ctrl+a'));
      await room.answer(false);
      await on.done();
      assert.match(on.last(), /the desktop asked on the screen of this machine whether Beeko may use the keyboard, and the answer was no\./);
      assert.equal(on.world.parts.log.state('screen:portal') ?? null, null);
    });

    test('the mouse and the keys of the person end everything at once', async () => {
      for (const how of [['move', -30, -20], ['key', 'a']]) {
        await fresh();
        await on.begin();
        on.say(on.act('click', 'Rename'), (body) => { room.hand(...how); hold(300); return on.act('click', 'Save')(body); }, on.act('click', 'Save'));
        await on.done();
        for (const text of on.results().slice(-2)) assert.match(text, /The person took the mouse or a key, and that stops everything on the screen\./, how[0]);
        assert.deepEqual(said('pressed'), ['Rename']);
      }
    });

    test('a window that lies behind is used where it is, but gets no key, and another one that comes to the front stops it', async () => {
      await fresh();
      await on.begin();
      const other = await room.program('Other');
      try {
        await inFront(other);
        on.say(on.act('click', 'Rename'), on.act('key', '', 'ctrl+s'), on.act('click', 'Save'));
        await on.done();
        const [pressed, key] = on.results().slice(-3);
        assert.match(pressed, /Pressed "Rename"\./);
        assert.match(key, /Pretend lies behind another window, and this desktop lets no program bring one to the front\. Somebody has to click on it once\./);
        assert.deepEqual([said('pressed'), other.told('pressed')], [['Rename', 'Save'], undefined]);
        let third;
        on.say(on.act('click', 'Rename'), (body) => { third = room.program('Third'); hold(1500); return on.act('click', 'Save')(body); });
        await on.done();
        assert.match(on.last(), /A window of another program came to the front/);
        await (await third).end();
        assert.deepEqual(said('pressed'), ['Rename', 'Save', 'Rename']);
      } finally { await other.end(); }
    });

    test('the notice lies over everything, below the bar of the desktop, and a click on it stops what goes on', { skip: room.whole ? false : 'Not tried: only the window manager is here, not the whole desktop' }, async () => {
      await fresh();
      await on.begin();
      let clicked;
      on.say(on.act('click', 'Rename'), (body) => { clicked = room.hand('go', 740, 68).then(() => room.hand('click')); return { ...on.act('click', 'Save')(body), text: 'I am going on now, and this takes a while.', every: 200 }; });
      const eyes = await on.world.parts.screen.open(), stop = on.world.parts.screen.stop.bind(on.world.parts.screen), why = [];
      eyes.hands.moved = async () => false; // Here the click alone has to do it.
      on.world.parts.screen.stop = (reason) => { why.push(reason); stop(reason); };
      await on.done(); await clicked;
      assert.deepEqual([why[0], said('pressed')], ['button', ['Rename']]);
      assert.match(on.last(), /The person pressed Stop on the screen\./);
    });

    test('the script for a person goes through on the real calculator of GNOME', { skip: !room.whole ? 'Not tried: only the window manager is here, not the whole desktop' : room.has('gnome-calculator') ? false : 'Not tried: gnome-calculator missing' }, async () => {
      on?.close(); on = null;
      const home = mkdtempSync(join(tmpdir(), 'beeko-hand-')), child = room.run(process.execPath, [join(import.meta.dirname, 'screen-hand.mjs')], { stdio: ['ignore', 'pipe', 'ignore'], env: { BEEKO_HOME: home, PATH: room.path } }), yes = room.answer(true, 60_000);
      let all = '';
      child.stdout.setEncoding('utf8').on('data', (text) => {
        all += text;
        if (/please click on its window/.test(text)) room.hand('go', 280, 340).then(() => room.hand('click'));
        if (/please press Stop/.test(text)) wait(500).then(() => room.hand('go', 772, 68)).then(() => room.hand('click'));
      });
      const code = await new Promise((resolve) => { child.on('exit', resolve); });
      await yes.catch(() => {});
      const lines = all.trim().split('\n');
      assert.deepEqual([lines.length, lines[7], lines[9].slice(0, 19), code], [10, '8. The result: reads 427, and 42 after the key Backspace', '10. It works here. ', 0], all);
      assert.ok(JSON.parse(readFileSync(join(home, 'screen-tried.json'), 'utf8'))['wayland gnome'].at);
      rmSync(home, { recursive: true, force: true });
    });

    test('a window that is too small is scrolled', async () => {
      await fresh();
      pretend.tell('size 200'); await pretend.until((it) => it.did === 'size'); await wait(300);
      await on.begin();
      on.say({ calls: [['screen_do', { action: 'scroll', text: 'down', goal: 'g' }]] });
      await on.done();
      assert.match(on.last(), /Scrolled down\.\nNew in Pretend:\n(?:\[\d+\] .*\n)+/);
      pretend.tell('size 740'); await pretend.until((it) => it.did === 'size');
    });
  });
}
