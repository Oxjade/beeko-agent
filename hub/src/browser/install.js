// The browser on this server: finds out what is missing before it can run, loads it after a yes, and takes it away again.
// As a service, Beeko talks to a browser that systemd starts for another user, see server/browser.sh. On a PC Beeko starts it itself.
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, open, rename, rm, statfs, symlink, unlink } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { called } from '../name.js';
import { unzip } from './unzip.js';
import versions from './versions.json' with { type: 'json' };

const MB = 1e6, NEEDS = 600, QUIET_MS = 60_000, START_MS = 30_000, PATIENCE_MS = 10_000, LOOK_MS = 5000, LOOKS = 360;
const NAME = 'chrome-headless-shell', CUT = 'The download was not complete. Try again.';
const SCRIPT = fileURLToPath(new URL('../../../server/browser.sh', import.meta.url));
/** What systemd and server/browser.sh make, or in a container compose.yaml. */
export const UNIT = { base: '/var/lib/beeko-browser', socket: '/run/beeko-browser.sock', guard: '/run/beeko-browser/guard.sock' };
export const CONTAINER = { ...UNIT, socket: '/run/beeko-browser/browser.sock' };

const DOCKER = { error: 'With Docker, the browser is a container of its own. Start it on the server:', line: 'docker compose --profile browser up -d' };

