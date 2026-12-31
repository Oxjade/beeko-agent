// Stands for a Windows PC behind windows.cs: it answers each question as that program does. Made after Microsoft's documentation of UI Automation and never compared with a real PC.
const at = (x, y, width = 200, height = 24) => ({ x, y, width, height });
const notes = () => [
  { id: '42.1', deep: 0, type: 'Window', sub: 'Notes', name: 'Pretend window', can: [], ...at(100, 100, 600, 700) },
  { id: '42.2', deep: 1, type: 'TitleBar', name: 'Pretend window', ...at(100, 100, 600, 30) }, { id: '42.3', deep: 2, type: 'Button', name: 'Close', can: ['press'], ...at(660, 100, 40, 30) },
  { id: '42.4', deep: 1, type: 'Text', name: 'Dark mode', ...at(120, 140) }, { id: '42.5', deep: 1, type: 'Button', sub: 'ToggleSwitch', name: 'Dark mode', can: ['turn'], ...at(330, 140, 60) },
  { id: '42.6', deep: 1, type: 'Text', name: 'Note:', ...at(120, 180) }, { id: '42.7', deep: 1, type: 'Edit', sub: 'TextBox', text: '', length: 0, writes: true, can: ['fill'], ...at(330, 180) },
  { id: '42.8', deep: 1, type: 'Edit', sub: 'PasswordBox', name: 'Password', secret: true, can: [], ...at(330, 220) },
  { id: '42.9', deep: 1, type: 'Document', sub: 'RichEditD2DPT', name: 'Letter', text: 'Dear Ada,\rall is well.', length: 22, lines: true, writes: true, can: [], ...at(120, 260, 500, 80) },
  { id: '42.10', deep: 1, type: 'Slider', name: 'Size', now: 12, least: 8, most: 72, can: ['number'], ...at(120, 360) },
  { id: '42.11', deep: 1, type: 'Button', sub: 'Button', name: 'Rename', can: ['press'], ...at(120, 400) }, { id: '42.12', deep: 2, type: 'Text', name: 'Rename', ...at(130, 402) },
  { id: '42.13', deep: 1, type: 'Button', name: 'Buy', can: ['press'], ...at(120, 430) }, { id: '42.14', deep: 1, type: 'Button', name: 'Grey', off: true, can: ['press'], ...at(120, 460) },
  { id: '42.15', deep: 1, type: 'List', can: ['scroll'], ...at(120, 500, 300, 60) }, { id: '42.16', deep: 2, type: 'ListItem', name: 'One', can: ['select'], ...at(120, 500, 300) }, { id: '42.17', deep: 2, type: 'ListItem', name: 'Two', can: [], ...at(120, 530, 300) },
  { id: '42.18', deep: 1, type: 'RadioButton', name: 'Large', can: ['select'], selected: true, ...at(120, 600) }, { id: '42.19', deep: 1, type: 'MenuItem', name: 'File', can: ['open'], open: false, ...at(120, 630) },
];
/** The answer to "windows" and "look", as windows.cs would give it. */
export const EXAMPLE = {
  windows: [
    { id: '65552', pid: 4242, started: '133', title: 'Pretend window', kind: 'Notes', exe: 'C:\\Program Files\\Pretend\\Pretend.exe', about: 'Pretend', mine: true }, { id: '65560', pid: 4300, started: '134', title: 'Administrator: Setup', kind: 'Setup', exe: 'C:\\Users\\a\\setup.exe', about: 'Setup' },
    { id: '65570', pid: 4400, started: '135', title: 'Settings', kind: 'ApplicationFrameWindow', exe: 'C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe', about: 'Settings', mine: true }, { id: '65580', pid: 4500, started: '136', title: 'Command Prompt', kind: 'ConsoleWindowClass', exe: 'C:\\Windows\\System32\\cmd.exe', about: 'Windows Command Processor', mine: true },
    { id: '65590', pid: 4600, started: '137', title: 'x', kind: 'ApplicationFrameWindow', exe: 'C:\\Windows\\System32\\ApplicationFrameHost.exe', about: 'Application Frame Host', mine: true },
  ],
  look: () => [{ id: '65552', title: 'Pretend window', kind: 'Notes', isActive: true, scrolls: true, nodes: notes() }],
};

