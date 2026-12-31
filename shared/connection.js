// The phone's side of the encrypted connection to the hub. Used by the app and by the hub's tests.
import { fitsPhone } from './from-hub.js';
import { Channel, freshKey, open, parsePairLink, readEnvelope, seal, sharedKey, soundKey, updateNote, VERSION } from './protocol.js';

/** @typedef {{ origin: string, deviceId: string, key: string, hubName: string }} SavedHub */
/** @typedef {'connecting'|'online'|'offline'|'denied'} Link
 *  denied: this phone was removed on the server, and the server proved that it said so. */
/** Why there is no connection, when more is known than that. Nothing of it is proven, so nothing may be deleted because of it.
 *  unknown: whoever answered says that it does not know this phone. old computer, old app: one of the two has to be updated.
 *  @typedef {'unknown'|'old computer'|'old app'|undefined} Why */

const socketTo = (origin) => new WebSocket(`${origin.replace(/^http/, 'ws')}/connect`);
const ANSWER_MS = 10_000;
const LAST_WAIT_MS = 15_000;
// How long nothing may be heard after a question: normally, while a part of a file is on its way, and after waking up.
const LOST_MS = 8000;
const FILE_MS = 30_000;
const WAKE_MS = 4000;
/** After this time without a word the line is tried. */
const QUIET_MS = 20_000;

/** Uses a pairing link once. Rejects with a message to show the person.
 *  @param {string} text @param {string} phoneName @returns {Promise<SavedHub>} */
export function pair(text, phoneName) {
  const link = parsePairLink(text);
  if (!link) return Promise.reject(new Error('That is not a pairing code. Copy the whole link under the QR code.'));
  const unreachable = 'Could not reach your server. Check that it is running and that this phone is on its network or VPN. If this page opens, your reverse proxy does not pass WebSocket on.';
  return new Promise((resolve, reject) => {
    let socket, key = null;
    try { socket = socketTo(link.origin); } catch { return reject(new Error(unreachable)); }
    const fail = (message) => { clearTimeout(timer); socket.close(); reject(new Error(message)); };
    const timer = setTimeout(() => fail(unreachable), ANSWER_MS);
    socket.onerror = () => fail(unreachable);
    socket.onclose = () => fail(unreachable); // Does nothing once pairing has finished.
    socket.onmessage = ({ data }) => {
      const envelope = readEnvelope(data);
      if (envelope.t === 'challenge' && !key) {
        const mine = freshKey();
        key = sharedKey(link.secret, mine, envelope.key, 'phone');
        if (!key) return fail(`${updateNote(versionOf(envelope))} first, and then connect again.`);
        socket.send(JSON.stringify({ t: 'pair', id: link.id, key: mine.half, box: seal(key, { name: phoneName }) }));
      } else if (envelope.t === 'paired' && key) {
        const reply = open(key, envelope.box);
        if (!reply || !/^[\w-]{1,64}$/.test(reply.deviceId) || !/^[\w-]{43}$/.test(reply.key) || typeof reply.hubName !== 'string') {
          return fail('That server could not prove it made this code. Get a new code and try again.');
        }
        clearTimeout(timer);
        const { deviceId, key: own, hubName } = reply;
        resolve({ origin: link.origin, deviceId, key: own, hubName }); // The address is the one from the link, whatever the reply says.
        socket.close();
      } else if (envelope.t === 'denied') {
        fail(envelope.reason === 'wait' ? 'Too many wrong codes came from this network. Try again in 10 minutes.' : 'That code was already used or has run out. Print a new one on the server: sudo beeko pair');
      }
    };
  });
}
/** The version of a server whose first message this app does not understand. It cannot be the same. */
const versionOf = ({ v }) => (Number.isInteger(v) && v !== VERSION ? v : VERSION - 1);

/** Stays connected to the hub, and reconnects by itself. */
export class Connection {
  #socket = null;
  #channel = null;
  #retry;
  #answer;
  #wait = 1000;
  #closed = false;
  #hub;
  #onLink;
  #onMessage;
  #silent = null;  // Runs while an answer is due.
  #quiet;          // Runs since the last word.
  #parts = 0;      // Parts of files that are on their way. They are large, so they may take a while.
  /** For the part of the app that speaks and listens (server-voice.js). It is loaded later, so only the key waits here. A new one for each connection, null without one.
   *  onSound gets each binary part. When it returns false the part was not genuine, and the connection starts again. */
  soundKey = null;
  onSound = null;

  /** @param {SavedHub} hub @param {(link: Link, why?: Why) => void} onLink @param {(message: import('./protocol.js').FromHub) => void} onMessage */
  constructor(hub, onLink, onMessage) {
    this.#hub = hub;
    this.#onLink = onLink;
    this.#onMessage = onMessage;
    this.#connect();
  }

