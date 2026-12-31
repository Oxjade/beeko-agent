// A Wayland desktop that nobody sees, for tests: GNOME's own desktop and portal, both real, and only its window manager where the whole desktop is not there.
// BEEKO_TEST_ROOT is a folder with programs that are not installed, unpacked with dpkg-deb -x.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Bus } from '../../src/screen/dbus.js';
import { apps, look, press } from '../../src/screen/tree.js';
import { Room } from './screen.js';

const ROOT = process.env.BEEKO_TEST_ROOT ?? '', ROOTS = ROOT ? [ROOT, ''] : [''], LIB = `lib/${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-linux-gnu`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const find = (name) => ROOTS.flatMap((root) => ['bin', 'libexec', 'lib/at-spi2-core', `${LIB}/at-spi2-core`].map((folder) => `${root}/usr/${folder}/${name}`)).find(existsSync);
const versions = (root) => { try { return readdirSync(`${root}/usr/${LIB}`).filter((name) => /^mutter-\d+$/.test(name)).map((name) => `${root}/usr/${LIB}/${name}`); } catch { return []; } };

export const NEEDS = 'gnome-shell xwayland xdg-desktop-portal xdg-desktop-portal-gnome dbus at-spi2-core python3-gi gir1.2-gtk-3.0';
const MUTTER = 'org.gnome.Mutter.RemoteDesktop', SESSION = `${MUTTER}.Session`;
const SHELL = 'org.gnome.Shell', HEIGHT = 800;
const KEYS = { Tab: 0xff09, Shift: 0xffe1, a: 0x61 };
/** The desktop looks for its own files in /usr. For it alone, in a room that nobody else sees, the unpacked ones lie there too. */
const INSIDE = ['--mount', '--propagation', 'private', 'sh', '-c', 'mount -t overlay overlay -o "lowerdir=$0/usr:/usr" /usr && exec "$@"', ROOT];

export class WaylandRoom extends Room {
  #at; #bus; #tree; #person;
  /** Whether the whole desktop is there and not only its window manager. */ whole = false;

