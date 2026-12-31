// How far Beeko's own voice is on this server, as the page "Voice" shows it. The loading itself is in voice/pack.js, the speaking in voice/mouth.js.
import { lost, whyNot } from '../../shared/voices.js';
import { TOO_SLOW } from './voice/mouth.js';

/** More work than this for one second of speech leaves gaps. */
export { TOO_SLOW };
const PACE = 500, HOUR = 3_600_000, REST = 10 * 60_000; // Milliseconds between two messages to the phones, before a slow server is tried again, and before a speaking program that kept stopping is.
const HELD = ['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'];

/** pack   { keeps: true when a download goes on where it stopped, size, there(), damaged(): names of files that are not whole, load(onpart, signal), remove(),
 *           whyNot(): null | { why }: for good. whyNotLoad(): null | { why, mb }: only before loading, never while the voice is there, because then it would count itself }.
 *         load() fails with an error whose kind is in lost
 *  speak  says a few sentences and gives { pace } (seconds of work for one second of speech) or { why: 'memory' } when there is no room at this moment. Its signal ends it
 *  quit   ends the speaking process and resolves when it is gone. ready(yes) is told when the voice may be used and when it may not
 *  tell   sends the new state to all phones
 *  cut    Beeko ended while the voice was being loaded
 *  took   what speak() gave the last time, if it was kept. keep(took) keeps it. It may fail, for example when the disk is full */
export class VoiceFile {
  #state = 'none'; #got = 0; #error = ''; #weak = ''; #later = ''; #again = false; #broke = null; #took; #tried = 0; #stop = null; #told = 0; #was = null;
  constructor({ pack, speak, quit = async () => {}, ready = () => {}, tell = () => {}, cut = false, took, keep = () => {}, now = Date.now }) {
    Object.assign(this, { pack, speak, quit, onready: ready, tell, keep, now });
    if (pack.there()) this.#state = 'ready'; else if (cut) this.#error = lost.restart();
    this.#took = took; this.#tried = now(); this.#judge();
  }
  get ready() { return this.#state === 'ready' && !this.#weak; }
  view() { return { state: this.#state, size: this.pack.size, ...(this.#got && { got: this.#got }), ...(this.#error && { error: this.#error }), ...(this.#weak && { weak: this.#weak }), ...(this.#again && { again: true }), ...(this.#later && { later: this.#later }) }; }

  /** What the page asks for: load, stop, remove, check, and again: remove and load in one step. Returns at once, the rest is told. */
  do(what) {
    if (what === 'stop') return this.#stop?.abort();
    if (this.#stop) return; // Already at it.
    this.#stop = new AbortController();
    const { signal } = this.#stop;
    this.work = (what === 'remove' ? this.#remove() : what === 'again' ? this.#remove().then((gone) => gone && !signal.aborted && this.#run(signal)) : this.#run(signal)).finally(() => { this.#stop = null; });
  }
  /** Somebody is about to listen. A voice that was never tried, was too slow an hour ago, or kept stopping ten minutes ago, is tried now, while the phone speaks. */
  wake() {
    if (this.#state !== 'ready' || this.#stop || this.#again || this.pack.whyNot()) return;
    if (this.#broke !== null ? this.now() - this.#broke > REST : this.#took === undefined || (this.#took > TOO_SLOW && this.now() - this.#tried > HOUR)) this.do('check');
  }
  /** The speaking program stopped while somebody listened. why: its last words, for the log. gaveUp: it did so again and again. A damaged file is said at once. */
  stopped(why, gaveUp) { if (this.#state === 'ready' && !this.#stop && (gaveUp || this.pack.damaged().length)) { this.#broken(why); this.#say(); } }
  /** The mouth found no room, or found it again. mb: what is free. */
  room(mb) { const later = mb === null ? '' : whyNot.memory({ mb }); if (later !== this.#later) { this.#later = later; this.#say(); } }

  async #run(signal) {
    this.#weak = this.#later = ''; this.#broke = null; this.#judge(true);
    const no = !this.#weak && !this.pack.there() && this.pack.whyNotLoad();
    if (no) this.#error = whyNot[no.why](no);
    if (this.#weak || no) return this.#say();
    try {
      if (!this.pack.there()) {
        this.#to('loading');
        await this.pack.load((bytes) => { this.#got = bytes; if (bytes >= this.pack.size) this.#to('checking'); else if (this.now() - this.#told >= PACE) this.#say(); }, signal);
      }
      this.#to('trying');
      const { pace, why, mb } = await this.speak(signal);
      this.#state = 'ready'; this.#got = 0;
      if (why === 'memory') this.#later = whyNot.memory({ mb }); else { this.#took = pace; this.#tried = this.now(); this.#keep(pace); this.#judge(); }
    } catch (error) {
      const there = this.pack.there();
      this.#state = there ? 'ready' : 'none'; if (!this.pack.keeps || error.kind === 'wrong') this.#got = 0;
      if (!signal.aborted && !there) console.error('My voice could not be loaded:', error);
      if (there) { if (signal.aborted) this.#judge(); else this.#broken(error); } else this.#error = signal.aborted ? '' : (lost[error.kind] ?? lost.away)();
    }
    this.#say();
  }
  /** It does not speak, and this is why. A damaged file is the one thing that no trying repairs. */
  #broken(error) {
    const bad = this.pack.damaged(); console.error(`My voice does not work: ${error.message ?? error}${bad.length ? `. Missing or damaged: ${bad.join(', ')}` : ''}`);
    this.#broke = this.now(); this.#judge(); this.#weak ||= whyNot.failed();
  }
  /** What was measured is known anyway. Without the file it is measured again after the next start. */
  #keep(pace) { try { this.keep(pace); } catch (error) { console.error('How quick my voice is could not be written down:', error); } }
  /** The order matters: quiet, then the process ends, then the files go. On Windows a program that runs cannot be deleted, on Linux it would go on speaking. @returns {Promise<boolean>} whether it is gone */
  async #remove() {
    const was = this.#state; this.#state = 'none'; this.#error = this.#later = ''; this.#say(); // From here on nobody asks for it.
    try { await this.quit(); await this.pack.remove(); this.#keep(undefined); this.#took = undefined; this.#broke = null; this.#judge(); } catch (error) {
      console.error('My voice could not be deleted:', error); this.#state = was; this.#error = (HELD.includes(error.code) ? lost.held : lost.stays)();
    }
    this.#say(); return !this.#error;
  }
  /** Only what stays true. Memory is not here. */
  #judge(fresh = false) { const no = this.pack.whyNot(); this.#again = !no && this.#state !== 'none' && this.pack.damaged().length > 0; this.#weak = no ? whyNot[no.why](no) : this.#again ? whyNot.damaged() : !fresh && this.#took > TOO_SLOW ? whyNot.slow({ took: this.#took }) : ''; }
  #to(state) { this.#state = state; this.#error = ''; if (state !== 'checking') this.#got = 0; this.#say(); }
  #say() { this.#told = this.now(); if (this.ready !== this.#was) { this.#was = this.ready; this.onready(this.ready); } this.tell(); }
}
