// Beeko's mouth in the hub: starts the speaking process, gives it one piece after the other, throws away what is no longer wanted,
// and notices when it fails, is too slow for a conversation, or when the server needs its memory. The process is there while somebody talks and gone when nobody does.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soundOf, work } from '../../../shared/voices.js';
import { freeMemory } from './free-memory.js';

const CHILD = fileURLToPath(new URL('./mouth-child.js', import.meta.url)), MB = 1024 * 1024;
const IDLE = 5 * 60_000;                     // Without work so long, the process ends and gives its memory back.
const LOADING = 30_000;                      // From a cold disk it took 7 seconds.
const stuck = ({ text }) => 8_000 + 150 * text.length; // More than this for one piece is not slow, it hangs.
const CRASHES = 3, WHILE = 10 * 60_000;      // So many times within so long, and the phone speaks itself.
const FINE = 8, FAST = 5;                    // Rounds the voice works on a piece. The phone asks for the quick ones when little sound is waiting.
export const TOO_SLOW = 1.4; const SLOW_FOR = 10 * 60_000; // Seconds of work for one second of speech, in the shortest pieces the phone asks for. Below 1 there are no gaps, up to 1.4 short ones,
                                             // and another voice in the middle of an answer is worse than those. After ten minutes it is tried again: a busy server may be free by then.
export const NEED = 700 * MB, KEEP = 200 * MB; // Free memory before the voice is loaded, and what always stays free for everything else.
const LEFT = 1000;                           // Milliseconds. When a piece nobody wants needs longer than this to end, starting again is quicker.
const should = (seconds, steps) => work(seconds, steps !== FINE), SHORT = 0.68; // SHORT: seconds of work for one second of sound, in a piece of 28 letters. The factor for this server is learned.

export class Mouth {
  #child = null; #ready = null; #up = false; #now = null; #queue = []; #idle; #watch; #look; #crashes = []; #last = []; #slowAt = -Infinity; #k = 1;
  /** onsound({ id, rate, pcm, took }) for each piece, in order. onfail(ids, why) when they will not come: 'memory', 'broken', 'closed', 'empty' or what the process said.
   *  onended(why, gaveUp) when the process ended by itself. gaveUp: it did so too often, so it is not started again for a while.
   *  start: how the process is started, fork() or something of the same shape. free: bytes of memory that are free now. */
  constructor({ folder, threads = 1, onsound = () => {}, onfail = () => {}, onended = () => {}, child = CHILD, start = fork, free = freeMemory, now = Date.now }) { Object.assign(this, { folder, threads, onsound, onfail, onended, file: child, start, free, now }); }

