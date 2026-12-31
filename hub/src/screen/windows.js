// The programs on a Windows PC. A small part in windows.cs reads their windows and presses in them (UI Automation). Windows PowerShell, which every Windows has, builds it when it is needed and keeps it running.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PlainError } from '../checks.js';
import { Far, Helper, isTried } from './others.js';

/** The whole command, always the same. What is to be read or typed comes in later, as data. */
const START = ['$ErrorActionPreference = \'Stop\'', '$own = ConvertFrom-Json ([Console]::In.ReadLine())', 'Add-Type -TypeDefinition $own.code -ReferencedAssemblies $own.uses', '[BeekoScreen.Talk]::Run()'].join('; ');
const USES = ['System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Management', 'UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'];
/** The one that comes with Windows, and not something else of that name. @returns {[string, ...string[]]} */
export const command = (env = process.env) => [join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), '-NoLogo', '-NoProfile', '-NonInteractive', '-MTA', '-Command', START];
export const ownCode = () => readFileSync(join(import.meta.dirname, 'windows.cs'), 'utf8');

// ---- What a part is ----

const KINDS = {
  CheckBox: 'checkbox', RadioButton: 'choice', ComboBox: 'list', ListItem: 'row', TreeItem: 'row', DataItem: 'row', TabItem: 'tab', Hyperlink: 'link', Slider: 'slider', Spinner: 'number', SplitButton: 'button',
};
const WORDS = new Set(['Text', 'ProgressBar', 'ToolTip', 'Header']), PRESSED = new Set(['Image', 'Custom', 'HeaderItem', 'Group', 'Pane']), TERMINAL = /^(?:TermControl|ConsoleWindowClass|PseudoConsoleWindow|mintty)$/;
/** @param {import('./others.js').Node} node */
export function kindOfNode({ type, sub = '', can = [], writes, url, secret }) {
  if (TERMINAL.test(sub)) return { kind: 'terminal' };
  if (type === 'Button') return { kind: sub === 'ToggleSwitch' ? 'switch' : can.includes('turn') ? 'checkbox' : 'button' };
  if (type === 'MenuItem') return { kind: can.includes('turn') ? 'checkbox in a menu' : can.includes('open') ? 'menu' : 'menu item' };
  if (type === 'Edit' || type === 'Document') return url ? {} : writes || secret || (type === 'Document' && can.includes('type')) ? { kind: 'field' } : { says: true };
  if (KINDS[type]) return { kind: KINDS[type] };
  if (WORDS.has(type)) return { says: true };
  return PRESSED.has(type) && can.includes('press') ? { kind: 'button' } : {};
}
/** A page in a program shows its address as the text of the whole page. A radio button says only that it is chosen. */
function better(node) {
  if (node.type === 'Document' && /^[a-z][a-z-]{2,20}:\/\//i.test(node.text ?? '')) return { ...node, url: node.text, text: '' };
  return node.type === 'RadioButton' ? { ...node, on: node.selected, selected: false } : node;
}

// ---- Keys ----

const HELD = { ctrl: 0x11, shift: 0x10, alt: 0x12 };
const KEYS = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 0x2e, Insert: 0x2d, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22, Left: 0x25, Up: 0x26, Right: 0x27, Down: 0x28, Space: 0x20, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 0x70 + i])) };
const PIECE = 32; // Signs between two looks at the window in front.
/** A text in pieces that do not cut a sign in two. A line break stands alone. */
export const piecesOf = (text) => text.split(/(\n)/).filter(Boolean).flatMap((line) => { const all = [], signs = [...line]; for (let i = 0; i < signs.length; i += PIECE) all.push(signs.slice(i, i + PIECE).join('')); return all; });

/** @implements {import('./linux.js').Eyes} */
export class Windows extends Far {
  static fits = ({ store } = {}) => process.platform === 'win32' && isTried(store, 'windows');
  /** @param {any} [parts] @param {{ run?: [string, ...string[]], code?: string, uses?: string[], helper?: Helper }} [stand] for tests */
  static async open(parts, { run = command(), code = ownCode(), uses = USES, helper = new Helper(run, { code, uses }) } = {}) {
    try {
      return new Windows(helper).knows(await helper.ready());
    } catch (error) {
      helper.close();
      throw error instanceof PlainError ? new PlainError('Windows did not start the small program that I need for the screen. Where a company looks after the PC, it may have forbidden such programs.') : error;
    }
  }
  constructor(helper) { super(helper, kindOfNode); }

  read(seen) { return super.read(seen.map((window) => ({ ...window, nodes: window.nodes.map(better) }))); }
  async nodeOf(part) { const node = await super.nodeOf(part); return node && better(node); }

  async lineOf(pid) { return (await this.helper.ask('line', { pid }))?.match(/"[^"]*"|\S+/g)?.map((word) => word.replaceAll('"', '')) ?? []; }

  keysOf({ held, key }) { return { held: held.map((name) => HELD[name]), key: KEYS[key] ?? 0, sign: KEYS[key] ? '' : key }; }
  goOn(...args) { return this.typeKeys(...args); }
  /** Signs one after the other, for a field that takes no whole text. A line break is Shift with Enter, because Enter alone sends in many programs. */
  async typeKeys(app, part, text, { signal }) {
    if (!(await this.again(part))?.focused) return 'none';
    const before = await this.key(app, { held: ['ctrl'], key: part.lines ? 'End' : 'a' });
    if (before !== 'did') return before;
    for (const piece of piecesOf(text)) {
      signal.throwIfAborted();
      const went = piece === '\n' ? await this.key(app, { held: ['shift'], key: 'Enter' }) : await this.hand('type', { text: piece, pid: app.pid });
      if (went !== 'did') return went;
    }
    return 'did';
  }
}
