// Says what a phone asks for: one sentence after the other, in Beeko's own voice or with the voice service of the person, sent in small parts.
// When a sentence cannot be made, the phone hears "unsaid" and says it with its own voice. So no phone ever waits for a voice that does not come.
import { pack } from '../../../shared/adpcm.js';
import { KINDS } from '../../../shared/sound-line.js';
import { voiceOf, VOICES } from '../../../shared/voices.js';
import { savedVoice } from '../voice.js';
import { sayWith, VoiceError } from '../voice-services.js';

const PART = 0.12;                 // Seconds in one part of sound.
const WAITING = 6;                 // Sentences one phone may have asked for. The app asks for two ahead.
const MINE = 20_000;               // So long after its last sentence the voice still belongs to the phone that asked. One server says one thing at a time.
const same = (one, other) => one === other || (one.deviceId !== undefined && one.deviceId === other.deviceId); // A phone that went from Wi-Fi to mobile data has a new connection, and the old one is not known to be dead yet.
const STUCK = 400_000;             // Bytes that wait for a phone on a bad line, about 18 seconds. More makes no sense.
const AHEAD = 3000, HOLD = 48_000;  // The own voice is made quicker than it is heard. So many milliseconds of it are sent ahead, and none while so many bytes wait: cards and messages use the same line.
export const HOUR = 60_000;        // Characters in one hour for a service that costs money. An hour of listening is about 50,000.

