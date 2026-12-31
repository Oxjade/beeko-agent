// The commands that run at this moment, so that Beeko can end them with everything they started before it stops.

/** A command gets this long to end well, as in platform.js when the program itself ends. Then it is ended by force. */
const POLITE_MS = 500;
/** Longer than anything needs to end. */
const LAST_MS = 3000;

/** Waits for this work, but not longer than this. */
export const within = (ms, work = new Promise(() => {})) => {
  let timer;
  return Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]).finally(() => clearTimeout(timer));
};

/** Sends this signal to a command and everything it started. False when none of them is left. On Windows platform.js ends the whole family by itself. */
const signal = ({ pid, os }, name) => { try { return Boolean(pid && os !== 'windows' && process.kill(-pid, name)); } catch { return false; } };

export class Commands {
  /** @type {Set<{ os: string, pid?: number, done?: Promise<import('./tools/platform.js').CommandResult> }>} */
  #running = new Set();

  /** The same platform, but its commands are remembered while they run. @param {import('./tools/platform.js').Platform} platform */
  of(platform) {
    return { ...platform, run: async (command, options) => {
      const one = { os: platform.os };
      this.#running.add(one);
      one.done = platform.run(command, { ...options, started: (pid) => { one.pid = pid; } });
      // After a stop its family may need a little longer than the command itself. What a finished command left open stays open.
      const result = await one.done.finally(() => setTimeout(() => this.#running.delete(one), LAST_MS).unref());
      if (result.ended === 'done') this.#running.delete(one);
      return result;
    } };
  }

  /** Resolves when all of them have ended. The hub has already asked them to. */
  async ended() {
    const left = () => [...this.#running].filter((one) => signal(one, 0));
    const wait = async (ms) => { for (const until = performance.now() + ms; left().length && performance.now() < until;) await within(20); };
    await wait(POLITE_MS);
    for (const one of left()) signal(one, 'SIGKILL');
    await wait(LAST_MS);
    await within(LAST_MS, Promise.allSettled([...this.#running].map((one) => one.done)));
  }
}
