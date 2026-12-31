// A screen with one program on it, all of it made up here, for the tests that are about who may use a screen and when that ends. What a real screen does is in screen.test.js.
import { tidy } from '../../src/screen/tree.js';

/** What there is in the window: a switch, a field, a password and buttons. */
const PARTS = [['Dark mode', 'switch', { on: false }], ['Note', 'field', { value: '' }], ['Password', 'password', { secret: true, filled: true }], ['Rename', 'button'], ['Delete', 'button'], ['Buy', 'button']];

/** @param {{ name?: string, pid?: number }} [program] */
export function pretendScreen({ name = 'Pretend', pid = 4711 } = {}) {
  const window = { name: `${name} window`, role: 'window', isActive: true, isModal: false }, app = { id: `${pid}.1`, pid, user: process.getuid?.() ?? 0, name, names: [name], exe: `/usr/bin/${name.toLowerCase()}`, args: [name], own: false, boxed: false, mute: false, windows: [{ id: 1, title: window.name }] };
  const parts = PARTS.map(([title, kind, more], at) => ({ id: `part ${at}`, kind, name: title, off: false, secret: false, lines: false, focused: false, isDefault: false, selected: false, open: false, role: kind, window, ...more }));
  const it = {
    /** What was pressed and typed. */ did: [], /** How often it was looked at for a phone. */ looks: 0,
    /** The program that the notice names, or null when there is none. */ notice: null,
    /** What happens before each step, such as somebody who takes the mouse. */ before: () => {},
    part: (title) => parts.find((one) => one.name === title),
    /** Somebody at this machine takes the mouse, or presses Stop on the notice. */
    mouse() { eyes.onPerson('mouse'); }, stop() { stopped?.(); },
  };
  let stopped = null;
  /** As a real screen gives it: only the beginning of a long text, and how long it is. */
  const seen = (one) => ({ ...one, ...(one.value && { value: tidy(one.value, 200), length: one.value.length }) });
  const step = (work) => async (_app, part, ...more) => { await it.before(); work(part, ...more); return 'did'; };
  const eyes = {
    onPerson() {}, onClose() {},
    programs: async () => [app], look: async () => ({ windows: [window], parts: parts.map(seen), cut: false }), again: async (part) => parts.find(({ id }) => id === part.id) ?? null, textOf: async (part) => it.part(part.name)?.value ?? null,
    front: async () => ({ pid }), isInFront: async () => true, raise: async () => true, settle: async () => {}, moved: async () => false, forget() {},
    click: step((part) => { const one = it.part(part.name); if (one.kind === 'switch') one.on = !one.on; it.did.push(`click ${part.name}`); }),
    type: step((part, text) => { it.part(part.name).value = text; it.did.push(`type ${text}`); }), key: step(() => it.did.push('key')), scroll: step(() => it.did.push('scroll')),
    placeOf: async (_app, { id }) => ({ x: 110, y: 50 + parts.findIndex((one) => one.id === id) * 10, width: 80, height: 8 }),
    picture: async () => { it.looks++; return { x: 100, y: 40, width: 200, height: 100, pixels: Buffer.alloc(200 * 100 * 4, 40 * (it.did.length + 1)) }; },
    async show(what, stop) { it.notice = what; stopped = stop; }, hide() { it.notice = null; stopped = null; }, close() {},
  };
  return Object.assign(it, { app, stand: { system: { fits: () => true, open: async () => eyes }, still: 50, patience: 2000 } });
}
