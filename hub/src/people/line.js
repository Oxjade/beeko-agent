// One open line of sound to the service: 8,000 mu-law values a second in both directions, as JSON over a WebSocket.
import { fromLaw, joined, tones, toLaw } from './sound.js';

const PIECE = 1600;        // 200 ms in one message. The service plays them one after the other.
const GRACE_MS = 1500;     // So long after the end of a sound its mark may come.

export class Line {
  #ws; #words; #playing = []; #free = 0; #count = 0; #stream = null;
  /** on.sound(Int16Array), on.key(digit), on.gone(). @param {WebSocket} ws @param {{ read: Function, sound: Function, mark: Function, clear: Function }} words of the service */
  constructor(ws, words, on, now = () => performance.now()) {
    this.#ws = ws; this.#words = words; this.on = on; this.now = now; this.open = true;
    this.ready = new Promise((resolve) => { this.started = resolve; });
    ws.on('message', (data) => { let message; try { message = words.read(JSON.parse(data)); } catch { return; } if (message) this.#hear(message); });
    ws.on('close', () => this.#gone());
  }
  #hear({ is, stream, call, law, key, name }) {
    if (is === 'start') { this.#stream = stream; this.started({ call }); }
    else if (is === 'sound' && law.length) this.on.sound?.(fromLaw(law));
    else if (is === 'key') this.on.key?.(String(key));
    else if (is === 'mark') { const at = this.#playing.findIndex((item) => item.name === name); if (at >= 0) for (const item of this.#playing.splice(0, at + 1)) item.end({ all: true, heard: item.ms }); }
    else if (is === 'stop') this.#gone();
  }
  #gone() { if (!this.open) return; this.open = false; for (const item of this.#playing.splice(0)) item.end({ all: false, heard: this.#heard(item) }); this.started({}); this.on.gone?.(); }
  #send(message) { if (this.open && this.#ws.readyState === 1) this.#ws.send(JSON.stringify(message)); }
  #heard({ from, ms }) { return Math.max(0, Math.min(ms, this.now() - from)); }

  /** Plays this after everything before it. Resolves when it was heard to the end, or was cut: { all, heard } in milliseconds. */
  play(pcm) {
    if (!this.open || !pcm.length) return Promise.resolve({ all: this.open, heard: 0 });
    const law = toLaw(pcm), name = `b${++this.#count}`, ms = pcm.length / 8, from = Math.max(this.now(), this.#free);
    this.#free = from + ms;
    for (let i = 0; i < law.length; i += PIECE) this.#send(this.#words.sound(this.#stream, law.subarray(i, i + PIECE)));
    this.#send(this.#words.mark(this.#stream, name));
    return new Promise((resolve) => {
      const item = { name, from, ms, end: (how) => { clearTimeout(late); resolve(how); } };
      const late = setTimeout(() => { const at = this.#playing.indexOf(item); if (at >= 0) this.#playing.splice(at, 1); resolve({ all: true, heard: ms }); }, from - this.now() + ms + GRACE_MS);
      this.#playing.push(item);
    });
  }
  /** Silence at once. What was not heard yet is thrown away at the service too. */
  hush() {
    if (!this.#playing.length) return;
    const cut = this.#playing.splice(0); this.#free = 0;
    this.#send(this.#words.clear(this.#stream));
    for (const item of cut) item.end({ all: false, heard: this.#heard(item) });
  }
  /** True while something of Beeko's can be heard. */
  get speaking() { return this.#playing.length > 0; }
  /** Milliseconds of sound that are on their way and not heard yet. */
  get ahead() { return this.#playing.length ? Math.max(0, this.#free - this.now()) : 0; }
  /** Number tones as sound, so that it works the same with every service. */
  press(keys) { return this.play(joined([new Int16Array(800), tones(keys)])); }
  close() { try { this.#ws.close(); } catch { /* It is gone. */ } this.#gone(); }
}