  /** @param {{ portal?: boolean, whole?: boolean }} [how] @returns {Promise<WaylandRoom|string>} a string says what is missing on this machine */
  static async open({ portal = true, whole = Boolean(find('gnome-shell') && find('Xwayland') && (!ROOT || process.getuid() === 0)) } = {}) {
    const need = Object.fromEntries([whole ? 'gnome-shell' : 'mutter', 'dbus-daemon', 'at-spi2-registryd', ...(portal ? ['xdg-desktop-portal', 'xdg-desktop-portal-gnome', 'xdg-permission-store'] : [])].map((name) => [name, find(name)])), missing = Object.keys(need).filter((name) => !need[name]);
    if (missing.length) return `${missing.join(', ')} missing. For these tests: apt-get install ${NEEDS}`;
    const room = new WaylandRoom(), folder = room.#at = mkdtempSync(join(tmpdir(), 'beeko-wayland-')), bus = join(folder, 'bus'), mutter = versions(ROOT);
    process.once('exit', () => room.close());
    for (const name of ['config', 'data', 'schemas']) mkdirSync(join(folder, name));
    for (const [name, at] of [['bus', bus], ['system', join(folder, 'system')]]) writeFileSync(join(folder, `${name}.conf`), `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path=${at}</listen><auth>EXTERNAL</auth><policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>`);
    if (ROOT) {
      for (const root of ['', ROOT]) if (existsSync(`${root}/usr/share/glib-2.0/schemas`)) cpSync(`${root}/usr/share/glib-2.0/schemas`, join(folder, 'schemas'), { recursive: true });
      try { execFileSync('glib-compile-schemas', [join(folder, 'schemas')], { stdio: 'ignore' }); } catch { room.close(); return 'glib-compile-schemas missing. It is in libglib2.0-bin'; }
    }
    const libs = [`${ROOT}/usr/${LIB}`, ...mutter], glvnd = `${ROOT}/usr/share/glvnd/egl_vendor.d/50_mesa.json`;
    room.env = {
      PATH: process.env.PATH, HOME: folder, LANG: 'C.UTF-8', XDG_CONFIG_HOME: join(folder, 'config'), XDG_DATA_HOME: join(folder, 'data'), XDG_RUNTIME_DIR: folder, DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}`, DBUS_SYSTEM_BUS_ADDRESS: `unix:path=${join(folder, 'system')}`, AT_SPI_BUS_ADDRESS: `unix:path=${bus}`,
      WAYLAND_DISPLAY: 'wayland-beeko', XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'GNOME', DISPLAY: '', GSETTINGS_BACKEND: 'memory', GDK_BACKEND: 'wayland', NO_AT_BRIDGE: '0', GTK_A11Y: 'atspi', LIBGL_ALWAYS_SOFTWARE: '1',
      ...(ROOT && { LD_LIBRARY_PATH: libs.join(':'), XDG_DATA_DIRS: `${ROOT}/usr/share:/usr/share`, GI_TYPELIB_PATH: `${ROOT}/usr/${LIB}/girepository-1.0`, GSETTINGS_SCHEMA_DIR: join(folder, 'schemas'), XDG_DESKTOP_PORTAL_DIR: `${ROOT}/usr/share/xdg-desktop-portal/portals`, ...(existsSync(glvnd) && { __EGL_VENDOR_LIBRARY_FILENAMES: glvnd }) }),
    };
    const talk = process.env.BEEKO_TEST_TALK ? 'inherit' : 'ignore';
    for (const name of ['bus', 'system']) room.run(need['dbus-daemon'], [`--config-file=${join(folder, `${name}.conf`)}`, '--nofork'], { stdio: talk });
    if (!await until(() => existsSync(bus))) { room.close(); return 'The bus did not start'; }
    room.run(need['at-spi2-registryd'], [], { stdio: talk });
    const how = ['--headless', '--wayland', '--wayland-display', room.env.WAYLAND_DISPLAY, '--virtual-monitor', `1280x${HEIGHT}`, ...(whole ? ['--unsafe-mode'] : [])], ready = join(folder, room.env.WAYLAND_DISPLAY);
    if (whole) {
      const desktop = ROOT ? room.run('unshare', [...INSIDE, '/usr/bin/gnome-shell', ...how], { stdio: ['ignore', 'pipe', 'pipe'], env: { LD_LIBRARY_PATH: '', GI_TYPELIB_PATH: '', XDG_DATA_DIRS: '/usr/share' } }) : room.run(need['gnome-shell'], how, { stdio: ['ignore', 'pipe', 'pipe'] });
      for (const from of [desktop.stdout, desktop.stderr]) from.setEncoding('utf8').on('data', (text) => { room.env.DISPLAY ||= /public X11 display (:\d+)/.exec(text)?.[1] ?? ''; if (process.env.BEEKO_TEST_TALK) process.stderr.write(text); });
    } else room.run(need.mutter, [...how, '--no-x11', ...(mutter.length ? [`--mutter-plugin=${mutter[0]}/plugins/libdefault.so`] : [])], { stdio: talk });
    if (!await until(() => existsSync(ready))) { room.close(); return 'The desktop did not start'; }
    room.#bus = await Bus.open(room.env.DBUS_SESSION_BUS_ADDRESS);
    room.#tree = await Bus.open(room.env.AT_SPI_BUS_ADDRESS);
    if (!await until(() => room.#bus.has(MUTTER))) { room.close(); return 'The window manager does not answer'; } // The portal looks only once whether it can lend a keyboard.
    if (portal) {
      room.run(need['xdg-permission-store'], [], { stdio: talk });
      room.run(need['xdg-desktop-portal-gnome'], [], { stdio: talk });
      if (!await until(() => room.#bus.has('org.freedesktop.impl.portal.desktop.gnome'))) { room.close(); return 'The portal of GNOME did not start'; }
      room.run(need['xdg-desktop-portal'], [], { stdio: talk });
      if (!await until(() => room.#bus.has('org.freedesktop.portal.Desktop'))) { room.close(); return 'The portal did not start'; }
    }
    for (const name of ['python3', 'python3.12', 'python3.13', 'python3.11']) { const path = find(name); if (path && await room.did(path, ['-c', 'import gi; gi.require_version("Gtk", "3.0"); from gi.repository import Gtk'])) { room.python = path; break; } }
    if (!room.python) { room.close(); return `Python with GTK 3 missing. For these tests: apt-get install ${NEEDS}`; }
    room.whole = whole;
    if (whole) {
      room.env.XAUTHORITY = join(folder, readdirSync(folder).find((name) => name.startsWith('.mutter-Xwaylandauth')) ?? '');
      if (!await until(() => room.#bus.has(SHELL))) { room.close(); return 'The desktop does not answer'; }
      await until(() => room.#bus.set(SHELL, '/org/gnome/Shell', SHELL, 'OverviewActive', 'b', false).then(() => true, () => false)); // It begins with all windows side by side.
    }
    await room.#sit();
    return room;
  }

  /** Somebody at this machine, with a mouse and a keyboard of their own. */
  async #sit() {
    const [path] = await this.#bus.call(MUTTER, '/org/gnome/Mutter/RemoteDesktop', MUTTER, 'CreateSession');
    await this.#bus.call(MUTTER, path, SESSION, 'Start');
    this.#person = path;
    await this.#does('NotifyKeyboardKeysym', 'ub', [KEYS.Shift, true]);
    await this.#does('NotifyKeyboardKeysym', 'ub', [KEYS.Shift, false]);
    await this.#does('NotifyPointerMotionRelative', 'dd', [1200, 780]);
  }
  #does(method, signature, args) { return this.#bus.call(MUTTER, this.#person, SESSION, method, signature, args); }
  /** What a person does: hand('move', 30, 0), hand('go', 640, 36) to that place, hand('click'), hand('key', 'a'). */
  async hand(what, ...args) {
    if (what === 'move') return this.#does('NotifyPointerMotionRelative', 'dd', args);
    if (what === 'go') { // From the corner below on the left: the one above opens the overview of GNOME.
      await this.#does('NotifyPointerMotionRelative', 'dd', [-5000, 5000]);
      for (let x = args[0], up = HEIGHT - 1 - args[1]; x > 0 || up > 0; x -= 20, up -= 20) { await this.#does('NotifyPointerMotionRelative', 'dd', [Math.max(0, Math.min(20, x)), -Math.max(0, Math.min(20, up))]); await wait(5); }
      return undefined;
    }
    const [method, signature, value] = what === 'click' ? ['NotifyPointerButton', 'ib', 0x110] : ['NotifyKeyboardKeysym', 'ub', KEYS[args[0]]];
    for (const down of [true, false]) await this.#does(method, signature, [value, down]);
  }
  has(name) { return Boolean(find(name)); }
  /** Where the programs lie, also the unpacked ones. */
  get path() { return [process.env.PATH, ROOT && `${ROOT}/usr/bin`].filter(Boolean).join(':'); }
  /** A picture of the whole desktop, for a person who wants to see it. */
  picture(file) { return this.#bus.call(SHELL, '/org/gnome/Shell/Screenshot', `${SHELL}.Screenshot`, 'Screenshot', 'bbs', [true, false, file]); }
  /** Says yes or no to the question of the portal, as somebody at the screen does. @returns {Promise<string[]>} what stood in it */
  async answer(yes = true, ms = 15_000) {
    const end = Date.now() + ms;
    for (let window; Date.now() < end; await wait(100)) {
      const app = (await apps(this.#tree)).find(({ name }) => /desktop-portal/.test(name)), { parts = [] } = app ? await look(this.#tree, app).catch(() => ({})) : {}, named = (kind, name) => parts.find((part) => part.kind === kind && part.name === name);
      window = named('button', yes ? 'Share' : 'Cancel');
      if (!window) continue;
      await this.hand('move', -5, -5);
      const allowed = named('checkbox', 'Allow Remote Interaction');
      if (yes && !allowed?.on) { await press(this.#tree, allowed); await wait(200); }
      await press(this.#tree, window);
      return parts.map(({ name }) => name).filter(Boolean);
    }
    throw new Error('The portal did not ask.');
  }
  close() {
    this.#bus?.close(); this.#tree?.close();
    super.close();
    if (this.#at) rmSync(this.#at, { recursive: true, force: true });
    this.#at = null;
  }
}
async function until(test, ms = 20_000) { for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await test()) return true; return false; }
