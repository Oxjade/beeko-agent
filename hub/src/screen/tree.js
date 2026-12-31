// Reads what stands in the windows of a program through the accessibility bus (AT-SPI), where every button has a name, and works its parts without the mouse.
import { PlainError } from '../checks.js';
import { isSecret } from '../browser/words.js';
import { Bus } from './dbus.js';
import { isKept } from './rules.js';

const FACE = 'org.a11y.atspi.', A = `${FACE}Accessible`, ROOT = '/org/a11y/atspi/accessible/root';
const STATE = { active: 1, checked: 4, editable: 7, expanded: 10, focused: 12, modal: 16, multiline: 17, pressed: 20, selected: 23, sensitive: 24, showing: 25, visible: 30, isDefault: 39 };
const LABELLED_BY = 2;
const MOST = 1500, DEEP = 45, MANY = 250; // Parts of one program, how deep they lie in each other, and from when on only those are asked that can be seen.
const MOST_AWAY = 400; // Parts that are there, but scrolled away or on another page of the window.
const NAME = 80, VALUE = 200, WHOLE = 200_000; // Letters

/** What something is, by its number. The names differ: a password is a "text box" for the newest GTK, and only its number says that it is one. */
const ROLES = {
  2: 'alert', 7: 'check box', 8: 'check menu item', 9: 'color chooser', 11: 'combo box', 15: 'slider', 16: 'dialog', 19: 'file chooser', 22: 'font chooser', 23: 'frame', 26: 'icon', 27: 'image', 29: 'label', 32: 'list item', 33: 'menu', 35: 'menu item', 37: 'page tab', 40: 'password text',
  42: 'progress bar', 43: 'button', 44: 'radio button', 45: 'radio menu item', 48: 'scroll bar', 51: 'slider', 52: 'spin button', 54: 'status bar', 56: 'table cell', 59: 'menu item', 60: 'terminal', 61: 'text', 62: 'toggle button', 64: 'tool tip', 69: 'window', 73: 'paragraph', 76: 'text', 77: 'text', 79: 'text',
  81: 'caption', 83: 'heading', 88: 'link', 90: 'table row', 91: 'tree item', 94: 'text', 95: 'document web', 101: 'notification', 102: 'info bar', 103: 'level bar', 116: 'static', 129: 'push button menu', 130: 'switch',
};
/** What a part is called for the AI. Everything that can be pressed or filled in. */
const WORKS = {
  button: 'button', 'toggle button': 'switch', switch: 'switch', 'check box': 'checkbox', 'radio button': 'choice', 'combo box': 'list', menu: 'menu', 'menu item': 'menu item', 'check menu item': 'checkbox in a menu', 'radio menu item': 'choice in a menu', 'page tab': 'tab', link: 'link',
  text: 'field', 'password text': 'password', 'spin button': 'number', slider: 'slider', 'list item': 'row', 'tree item': 'row', 'table cell': 'row', 'table row': 'row', icon: 'icon', 'push button menu': 'menu', terminal: 'terminal',
};
const SAYS = /^(label|heading|static|paragraph|caption|status bar|notification|info bar|tool tip|progress bar|level bar)$/;
export const TOP = /^(frame|window|dialog|alert|file chooser|color chooser|font chooser)$/;
const FIELDS = new Set(['field', 'password', 'number']), TURNS = new Set(['switch', 'checkbox', 'choice', 'checkbox in a menu', 'choice in a menu']);

