// Sound over the same connection as the messages, as binary parts of a socket. As JSON it would weigh almost double.
// It has a key of its own, made from the key of this one connection, so a part of sound can never be taken for a message or the other way round.
//
// A part: 24 bytes nonce, then the box. In the box: side (1), number (4), kind and "last" (1), id (4), place in samples (4), then the sound (adpcm.js).
// id is the sentence or the turn of the ear. "last": nothing more comes for this id. Its sound may be empty.
import nacl from 'tweetnacl';

const HEAD = 14, OVER = 24 + 16 + HEAD, LAST = 128, SIDE = { hub: 1, phone: 2 };
/** rate: samples in a second. from: the only side that sends it. A new kind gets a new number, the old ones never change. */
export const KINDS = { ear: { n: 1, rate: 16_000, from: 'phone' }, own: { n: 2, rate: 44_100, from: 'hub' }, service: { n: 3, rate: 24_000, from: 'hub' } };
const NAMES = Object.fromEntries(Object.entries(KINDS).map(([name, { n }]) => [n, name]));
/** The largest part, in bytes of sound: about 0.18 seconds of the own voice, 0.5 seconds of the ear. */
export const MAX_PART = 4100;

export class SoundLine {
  #key; #side; #sent = 0; #received = 0;
  /** @param {Uint8Array} key from soundKey() in protocol.js @param {'hub'|'phone'} side */
  constructor(key, side) { this.#key = key; this.#side = side; }

  /** @param {{ kind: keyof KINDS, id: number, from: number, data: Uint8Array, last?: boolean }} part @returns {Uint8Array} */
  seal({ kind, id, from, data, last = false }) {
    if (KINDS[kind].from !== this.#side || data.length > MAX_PART) throw new Error('This part of sound cannot be sent.');
    const plain = new Uint8Array(HEAD + data.length), view = new DataView(plain.buffer), nonce = nacl.randomBytes(24);
    plain[0] = SIDE[this.#side]; view.setUint32(1, this.#sent++); plain[5] = KINDS[kind].n | (last ? LAST : 0); view.setUint32(6, id); view.setUint32(10, from); plain.set(data, HEAD);
    const box = nacl.secretbox(plain, nonce, this.#key), out = new Uint8Array(24 + box.length);
    out.set(nonce); out.set(box, 24);
    return out;
  }

  /** null when it was changed, repeated, left out, too large or not from the other side. The connection is over then. */
  open(bytes) {
    if (bytes.length < OVER || bytes.length > OVER + MAX_PART) return null;
    const plain = nacl.secretbox.open(bytes.subarray(24), bytes.subarray(0, 24), this.#key);
    if (!plain) return null;
    const view = new DataView(plain.buffer, plain.byteOffset, plain.length), kind = NAMES[plain[5] & ~LAST];
    if (!kind || KINDS[kind].from === this.#side || plain[0] !== SIDE[KINDS[kind].from] || view.getUint32(1) !== this.#received) return null;
    this.#received++;
    return { kind, id: view.getUint32(6), from: view.getUint32(10), last: plain[5] >= LAST, data: plain.subarray(HEAD) };
  }
}

/** Counts sound against the clock, so that a phone cannot flood the server. A line that was stuck delivers up to six seconds at once, so that much has to fit. */
export class Flow {
  #left; #at; #clock;
  constructor(clock = Date.now, burst = 8) { this.#clock = clock; this.burst = burst; this.#left = burst; this.#at = clock(); }
  /** @param {number} seconds of sound in this part @returns {boolean} false when it is too much */
  take(seconds) {
    const at = this.#clock();
    this.#left = Math.min(this.burst, this.#left + Math.max(0, at - this.#at) / 1000 * 1.25) - seconds; this.#at = at;
    if (this.#left >= 0) return true;
    this.#left = Math.max(this.#left, -this.burst);
    return false;
  }
}
