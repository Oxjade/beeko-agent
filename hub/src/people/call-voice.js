// The voice and the ear of calls on this server: whether they are there, loading them when the person asks for it, trying them, how quick an answer is, and whether there is room for a call now.
// The voice is the one of the app, the file too. Only the ear is loaded on top of it.
import { fork } from 'node:child_process';
import { rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lost, VOICES } from '../../../shared/voices.js';
import { PlainError } from '../checks.js';
import { freeMemory } from '../voice/free-memory.js';
import { room, sweep } from '../voice/pack.js';
import { EAR_BYTES, isThere, loadEar } from './ear-pack.js';
import { doubler } from './sound.js';
import { Talk } from './talk.js';
import { Ear, Voice } from './talker.js';

const MB = 1024 * 1024, file = (name) => fileURLToPath(new URL(name, import.meta.url));
export const NEED = 700, WITH_BROWSER = 1024; // Megabytes. Measured in a call: 525 for both programs, and the rest of the server wants to live too. The second one: so much has to be free for a call and the browser together.
const DISK = 100;                             // Megabytes the ear needs for a moment.
/** Above this somebody on the phone notices that they wait. Milliseconds from their last word to the first one of the answer. */
export const QUICK = 1500;
const LAST = 20, TRIAL = 'The table is for four people on Friday evening.', FIRST = 'So that is Friday,';
const PAUSE = 700, AI = 500;                  // What an answer takes besides the voice, as long as no call has shown it: the pause that ends a turn, and the first words of a quick AI. Half of the pause is used by it.
const TICK = 500, TRY_MS = 150_000;           // The trial also makes the sentences that are the same in every call. On a busy server that takes a while.
const CORES = 4;                              // From so many on the voice may be quicker with two of them. That is tried and not believed: on a busy server it is slower.
const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];