  /** Returns false when there is no connection. @param {import('./protocol.js').FromPhone} message */
  send(message) {
    if (!this.#channel || this.#socket?.readyState !== WebSocket.OPEN) return false;
    this.#socket.send(this.#channel.seal(message));
    if (message.type === 'getFile') { this.#parts++; this.#try(FILE_MS); } else if (!this.#silent) this.#try(this.#parts ? FILE_MS : LOST_MS);
    return true;
  }

  /** Sends a sealed part of sound. It asks for no answer. Returns how many bytes still wait on this phone, or -1 without a connection. @param {Uint8Array} bytes */
  sendSound(bytes) {
    if (!this.soundKey || this.#socket?.readyState !== WebSocket.OPEN) return -1;
    this.#socket.send(bytes);
    return this.#socket.bufferedAmount;
  }

  /** Reconnects now, for example when the app comes back to the front. A line that looks open may have died while the phone slept. */
  wake() {
    if (this.#closed || this.#socket?.readyState === WebSocket.CONNECTING) return;
    if (this.#channel) return this.#try(WAKE_MS);
    this.#wait = 1000;
    this.#connect();
  }

  close() {
    this.#closed = true;
    this.#drop();
  }

  /** Asks for a word from the server. When none comes in this time the line is dead, although the phone has not noticed it. */
  #try(ms) {
    clearTimeout(this.#silent);
    this.#silent = setTimeout(() => { this.#lost(); this.#connect(); }, ms);
    if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(this.#channel.seal({ type: 'ping' }));
  }
  #heard() {
    clearTimeout(this.#silent);
    this.#silent = null;
    clearTimeout(this.#quiet);
    this.#quiet = setTimeout(() => this.#try(LOST_MS), QUIET_MS);
  }

  #drop() {
    for (const timer of [this.#retry, this.#answer, this.#silent, this.#quiet]) clearTimeout(timer);
    this.#silent = null;
    this.#parts = 0;
    this.#channel = null;
    this.soundKey = null;
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
  }
  /** @param {Link} link @param {Why} [why] */
  #lost(link = 'offline', why) {
    this.#drop();
    if (link === 'denied') this.#closed = true;
    if (why) this.#wait = LAST_WAIT_MS;
    this.#onLink(link, why);
    if (this.#closed) return;
    this.#retry = setTimeout(() => this.#connect(), this.#wait);
    this.#wait = Math.min(this.#wait * 2, LAST_WAIT_MS);
  }

  #connect() {
    this.#drop();
    if (this.#closed) return;
    let socket;
    try { socket = socketTo(this.#hub.origin); } catch { return this.#lost(); } // An address that the browser refuses.
    this.#socket = socket;
    socket.binaryType = 'arraybuffer';
    let keyOfSound = null;
    const lost = (...how) => { if (this.#socket === socket) this.#lost(...how); };
    this.#answer = setTimeout(lost, ANSWER_MS);
    socket.onclose = () => lost();
    socket.onerror = () => lost();
    socket.onmessage = ({ data }) => {
      if (this.#socket !== socket) return;
      if (typeof data !== 'string') { // Sound. An app without a voice has not asked for any.
        if (!this.soundKey || !this.onSound) return;
        return this.onSound(new Uint8Array(data)) === false ? lost() : this.#heard();
      }
      const envelope = readEnvelope(data);
      if (envelope.t === 'challenge' && !this.#channel) {
        const mine = freshKey(), key = sharedKey(this.#hub.key, mine, envelope.key, 'phone');
        if (!key) return lost('offline', versionOf(envelope) > VERSION ? 'old app' : 'old computer');
        this.#channel = new Channel(key, 'phone');
        keyOfSound = soundKey(key);
        socket.send(JSON.stringify({ t: 'hello', device: this.#hub.deviceId, key: mine.half, box: JSON.parse(this.#channel.seal({ type: 'hello' })).box })); // The box proves that it holds the key.
      } else if (envelope.t === 'denied') {
        lost('offline', 'unknown'); // Anyone on the network can say this. The key and the messages that wait stay.
      } else if (envelope.t === 'box' && this.#channel) {
        const message = this.#channel.open(envelope.box);
        if (!message) return lost();
        if (message.type === 'removed') return lost('denied');
        this.#heard();
        if (message.type === 'filePart') this.#parts = Math.max(0, this.#parts - 1);
        if (message.type === 'pong' || !fitsPhone(message)) return;
        if (message.type === 'ready') {
          clearTimeout(this.#answer);
          this.#wait = 1000;
          this.soundKey = keyOfSound;
          this.#onLink('online');
        }
        this.#onMessage(message);
      }
    };
  }
}
