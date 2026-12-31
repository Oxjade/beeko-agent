// What a phone lends for one question: its place, a photo, one of its contacts, some days of its calendar. It asks the person itself, and only what they allow there leaves it.
import { randomId } from '../../../shared/protocol.js';
import { PlainError } from '../checks.js';

const MINUTE_MS = 60_000;
/** So long the phone may ask, and so long it may be gone while it does. A camera of its own pushes a page aside, and then its line often ends. */
export const WAIT_MS = 10 * MINUTE_MS, AWAY_MS = 2 * MINUTE_MS;

/** @typedef {import('../server.js').ConnectedPhone} ConnectedPhone */
/** @typedef {'place'|'photo'|'contact'|'calendar'} What */
/** @typedef {{ ok: boolean, why?: string, lat?: number, lon?: number, near?: number, photo?: string, contact?: any, events?: any[] }} Lent
 *  why: 'no' (the person), 'denied' (the settings of the phone), 'none' (the phone cannot), 'away', 'late', 'removed', 'closed' (nobody needs it any more) */

export class Lend {
  /** What is asked right now, by its id: { device, message, chat, end, timers }. @type {Map<string, any>} */
  #open = new Map();
  /** @param {import('../server.js').Parts} parts */
  constructor(parts) { this.parts = parts; }
  close() { for (const { end } of [...this.#open.values()]) end({ ok: false, why: 'closed' }); }

  /** The phones that somebody looks at, those first from which this was asked. @param {import('../run.js').Run} run @returns {ConnectedPhone[]} */
  inFront(run) {
    const { connected, ring } = this.parts, wrote = ({ deviceId }) => Number(run.phones.has(deviceId));
    return connected().filter((phone) => ring.isLooking(phone)).sort((a, b) => wrote(b) - wrote(a));
  }

  /** Asks this phone and waits. @param {ConnectedPhone} phone @param {{ what: What, why: string, exact?: boolean, name?: string, from?: string, to?: string, warning?: string, job?: string }} question
   *  @param {import('../tools/index.js').Here} here @returns {Promise<Lent>} */
  ask(phone, question, { signal, waiting, run }) {
    signal.throwIfAborted();
    const { clock } = this.parts, id = randomId(), message = { type: 'lend', id, ...question, until: clock.now() + WAIT_MS };
    return new Promise((done) => {
      const end = (lent) => {
        if (!this.#open.delete(id)) return;
        for (const timer of [late, one.away]) clock.cancel(timer);
        signal.removeEventListener('abort', stop);
        this.#tell(phone.deviceId, { ...message, until: 0 }); // The phone closes its sheet, and knows that its answer arrived.
        waiting(false);
        done(lent);
      };
      const stop = () => end({ ok: false, why: 'closed' }), late = clock.later(() => end({ ok: false, why: 'late' }), WAIT_MS);
      const one = { device: phone.deviceId, message, chat: !run.job, end, away: null };
      signal.addEventListener('abort', stop);
      this.#open.set(id, one);
      waiting(true);
      this.parts.send(phone, message);
    });
  }
  #tell(device, message) { for (const phone of this.parts.connected()) if (phone.deviceId === device) this.parts.send(phone, message); }

  /** The answer of the phone that was asked. No other one can give it. @param {ConnectedPhone} phone @param {Lent & { id: string }} lent */
  lent(phone, { id, ...lent }) {
    const one = this.#open.get(id);
    if (one?.device !== phone.deviceId) throw new PlainError('This is no longer needed.');
    const { ok, why } = lent;
    one.end(ok ? lent : { ok, why });
  }

  /** Its line ended. It may be back in a moment. @param {ConnectedPhone} phone */
  left({ deviceId }, removed) {
    const { clock, connected } = this.parts;
    if (!removed && connected().some((phone) => phone.deviceId === deviceId)) return; // It is here with another line.
    for (const one of [...this.#open.values()].filter(({ device }) => device === deviceId)) {
      if (removed) one.end({ ok: false, why: 'removed' }); else one.away ??= clock.later(() => one.end({ ok: false, why: 'away' }), AWAY_MS);
    }
  }
  /** What a phone that comes back is still asked. @param {ConnectedPhone} phone */
  waitsFor({ deviceId }) {
    const mine = [...this.#open.values()].filter(({ device }) => device === deviceId);
    for (const one of mine) { this.parts.clock.cancel(one.away); one.away = null; }
    return mine.map(({ message }) => message);
  }
  /** The person wrote something else in the chat. That goes first, as with a card. */
  wrote() { for (const { chat, end } of [...this.#open.values()]) if (chat) end({ ok: false, why: 'closed' }); }
}