/** A sentence for the person. */
class Reason extends Error {}
const quoted = (text) => (/^[\w/.@:+-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`);

/** Asks whatever is behind this line for its version, and leaves the line flowing: a browser says nothing before it is asked again. @returns {Promise<boolean>} */
const answers = (from, to, over) => new Promise((resolve) => {
  let said = '';
  const all = [from, to, over].filter(Boolean), no = () => end(false), timer = setTimeout(no, START_MS);
  const hear = (part) => { said += part; if (said.includes('\0')) end(said.includes('HeadlessChrome')); };
  function end(is) { clearTimeout(timer); from.off('data', hear); for (const one of all) one.off('close', no); resolve(is); }
  for (const one of all) one.on('error', no).on('close', no);
  from.on('data', hear);
  to.write('{"id":1,"method":"Browser.getVersion"}\0');
});

export class Installer {
  #loading = null; #stop = null; #have = 0; #error = ''; #missing = null; #timer = null; #looks = 0;

  /**
   * @param {{ home: string, name?: string, changed?: () => void, release?: () => Promise<void>|void } & Record<string, any>} options
   *   home: BEEKO_HOME. changed: view() says something new. release: closes the open browser, before its program is swapped or deleted. The others are for tests
   */
  constructor({ home, name = '', changed = () => {}, release = () => {}, container = Boolean(process.env.BEEKO_CONTAINER), service = container || Boolean(process.env.BEEKO_SERVICE),
    unit = container ? CONTAINER : UNIT, versions: known = versions, system = process.platform, arch = process.arch, patience = PATIENCE_MS, pace = LOOK_MS, save = createWriteStream, free = async (folder) => { const { bavail, bsize } = await statfs(folder); return bavail * bsize; } }) {
    Object.assign(this, { name, changed, release, container, service, unit, system, patience, pace, save, free, base: service ? unit.base : join(home, 'browser') });
    this.version = known.version;
    this.source = system === 'linux' ? known[{ x64: 'linux64', arm64: 'linux-arm64' }[arch]] : undefined;
    this.#sweep();
  }

  get folder() { return join(this.base, 'program'); }
  /** The link "now" leads to the one that is used. */
  get path() { return join(this.folder, 'now', NAME); }
  get there() { return existsSync(this.path); }
  /** This Beeko knows a newer one than the one that is loaded. */
  get newer() { return this.there && !readlinkSync(join(this.folder, 'now')).startsWith(`${this.version}-`); }
  /** In MB, for the card. */
  get size() { return { load: Math.round((this.source?.size ?? 0) / MB), disk: Math.round((this.source?.unpacked ?? 0) / MB) }; }

  /** The fields of the message "browser" that are known here. */
  view() {
    if (this.#loading) return { state: 'loading', have: Math.floor(this.#have / MB), of: this.size.load };
    const error = this.#missing?.error || this.#error, line = this.#missing?.line;
    return { state: this.#missing ? 'old' : this.there ? 'ready' : 'none', ...(error && { error }), ...(line && { line }) };
  }

  /** Where the browser runs, and what it shares with Beeko. */
  place() {
    const files = join(this.base, 'files');
    return this.service ? { unit: true, socket: this.unit.socket, guard: this.unit.guard, files } : { unit: false, program: this.path, profile: join(this.base, 'profile'), files };
  }
  /** What Browser.start takes: a line on which a browser has already answered, or the path of the program. Throws when there is none. @returns {Promise<import('node:net').Socket|string>} */
  async program() {
    if (!this.service) return this.path;
    // systemd allows one browser at a time and drops a new line while the last one is still closing.
    for (const end = Date.now() + this.patience; ; await new Promise((resolve) => setTimeout(resolve, 300))) {
      const line = await this.#line(), began = Date.now();
      if (await answers(line, line)) return line;
      line.destroy();
      if (Date.now() > end || Date.now() - began > START_MS / 2) throw new Error('The browser did not start.');
    }
  }
  /** @returns {Promise<import('node:net').Socket>} */
  #line() { return new Promise((resolve, reject) => { const line = connect(this.unit.socket, () => { line.off('error', reject); resolve(line); }).once('error', reject); }); }

  // ---- What is missing ----

  /** Looks at everything again. prove: also starts the browser once, because it did not start just now. Never while one is open.
   *  As long as the person has to type something, it goes on looking by itself. */
  async look({ prove = false } = {}) {
    if (this.#loading) return this.view();
    const before = JSON.stringify(this.view()), start = prove || this.#missing?.start;
    clearTimeout(this.#timer);
    const missing = await this.#find() ?? (start && this.there ? await this.#prove() : null);
    if (this.#loading) return this.view();
    this.#missing = missing;
    if (JSON.stringify(this.view()) !== before) { this.#looks = 0; this.changed(); }
    this.#wait();
    return this.view();
  }
  /** Looks again in a moment, when there is a line to type. */
  #wait() {
    clearTimeout(this.#timer);
    if (this.#missing?.line && !this.#missing.log && this.#looks++ < LOOKS) this.#timer = setTimeout(() => this.look(), this.pace * (this.#missing.start ? 3 : 1)).unref(); // Starting it is work for a small server.
  }

  /** What stands in the way, or null. start: only starting it shows whether that is gone. log: the line explains, it does not help.
   *  @returns {Promise<{ error?: string, line?: string, start?: boolean, log?: boolean }|null>} */
  async #find() {
    const { service, container, unit } = this;
    if (!this.source) return { error: this.system === 'linux' ? 'There is no browser for this kind of processor. Searching and reading still work.' : 'The browser runs only on Linux so far. Searching and reading still work.' };
    if (container) return existsSync(unit.socket) ? null : DOCKER;
    if (service && !(existsSync(unit.socket) && this.#shares() && this.#mayStart())) return { line: 'sudo beeko browser' };
    if (this.there && (await this.#lost()).length) return { line: service ? 'sudo beeko browser' : this.#onPc() };
    return null;
  }
  /** Beeko reads what the browser loaded because it is in the group of the browser. A service learns of a new group only when it starts again. */
  #shares() { try { return process.getgroups().includes(statSync(join(this.base, 'files')).gid); } catch { return false; } }
  /** Ubuntu since 23.10 lets only programs it knows build a sandbox. browser.sh makes the browser known. */
  #mayStart() { try { return readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() !== '1' || existsSync('/etc/apparmor.d/beeko-browser'); } catch { return true; } }
  /** Files of the system that the program needs and does not find. */
  #lost() { return new Promise((resolve) => execFile('ldd', [this.path], { timeout: 10_000 }, (_, out) => resolve([...String(out).matchAll(/^\s*(\S+) => not found/gm)].map(([, name]) => name)))); }
  #onPc() { return existsSync(SCRIPT) ? `sudo sh ${quoted(SCRIPT)} --pc ${quoted(this.base)}` : undefined; }

  /** Starts it once and asks for its version. What only looks fine is not ready. */
  async #prove() {
    if (this.service) {
      let gone = false;
      const line = await this.program().catch((error) => { gone = error.code === 'ECONNREFUSED'; return null; });
      line?.destroy();
      if (line) return null;
      if (gone && this.container) return { ...DOCKER, start: true }; // It ended without a chance to take its socket away.
      const log = this.container ? 'docker compose logs --tail 20 browser' : `sudo journalctl -n 20 -u 'beeko-browser@*'`;
      return { start: true, log: true, error: `The browser is loaded, but it does not start on ${called(this.name)}. This line shows why:`, line: log };
    }
    const profile = await mkdtemp(join(tmpdir(), 'beeko-browser-')), child = spawn(this.path, ['--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    let said = '';
    child.stderr.on('data', (part) => { said = (said + part).slice(-20_000); });
    const over = new Promise((resolve) => { child.stderr.on('close', resolve); child.on('error', resolve); }), fine = await answers(child.stdio[4], child.stdio[3], child);
    child.kill('SIGKILL');
    await Promise.race([over, new Promise((resolve) => setTimeout(resolve, 5000))]); // Its last words say why it does not start.
    for (const pipe of child.stdio) pipe?.destroy();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    if (fine) return null;
    if (/No usable sandbox/.test(said)) return { start: true, error: `${called(this.name, true)} does not let the browser build its sandbox. This line allows it, for this browser only:`, line: this.#onPc() };
    return { start: true, error: `The browser is loaded, but it does not start on ${called(this.name)}. ${said.split('\n').filter((line) => /FATAL|ERROR|error/.test(line)).at(-1)?.replace(/^\[.*?\]\s*/, '').slice(0, 300) ?? ''}`.trim() };
  }

  // ---- Loading ----

  /** Loads the browser and puts it in the place of the old one. Never throws: what comes back is view(). */
  load() {
    if (this.#loading) return this.#loading;
    this.#stop = new AbortController(); this.#have = 0; this.#error = '';
    this.#loading = this.#load(this.#stop.signal).catch((error) => { if (!this.#stop.signal.aborted) this.#error = this.#why(error); })
      .then(() => { this.#loading = null; this.#looks = 0; this.#wait(); this.changed(); return this.view(); });
    this.changed();
    return this.#loading;
  }
  stop() { this.#stop?.abort(); }

  #why(error) {
    const atlas = called(this.name, true);
    if (error instanceof Reason) return error.message;
    if (error.code === 'ENOSPC') return `The disk of ${called(this.name)} is full, so nothing was changed. The browser needs ${NEEDS} MB.`;
    if (['EACCES', 'EPERM', 'EROFS'].includes(error.code)) return `Beeko may not write into ${this.folder} on ${called(this.name)}. Nothing was changed.`;
    if (error.cause?.code && !this.#have) return `${atlas} cannot reach ${new URL(this.source.url).hostname}. Check its connection and try again.`;
    return CUT;
  }

  async #load(signal) {
    if ((this.#missing = await this.#find())) return;
    if (!this.service) for (const name of ['', 'program', 'profile', 'files']) await mkdir(join(this.base, name), { recursive: true, mode: 0o700 });
    const free = Math.floor(await this.free(this.folder) / MB);
    if (free < NEEDS) throw new Reason(`${called(this.name, true)} has ${free} MB of disk free, and the browser needs ${NEEDS}.`);
    const work = await mkdtemp(join(this.folder, '.new-')), dir = `${this.version}-${randomBytes(4).toString('hex')}`;
    try {
      await this.#fetch(join(work, 'zip'), signal);
      await unzip(join(work, 'zip'), join(work, 'out'), { limit: this.source.unpacked, signal, save: this.save });
      // Everything in the zip lies in one folder.
      const inside = readdirSync(join(work, 'out'));
      if (inside.length !== 1 || !existsSync(join(work, 'out', inside[0], NAME))) throw new Error('This zip holds something else.');
      await rename(join(work, 'out', inside[0]), join(this.folder, dir));
      const old = this.there ? readlinkSync(join(this.folder, 'now')) : '';
      await this.release();
      await this.#use(dir);
      const wrong = await this.#find() ?? await this.#prove();
      if (wrong && old) { // The one from before ran, so it goes on.
        await this.#use(old);
        throw new Reason(`The new browser does not start on ${called(this.name)}, so the one from before stays.`);
      }
      this.#missing = wrong;
    } finally {
      await rm(work, { recursive: true, force: true });
      this.#sweep();
    }
  }

  async #fetch(path, signal) {
    const { url, size, sha256 } = this.source, sum = createHash('sha256'), quiet = new AbortController();
    let timer, told = 0;
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), QUIET_MS); };
    const file = await open(path, 'wx', 0o600);
    try {
      wait();
      const answer = await fetch(url, { signal: AbortSignal.any([signal, quiet.signal]), redirect: 'error' });
      if (!answer.ok) throw new Reason(`${new URL(url).hostname} answered with ${answer.status} instead of the browser. Try again later.`);
      for await (const part of answer.body) {
        wait();
        this.#have += part.length;
        if (this.#have > size) throw new Reason(CUT);
        sum.update(part);
        await file.writeFile(part);
        if (Date.now() - told > 500) { told = Date.now(); this.changed(); }
      }
      if (this.#have !== size || sum.digest('hex') !== sha256) throw new Reason(CUT);
    } finally { clearTimeout(timer); await file.close(); }
  }

  /** Renaming a link happens at once: there is always a whole browser behind "now". */
  async #use(dir) {
    const next = join(this.folder, '.now');
    await rm(next, { force: true });
    await symlink(dir, next);
    await rename(next, join(this.folder, 'now'));
  }

  /** Deletes everything that "now" does not lead to: what an interrupted load left, and the browser from before. */
  #sweep() {
    let now = '';
    try { now = readlinkSync(join(this.folder, 'now')); } catch { /* None is loaded. */ }
    try { for (const name of readdirSync(this.folder)) if (name !== now && /^(\.new-|\.now$|\d[\d.]*-[\da-f]{8}$)/.test(name)) rmSync(join(this.folder, name), { recursive: true, force: true }); } catch { /* Nothing is here yet. */ }
  }

  /** Takes the browser away, and with it everything the sites had left in it. */
  async remove() {
    this.stop();
    await this.#loading;
    await this.release();
    await unlink(join(this.folder, 'now')).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    this.#sweep();
    this.#error = '';
    // The profile belongs to another user. start.sh empties it when it is asked for a browser and there is none.
    if (this.service) await this.#line().then((line) => new Promise((resolve) => { const timer = setTimeout(() => line.destroy(), 10_000); line.on('error', () => {}).on('close', () => { clearTimeout(timer); resolve(null); }).resume(); }), () => {});
    else for (const name of ['profile', 'files']) await rm(join(this.base, name), { recursive: true, force: true });
    await this.look();
    this.changed();
  }

  close() { clearTimeout(this.#timer); this.stop(); }
}