/** The calculator of a German Windows: its buttons are words, and only their marks are the same everywhere. */
export const calculator = () => [
  { id: '7.1', deep: 0, type: 'Window', name: 'Rechner', ...at(100, 100, 300, 500) }, { id: '7.2', deep: 1, type: 'Text', name: 'Die Anzeige lautet 0', mark: 'CalculatorResults', ...at(110, 140) },
  ...[['Vier', 4], ['Zwei', 2], ['Sieben', 7]].map(([name, number], i) => ({ id: `7.${i + 3}`, deep: 1, type: 'Button', name, mark: `num${number}Button`, number, can: ['press'], ...at(110, 200 + i * 40, 40) })),
];

/** The same shape as Helper in others.js. */
export class PretendWindows {
  said = []; windows = structuredClone(EXAMPLE.windows); nodes = notes(); front = '65552'; mouse = { x: 900, y: 900 }; closed = false; clock = 5e6; notice = null;
  onEvent = () => {}; onClose = () => {};
  ready() { return Promise.resolve({ left: 0, top: 0, width: 1920, height: 1080, scale: 1.25, area: [0, 0, 1920, 1040] }); }
  /** Somebody touched mouse or keys. Its clock is another one than ours. */
  touch() { const at = performance.now() + this.clock; this.onEvent({ event: 'input', at, was: at }); }
  person() { this.mouse = { x: 40, y: 40 }; this.touch(); }
  node(id) { return this.nodes.find((one) => one.id === id); }
  async ask(does, more = {}) { this.said.push([does, more]); await new Promise((resolve) => setTimeout(resolve, 2)); return this[`_${does}`](more) ?? null; }
  own(went) { this.touch(); return went; }
  isFront(pid) { return EXAMPLE.windows.find(({ id }) => id === this.front)?.pid === pid; }
  _windows() { return structuredClone(this.windows); }
  _look() { return [{ ...EXAMPLE.look()[0], isActive: this.front === '65552', nodes: structuredClone(this.nodes) }]; }
  _node({ it }) { return structuredClone(this.node(it)); }
  _text({ it }) { const one = this.node(it); return one.secret ? null : one.text ?? null; }
  _front() { return { id: this.front, pid: EXAMPLE.windows.find(({ id }) => id === this.front).pid }; }
  _line() { return '"C:\\Python\\pythonw.exe" "C:\\Program Files\\idle.pyw"'; }
  _raise({ window }) { this.front = window; return this.own('did'); }
  _isAt() { return true; }
  _glide(to) { this.mouse = to; return this.own('did'); }
  _click({ x, y, pid }) { if (this.mouse.x !== x || this.mouse.y !== y) return 'moved'; if (!this.isFront(pid)) return 'lost'; this.pressed = [x, y]; return this.own('did'); }
  _do({ it, how, text, value }) {
    const one = this.node(it);
    if (how === 'press' && one.number) this.#display((text) => (text === '0' ? '' : text) + one.number);
    else if (how === 'turn') one.on = !one.on; else if (how === 'focus') for (const other of this.nodes) other.focused = other === one; else if (how === 'fill') { if (!one.can.includes('fill')) return false; one.text = text; one.length = text.length; } else if (how === 'number') one.now = value; else if (how === 'select') one.selected = true;
    return true;
  }
  #display(change) { const one = this.nodes.find(({ mark }) => mark === 'CalculatorResults'); if (one) one.name = one.name.replace(/\d+$/, (text) => change(text) || '0'); }
  _keys({ held, key, pid }) { if (key === 8 || key === 27) this.#display((text) => (key === 8 ? text.slice(0, -1) : '')); return key === 13 && held.includes(16) ? this._type({ text: '\r', pid }) : this.isFront(pid) ? this.own('did') : 'lost'; }
  _type({ text, pid }) { if (!this.isFront(pid)) return 'lost'; const one = this.nodes.find(({ focused }) => focused); one.text += text; one.length = one.text.length; return this.own('did'); }
  _scroll() { return true; }
  _show(place) { this.notice = place; return true; } _move(to) { Object.assign(this.notice, to); return true; } _hide() { this.notice = null; return true; }
  close() { this.closed = true; }
}
