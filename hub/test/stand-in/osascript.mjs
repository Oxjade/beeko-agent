// Stands for osascript on a Mac: it runs the real mac.jxa with a pretend bridge and two pretend programs. It was made after Apple's documentation and never compared with a Mac.
// In the folder PRETEND: "said" is what happened, one line of JSON for each thing, and in "do" a test writes words, one on each line: person, front NAME, click-notice, ask QUESTION.
import { appendFileSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const folder = process.env.PRETEND, tell = (what) => appendFileSync(join(folder, 'said'), `${JSON.stringify(what)}\n`), nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const [, , flag, language, how, start] = process.argv;
if (flag !== '-l' || language !== 'JavaScript' || how !== '-e' || process.argv.length !== 6) { console.error('Not the command that is always the same.'); process.exit(1); }

// ---- What the bridge gives ----

/** A value of macOS around one of JavaScript. */
class Value {
  constructor(js) { this.js = js; }
  dataUsingEncoding(code) { if (code !== 4) throw new Error('not UTF-8'); return { bytes: Buffer.from(this.js, 'utf8') }; }
}
const wrap = (value) => (value === undefined || value === null || value instanceof Value || value instanceof Element || value.description ? value : new Value(value)), open = (value) => (value instanceof Value ? value.js : value);
const words = (name) => open(name);

let hashes = 0;
class Element {
  hash = 1000 + (hashes++ >> 1); // Two of them share one number, as may happen.
  constructor(app, role, more = {}, children = []) { Object.assign(this, { app, role, more, children }); for (const one of children) one.above = this; }
  /** macOS never gives the same object twice, only an equal one. */
  get again() { return Object.assign(Object.create(Element.prototype), { app: this.app, hash: this.hash, of: this.of ?? this }); }
  get description() { return new Value(`<AXUIElement 0x600002> {pid=${itself(this).app.pid}}`); }
  isEqual(other) { return (other.of ?? other) === (this.of ?? this); }
}
const itself = (it) => it.of ?? it;
const frame = ([x, y, w, h]) => ({ description: new Value(`<AXValue 0x6000> {value = x:${x.toFixed(6)} y:${y.toFixed(6)} w:${w.toFixed(6)} h:${h.toFixed(6)} type = kAXValueCGRectType}`) });

// ---- Two programs ----

const apps = [];
let front = null, mouse = { x: 900, y: 700 }, touched = -1e6, panel = null, clicked = null;
function program(name, pid, rows) {
  const app = { name, pid }, make = ([role, more, children = []]) => new Element(app, role, more, children.map(make));
  app.window = make(['AXWindow', { AXTitle: `${name} window`, AXFrame: [100, 50, 420, 600], AXMain: true }, rows]);
  app.bar = make(['AXMenuBar', {}, [['AXMenuBarItem', { AXTitle: 'Apple' }], ['AXMenuBarItem', { AXTitle: 'File' }, [['AXMenu', {}, [
    ['AXMenuItem', { AXTitle: 'Save', AXMenuItemCmdChar: 'S', AXMenuItemCmdModifiers: 0 }], ['AXMenuItem', { AXTitle: 'Save as', AXMenuItemCmdChar: 'S', AXMenuItemCmdModifiers: 1 }], ['AXMenuItem', { AXTitle: `Quit ${name}`, AXMenuItemCmdChar: 'Q', AXMenuItemCmdModifiers: 0 }]]]]]]]);
  app.it = new Element(app, 'AXApplication');
  apps.push(app);
  front ??= app;
  return app;
}
const row = (y, w = 200) => [120, 50 + y, w, 22];
const pretend = program('Pretend', 501, [
  ['AXButton', { AXSubrole: 'AXCloseButton', AXFrame: [110, 60, 14, 14] }], ['AXStaticText', { AXValue: 'Dark mode', AXFrame: row(40) }], ['AXCheckBox', { AXSubrole: 'AXSwitch', AXDescription: 'Dark mode', AXValue: 0, AXFrame: row(40) }],
  ['AXStaticText', { AXValue: 'Note:', AXFrame: row(80) }], ['AXTextField', { AXValue: '', AXFrame: row(80) }], ['AXTextField', { AXTitle: 'Password', AXSubrole: 'AXSecureTextField', AXValue: 'hunter2', AXFrame: row(110) }],
  ['AXTextArea', { AXTitle: 'Letter', AXValue: 'Dear Ada,\nall is well.', AXFrame: [120, 190, 300, 60] }], ['AXSlider', { AXTitle: 'Size', AXValue: 12, AXMinValue: 8, AXMaxValue: 72, AXFrame: row(220) }],
  ['AXButton', { AXTitle: 'Rename', AXFrame: row(250) }], ['AXButton', { AXTitle: 'Buy', AXFrame: row(280) }], ['AXButton', { AXTitle: 'Grey', AXEnabled: false, AXFrame: row(310) }],
  ['AXScrollArea', { AXFrame: [120, 400, 300, 100] }, [['AXTable', { AXFrame: [120, 400, 300, 400] }, ['One', 'Two', 'Three'].map((name, i) => ['AXRow', { AXTitle: name, AXFrame: [120, 400 + i * 30, 300, 30] }])]]], ['AXButton', { AXTitle: 'Far below', AXFrame: row(900) }],
]);
program('Other', 502, [['AXButton', { AXTitle: 'Hello', AXFrame: row(60) }]]);
const area = pretend.window.children.find(({ role }) => role === 'AXScrollArea'), bar = new Element(pretend, 'AXScrollBar', { AXValue: 0 });
area.more.AXVerticalScrollBar = bar; area.children[0].more.AXVisibleRows = area.children[0].children.slice(0, 2);

const labelOf = (it) => it.more.AXTitle ?? it.more.AXDescription ?? it.role, all = (it) => [it, ...it.children.flatMap(all)];
const attribute = (it, name) => {
  const { app, role, more, children, above } = it;
  if (role === 'AXApplication') return { AXWindows: [app.window], AXFocusedWindow: app.window, AXMenuBar: app.bar, AXTitle: app.name }[name];
  return { AXRole: role, AXChildren: children, AXParent: above, AXEnabled: true, AXFocused: app.focused === it, AXSelected: false, ...more }[name];
};
const give = (value) => (value instanceof Element ? value.again : Array.isArray(value) && value[0] instanceof Element ? new Value(value.map((one) => one.again)) : Array.isArray(value) && value.length === 4 ? frame(value) : wrap(value));
const under = (x, y) => (panel && y < 90 && x > 500 ? null : all(front.window).filter(({ role, more: { AXFrame: at } }) => role !== 'AXStaticText' && at && x >= at[0] && y >= at[1] && x < at[0] + at[2] && y < at[1] + at[3]).at(-1));
function press(it) {
  if (it.role === 'AXCheckBox') { it.more.AXValue = 1 - it.more.AXValue; tell({ dark: it.more.AXValue === 1 }); } else if (it.role === 'AXSheet') return; else tell({ pressed: labelOf(it) });
  const sheet = it.above?.role === 'AXSheet' && it.above;
  if (sheet) pretend.window.children = pretend.window.children.filter((one) => one !== sheet);
}

/** What a test wants from outside: the person, or another window. */
function obey() {
  let text = '';
  try { text = readFileSync(join(folder, 'do'), 'utf8'); } catch { return; }
  if (!text.endsWith('\n')) return;
  writeFileSync(join(folder, 'do'), '');
  for (const line of text.trim().split('\n')) {
    const [word, ...rest] = line.split(' ');
    if (word === 'person') { touched = Date.now(); mouse = { x: mouse.x + 40, y: mouse.y }; }
    if (word === 'front') front = apps.find(({ name }) => name === rest[0]);
    if (word === 'click-notice') clicked = panel;
    if (word === 'ask') { const sheet = new Element(pretend, 'AXSheet', { AXTitle: '', AXFrame: [150, 80, 300, 120] }, [new Element(pretend, 'AXStaticText', { AXValue: rest.join(' '), AXFrame: [160, 90, 200, 20] }), new Element(pretend, 'AXButton', { AXTitle: 'OK', AXFrame: [160, 150, 60, 22] })]); sheet.above = pretend.window; pretend.window.children.push(sheet); }
    tell({ did: line });
  }
}

// ---- The functions of macOS that mac.jxa uses ----

const into = (back, value) => { if (value === undefined || value === null) return -25212; back[0] = value; return 0; };
const nil = { isNil: () => true, js: undefined };
const functions = {
  AXIsProcessTrustedWithOptions: (options) => { tell({ prompt: open(options).AXTrustedCheckOptionPrompt }); return process.env.PRETEND_TRUST !== 'no'; },
  AXUIElementCreateApplication: (pid) => apps.find((app) => app.pid === pid)?.it.again ?? new Element({ pid, name: '' }, 'AXNothing'), AXUIElementCreateSystemWide: () => new Element({ pid: 0 }, 'AXSystemWide'),
  AXUIElementCopyAttributeValue(it, name, back) { const one = itself(it); return into(back, one.role === 'AXSystemWide' ? (words(name) === 'AXFocusedApplication' ? front.it.again : undefined) : give(attribute(one, words(name)))); },
  AXUIElementCopyMultipleAttributeValues: (it, names, _, back) => into(back, new Value(open(names).map((name) => give(attribute(itself(it), words(name))) ?? { description: new Value('<AXValue> {value = error:-25212 type = kAXValueAXErrorType}') }))),
  AXUIElementCopyActionNames: (it, back) => into(back, new Value((itself(it).more.actions ?? []).map(wrap))),
  AXUIElementSetAttributeValue(it, name, value) {
    const one = itself(it), word = words(name), to = open(value);
    if (one.role === 'AXApplication') { if (word === 'AXFrontmost') { front = one.app; return 0; } return -25205; }
    if (word === 'AXFocused') { one.app.focused = one; return 0; }
    if (word === 'AXSelectedTextRange') { one.range = value.range; return 0; }
    if (word === 'AXSelectedText') { const [from, length] = one.range, old = one.more.AXValue; one.more.AXValue = old.slice(0, from) + to + old.slice(from + length); tell({ field: labelOf(one), text: one.more.AXValue }); return 0; }
    if (!['AXValue', 'AXSelected', 'AXMain'].includes(word) || (one.role === 'AXTextField' && word === 'AXValue')) return -25205;
    one.more[word] = to;
    tell({ set: labelOf(one), to });
    return 0;
  },
  AXUIElementPerformAction(it, name) { const one = itself(it); if (words(name) === 'AXPress' && attribute(one, 'AXEnabled')) { press(one); return 0; } return words(name) === 'AXRaise' ? 0 : -25206; },
  AXUIElementCopyElementAtPosition: (_, x, y, back) => into(back, under(x, y)?.again), AXUIElementGetPid: (it, back) => into(back, itself(it).app.pid), AXUIElementSetMessagingTimeout: () => 0,
  AXValueCreate(type, at) { if (type !== 4) throw new Error('not a range'); const number = (from) => at.slice(from, from + 8).reduceRight((sum, byte) => sum * 256 + byte, 0); return { description: new Value('range'), range: [number(0), number(8)] }; },
  malloc: (size) => Array(size).fill(7), free() {}, memset: (at, byte, size) => at.fill(byte, 0, size), getuid: () => process.getuid(),
  CGWindowListCopyWindowInfo: (what) => ({ ref: what === 17 ? apps.map(({ name, pid }, i) => ({ kCGWindowLayer: 0, kCGWindowOwnerPID: pid, kCGWindowOwnerName: name, kCGWindowNumber: 70 + i })) : [] }),
  CGEventCreate: () => ({ where: mouse }), CGEventGetLocation: ({ where }) => ({ ...where }), CGEventCreateMouseEvent: (_, type, where) => ({ type, where }), CGEventCreateKeyboardEvent: (_, key, down) => ({ key, down, flags: 0 }), CGEventSetFlags(event, flags) { event.flags = flags; },
  CGEventPost(_, event) {
    if (event.type === 5) mouse = event.where;
    if (event.type === 1) { const it = under(event.where.x, event.where.y); tell({ clicked: it && labelOf(it) }); if (it?.role === 'AXButton') press(it); }
    if (event.down) tell({ key: event.key, flags: event.flags });
  },
  CGEventSourceSecondsSinceLastEventType() { obey(); return (Date.now() - touched) / 1000; },
};
/** Now and then nobody asks, so that the notice lives too. Otherwise it waits for the next question, as reading does here. */
let turn = 0;
functions.poll = (at) => { if (at[4] !== 1 || at[0] !== 0) throw new Error('not the input'); return ++turn % 2; };

const size = { width: 1440, height: 900 }, screen = { frame: { origin: { x: 0, y: 0 }, size }, visibleFrame: { origin: { x: 0, y: 70 }, size: { width: 1440, height: 805 } }, backingScaleFactor: 2 };
const objects = {
  NSFileHandle: {
    fileHandleWithStandardOutput: { writeData({ bytes }) { process.stdout._handle?.setBlocking?.(true); appendFileSync(1, bytes); } },
    fileHandleWithStandardInput: { get availableData() { const into = Buffer.alloc(65_536); for (;;) { try { return { length: readSync(0, into), bytes: into }; } catch (error) { if (error.code === 'EOF') return { length: 0 }; if (error.code !== 'EAGAIN') throw error; nap(5); } } } },
  },
  NSString: { alloc: { initWithDataEncoding: ({ bytes, length }) => new Value(bytes.toString('utf8', 0, length)) } },
  NSWorkspace: { sharedWorkspace: { get frontmostApplication() { return { processIdentifier: front.pid }; }, get runningApplications() { return new Value(apps.map(({ name, pid }) => ({ processIdentifier: pid, localizedName: new Value(name), bundleIdentifier: new Value(`org.example.${name}`), launchDate: { description: new Value('2001-09-09 01:46:40 +0000') }, executableURL: { path: new Value(`/Applications/${name}.app/Contents/MacOS/${name}`) } }))); } } },
  NSScreen: { screens: new Value([screen]) }, NSProcessInfo: { processInfo: { operatingSystemVersionString: new Value('Version 14.5 (Build 23F79)') } }, NSDate: { dateWithTimeIntervalSinceNow: (s) => s }, NSColor: { clearColor: 'clear' },
  NSApplication: { sharedApplication: { setActivationPolicy() {}, finishLaunching: undefined, nextEventMatchingMaskUntilDateInModeDequeue() { obey(); if (!clicked) return nil; const window = clicked; clicked = null; return { isNil: () => false, type: 1, window: { isEqual: (other) => other === window } }; }, sendEvent() {} } },
  NSData: { alloc: { initWithBase64EncodedStringOptions: (text) => Buffer.from(text, 'base64') } }, NSImage: { alloc: { initWithData: (data) => ({ data }) } }, NSImageView: { alloc: { initWithFrame: (at) => ({ at }) } },
  NSPanel: { alloc: { initWithContentRectStyleMaskBackingDefer: (at, style) => ({ frame: at, style, get orderFrontRegardless() { panel = this; tell({ notice: this.frame, style, level: this.level, png: this.contentView.image.data.subarray(1, 4).toString('latin1') }); return undefined; }, get close() { if (panel === this) panel = null; tell({ notice: null }); return undefined; }, setFrameOrigin(origin) { this.frame = { ...this.frame, origin }; tell({ notice: this.frame }); } }) } },
};
const bound = new Set(['CGWindowListCopyWindowInfo', 'CGEventCreate', 'CGEventGetLocation', 'CGEventCreateMouseEvent', 'CGEventCreateKeyboardEvent', 'CGEventSetFlags', 'CGEventPost', 'CGEventSourceSecondsSinceLastEventType']); // Those that the bridge knows by itself.
const $ = new Proxy((...value) => (value.length && value[0] !== undefined ? wrap(value[0]) : nil), { get(_, name) { if (name in objects) return objects[name]; if (bound.has(name)) return functions[name]; throw new Error(`${String(name)} was not bound`); } });
const ObjC = {
  import() {}, unwrap: open, castRefToObject: ({ ref }) => new Value(ref), deepUnwrap: (value) => open(value),
  bindFunction(name) { if (!functions[name]) throw new Error(`There is no ${name}`); bound.add(name); },
};
const context = vm.createContext({ $, ObjC, Ref: () => [], delay: (seconds) => nap(seconds * 1000), console });
vm.runInContext(start, context);
