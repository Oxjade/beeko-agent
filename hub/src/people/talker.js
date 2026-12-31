// The ear and the mouth of a call. Both are processes that start when a call is allowed and end after it, so they cost nothing the rest of the day.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromLaw, toLaw } from './sound.js';

const NONE = new Int16Array(0);
/** No keys of the engine go into these processes. Windows needs the first and the last. */
const env = () => { const { SystemRoot, PATH, TEMP } = process.env; return Object.fromEntries(Object.entries({ SystemRoot, PATH, TEMP }).filter(([, value]) => value)); };
/** A process with its last words, for the log. */
function begin(file, options, what, start) {
  const child = start(file, [JSON.stringify(options)], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: env(), execArgv: ['--max-old-space-size=128'] }); let last = '';
  child.stderr?.on('data', (data) => { last = `${last}${data}`.slice(-2000); });
  const ready = new Promise((resolve, reject) => { child.once('message', resolve); child.once('exit', () => reject(new Error(`${what} could not start.`))); child.once('error', reject); });
  ready.catch(() => {}); // Whoever waits for it hears of it. When nobody does, it must not end the engine.
  child.on('error', () => {}); child.why = () => /^.*error.*$/im.exec(last)?.[0].trim().slice(0, 200) ?? '';
  return { child, ready };
}

export class Ear {
  #child; #on = null; #turn = 0; #ended = false;
  /** @param {{ file: string, options: { folder: string, library: string }, start?: typeof fork }} place the program that listens, and what it needs */
  constructor({ file, options, start = fork }) {
    const { child, ready } = begin(file, options, 'The ear', start); this.#child = child; this.ready = ready;
    child.on('message', (message) => this.#heard(message));
    child.on('exit', () => { this.dead = true; if (!this.#ended) { console.error('The ear of a call stopped:', child.why() || 'it gave no reason'); this.#on?.broken?.(); } });
  }
  #send(message) { if (this.#child.connected) this.#child.send(message, () => {}); }
  #open() { this.#send({ do: 'open', id: ++this.#turn }); }
  #heard({ is, id, text, still, waited }) {
    if (!this.#on || id !== this.#turn) return;
    if (is === 'began') this.#on.began(); else if (is === 'words') this.#on.words?.(text, still);
    else if (is === 'heard' || is === 'nothing') { const on = this.#on; this.#open(); is === 'heard' ? on.heard(text, waited) : on.nothing(); }
  }
  /** Listens without a pause: after each turn the next one begins at once. on: { began, words(text, still), heard(text, waited), nothing, broken }. still: they are quiet at this moment, so this may be all. waited: seconds of silence before it counted as over */
  listen(on) {
    this.#on = on; this.#open(); if (this.dead) queueMicrotask(() => this.#on?.broken?.());
    return { sound: (pcm) => this.#send({ do: 'sound', id: this.#turn, pcm }), close: () => { this.#on = null; this.#send({ do: 'close', id: this.#turn }); } };
  }
  end() { this.#ended = true; this.#on = null; this.#child.kill(); }
  get pid() { return this.#child.pid; }
}

export class Voice {
  #child; #count = 0; #jobs = new Map(); #made = new Map(); #later = new Map(); #ids = new Map(); #ended = false;
  /** @param {{ file: string, options: any, folder?: string, start?: typeof fork }} place folder: where the fixed sentences stay from call to call, 8 kB for a second */
  constructor({ file, options, folder, start = fork }) {
    this.folder = folder; if (folder) mkdirSync(folder, { recursive: true, mode: 0o700 }); this.kind = JSON.stringify(options);
    const { child, ready } = begin(file, options, 'The voice', start); this.#child = child; this.ready = ready; this.times = [];
    child.on('message', ({ is, id, pcm, took, long }) => { if (is !== 'sound') return; this.times.push({ took, long }); this.#jobs.get(id)?.(pcm); this.#jobs.delete(id); });
    child.on('exit', () => { this.dead = true; if (!this.#ended) console.error('The voice of a call stopped:', child.why() || 'it gave no reason'); for (const end of this.#jobs.values()) end(NONE); this.#jobs.clear(); });
  }
  #send(message) { if (this.#child.connected) this.#child.send(message, () => {}); }
  /** The sound of this sentence, empty when it could not be made. Made once: what is said again, or was prepared while it rang, is there at once.
   *  quick: something waits for it now. later: made in advance, whenever nobody speaks. keep: a fixed sentence, the same in every call. */
  say(text, { quick = false, keep = false, later = false } = {}) {
    const place = keep && this.folder && join(this.folder, `${createHash('sha256').update(`${this.kind}\0${text}`).digest('hex').slice(0, 32)}.law`);
    if (place && !this.#made.has(text) && existsSync(place)) this.#made.set(text, Promise.resolve(fromLaw(readFileSync(place))));
    if (!this.#made.has(text)) this.#made.set(text, this.#make(text, { quick, later }).then((pcm) => { if (place && pcm.length) try { writeFileSync(place, toLaw(pcm), { mode: 0o600 }); } catch { /* Then it is made again. */ } return pcm; }));
    else if (!later && this.#later.has(text)) this.#send({ do: 'now', id: this.#later.get(text) }); // Now it is needed.
    if (!later) this.#later.delete(text);
    return this.#made.get(text);
  }
  #make(text, { quick, later }) {
    if (!this.#child.connected) return Promise.resolve(NONE);
    const id = ++this.#count; this.#ids.set(text, id); if (later) this.#later.set(text, id);
    return new Promise((resolve) => { this.#jobs.set(id, resolve); this.#send({ do: 'say', id, text, quick, later }); });
  }
  /** Made in advance for an answer that is not wanted any more. */
  forget(text) {
    const id = this.#ids.get(text), waits = this.#jobs.get(id); if (!waits) return;
    this.#send({ do: 'drop', id }); this.#jobs.delete(id); this.#made.delete(text); this.#ids.delete(text); waits(NONE);
  }
  /** While the other side speaks, nothing is made in advance. */
  rest(on) { this.#send({ do: 'rest', on }); }
  end() { this.#ended = true; this.#child.kill(); }
  get pid() { return this.#child.pid; }
}
