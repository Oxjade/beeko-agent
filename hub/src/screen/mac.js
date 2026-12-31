// The programs on a Mac. A small part in mac.jxa reads their windows and presses in them, through the accessibility of macOS. osascript, which every Mac has, runs it and keeps it running.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import brand from '../../../brand.json' with { type: 'json' };
import { PlainError } from '../checks.js';
import { Far, Helper, isTried, now, sleep } from './others.js';

/** The whole command, always the same. What is to be read or typed comes in later, as data. */
const START = 'ObjC.import("Foundation"); globalThis.rest = ""; while (!rest.includes("\\n")) { const data = $.NSFileHandle.fileHandleWithStandardInput.availableData; if (!Number(data.length)) throw new Error("no code"); rest += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, 4)); } const end = rest.indexOf("\\n"), code = JSON.parse(rest.slice(0, end)).code; rest = rest.slice(end + 1); (0, eval)(code);';
/** @returns {[string, ...string[]]} */
export const command = () => ['/usr/bin/osascript', '-l', 'JavaScript', '-e', START];
export const ownCode = () => readFileSync(join(import.meta.dirname, 'mac.jxa'), 'utf8');

/** macOS gives the right to the program that everything here was started from. That is its name in the list. */
const starter = (env = process.env) => ({ Apple_Terminal: 'Terminal', 'iTerm.app': 'iTerm', vscode: 'Visual Studio Code', WarpTerminal: 'Warp', ghostty: 'Ghostty' })[env.TERM_PROGRAM] ?? basename(process.execPath);
/** Where the right is given, for the person. It stands on the page of the machine and in answers of the AI. */
export const WHERE = (env) => `macOS does not let ${brand.name} use other programs yet. Allow it on that Mac: System Settings, Privacy & Security, Accessibility, and there switch on ${starter(env)}. Then start ${brand.name} again.`;

// ---- What a part is ----

const KINDS = {
  AXButton: 'button', AXCheckBox: 'checkbox', AXRadioButton: 'choice', AXPopUpButton: 'list', AXMenuButton: 'menu', AXComboBox: 'field', AXTextField: 'field', AXTextArea: 'field', AXSearchField: 'field', AXSlider: 'slider', AXIncrementor: 'number',
  AXLink: 'link', AXRow: 'row', AXMenuBarItem: 'menu', AXMenuItem: 'menu item', AXDisclosureTriangle: 'button', AXDateField: 'field', AXTimeField: 'field',
};
const WORDS = new Set(['AXStaticText', 'AXHeading', 'AXProgressIndicator', 'AXLevelIndicator', 'AXValueIndicator']);
const OF_WINDOW = /^AX(?:Close|Minimize|Zoom|FullScreen)Button$/, SWITCHES = /^AX(?:Switch|Toggle)$/;
/** @param {import('./others.js').Node} node */
export function kindOfNode({ type, sub = '', can = [] }) {
  if (type === 'AXRadioButton' && sub === 'AXTabButton') return { kind: 'tab' };
  if ((type === 'AXCheckBox' || type === 'AXButton') && SWITCHES.test(sub)) return { kind: 'switch' };
  if (KINDS[type]) return { kind: KINDS[type] };
  if (WORDS.has(type)) return { says: true };
  return can.includes('press') ? { kind: 'button' } : {};
}
const BUTTONS = { AXCloseButton: 'Close', AXMinimizeButton: 'Minimize', AXZoomButton: 'Zoom window', AXFullScreenButton: 'Full screen' };
/** The three round buttons of a window have no name of their own, and a text says its words as its value. */
function better(node) {
  if (OF_WINDOW.test(node.sub ?? '')) return { ...node, name: BUTTONS[node.sub] };
  if (SWITCHES.test(node.sub ?? '') && node.now !== undefined) return { ...node, on: node.now === 1 };
  return WORDS.has(node.type) && !node.name && node.text ? { ...node, name: node.text, text: '' } : node;
}

// ---- Keys ----

const KEYS = { Enter: 36, Escape: 53, Tab: 48, Backspace: 51, Delete: 117, Insert: 114, Home: 115, End: 119, PageUp: 116, PageDown: 121, Left: 123, Right: 124, Down: 125, Up: 126, Space: 49, F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111 };
/** Command does here what Ctrl does elsewhere, only not with Tab, and it goes to the begin and the end of a text with other keys. */
const OTHERS = { Home: 'Up', End: 'Down' };

/** @implements {import('./linux.js').Eyes} */
export class Mac extends Far {
  static fits = ({ store } = {}) => process.platform === 'darwin' && isTried(store, 'mac');
  static #asked = false;
  /** @param {any} [parts] @param {{ run?: [string, ...string[]], code?: string, helper?: Helper }} [stand] for tests */
  static async open(parts, { run = command(), code = ownCode(), helper = new Helper(run, { code }) } = {}) {
    try {
      const said = await helper.ready({ prompt: !Mac.#asked }); // macOS shows its own question once, and puts the program into its list.
      Mac.#asked = true;
      if (!said.trusted) throw new PlainError(WHERE());
      return new Mac(helper).knows(said);
    } catch (error) { helper.close(); throw error; }
  }
  constructor(helper) { super(helper, kindOfNode, async () => now() - await helper.ask('idle')); }
  dots = true; // The Mac counts places in points, and a sharp screen has more dots in one.

  read(seen) { return super.read(seen.map((window) => ({ ...window, nodes: window.nodes.map(better) }))); }
  async look(app) {
    let seen = await super.look(app);
    for (let i = 0; i < 4 && seen.windows.length && !seen.parts.some(({ kind, name }) => kind && name && !/^menu/.test(kind)); i++) { await sleep(400); seen = await super.look(app); } // One that was silent until now needs a moment.
    return seen;
  }
  async nodeOf(part) { const node = await super.nodeOf(part); return node && better(node); }
  async lineOf(pid) { return new Promise((resolve) => { execFile('/bin/ps', ['-o', 'command=', '-p', String(pid)], { timeout: 3000 }, (_, text = '') => resolve(text.trim().split(/\s+/).filter(Boolean))); }); }

  async key(app, { held, key }) {
    const isTab = key === 'Tab', all = held.map((name) => (name === 'ctrl' && !isTab ? 'cmd' : name));
    if (KEYS[key] === undefined) return held.includes('ctrl') && !held.includes('alt') ? this.hand('menuKey', { sign: key, held, pid: app.pid }) : 'none';
    return this.hand('keys', { key: KEYS[all.includes('cmd') ? OTHERS[key] ?? key : key], held: all, pid: app.pid });
  }
  async goOn(app, part, text) { return await this.does(part, 'add', { text }) ? 'did' : 'none'; }
  /** Without a field that takes a text there is no safe way: single keys mean other signs on another keyboard. */
  async typeKeys() { return 'none'; }
}
