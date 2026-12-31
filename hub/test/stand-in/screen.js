// A screen nobody sees, with its own bus, for the tests of the screen. BEEKO_TEST_ROOT is a folder with programs that are not installed, unpacked with dpkg-deb -x.
import { spawn } from 'node:child_process';
import { accessSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const HERE = import.meta.dirname, ROOT = process.env.BEEKO_TEST_ROOT ?? '';
const LIBS = [`${ROOT}/usr/lib/x86_64-linux-gnu`, `${ROOT}/usr/lib/aarch64-linux-gnu`];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isThere = (path) => { try { accessSync(path); return true; } catch { return false; } };
const find = (name) => [...(ROOT ? [ROOT] : []), ''].flatMap((root) => ['/usr/bin', '/usr/libexec', '/usr/lib/at-spi2-core', '/usr/lib/x86_64-linux-gnu/at-spi2-core', '/usr/bin/X11'].map((folder) => `${root}${folder}/${name}`)).find(isThere);

export const NEEDS = 'xvfb dbus at-spi2-core openbox xdotool python3-gi gir1.2-gtk-3.0';

export class Room {
  #children = new Set(); #folder; env;

  /** @param {{ desktop?: boolean }} [how] desktop: false is a bare X server @returns {Promise<Room|string>} a string says what is missing on this machine */
  static async open({ desktop = true } = {}) {
    const need = Object.fromEntries(['Xvfb', 'dbus-daemon', 'at-spi2-registryd', 'openbox', 'xdotool'].map((name) => [name, find(name)])), missing = Object.keys(need).filter((name) => !need[name]);
    if (missing.length) return `${missing.join(', ')} missing. For these tests: apt-get install ${NEEDS}`;
    const room = new Room(), folder = room.#folder = mkdtempSync(join(tmpdir(), 'beeko-screen-')), bus = join(folder, 'bus');
    process.once('exit', () => room.close());
    mkdirSync(join(folder, 'config'));
    writeFileSync(join(folder, 'bus.conf'), `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path=${bus}</listen><auth>EXTERNAL</auth><policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>`);
    room.env = {
      PATH: process.env.PATH, HOME: folder, LANG: 'C.UTF-8', XDG_CONFIG_HOME: join(folder, 'config'), XDG_RUNTIME_DIR: folder, DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}`, AT_SPI_BUS_ADDRESS: `unix:path=${bus}`,
      GSETTINGS_BACKEND: 'memory', GDK_BACKEND: 'x11', NO_AT_BRIDGE: '0', ...(ROOT && { LD_LIBRARY_PATH: LIBS.join(':'), XDG_DATA_DIRS: `${ROOT}/usr/share:/usr/share`, GI_TYPELIB_PATH: LIBS.map((one) => `${one}/girepository-1.0`).join(':') }),
    };
    const screen = room.run(need.Xvfb, ['-displayfd', '3', '-screen', '0', '1280x800x24', '-nolisten', 'tcp', '-noreset'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
    const [number] = await Promise.race([new Promise((resolve) => { screen.stdio[3].once('data', (data) => resolve([String(data).trim()])); }), wait(20_000).then(() => [])]);
    if (!number) { room.close(); return 'Xvfb did not start'; }
    room.env.DISPLAY = `:${number}`;
    room.run(need['dbus-daemon'], [`--config-file=${join(folder, 'bus.conf')}`, '--nofork']);
    for (let i = 0; i < 200 && !isThere(bus); i++) await wait(50);
    room.run(need['at-spi2-registryd'], []);
    if (desktop) room.run(need.openbox, ['--config-file', [`${ROOT}/etc/xdg/openbox/rc.xml`, '/etc/xdg/openbox/rc.xml'].find(isThere) ?? '/dev/null']);
    room.xdotool = need.xdotool;
    await wait(500);
    const python = await room.#python();
    if (!python) { room.close(); return `Python with GTK 3 missing. For these tests: apt-get install ${NEEDS}`; }
    room.python = python;
    return room;
  }
  async #python() {
    for (const name of ['python3', 'python3.12', 'python3.13', 'python3.11']) {
      const path = find(name);
      if (path && await this.did(path, ['-c', 'import gi; gi.require_version("Gtk", "3.0"); from gi.repository import Gtk'])) return path;
    }
    return null;
  }
  run(path, args, { stdio = 'ignore', env = {} } = {}) {
    const child = spawn(path, args, { env: { ...this.env, ...env }, stdio });
    this.#children.add(child);
    child.on('error', () => {}).once('exit', () => this.#children.delete(child));
    return child;
  }
  did(path, args) { const child = this.run(path, args); return new Promise((resolve) => { child.once('exit', (code) => resolve(code === 0)).once('error', () => resolve(false)); }); }
  /** What a person does: hand('mousemove', '300', '200'). */
  hand(...args) { return this.did(this.xdotool, args); }
  /** Opens the small program. said: what it told, as one object that later words overwrite. */
  async program(name, kind = 'plain') {
    const child = this.run(this.python, [join(HERE, 'program.py'), name, kind], { stdio: ['pipe', 'pipe', process.env.BEEKO_TEST_TALK ? 'inherit' : 'ignore'] }), all = [];
    createInterface({ input: child.stdout }).on('line', (line) => all.push(JSON.parse(line)));
    const program = {
      child, all, pid: child.pid,
      /** The last thing it told about this, such as told('dark'). */
      told: (what) => all.findLast((one) => what in one)?.[what],
      tell: (line) => child.stdin.write(`${line}\n`),
      async until(test, ms = 10_000) { for (const end = Date.now() + ms; Date.now() < end; await wait(20)) { const found = all.findLast(test); if (found) return found; } throw new Error(`${name} did not say it. It said ${JSON.stringify(all.slice(-5))}`); },
      end: () => { if (child.exitCode !== null) return undefined; const gone = new Promise((resolve) => { child.once('exit', resolve); }); child.kill(); return gone; },
    };
    await program.until((one) => one.ready);
    return program;
  }
  close() { for (const child of this.#children) child.kill('SIGKILL'); this.#children.clear(); if (this.#folder) rmSync(this.#folder, { recursive: true, force: true }); this.#folder = null; }
}
