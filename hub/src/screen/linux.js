// The screen of a Linux desktop. The names of the buttons come from the programs themselves, mouse and keys go through X11.
import { access, readFile, readlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { activeIn, nameNow, again, apps, fill, focus, insert, isAt, kitOf, look, openTree, placeOf, press, setValue, textOf, tidy } from './tree.js';
import { Screen } from './x11.js';

/**
 * What a system must be able to do so that tools.js can use its screen. Every system brings the same.
 * @typedef {{ id: string, pid: number, user: number, name: string, names: string[], exe: string, args: string[], own: boolean, boxed: boolean, mute: boolean, windows: { id: number|string, title: string }[] }} Program
 *   id: never the same for two programs. names: all that it calls itself. own: it is Beeko. boxed: nobody can tell for sure which window is its own. mute: it does not tell what its buttons are
 * @typedef {{ id: string, kind: string, name: string, value?: string, on?: boolean, off: boolean, secret: boolean, filled?: boolean, lines: boolean, focused: boolean, isDefault: boolean, selected: boolean, open: boolean, length?: number, least?: number, most?: number, says?: boolean, role: string, window: any }} Part
 *   id: the same as long as the part is there. kind: what the AI reads, missing for a text that can only be read (says)
 * @typedef {'did'|'moved'|'lost'|'none'|'changed'} Went   moved: the person has the mouse. lost: another window came to the front. none: this part cannot do that. changed: it says something else now than a moment ago
 * @typedef {{
 *   programs: () => Promise<Program[]>,                       // those with a window
 *   look: (app: Program) => Promise<{ windows: any[], parts: Part[], cut: boolean }>,   // windows: { name, role, isActive, isModal, scrolls, pages }
 *   again: (part: Part) => Promise<Part|null>,                // the same part as it is now, or null when it is another one
 *   textOf: (part: Part) => Promise<string|null>,             // all of the text in it
 *   front: () => Promise<{ pid: number }|null>,
 *   isInFront: (app: Program, window: any) => Promise<boolean>, raise: (app: Program, window?: any) => Promise<boolean>,
 *   click: (app: Program, part: Part, how: { signal: AbortSignal }) => Promise<Went>,
 *   type: (app: Program, part: Part, text: string, how: { signal: AbortSignal }) => Promise<Went>,
 *   key: (app: Program, combo: { held: string[], key: string }) => Promise<Went>,
 *   scroll: (app: Program, over: { window: any, part?: Part, parts: Part[] }, ticks: number, how: { signal: AbortSignal }) => Promise<Went>,   // over: a part, or a place in the window where nothing else changes. ticks: down, or up below 0
 *   placeOf?: (app: Program, part: Part) => Promise<import('./view.js').Place|null>, picture?: (app: Program) => Promise<import('./view.js').Seen|null>,   // for the phone: where a part is on the screen, and the window as it looks now. Missing or null when the system does not tell
 *   locked?: () => Promise<boolean>,                         // the lock of this screen lies over everything
 *   settle: () => Promise<void>, moved: () => Promise<boolean>, forget: () => void,     // where the mouse is now, and whether the person moved it since
 *   onPerson: (what: 'mouse'|'click'|'key') => void, onClose: () => void,
 *   show: (name: string, stopped: () => void, app?: Program) => Promise<void>, hide: () => void,       // the notice with "Stop" on this screen
 *   close: () => void }} Eyes
 */

const PROGRAM = fileURLToPath(new URL('../../../', import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MOST_TABS = 60;
const MOUSE = new Set(['row', 'icon']); // Their own action often opens them, and a click only selects.
const STATUS = ['org.a11y.Bus', '/org/a11y/bus', 'org.a11y.Status', 'IsEnabled'];
/** The locks of the desktops that say whether they are closed. */
const LOCKS = ['org.gnome', 'org.freedesktop', 'org.cinnamon', 'org.mate', 'org.xfce'].map((desk) => [`${desk}.ScreenSaver`, `/${desk.replace('.', '/')}/ScreenSaver`]);
const middle = ({ x, y, width, height }) => ({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) });

/** What a program is called for a person: GIMP for gimp-2.10, Text Editor for org.gnome.TextEditor. @param {string[]} names */
export function nameFor(names) {
  const [first = ''] = names.filter(Boolean), short = (/^(?:[a-z][\w-]*\.){2,}[\w-]+$/i.test(first) ? first.split('.').at(-1).replace(/([a-z])([A-Z])/g, '$1 $2') : first).replace(/[-_ ]v?\d+(?:\.\d+)*$/, '').replace(/\.(?:exe|bin)$/i, '');
  const known = { gimp: 'GIMP', vlc: 'VLC', soffice: 'LibreOffice' }[short.toLowerCase()];
  return tidy(known ?? short.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()), 40);
}

/** What the system knows about a program, which it cannot make up itself. */
async function processOf(pid) {
  const at = (name) => `/proc/${pid}/${name}`, [exe, args, stat, status, boxed] = await Promise.all([
    readlink(at('exe')).catch(() => ''), readFile(at('cmdline'), 'utf8').catch(() => ''), readFile(at('stat'), 'utf8').catch(() => ''), readFile(at('status'), 'utf8').catch(() => ''), access(at('root/.flatpak-info')).then(() => true, () => false),
  ]);
  const users = /^Uid:\s+(\d+)\s+(\d+)/m.exec(status)?.slice(1).map(Number) ?? [-1], started = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? '';
  return { exe, args: args.split('\0').filter(Boolean), boxed, started, user: users.find((one) => one !== process.getuid()) ?? process.getuid() };
}

/** @implements {Eyes} */
export class Linux {
  onPerson = () => {}; onClose = () => {};
  #woken = false; #notice = null;

  constructor({ bus, own, hands }) {
    Object.assign(this, { bus, own, hands });
    hands.onPerson = (what) => this.onPerson(what);
    hands.onClose = bus.onClose = () => this.onClose();
  }
  /** Whether this is an X11 desktop. Under Wayland a program sees neither the mouse nor the windows of others. */
  static fits = () => process.platform === 'linux' && /^(?:unix)?:\d/.test(process.env.DISPLAY ?? '') && !process.env.WAYLAND_DISPLAY && process.env.XDG_SESSION_TYPE !== 'wayland';
  static async open() {
    const { bus, own } = await openTree();
    try { const hands = await Screen.open(); await hands.listen(); return new Linux({ bus, own, hands }); } catch (error) { bus.close(); own?.close(); throw error; }
  }

  async programs() {
    const [told, windows] = await Promise.all([apps(this.bus), this.hands.windows()]), found = new Map();
    for (const { id, pid, title, kind } of windows) if (pid) { const one = found.get(pid) ?? { kinds: [], windows: [] }; one.windows.push({ id, title: tidy(title) }); if (kind) one.kinds.push(kind); found.set(pid, one); }
    return Promise.all([...found].map(async ([pid, { kinds, windows: all }]) => {
      const one = told.find((app) => app.pid === pid), { exe, args, started, boxed, user } = await processOf(pid), names = [...new Set([one?.name, ...kinds, exe.split('/').at(-1)].filter(Boolean))];
      return {
        id: `${pid}.${started}`, pid, user: one && one.user !== user ? one.user : user, names, exe, args, boxed, name: nameFor(names) || 'a program without a name', mute: !one, windows: all, to: one?.to, path: one?.path,
        own: pid === process.pid || pid === process.ppid || exe.startsWith(PROGRAM),
      };
    }));
  }
  /** Some programs tell nothing until somebody says that it is needed. Afterwards it is as it was. */
  async #wake() {
    if (this.#woken || !this.own || await this.own.get(...STATUS).catch(() => true)) return false;
    this.#woken = await this.own.set(...STATUS, 'b', true).then(() => true, () => false);
    return this.#woken;
  }
  async look(app) {
    if (app.mute && await this.#wake()) for (let i = 0; i < 20 && app.mute; i++) { await sleep(100); const one = (await apps(this.bus)).find(({ pid }) => pid === app.pid); if (one) Object.assign(app, { mute: false, to: one.to, path: one.path }); }
    if (app.mute) return { windows: [], parts: [], cut: false };
    app.kit ??= await kitOf(this.bus, app);
    const seen = await look(this.bus, app);
    for (const part of seen.parts) part.id = `${part.to}${part.path} ${part.role}`;
    if (seen.windows.length > 1 && !seen.windows.some(({ isActive }) => isActive)) { const title = await this.#titleInFront(app), one = title && seen.windows.find(({ name }) => name === title); if (one) one.isActive = true; }
    return seen;
  }
  /** Programs made with Chromium never say which of their windows is in front. The screen knows it by its title. */
  async #titleInFront(app) { const front = await this.front(); return front?.pid === app.pid ? tidy((await this.hands.windows()).find(({ id }) => id === front.id)?.title ?? '') : ''; }
  async again(part) { const now = await again(this.bus, part); return now && Object.assign(now, { id: part.id }); }
  textOf(part) { return textOf(this.bus, part); }

  front() { return this.hands.front(); }
  async isInFront(app, window) {
    if ((await this.front())?.pid !== app.pid) return false;
    if (window.role === 'window' && !window.name) return true; // A menu that hangs over its window never has the keys itself.
    const active = await activeIn(this.bus, app);
    if (active) return active === window.path;
    const title = app.windows.length > 1 ? await this.#titleInFront(app) : '';
    return !title || title === await nameNow(this.bus, window);
  }
  async raise(app, window) {
    const now = (await this.hands.windows()).filter(({ pid }) => pid === app.pid), one = now.find(({ title }) => window && tidy(title) === window.name) ?? now[0];
    if (!one) return false;
    await this.hands.raise(one.id);
    for (let i = 0; i < 30; i++) { if (window ? await this.isInFront(app, window) : (await this.front())?.pid === app.pid) return true; await sleep(50); }
    return false;
  }

  /** GTK 4 does not know where its windows are. */
  async placeOf(app, part) {
    const place = /^gtk 4/i.test(app.kit ?? '') ? null : await placeOf(this.bus, part), by = place && await this.#enlarged(app, part.window);
    return by > 1 ? { x: place.x * by, y: place.y * by, width: place.width * by, height: place.height * by } : place;
  }
  /** On a screen with very small dots many programs count in larger ones of their own. Then their window is twice as wide on the screen as they say. */
  async #enlarged(app, window) {
    if (app.by) return app.by;
    const now = (await this.hands.windows()).filter(({ pid }) => pid === app.pid), one = now.find(({ title }) => tidy(title) === window.name), [real, said] = one ? await Promise.all([this.hands.placeOf(one.id), placeOf(this.bus, window)]) : [];
    if (!real || !said) return 1;
    return app.by = Math.min(4, Math.max(1, Math.round(real.width / said.width)));
  }
  async picture(app) { return await this.hands.picture?.(app.pid) ?? null; }
  /** Behind a lock nobody sees what happens, and nobody could take the mouse. */
  async locked() {
    const said = await Promise.all(LOCKS.map(async ([name, path]) => Boolean(this.own) && await this.own.has(name).catch(() => false) && this.own.call(name, path, name, 'GetActive').then(([on]) => on === true, () => false)));
    return said.includes(true) || Boolean(await this.hands.covered?.());
  }
  /** Where a part is, when it can be reached with the mouse. */
  async #placeOn(app, part) {
    const place = await this.placeOf(app, part);
    if (!place) return null;
    const point = middle(place);
    this.#dodge(point);
    return point.x >= 0 && point.y >= 0 && point.x < this.hands.width && point.y < this.hands.height && await this.#isOurs(app, point) ? point : null;
  }
  async #isOurs(app, { x, y }) { const [front, there] = [await this.hands.front(), await this.hands.at(x, y)]; return front?.pid === app.pid && there?.pid === app.pid; }
  /** Why something did not go through. */
  async #why() { return await this.moved() ? 'moved' : 'lost'; }

  async click(app, part, { signal }) {
    const place = await this.#placeOn(app, part), field = /^(?:field|password|number|slider)$/.test(part.kind), byMouse = async () => {
      if (!place || !await isAt(this.bus, part, place.x / (app.by ?? 1), place.y / (app.by ?? 1))) return null;
      return await this.hands.click(place.x, place.y, () => this.#isOurs(app, place)) ? 'did' : this.#why();
    };
    if (place && !await this.hands.glide(place.x, place.y, { signal })) return 'moved';
    signal.throwIfAborted();
    if (await this.moved()) return 'moved';
    if (!await this.again(part)) return 'changed'; // A program may write something else on a button as soon as the mouse comes near.
    if (field) return await focus(this.bus, part) ? 'did' : await byMouse() ?? await this.#walkTo(app, part, signal); // The action of a field is Enter, and that may send.
    if (MOUSE.has(part.kind)) { const went = await byMouse(); if (went) return went; }
    if (await press(this.bus, part)) return 'did';
    const went = await byMouse();
    if (went) return went;
    // Some parts of GTK 4 have neither an action nor a place. Then Space goes to exactly the one that has the cursor.
    const there = await focus(this.bus, part) ? 'did' : await this.#walkTo(app, part, signal);
    return there === 'did' ? this.key(app, { held: [], key: 'Space' }) : there;
  }
  /** Goes there with Tab, as somebody without a mouse does. @returns {Promise<Went>} */
  async #walkTo(app, part, signal) {
    for (let step = 0; step < MOST_TABS; step++) {
      signal.throwIfAborted();
      const now = (await this.look(app)).parts.find((one) => one.focused);
      if (now?.id === part.id) return 'did';
      const went = await this.key(app, { held: now?.lines ? ['ctrl'] : [], key: 'Tab' }); // In a long text, Tab alone would be typed.
      if (went !== 'did') return went;
      await sleep(60);
    }
    return 'none';
  }
  async type(app, part, text, { signal }) {
    const long = part.lines;
    if (part.kind === 'number' || part.kind === 'slider') return await setValue(this.bus, part, Number(text)) ? 'did' : 'none';
    if (!part.focused && await this.click(app, part, { signal }) === 'moved') return 'moved';
    signal.throwIfAborted();
    if (part.kind === 'field' && (long ? await insert(this.bus, part, text, app.kit) : await fill(this.bus, part, text))) return 'did';
    if (text.includes('\t')) return 'none'; // As a key it would leave the field, and the rest would go somewhere else.
    const first = await this.hands.front(), sure = async () => { const front = await this.hands.front(); return front?.pid === app.pid && front.id === first?.id; }, before = await textOf(this.bus, part); // A question of the same program must not get the rest of a text.
    if (before && !await this.hands.key({ held: ['ctrl'], key: long ? 'End' : 'a' }, sure)) return this.#why(); // A long text goes on at its end, anything else is replaced.
    const typed = await this.hands.type(text, { sure, signal, arrived: async () => { for (let i = 0; i < 20; i++) { const now = await textOf(this.bus, part); if (now === null || now !== before) return true; await sleep(50); } return false; } });
    if (typed === [...text.replace(/\r\n?/g, '\n')].length) return 'did';
    const why = await this.#why();
    return why === 'lost' && await sure() ? 'none' : why;
  }
  async key(app, combo) { return await this.hands.key(combo, async () => (await this.hands.front())?.pid === app.pid) ? 'did' : this.#why(); }
  async scroll(app, { window, part, parts }, ticks, { signal }) {
    const place = part ? await this.#placeOn(app, part) : await this.#freePlace(app, window, parts);
    if (!place) return 'none';
    if (!await this.hands.glide(place.x, place.y, { signal })) return 'moved';
    return await this.hands.scroll(place.x, place.y, ticks, () => this.#isOurs(app, place)) ? 'did' : this.#why();
  }
  /** A place in the window where the wheel only scrolls. Over a number or a list it would change what stands there. */
  async #freePlace(app, window, parts) {
    const now = (await this.hands.windows()).filter(({ pid }) => pid === app.pid), one = now.find(({ title }) => tidy(title) === window.name) ?? now[0], place = one && await this.hands.placeOf(one.id);
    if (!place) return null;
    const turns = (await Promise.all(parts.filter((part) => part.window.path === window.path && /^(?:number|slider|list|tab)$/.test(part.kind)).map((part) => this.placeOf(app, part)))).filter(Boolean);
    for (const [across, down] of [[0.5, 0.5], [0.5, 0.75], [0.5, 0.3], [0.85, 0.6], [0.2, 0.6], [0.95, 0.5], [0.04, 0.5]]) {
      const x = Math.round(place.x + place.width * across), y = Math.round(place.y + place.height * down);
      if (turns.some((turn) => x >= turn.x && x < turn.x + turn.width && y >= turn.y - 4 && y < turn.y + turn.height + 4)) continue;
      this.#dodge({ y });
      if (await this.#isOurs(app, { x, y })) return { x, y };
    }
    return null;
  }

  settle() { return this.hands.settle(); }
  moved() { return this.hands.moved(); }
  forget() { this.hands.forget(); }

  // ---- The notice ----

  async show(name, stopped, app) {
    const { draw } = await import('./notice.js'), scale = await this.#scale(), { width, height, pixels, rows } = draw(name, scale), { screen, window } = await this.#screenOf(app);
    this.hide();
    const area = await this.hands.property(this.hands.root, '_NET_WORKAREA'), bar = area?.length >= 16 ? area.readUInt32LE(4) : 0; // Below the bar of the desktop, where there is one at the top.
    // Beside the program where there is room, so that nothing of it is covered, on the screen and in the picture for the phone. Else in the middle.
    const middle_ = Math.max(screen.x, Math.round(screen.x + (screen.width - width) / 2)), air = 12 * scale, isClear = (x) => !window || x >= window.x + window.width || x + width <= window.x;
    const left = window ? [middle_, window.x + window.width + air, window.x - air - width].find((x) => isClear(x) && x >= screen.x && x + width <= screen.x + screen.width) ?? middle_ : middle_;
    const place = { x: left, y: screen.y + (bar < screen.height / 4 ? bar : 0) + 12 * scale, width, height };
    this.#notice = { ...place, home: place.y, low: screen.y + screen.height - height * 1.25, id: await this.hands.show({ ...place, pixels, rows, name: 'Beeko' }) };
    this.hands.onClick = (window) => { if (window === this.#notice?.id) stopped(); };
    let lifts = 0;
    this.hands.onCovered = (window) => { if (window === this.#notice?.id && lifts++ < 50) this.hands.lift(window); }; // Two programs that both want to lie on top must not fight for ever.
  }
  /** With two screens, the one on which the program is. The middle of both would be the edge between them. */
  async #screenOf(app) {
    const whole = { x: 0, y: 0, width: this.hands.width, height: this.hands.height }, all = await this.hands.monitors?.() ?? [whole];
    const own = app && (await this.hands.windows()).filter(({ pid }) => pid === app.pid), front = await this.front(), one = own?.find(({ id }) => id === front?.id) ?? own?.[0], place = one && await this.hands.placeOf(one.id);
    if (!place) return { screen: all[0] };
    const { x, y } = middle(place);
    return { window: place, screen: all.find((screen) => x >= screen.x && x < screen.x + screen.width && y >= screen.y && y < screen.y + screen.height) ?? all[0] };
  }
  /** The notice makes room for what is pressed below it. */
  #dodge({ y }) {
    const one = this.#notice;
    if (!one) return;
    const isBelow = y < one.home + one.height + 20, to = isBelow ? one.low : one.home;
    if (to !== one.y) this.hands.lift(one.id, { x: one.x, y: one.y = to });
  }
  hide() { if (this.#notice) this.hands.hide(this.#notice.id); this.#notice = null; }
  async #scale() { const text = String(await this.hands.property(this.hands.root, 'RESOURCE_MANAGER') ?? ''); return Number(/^Xft\.dpi:\s*(\d+)/m.exec(text)?.[1] ?? 96) >= 144 ? 2 : 1; }

  close() {
    this.hide();
    if (this.#woken && !this.own.closed) this.own.set(...STATUS, 'b', false).catch(() => {}).finally(() => this.own.close()); else this.own?.close();
    this.bus.close();
    this.hands.close();
  }
}
