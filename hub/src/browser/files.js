// Files that the browser loads, and files that it hands in. The folder is the only one that Beeko shares with the browser, and it is empty before and after.
// Whoever breaks into the browser can put anything there, so nothing in it is trusted: no link is followed, and only ordinary files are copied out.
import { constants } from 'node:fs';
import { chmod, copyFile, mkdir, open, rm } from 'node:fs/promises';
import { rmSync, readdirSync, statfsSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { basename, extname, isAbsolute, join } from 'node:path';
import { randomId } from '../../../shared/protocol.js';
import { PlainError } from '../checks.js';

const MB = 1024 ** 2;
const MOST = 50 * MB, ALL = 200 * MB;
const STEP = 5, JOB = 20;        // so many files may come after one step, and in one job
const BEGINS_MS = 3000;

/** A name that is only a name, on every system. A site chooses it, so it can hold anything. */
export function cleanName(given) {
  const name = basename(String(given).normalize('NFC').replaceAll('\\', '/')).replace(/[\p{C}<>:"/|?*]/gu, '').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
  const end = extname(name).slice(0, 12), start = name.slice(0, name.length - extname(name).length).slice(0, 80);
  if (!start) return `file${end}`;
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(start) ? `_${start}${end}` : start + end;
}

export class Files extends EventEmitter {
  #cdp; #loading = new Map(); #ready = []; #sum = 0; #owner = null; #step = 0; #job = 0; #begun = 0; #wake = new Set();
  /** @param {string} folder shared with the browser @param {string} into where a finished file goes, such as ~/Beeko/Downloads @param {{ most?: number, all?: number }} [limits] in bytes */
  constructor(folder, into, { most = MOST, all = ALL } = {}) {
    super();
    if (!isAbsolute(folder) || !isAbsolute(into)) throw new Error('Both folders must be full paths.');
    Object.assign(this, { folder, into, most, all });
  }
  /** Called by Browser.start. */
  async start(cdp) {
    this.#cdp = cdp;
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    this.#empty();
    cdp.on('event', ({ method, params }) => {
      if (method === 'Browser.downloadWillBegin') this.#begins(params);
      if (method === 'Browser.downloadProgress') this.#goes(params);
    });
    await cdp.call('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: this.folder, eventsEnabled: true });
  }
  #empty() { try { for (const name of readdirSync(this.folder)) rmSync(join(this.folder, name), { recursive: true, force: true }); } catch {} }
  /** Called when the browser is closed. */
  end() { for (const guid of this.#loading.keys()) this.#over(guid, { error: 'The browser closed before it was complete.' }); this.#empty(); }

  // ---- Loading ----

  /** Called before each step. What begins to load from now on came after it, and belongs to this job. */
  belongs(owner) { if (this.#owner !== owner) this.#job = 0; this.#owner = owner; this.#step = 0; }
  #begins({ guid, url, suggestedFilename }) {
    const file = { id: randomId(), name: cleanName(suggestedFilename), site: URL.parse(url)?.host || URL.parse(url.replace(/^blob:/, ''))?.host || '', size: 0, owner: this.#owner };
    this.#begun++;
    for (const wake of this.#wake) wake();
    if (this.#owner && (++this.#step > STEP || ++this.#job > JOB)) {
      this.#cancel(guid);
      if (this.#step === STEP + 1 || this.#job === JOB + 1) this.#ready.push({ ...file, error: 'The site gave more files than Beeko takes at once, so the rest was stopped.' });
      return;
    }
    this.#loading.set(guid, file);
  }
  get begun() { return this.#begun; }
  /** Chromium says that an address is a file a moment before the file begins. Waits until more files have begun than there were. */
  came(before) {
    return new Promise((done) => {
      const end = () => { clearTimeout(timer); this.#wake.delete(end); done(); }, timer = setTimeout(end, BEGINS_MS);
      if (this.#begun > before) end(); else this.#wake.add(end);
    });
  }
  #goes({ guid, totalBytes, receivedBytes, state }) {
    const file = this.#loading.get(guid);
    if (!file) return void (state === 'inProgress' && this.#cancel(guid));
    this.#sum += Math.max(0, receivedBytes - file.size);
    file.size = Math.max(file.size, receivedBytes);
    const large = Math.max(totalBytes, receivedBytes) > this.most, full = this.#sum > this.all;
    if (large) this.#sum -= Math.max(0, file.size - this.most); // What a fast site sent before it could be stopped is not kept, so it must not use up the room of the files after it.
    if (large || full) { this.#cancel(guid); return this.#over(guid, { error: large ? `It is larger than ${Math.round(this.most / MB)} MB, so Beeko stopped it.` : `Together these files are larger than ${Math.round(this.all / MB)} MB, so Beeko stopped it.` }); }
    if (state === 'canceled') return this.#over(guid, { error: this.#isFull() ? 'There is no room left on the disk.' : 'The site stopped it.' });
    if (state === 'completed') this.#keep(guid, file).then((kept) => this.#over(guid, kept), () => this.#over(guid, { error: 'It could not be saved.' }));
  }
  /** The browser says the same when it could not write a file as when the site broke it off. */
  #isFull() { try { const { bavail, bsize } = statfsSync(this.folder); return bavail * bsize < 10 * MB; } catch { return false; } }
  #cancel(guid) { this.#cdp.call('Browser.cancelDownload', { guid }).catch(() => {}).then(() => rm(join(this.folder, basename(guid)), { force: true })).catch(() => {}); }
  #over(guid, result) {
    const file = this.#loading.get(guid);
    if (!this.#loading.delete(guid)) return;
    const done = { ...file, ...result };
    this.#ready.push(done);
    this.emit('file', done);
  }
  /** Out of the shared folder, into Beeko's own. */
  async #keep(guid, { name }) {
    if (!/^[\w-]{8,64}$/.test(guid)) throw new Error('This is no file of a download.');
    const from = join(this.folder, guid), handle = await open(from, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.nlink !== 1 || info.size > this.most) throw new Error('This is no ordinary file.');
      await mkdir(this.into, { recursive: true, mode: 0o700 });
      const { path, target } = await this.#place(name);
      try {
        const part = Buffer.alloc(Math.min(info.size, MB) || 1);
        let size = 0;
        for (let read; (read = (await handle.read(part, 0, part.length, size)).bytesRead);) { size += read; if (size > this.most) throw new Error('It grew.'); await target.writeFile(part.subarray(0, read)); }
        return { name: basename(path), path, size };
      } catch (error) { await rm(path, { force: true }); throw error; } finally { await target.close(); }
    } finally { await handle.close(); await rm(from, { force: true }); }
  }
  /** A new file: invoice.pdf, then "invoice (2).pdf". It is never one that is there already. */
  async #place(name) {
    const end = extname(name), start = name.slice(0, name.length - end.length);
    for (let count = 1; ; count++) {
      const path = join(this.into, count === 1 ? name : `${start} (${count})${end}`);
      try { return { path, target: await open(path, 'wx', 0o600) }; } catch (error) { if (error.code !== 'EEXIST' || count > 999) throw error; }
    }
  }
  /** Waits for what is still loading, at most this long. @returns {Promise<boolean>} whether all of it is over */
  async settled(ms = 30_000) {
    for (const end = performance.now() + ms; this.#loading.size && performance.now() < end;) await new Promise((done) => setTimeout(done, 50));
    return !this.#loading.size;
  }
  /** What came since the last time: { id, name, size, site, owner, path } or { id, name, size, site, owner, error }. */
  take() { return this.#ready.splice(0); }

  // ---- Handing in ----

  /** A copy that the browser can read, under the same name, because the site gets to see it. Whether the file may be given at all is decided before. @param {string} path @returns {Promise<string>} */
  async lend(path) {
    const folder = join(this.folder, randomId()), copy = join(folder, basename(path));
    await mkdir(folder, { mode: 0o750 });
    try { await copyFile(path, copy, constants.COPYFILE_EXCL); } catch (error) { throw new PlainError(error.code === 'ENOENT' ? 'That file is not there.' : 'That file could not be read.'); }
    // The group comes from the shared folder. These two lines let the browser in and nobody else.
    await chmod(copy, 0o640);
    await chmod(folder, 0o750);
    return copy;
  }
}