  /** Call it when somebody is about to listen. Resolves to true when it can speak. */
  wake() {
    if (this.#child || this.broken) return this.#ready ?? Promise.resolve(false);
    if (this.free() < NEED) return Promise.resolve(false); // Asked again each time, so this is never for good.
    const { SystemRoot, TEMP, PATH } = process.env, env = Object.fromEntries(Object.entries({ SystemRoot, TEMP, PATH }).filter(([, v]) => v)); // No keys. Windows needs these.
    const child = this.#child = this.start(this.file, [JSON.stringify({ folder: this.folder, threads: this.threads })],
      { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env, execArgv: ['--max-old-space-size=128'] });
    let last = '';
    child.stderr?.on('data', (data) => { last = (last + data).slice(0, 4000); });
    this.#ready = new Promise((good) => { child.once('message', () => { if (child === this.#child) { this.#up = true; this.#guard(0); this.#next(); } good(true); }); child.once('exit', () => good(false)); });
    child.on('message', (message) => { if (child === this.#child && message.is === 'sound') this.#came(message); });
    child.on('error', () => {});
    child.on('exit', () => { if (child === this.#child) { this.#child = this.#ready = null; this.#up = false; this.#failed(/^.*error.*$/im.exec(last)?.[0].trim().slice(0, 200) ?? 'ended'); } });
    this.#guard(LOADING); this.#rest();
    clearInterval(this.#look); this.#look = setInterval(() => this.#room(), 5000); this.#look.unref();
    return this.#ready;
  }
  /** piece: { id, text, lang, place, speed, gain, first? }. first: nothing much waits to be heard, so it is made in fewer rounds and comes sooner. */
  say(piece) {
    if (this.#now?.dropped && this.#left() > LEFT) this.#end(); // Nobody wants what is in work, and it would keep the next answer waiting.
    this.#queue.push(piece); this.#next();
  }
  /** Nothing more of what was asked comes out. The piece in work goes on and is thrown away, unless something new is asked for before it is done. */
  stop() { this.#queue = []; if (this.#now) this.#now.dropped = true; }
  /** Ends the process, and what was asked for does not come. Resolves when it is gone, because on Windows its files cannot be deleted before that. */
  close(why = 'closed') {
    const now = this.#now, ids = [...(now && !now.dropped ? [now.id] : []), ...this.#queue.map(({ id }) => id)];
    this.#queue = []; const gone = this.#end(); if (ids.length) this.onfail(ids, why); return gone;
  }

  get broken() { const since = this.now() - WHILE; this.#crashes = this.#crashes.filter((at) => at > since); return this.#crashes.length >= CRASHES; }
  get busy() { return Boolean(this.#now) || this.#queue.length > 0; }
  /** Then the phone's own voice speaks. */
  get slow() { return this.now() - this.#slowAt < SLOW_FOR; }
  /** Seconds of work for one second of speech, over the last pieces. How long a piece with so much sound should take is known, so a short one counts as fairly as a long one, and Japanese as fairly as English. */
  get pace() { const sum = (key) => this.#last.reduce((all, one) => all + one[key], 0); return SHORT * sum('took') / sum('should'); }
  /** Too little memory at this moment to begin. */
  get short() { return !this.#child && this.free() < NEED; }
  get pid() { return this.#child?.pid; }

  /** Can this server keep up? Seconds of work for one second of speech, over all of these sentences together. */
  async test(sentences, voice) {
    const { onsound, onfail } = this; this.#last = [];
    try {
      if (!await this.wake()) return { good: false, why: this.short ? 'memory' : 'failed' };
      for (const [i, text] of sentences.entries()) await new Promise((good, bad) => { const id = -1 - i; this.onsound = (s) => (s.id === id ? good() : onsound(s)); this.onfail = (ids, why) => (ids.includes(id) ? bad(new Error(why)) : onfail(ids, why)); this.say({ ...voice, id, text }); });
    } catch (error) { return { good: false, why: error.message }; } finally { Object.assign(this, { onsound, onfail }); }
    const { pace } = this; return { good: pace <= TOO_SLOW, pace };
  }

  #next() {
    if (this.#now || !this.#queue.length) return;
    const no = this.broken ? 'broken' : this.short ? 'memory' : ''; if (no) { const ids = this.#queue.map(({ id }) => id); this.#queue = []; this.onfail(ids, no); return; }
    if (!this.#up) return void this.wake(); // It comes back here when the voice is loaded.
    const now = this.#now = { ...this.#queue.shift(), at: this.now() }; now.steps = now.first ? FAST : FINE;
    clearTimeout(this.#idle); this.#guard(stuck(now));
    this.#child.send({ do: 'say', ...now }, () => {}); // The process may have ended a moment ago. Its exit is what counts.
  }
  /** Milliseconds the piece in work still needs, as far as can be told. */
  #left() { const { text, lang, speed = 1, steps, at } = this.#now; return should(soundOf(text.length, { lang, speed }), steps) * this.#k * 1000 - (this.now() - at); }
  #came({ id, rate, pcm, took }) {
    this.#guard(0);
    const now = this.#now; this.#now = null;
    if (now && pcm.length) {
      const fair = should(pcm.length / rate, now.steps); this.#k += (Math.min(4, Math.max(0.3, took / fair)) - this.#k) * 0.3;
      this.#last = [...this.#last, { took, should: fair }].slice(-5); if (this.#last.length === 5 && this.pace > TOO_SLOW) { this.#slowAt = this.now(); this.#last = []; }
    }
    if (now && !now.dropped) { if (pcm.length) this.onsound({ id, rate, pcm, took }); else this.onfail([id], 'empty'); }
    this.#rest(); this.#room(); this.#next();
  }
  /** Something else on the server needs the memory: the voice goes, and what was asked for is said by the phone. */
  #room() { if (this.#child && this.free() < KEEP) void this.close('memory'); }
  #end() {
    const child = this.#child; this.#child = this.#ready = this.#now = null; this.#up = false; clearTimeout(this.#idle); clearInterval(this.#look); this.#guard(0);
    if (!child) return Promise.resolve();
    return new Promise((gone) => { child.once('exit', () => gone()); child.kill('SIGKILL'); });
  }
  #failed(why) {
    this.#guard(0); this.#crashes.push(this.now());
    const now = this.#now ?? this.#queue.shift(); this.#now = null; // While it was loading nothing was in work yet, so the first that waits is told.
    if (now && !now.dropped) this.onfail([now.id], why);
    this.#next(); this.onended(why, this.broken);
  }
  #guard(ms) { clearTimeout(this.#watch); if (ms) { const child = this.#child; this.#watch = setTimeout(() => child?.kill('SIGKILL'), ms); this.#watch.unref(); } }
  #rest() { clearTimeout(this.#idle); this.#idle = setTimeout(() => { if (this.busy) return; void this.close(); this.#last = []; }, IDLE); this.#idle.unref(); }
}
