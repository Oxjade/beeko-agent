// Speaks the debugging protocol of Chromium over two pipes or one socket: there is no port that another program on the server could open.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

const MOST = 64 * 1024 ** 2;
/** What the browser gets of the environment. The hub's own may hold keys. */
const PASSED = ['PATH', 'LANG', 'LC_ALL', 'SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramData'];

export class Cdp extends EventEmitter {
  #id = 0; #waiting = new Map(); #parts = []; #size = 0; #over = false; #out; #stop;
  /** The last lines the program wrote about itself. For the log, never for the person or the AI. */ errors = '';
  /** Done when all of these lines are here. That can be a moment after the end of the program. @type {Promise<unknown>} */ said = Promise.resolve();

  /** @param {string|import('node:net').Socket} program  a path, or an open socket behind which a service has already started the browser
   *  @param {string[]} flags @param {Record<string, string>} [env] */
  constructor(program, flags = [], env = {}) {
    super();
    this.setMaxListeners(0);
    this.gone = new Promise((done) => this.once('gone', done));
    if (typeof program !== 'string') {
      this.#out = program;
      this.#stop = () => program.destroy();
      program.on('error', (error) => { this.errors += error.message; }).on('close', () => this.#ended()).on('data', (data) => this.#read(data));
      return;
    }
    const passed = Object.fromEntries(PASSED.filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
    // A group of its own, so that nothing of it stays when it has to be killed.
    const group = process.platform !== 'win32';
    const child = spawn(program, ['--remote-debugging-pipe', ...flags], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], env: { ...passed, ...env }, detached: group });
    this.pid = child.pid;
    this.#out = child.stdio[3];
    this.#stop = () => { try { if (group) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch {} };
    child.on('error', (error) => { this.errors += error.message; this.#ended(); });
    child.on('exit', () => { this.#stop(); this.#ended(); });
    this.said = new Promise((done) => child.once('close', done));
    child.stderr.on('data', (data) => { this.errors = (this.errors + data).slice(-4000); });
    child.stdio[3].on('error', () => {});
    child.stdio[4].on('error', () => {}).on('data', (data) => this.#read(data));
  }

  #read(data) {
    let from = 0;
    for (let end; (end = data.indexOf(0, from)) >= 0; from = end + 1) {
      this.#parts.push(data.subarray(from, end));
      let message;
      try { message = JSON.parse(Buffer.concat(this.#parts).toString()); } catch { return this.kill(); } // Only a browser that somebody has broken into sends something else.
      [this.#parts, this.#size] = [[], 0];
      if (message.id) {
        const waits = this.#waiting.get(message.id);
        this.#waiting.delete(message.id);
        if (message.error) waits?.fail(new Error(message.error.message)); else waits?.done(message.result);
      } else this.emit('event', message);
    }
    if (from === data.length) return;
    this.#parts.push(data.subarray(from));
    this.#size += data.length - from;
    if (this.#size > MOST) this.kill();
  }
  #ended() {
    if (this.#over) return;
    this.#over = true;
    this.drop();
    this.emit('gone');
  }

  /** @returns {Promise<any>} */
  call(method, params = {}, sessionId) {
    if (this.#over) return Promise.reject(new Error('The browser stopped.'));
    const id = ++this.#id;
    return new Promise((done, fail) => {
      this.#waiting.set(id, { done, fail, sessionId });
      this.#out.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }
  /** Nobody answers any more: one page is gone, or without an id all of it. */
  drop(sessionId, why = 'The browser stopped.') {
    for (const [id, waits] of this.#waiting) if (!sessionId || waits.sessionId === sessionId) { this.#waiting.delete(id); waits.fail(new Error(why)); }
  }
  /** Ends it at once, with every process that belongs to it. */
  kill() { this.#stop(); }
}