/** What a program says, on one line. A sign that nobody sees could hide something, and brackets are only for our own numbers. */
export const tidy = (text, most = NAME) => {
  const one = String(text ?? '').replace(/[\s\p{C}\uFFFC]+/gu, ' ').replaceAll('[', '(').replaceAll(']', ')').trim(), signs = [...one];
  return signs.length > most ? `${signs.slice(0, most).join('')}...` : one;
};
/** The name of something, without the marks that some programs put into it: <b>Save</b>. */
const nameIn = (text) => tidy(String(text ?? '').replace(/<\/?[a-z][^<>]{0,300}>/gi, ' ').replace(/&(amp|lt|gt|quot|nbsp);/g, (_, one) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' })[one]));
const isPrivate = (name) => isSecret(name) || isKept(name);
const holds = (states, name) => { const bit = STATE[name]; return Boolean(((states[bit >> 5] ?? 0) >>> (bit & 31)) & 1); };

/** The bus on which programs tell what they show. The person's own bus knows its address and starts it when it is asked. */
export async function openTree() {
  const own = await Bus.open().catch(() => null);
  try {
    const [address] = process.env.AT_SPI_BUS_ADDRESS ? [process.env.AT_SPI_BUS_ADDRESS] : await own?.call('org.a11y.Bus', '/org/a11y/bus', 'org.a11y.Bus', 'GetAddress', '', [], 5000).catch(() => []) ?? [];
    if (!address) throw new Error('This desktop does not tell what stands in its windows.');
    return { bus: await Bus.open(address), own };
  } catch (error) { own?.close(); throw error; }
}

/** The programs that tell what they show. @param {Bus} bus @returns {Promise<{ to: string, path: string, name: string, pid: number, user: number }[]>} */
export async function apps(bus) {
  const [list] = await bus.call(`${FACE}Registry`, ROOT, A, 'GetChildren', '', [], 8000).catch(() => { throw new PlainError('Not done. The desktop of this machine does not answer right now. Try it once more in a moment.'); });
  const all = await Promise.all(list.map(async ([to, path]) => {
    const [name, pid, user] = await Promise.all([bus.get(to, path, A, 'Name').catch(() => ''), bus.pidOf(to), bus.userOf(to)]).catch(() => ['', 0, -1]); // One that hangs has no name right now, one that has just ended has no number.
    return { to, path, name: tidy(name, 60), pid, user };
  }));
  return all.filter(({ pid }) => pid);
}
/** Which kit a program is made with, such as "GTK 4". The newest GTK does not know where its parts are on the screen. */
export async function kitOf(bus, { to, path }) {
  const [name, version] = await Promise.all(['ToolkitName', 'Version'].map((what) => bus.get(to, path, `${FACE}Application`, what).catch(() => '')));
  return `${name} ${version}`;
}

/** One part, as it is right now. @returns {Promise<any|null>} null when it is gone */
async function read(bus, to, path) {
  try {
    const [[number], [states], name] = await Promise.all([bus.call(to, path, A, 'GetRole'), bus.call(to, path, A, 'GetState'), bus.get(to, path, A, 'Name')]), role = ROLES[number] ?? '';
    return { to, path, role, name: nameIn(name), kind: WORKS[role], says: SAYS.test(role), states };
  } catch { return null; }
}
const countOf = (bus, { to, path }) => bus.get(to, path, `${FACE}Text`, 'CharacterCount').catch(() => 0);
/** The text in a field, never that of a password. @returns {Promise<string|null>} null when the program does not say it */
export async function textOf(bus, part, most = WHOLE) {
  if (part.secret) return null;
  const [text] = await bus.call(part.to, part.path, `${FACE}Text`, 'GetText', 'ii', [0, Math.min(most, await countOf(bus, part))]).catch(() => [null]);
  return text;
}
const labelOf = async (bus, { to, path }) => {
  const [all] = await bus.call(to, path, A, 'GetRelationSet').catch(() => [[]]), [first] = all.find(([type]) => type === LABELLED_BY)?.[1] ?? [];
  return first ? nameIn(await bus.get(...first, A, 'Name').catch(() => '')) : '';
};
const hintOf = async (bus, { to, path }) => { const [all] = await bus.call(to, path, A, 'GetAttributes').catch(() => [[]]); return tidy(Object.fromEntries(all)['placeholder-text']); };

/** What more there is to say about a part that can be used. */
async function describe(bus, part) {
  const { to, path, role, kind, states } = part;
  if (kind === 'field' && !holds(states, 'editable')) { part.kind = undefined; part.says = true; } // A text to read.
  if (!part.name && part.kind) part.name = await labelOf(bus, part) || nameIn(await bus.get(to, path, A, 'Description').catch(() => '')) || (FIELDS.has(part.kind) ? await hintOf(bus, part) : '');
  Object.assign(part, {
    off: Boolean(part.kind) && !holds(states, 'sensitive'), focused: holds(states, 'focused'), isDefault: holds(states, 'isDefault'), selected: holds(states, 'selected'), open: holds(states, 'expanded'), lines: holds(states, 'multiline'),
    ...(TURNS.has(part.kind) && { on: holds(states, 'checked') || holds(states, 'pressed') }), secret: kind === 'password' || (kind === 'field' && isPrivate(part.name)),
  });
  if (part.secret) part.filled = await countOf(bus, part) > 0;
  else if (part.kind === 'field' || part.kind === 'list' || (part.says && !part.name)) {
    const [text, count] = await Promise.all([textOf(bus, part, 400), countOf(bus, part)]);
    part.value = tidy(text, VALUE);
    part.length = count;
  }
  if (part.kind === 'number' || part.kind === 'slider') {
    const [now, least, most] = await Promise.all(['CurrentValue', 'MinimumValue', 'MaximumValue'].map((what) => bus.get(to, path, `${FACE}Value`, what).catch(() => null)));
    if (now !== null) Object.assign(part, { value: String(Number(now.toFixed(4))), least, most });
  }
  return part;
}

/** The parts of a long list that can be seen, found by asking what lies at points on it. Asking all of a million cells would take for ever. */
async function visible(bus, { to, path }) {
  const [[x, y, width, height]] = await bus.call(to, path, `${FACE}Component`, 'GetExtents', 'u', [0]).catch(() => [[0, 0, 0, 0]]), points = [];
  for (let down = 6; down < Math.min(height, 2000); down += 12) for (let n = 0; n < 6; n++) points.push([Math.round(x + (width * (n + 0.5)) / 6), y + down]);
  const found = await Promise.all(points.map(([px, py]) => bus.call(to, path, `${FACE}Component`, 'GetAccessibleAtPoint', 'iiu', [px, py, 0]).then(([one]) => one, () => null)));
  return [...new Map(found.filter((one) => one && one[1] !== path && !one[1].endsWith('/null')).map((one) => [one.join(), one])).values()];
}

/** Everything that the person can see of one program. @param {Bus} bus @param {{ to: string, path: string }} app
 *  @returns {Promise<{ windows: any[], parts: any[], cut: boolean }>} in the order in which it stands there. Each part has its window */
export async function look(bus, app) {
  let seen = 0, cut = false, far = 0;
  /** What nobody sees right now, only its words and its fields: a price further down still belongs to the button up here. Closed menus are left out. */
  const away = async (part, deep, window) => {
    if (++far > MOST_AWAY || deep > DEEP || !holds(part.states, 'visible') || /menu|^tool tip$|^scroll bar$/.test(part.role)) return;
    if (part.kind || part.says) { await describe(bus, part); if (part.name || part.value) window.away.push({ ...part, window }); }
    const counts = await bus.get(part.to, part.path, A, 'ChildCount').catch(() => 0);
    if (!counts || counts > MANY) return;
    const [below] = await bus.call(part.to, part.path, A, 'GetChildren').catch(() => [[]]);
    for (const [at, where] of below) { const one = await read(bus, at, where); if (one) await away(one, deep + 1, window); }
  };
  const walk = async (to, path, deep, window, inside) => {
    if (++seen > MOST || deep > DEEP) { cut = true; return []; }
    const part = await read(bus, to, path);
    if (!part || (!TOP.test(part.role) && !holds(part.states, 'showing'))) { if (part && window) await away(part, deep, window); return []; }
    if (deep === 1) { if (!TOP.test(part.role)) part.role = 'window'; window = Object.assign(part, { isActive: holds(part.states, 'active'), isModal: holds(part.states, 'modal'), away: [] }); }
    if (part.kind || part.says) await describe(bus, part);
    part.window = window;
    if (part.role === 'document web') { // Two names for one thing: the first is WebKit's, the second is Chromium's.
      const found = (await Promise.all(['DocURL', 'URI'].map((name) => bus.call(to, path, `${FACE}Document`, 'GetAttributeValue', 's', [name]).catch(() => [])))).flat().filter(Boolean);
      if (found.length) (window.pages ??= []).push(...found);
    }
    if (part.role === 'scroll bar' && !inside) window.scrolls = true;
    const counts = await bus.get(to, path, A, 'ChildCount').catch(() => 0);
    const below = counts > MANY ? await visible(bus, part) : counts ? (await bus.call(to, path, A, 'GetChildren').catch(() => [[]]))[0] : [];
    const parts = (await Promise.all(below.map(([at, where]) => walk(at, where, deep + 1, window, part.kind ? part : inside)))).flat();
    if (part.kind && !part.name) part.name = parts.find(({ name, says, role }) => name && (says || /^(image|icon)$/.test(role)))?.name ?? '';
    if (part.kind === 'list') part.inner = parts.find((one) => one.kind === 'switch'); // The newest GTK puts a button into its list, and only that one can be pressed.
    return [part, ...parts.filter((one) => !(part.kind && (one.says ? part.name.includes(one.name) : one === part.inner)))]; // The words on a button are its name already.
  };
  const [all] = await bus.call(app.to, app.path, A, 'GetChildren', '', [], 8000).catch(() => { throw new PlainError(`Not done. ${app.name} does not answer right now. Look again in a moment.`); }), found = await Promise.all(all.map(([to, path]) => walk(to, path, 1)));
  const windows = found.map(([first]) => first).filter((one) => one && (holds(one.states, 'showing') || one.isActive));
  const parts = found.filter(([first]) => windows.includes(first)).flat().filter((one) => one.kind || (one.says && (one.name || one.value)));
  parts.forEach((part, index) => {
    const before = parts[index - 1], label = before?.says && before.window === part.window ? before.name.replace(/\s*:$/, '') : '';
    if (!part.kind || !label) return;
    if (!part.name && FIELDS.has(part.kind)) { // Many programs only write the name of a field in front of it.
      part.name = label;
      if (part.kind === 'field' && isPrivate(label)) Object.assign(part, { secret: true, filled: part.length > 0, value: '' });
    }
    before.isName = part.name.replace(/\s*:$/, '') === label;
  });
  return { windows, parts: parts.filter((part) => !part.isName), cut };
}
/** Which window of a program has the keys, as its path, or null. */
export async function activeIn(bus, app) {
  const [all] = await bus.call(app.to, app.path, A, 'GetChildren'), found = await Promise.all(all.map(([to, path]) => bus.call(to, path, A, 'GetState').then(([states]) => holds(states, 'active') && path, () => null)));
  return found.find(Boolean) ?? null;
}
export const nameNow = (bus, { to, path }) => bus.get(to, path, A, 'Name').then(nameIn, () => '');
/** The same part once more, or null when it is another one now. */
export async function again(bus, part) {
  const now = await read(bus, part.to, part.path);
  if (now?.role !== part.role || !holds(now.states, 'showing')) return null;
  await describe(bus, now);
  if (now.name && now.name !== part.name) return null;
  return Object.assign(now, { name: part.name, window: part.window, secret: now.secret || part.secret, ...((now.secret || part.secret) && { value: '', filled: part.filled }) });
}

// ---- What it does ----

const PRESSES = /^(click|press|push|toggle|check|uncheck|activate|select|switch|jump|open|do ?default|show ?menu|expand or contract)$/i;
/** Presses a part by its own action. That of a field is Enter, and may send, so it is never used. @returns {Promise<boolean>} false when it has none */
/** Whether it was only the answer that did not come. Some programs answer when the window that opened is closed again, and a slow one does it later. A second way would do it twice. */
const isLate = (error) => /^No answer/.test(error.message);
export async function press(bus, { inner, ...part }) {
  const { to, path, kind } = inner ?? part;
  if (FIELDS.has(kind)) return false;
  const face = `${FACE}Action`, count = await bus.get(to, path, face, 'NActions').catch(() => 0), names = await Promise.all(Array.from({ length: Math.min(count, 10) }, (_, index) => bus.call(to, path, face, 'GetName', 'i', [index]).then(([name]) => name, () => '')));
  const best = names.findIndex((name) => PRESSES.test(name.trim()));
  return best >= 0 && bus.call(to, path, face, 'DoAction', 'i', [best], 1500).then(([did]) => did !== false, isLate);
}
/** @returns {Promise<boolean>} false when the program does not take it this way */
export const fill = (bus, { to, path }, text) => bus.call(to, path, `${FACE}EditableText`, 'SetTextContents', 's', [text]).then(([did]) => did, isLate);
/** At the cursor of a long text. */
export async function insert(bus, { to, path }, text, kit) {
  const at = await bus.get(to, path, `${FACE}Text`, 'CaretOffset').catch(() => -1), size = /^gtk/i.test(kit) ? Buffer.byteLength(text) : [...text].length;
  return at >= 0 && bus.call(to, path, `${FACE}EditableText`, 'InsertText', 'isi', [at, text, size]).then(([did]) => did, isLate);
}
export const setValue = (bus, { to, path }, value) => bus.set(to, path, `${FACE}Value`, 'CurrentValue', 'd', value).then(() => true, () => false);
export async function focus(bus, { inner, ...part }) {
  const { to, path } = inner ?? part;
  if (!await bus.call(to, path, `${FACE}Component`, 'GrabFocus').then(([did]) => did, () => false)) return false;
  for (let i = 0; i < 10; i++) { const [states] = await bus.call(to, path, A, 'GetState').catch(() => [[]]); if (holds(states, 'focused')) return true; await new Promise((done) => setTimeout(done, 30)); }
  return false;
}
/** Where a part is on the screen, or null. @returns {Promise<{ x: number, y: number, width: number, height: number }|null>} */
export async function placeOf(bus, { to, path }) {
  const [place] = await bus.call(to, path, `${FACE}Component`, 'GetExtents', 'u', [0]).catch(() => []);
  return place && place[2] > 0 && place[3] > 0 && place[0] > -30_000 ? { x: place[0], y: place[1], width: place[2], height: place[3] } : null;
}
/** Whether the program itself says that this part, or something in it, lies at this point. */
export async function isAt(bus, part, x, y) {
  const { to, path } = part.window, [found] = await bus.call(to, path, `${FACE}Component`, 'GetAccessibleAtPoint', 'iiu', [Math.round(x), Math.round(y), 0]).catch(() => []);
  for (let one = found, deep = 0; one && deep < 6; deep++) {
    if (one[0] === part.to && one[1] === part.path) return true;
    if (one[1] === part.window.path) return false;
    one = await bus.get(...one, A, 'Parent').catch(() => null);
  }
  return false;
}
