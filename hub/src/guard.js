// Who waits at the door without having signed in, and who guesses codes. Each by where it comes from, see clientOf in way.js.
// This saves work and keeps the log short. It is not what keeps strangers out: a code is random with 256 bits and lives ten minutes, and nobody guesses that.
const MOST = 50, MOST_OF_ONE = 8, MOST_WRONG = 10, WRONG_MS = 10 * 60_000, MOST_KNOWN = 1000;
/** Everybody who comes through a proxy that does not say for whom, and this server itself. Their wrong codes do not count, or one stranger could keep all phones from pairing. */
const NOBODY = ['proxy', 'here'];

/** Connections that have not signed in, and wrong codes, each by where they come from. */
export class Guard {
  #waiting = new Map();
  #wrong = new Map();
  #now;
  #say;
  /** say: gets the address of somebody who guesses, once for each ten minutes. @param {() => number} now @param {(from: string) => void} [say] */
  constructor(now, say = () => {}) {
    this.#now = now;
    this.#say = say;
  }
  /** One more waits. When there are too many, the oldest of those who hold the most places gives its place up: it is returned, to be cut. */
  enter(socket, from) {
    this.#waiting.set(socket, from);
    const count = new Map();
    for (const other of this.#waiting.values()) count.set(other, (count.get(other) ?? 0) + 1);
    if (this.#waiting.size <= MOST && count.get(from) <= MOST_OF_ONE) return null;
    const [most] = count.get(from) > MOST_OF_ONE ? [from] : [...count].reduce((best, one) => (one[1] > best[1] ? one : best));
    const [oldest] = [...this.#waiting].find(([, other]) => other === most);
    this.#waiting.delete(oldest);
    return oldest;
  }
  leave(socket) { this.#waiting.delete(socket); }
  #of(from) { const entry = this.#wrong.get(from); return entry && this.#now() - entry.since < WRONG_MS && this.#now() >= entry.since ? entry : null; }
  /** Somebody used a code that does not exist. */
  wrong(from) {
    if (NOBODY.includes(from)) return;
    const entry = this.#of(from) ?? { tries: 0, since: this.#now() };
    this.#wrong.delete(from); this.#wrong.set(from, entry);
    if (this.#wrong.size > MOST_KNOWN) this.#wrong.delete(this.#wrong.keys().next().value);
    if (++entry.tries === MOST_WRONG) this.#say(from);
  }
  /** Whether this address has guessed too often. Ends by itself after ten minutes. */
  tired(from) { return (this.#of(from)?.tries ?? 0) >= MOST_WRONG; }
}