export class CallVoice {
  #state = ''; #got = 0; #error = ''; #stop = null; #told = 0; #there; #left = new Set();
  /** parts: with voiceFile and voice, see voice/own.js. voice, ear, sentences: folders. start, free, load, cores: others only in tests */
  constructor(parts, { voice, ear, sentences }, { start = fork, free = freeMemory, load = loadEar, cores = availableParallelism() } = {}) {
    Object.assign(this, { parts, folders: { voice, ear, sentences }, start, free, load, cores });
    if (sweep(ear)) this.#error = lost.restart();
    this.#there = isThere(ear);
    const { voiceFile } = parts, { onready, tell } = voiceFile;
    voiceFile.onready = (yes) => { onready(yes); this.#fit(); };       // The voice is loaded, removed or too slow: that holds for calls as well.
    voiceFile.tell = () => { tell(); if (this.#stop) this.#tell(); };
    parts.people.callVoice = this; this.#fit(false);
  }
  get ready() { return this.#there && this.parts.voiceFile.ready && !this.#state; }
  /** For the page: { state: 'none'|'loading'|'trying'|'ready', size, got?, error?, weak? }. size: bytes that have to be loaded, with those of the voice when it is not there either. weak: why it cannot be on this server */
  view() {
    const own = this.parts.voiceFile.view(), size = (this.#there ? 0 : EAR_BYTES) + (own.state === 'ready' ? 0 : own.size), weak = own.weak && !own.again ? own.weak : '';
    if (this.#state === 'loading') return { state: 'loading', size: this.whole, got: Math.min(this.whole, (own.state === 'ready' ? this.whole - EAR_BYTES : own.got ?? 0) + this.#got) };
    if (this.#state) return { state: this.#state, size: this.whole };
    return { state: this.ready ? 'ready' : 'none', size, ...(this.#error && { error: this.#error }), ...(weak && { weak }) };
  }
  /** load, stop, remove. Returns at once, or with the reason why not. What becomes of it is told to all phones. */
  do(what) {
    if (what === 'stop') { this.#stop?.abort(); return undefined; }
    if (this.#stop) return undefined; // Already at it.
    if (what === 'remove') {
      if (this.parts.people.call) return 'I am on the phone. Try again when the call is over.';
      this.#there = false; this.#error = ''; this.#fit();
      this.work = this.#remove(); return undefined;
    }
    this.#stop = new AbortController(); const { signal } = this.#stop;
    this.work = this.#run(signal).catch((error) => { if (!signal.aborted) { if (!error.plain) console.error('The voice for calls could not be loaded:', error.message); this.#error = error.plain ?? (lost[error.kind] ?? lost.away)(); } })
      .finally(() => { this.#stop = null; this.#state = ''; this.#got = 0; this.#fit(); });
    return undefined;
  }
  /** The fixed sentences hold the person's name and number as sound, so they go with the number. */
  forget() { try { rmSync(this.folders.sentences, { recursive: true, force: true }); } catch (error) { console.error('Sentences of calls could not be deleted:', error.message); } }
  close() { this.#stop?.abort(); for (const one of this.#left) one.end(); }

  async #run(signal) {
    const { voiceFile } = this.parts, { ear } = this.folders, plain = (text) => Object.assign(new Error(text), { plain: text });
    this.#error = ''; this.#got = 0; this.whole = this.view().size; this.#to('loading');
    if (!voiceFile.ready) {
      const stop = () => voiceFile.do('stop'); signal.addEventListener('abort', stop, { once: true });
      voiceFile.do(voiceFile.view().again ? 'again' : 'load'); await voiceFile.work; signal.removeEventListener('abort', stop); signal.throwIfAborted();
      const { error, weak } = voiceFile.view(); if (!voiceFile.ready) throw plain(weak || error || lost.away());
    }
    if (!isThere(ear)) {
      const mb = room(ear); if (mb < DISK) throw plain(`Your server has ${mb} MB of free space, and the voice for calls needs ${DISK} MB.`);
      await this.load(ear, (bytes) => { this.#got = bytes; if (Date.now() - this.#told > TICK) this.#tell(); }, signal, this.start); signal.throwIfAborted();
    }
    this.#there = true; this.#to('trying');
    if (this.#mb() >= NEED) await this.#try(signal); // Without the room for it now it is tried in the first call.
  }
  async #remove() {
    try { await rm(this.folders.ear, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); this.forget(); } catch (error) { console.error('The voice for calls could not be deleted:', error.message); this.#there = isThere(this.folders.ear); this.#error = lost.stays(); this.#fit(); }
  }
  /** It says a sentence to itself. Whether both programs run here, whether the ear understands, how long the first words take, and with how many cores they come sooner. */
  async #try(signal) {
    let hands = this.#hands(1), timer; const stopped = new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('Stopped.')), { once: true }); timer = setTimeout(() => reject(new Error('It took too long.')), TRY_MS); }); stopped.catch(() => {});
    const quick = async () => { await hands.voice.ready; const began = performance.now(); await hands.voice.say(FIRST, { quick: true }); return Math.round(performance.now() - began); };
    const whole = async () => {
      await hands.ear.ready; let first = await quick(), threads = 1; const text = await this.#hear(hands);
      if (!/four people/i.test(text) || !/friday/i.test(text)) throw new Error(`The ear understood "${text}".`);
      if (this.cores >= CORES && !signal.aborted) {
        hands.end(); hands = this.#hands(2); const two = await quick();
        if (two < first * 0.85) { first = two; threads = 2; } else { hands.end(); if (signal.aborted) return; hands = this.#hands(1); await hands.voice.ready; }
      }
      this.parts.log.setState('call-voice', { ...this.#kept(), first, threads });
    };
    try {
      const all = whole(); all.catch(() => {}); await Promise.race([all, stopped]);
      const owner = this.parts.people.line?.()?.owner; if (owner) await Promise.race([Talk.prepareAll(hands.voice, owner), stopped]).catch(() => { signal.throwIfAborted(); }); // What is not ready in time is made in the first call.
    } catch (error) {
      if (signal.aborted) throw error;
      console.error('The voice for calls was tried and did not work:', error.message); this.#there = false; await rm(this.folders.ear, { recursive: true, force: true }).catch(() => {});
      throw Object.assign(new Error(error.message), { plain: 'The program that listens does not work on your server, so I deleted it. The log of your server says why.' });
    } finally { clearTimeout(timer); hands.end(); }
  }
  async #hear({ ear, voice }) {
    const pcm = await voice.say(TRIAL), up = doubler(); if (!pcm.length) throw new Error('The voice made no sound.');
    return new Promise((resolve, reject) => {
      const listening = ear.listen({ began() {}, heard: resolve, nothing: () => resolve(''), broken: () => reject(new Error('The ear stopped.')) });
      for (let i = 0; i + 160 <= pcm.length; i += 160) listening.sound(up(pcm.subarray(i, i + 160)));
      for (let i = 0; i < 100; i++) listening.sound(new Int16Array(320));
    });
  }

  // ---- For one call ----

  #kept() { return this.parts.log.state('call-voice', {}); }
  #hands(threads = this.#kept().threads ?? 1) {
    const { voice: library, ear: folder, sentences } = this.folders, { place, speed, gain } = VOICES[0];
    const ear = new Ear({ file: file('./ear-child.js'), options: { folder, library }, start: this.start }); let voice;
    try { voice = new Voice({ file: file('./mouth-child.js'), options: { library, pack: join(library, 'pack'), voice: 'voice.bin', speaker: place, speed, gain, threads }, folder: sentences, start: this.start }); } catch (error) { ear.end(); throw error; }
    const hands = { ear, voice, times: (list) => this.measured(list), end: () => { this.#left.delete(hands); ear.end(); voice.end(); } };
    this.#left.add(hands); return hands;
  }
  /** What people.talker gives. Looks at the memory once more: hours can lie between the card and the yes. */
  begin() {
    const why = this.#little(); if (why) throw new PlainError(`${why} Nobody was called.`);
    return this.#hands();
  }
  #mb() { return Math.floor(this.free() / MB); }
  #little() { const mb = this.#mb(); return mb < NEED ? `A call needs ${NEED} MB of free memory on your server, and it has ${mb} MB now.` : null; }
  /** Why there is no room for a call at this moment, or null. The voice that reads aloud gives its memory back when nobody listens, and so does a browser that nobody uses. run: the job that wants to call */
  async noRoom(run) {
    const { voice, browser } = this.parts, { mouth } = voice, open = Boolean(browser?.hands);
    if (this.#mb() < WITH_BROWSER && open && !browser.busyFor(run)) await browser.stop();
    if (this.#little() && mouth?.pid && !mouth.busy) await mouth.close();
    if (browser?.hands && this.#mb() < WITH_BROWSER) return `The browser is at work, and a call beside it needs 1 GB of free memory on your server. It has ${this.#mb()} MB now.`;
    return this.#little();
  }
  /** times: of the answers of one call, see talk.js. Answers mostly come within a second and a half, or the page says that they do not. */
  measured(times) {
    const now = times.map(({ wait = 0, sound }) => wait + sound); if (!now.length) return;
    this.parts.log.setState('call-voice', { ...this.#kept(), took: [...(this.#kept().took ?? []), ...now].slice(-LAST) }); this.#fit();
  }
  /** Milliseconds from their last word to the first of the answer, as it mostly is. Before the first call it is estimated from what the voice needs here. undefined: nobody knows */
  get usual() { const { took, first } = this.#kept(); return took?.length ? middle(took) : first && PAUSE / 2 + AI + first; }

  // ---- Telling ----

  #to(state) { this.#state = state; this.#tell(); }
  #tell() { this.#told = Date.now(); this.parts.people.sendView(); }
  #fit(tell = true) {
    const { people } = this.parts; people.talker = this.ready ? () => this.begin() : null; people.quick = !(this.usual > QUICK);
    if (tell) this.#tell();
  }
}