/** Cuts sound that arrives in pieces of any size into parts for the phone. */
export class Parts {
  #send; #kind; #id; #at = 0; #rest = new Int16Array(0); #state = { at: 40 }; #size;
  constructor(send, kind, id) { this.#send = send; this.#kind = kind; this.#id = id; this.#size = Math.round(KINDS[kind].rate * PART / 2) * 2; }
  /** @param {Int16Array} sound @returns {number} bytes that wait, or -1 when the phone is gone */
  push(sound, last = false) {
    let all = sound, waits = 0;
    if (this.#rest.length) { all = new Int16Array(this.#rest.length + sound.length); all.set(this.#rest); all.set(sound, this.#rest.length); }
    let from = 0;
    for (; all.length - from >= this.#size; from += this.#size) waits = this.#part(all.subarray(from, from + this.#size), false);
    this.#rest = all.slice(from);
    if (last) { waits = this.#part(this.#rest.subarray(0, this.#rest.length & ~1), true); this.#rest = new Int16Array(0); }
    return waits;
  }
  #part(sound, last) {
    const waits = this.#send({ kind: this.#kind, id: this.#id, from: this.#at, data: sound.length ? pack(sound, this.#state) : new Uint8Array(0), last });
    this.#at += sound.length;
    return waits;
  }
}

export class Speaker {
  #mine = null; #waiting = []; #now = null; #n = 0; #spent = []; #out = []; #until = 0; #tick;
  /** parts: { store, clock, send(phone, message), sendSound(phone, part), voiceBase? }. mouth: see mouth.js, null while its file is not there. */
  constructor(parts, mouth = null) { this.parts = parts; this.mouth = mouth; }
  set mouth(mouth) {
    this.own = mouth;
    if (!mouth) { if (this.#now?.saved.by === 'own') this.#unsaid('failed'); return; } // Removed or tried again in the middle of a sentence. Otherwise it would seem to speak for ever.
    mouth.onsound = ({ id, rate, pcm }) => {
      if (this.#now?.n !== id) return;
      const { phone, id: said } = this.#now;
      this.parts.send(phone, { type: 'saying', id: said, seconds: Math.round(pcm.length / rate * 1000) / 1000 }); // At once, also when its sound still waits: the phone then knows how much is coming and asks for the next piece.
      new Parts((part) => { this.#out.push({ phone, part, ms: Math.max(0, part.data.length - 4) * 2 / rate * 1000 }); return 0; }, 'own', said).push(pcm, true);
      this.#next(); this.#drip(); // The next one is made while this one is on its way.
    };
    mouth.onfail = (ids, why) => { if (why === 'memory') this.#room(); if (ids.includes(this.#now?.n)) this.#unsaid(why === 'slow' || why === 'memory' ? 'weak' : 'failed'); };
  }

  /** The person is about to listen. Loading the voice takes about a second, so it begins now. */
  async wake(phone) {
    const { by, service } = savedVoice(this.parts.store), { own } = this, tell = (ready, why) => this.parts.send(phone, { type: 'awake', ready, ...(why && { why }) });
    if (by === 'service') return tell(Boolean(service), service ? '' : 'service');
    if (by !== 'own' || !own) return tell(false, 'failed');
    if (this.#taken(phone)) return tell(false, 'busy');
    if (own.slow) return tell(false, 'weak');
    const ready = await own.wake(); if (own !== this.own) return tell(false, 'failed'); // Removed or tried again in the meantime.
    this.#room(); tell(ready, ready ? '' : own.short ? 'weak' : 'failed');
  }
  /** Does the voice belong to another phone? What is left for an old connection of the same phone is not wanted any more. */
  #taken(phone) {
    const mine = this.#mine?.phone; if (!mine || mine === phone) return false;
    if (same(mine, phone)) { this.hush(mine); return false; }
    return Boolean(this.#now) || this.parts.clock.now() - this.#mine.at < MINE;
  }
  /** The page "Voice" says when there is not enough memory at this moment, and stops saying it when there is. */
  #room() { const { own } = this; if (own) this.parts.voiceFile?.room?.(own.short ? Math.floor(own.free() / 1024 ** 2) : null); }

  say(phone, sentence) {
    const { clock, send } = this.parts, at = clock.now();
    const no = (why, error) => send(phone, { type: 'unsaid', ids: [sentence.id], why, ...(error && { error }) });
    if (this.#taken(phone)) return no('busy');
    const saved = savedVoice(this.parts.store);
    if (saved.by === 'phone' || (saved.by === 'own' && (!this.own || this.own.broken)) || (saved.by === 'service' && !saved.service)) return no('failed');
    if (saved.by === 'own' && (this.own.slow || this.own.short)) { this.#room(); return no('weak'); }
    if (this.#waiting.length >= WAITING) return no('busy');
    if (saved.by === 'service') {
      this.#spent = this.#spent.filter((one) => at - one.at < 3_600_000);
      if (this.#spent.reduce((sum, { n }) => sum + n, 0) + sentence.text.length > HOUR) return no('service', 'I spoke a lot in this hour, so I stopped using the service that costs money.');
      this.#spent.push({ at, n: sentence.text.length });
    }
    this.#mine = { phone, at };
    this.#waiting.push({ ...sentence, phone, saved, n: this.#n = (this.#n + 1) % 2 ** 31 });
    if (!this.#now) this.#next();
  }
  /** Nothing more of what this phone asked for is made or sent. */
  hush(phone) {
    if (this.#mine?.phone !== phone) return;
    this.#waiting = []; this.#mine = null; this.#out = []; this.#until = 0; clearTimeout(this.#tick);
    const now = this.#now; this.#now = null; now?.stop?.abort();
    this.own?.stop();
  }
  left(phone) { this.hush(phone); }

  /** One sentence to choose a voice of the service by. It is never made while a conversation is going on. */
  try(phone, { id, voice, text }) {
    const saved = savedVoice(this.parts.store);
    if (!saved.service) return this.parts.send(phone, { type: 'unsaid', ids: [id], why: 'service', error: 'There is no key for a voice service.' });
    this.hush(phone);
    if (this.#now) return this.parts.send(phone, { type: 'unsaid', ids: [id], why: 'busy' });
    this.#mine = { phone, at: this.parts.clock.now() };
    this.#waiting.push({ id, text, phone, saved: { by: 'service', service: { ...saved.service, voice } }, n: this.#n = (this.#n + 1) % 2 ** 31 });
    this.#next();
  }

  /** Sends what was made: at most three seconds more than what has been heard by now. */
  #drip() {
    clearTimeout(this.#tick);
    const at = this.parts.clock.now(); this.#until = Math.max(this.#until, at);
    for (let waits = 0; this.#out.length && this.#until - at < AHEAD && waits < HOLD;) {
      const { phone, part, ms } = this.#out.shift();
      waits = this.parts.sendSound(phone, part);
      this.#until += ms;
    }
    if (this.#out.length) this.#tick = setTimeout(() => this.#drip(), 100);
  }
  #next() {
    const now = this.#now = this.#waiting.shift() ?? null;
    if (!now) return;
    if (now.saved.by === 'service') return void this.#service(now);
    const { place, speed, gain } = voiceOf(now.saved.voice) ?? VOICES[0];
    this.own.say({ id: now.n, text: now.text, lang: (now.lang ?? 'en').slice(0, 2).toLowerCase(), first: now.first === true, place, gain, speed: speed * (now.speed ?? 1) });
  }
  async #service(now) {
    now.stop = new AbortController();
    const { id, key, voice } = now.saved.service, out = new Parts((part) => (this.#now === now ? this.parts.sendSound(now.phone, part) : -1), 'service', now.id);
    try {
      for await (const piece of sayWith(id, { key, voice, text: now.text, lang: now.lang, speed: now.speed, signal: now.stop.signal, base: this.parts.voiceBase })) {
        const sound = new Int16Array(piece.length >> 1);
        for (let i = 0; i < sound.length; i++) sound[i] = piece.readInt16LE(i * 2);
        const waits = out.push(sound);
        if (waits < 0 || waits > STUCK) { now.stop.abort(); break; }
      }
      if (this.#now !== now) return;
      if (now.stop.signal.aborted) return this.#unsaid('failed');
      out.push(new Int16Array(0), true); this.#next();
    } catch (error) {
      if (this.#now !== now) return;
      if (!(error instanceof VoiceError)) console.error('The voice service failed:', error.message);
      this.#unsaid('service', error instanceof VoiceError ? error.message : 'That did not work. Try again.');
    }
  }
  /** This one and all that wait: the phone says them itself, so that one answer does not change its voice again and again. */
  #unsaid(why, error) {
    const { phone, id } = this.#now, ids = [id, ...this.#waiting.map((one) => one.id)];
    this.#now = null; this.#waiting = [];
    this.parts.send(phone, { type: 'unsaid', ids, why, ...(error && { error }) });
  }
}
