// The messages the phone and the hub exchange, and how they are encrypted. Works in Node and in a browser bundle.
//
// Pairing: the QR code holds a one-time secret after the "#" of a link. That part
// of a link is never sent over the network. The phone proves it saw the secret and
// gets its own long-term key back, encrypted with it.
//
// Pairing and every later connection mix what both sides know with a key that both
// make fresh (X25519). So recorded traffic cannot be replayed, and it stays closed
// even when the pairing link or the key of a phone is found out later. Messages are
// numbered and carry their direction, so they cannot be repeated, reordered or reflected.
//
// Both sides ignore a message type they do not know.
import nacl from 'tweetnacl';

/** Goes up when an older app or hub would misunderstand the messages. */
export const VERSION = 3;
/** The largest message a phone may send, in bytes. */
export const MAX_BYTES = 256 * 1024;
/** Longest photo from a phone, in base64. Closed and written as text it still fits into MAX_BYTES. */
export const MAX_PHOTO = 180_000;
/** The longest message a person may write, in characters. */
export const MAX_TEXT = 20_000;
/** Longest texts in the other messages, in characters. The app can use them for its text fields. */
export const MAX = { name: 40, fact: 240, note: 500, address: 2000, model: 200, key: 2000, trigger: 60, triggers: 8, say: 600 };

// ---- Shared shapes ----

/** @typedef {'thinking'|'searching'|'reading'|'writing'|'checking'|'sending'|'running'|'waiting'} Verb
 *  The status word on the phone. There are these eight and no others. */
export const VERBS = ['thinking', 'searching', 'reading', 'writing', 'checking', 'sending', 'running', 'waiting'];

/** @typedef {{ id: string, verb: Verb, text: string, state: 'open'|'done'|'failed'|'stopped', at: number, ended?: number, waited?: number, later?: true, where?: 'mind'|'computer'|'web'|'home', helper?: Helper }} Step
 *  text is written by code and has up to 160 characters. Only what Beeko itself said before it did something, with the verb "thinking", comes whole.
 *  where: what it works with. mind: memory, skills and schedules. waited: the milliseconds in which the person was asked, which is no work. later: it failed, and that was put right by a later step. */
/** @typedef {{ doing?: string, found?: string, why?: string, spent?: number, sent?: number }} Helper   The step of one helper, or with sent the step that sent so many of them. doing: what it looks at now. found: the start of its result, which may hold words from outside, so it is shown as plain text only. why: why it has none. spent: tokens. */

/** @typedef {{ text: string, state: 'todo'|'doing'|'done'|'blocked', started?: number, ended?: number }} PlanStep
 *  The hub fills in the times when a state changes, so the app can show "Step 2 of 4, 3s". */

/** @typedef {{ id: string, name: string, type: string, size: number, until: number }} FileInfo */

/** @typedef {{ id: string, text: string }} UsedFact   A saved fact that comes up in this reply: its own words stand in what Beeko wrote. Nobody can tell whether the AI leaned on it. The text stays as it was then. */

/** @typedef {{ state: 'open'|'done'|'fixed'|'failed', text: string, looked: string[], fine?: (boolean|null)[] }} Check
 *  Beeko looks at the result before it says done. text is one sentence for the person. looked holds a line of at most 160 characters for each thing it looked at, 10 at most.
 *  fine: for each of these lines, whether it is as it should be. null when that cannot be told.
 *  fixed: it did or wrote something better. failed: it could not look, or something is not right; text says which. */

/** @typedef {{ id: string, role: 'user'|'assistant', text: string, at: number,
 *   ended?: number,                                       // a reply: when all of it was over, its check too
 *   status?: 'stopped'|'error', error?: string,          // set when a reply did not finish normally
 *   about?: 'model',                                      // with error: the AI service or its key is the reason. Offer the settings
 *   state?: 'waiting',                                    // sent during a run, not read yet
 *   voice?: boolean,                                      // the person spoke it
 *   cut?: boolean,                                        // reached the length limit; offer "Continue"
 *   from?: { job: string, name: string },                 // a schedule made Beeko speak first
 *   steps?: Step[], plan?: PlanStep[], files?: FileInfo[],
 *   used?: UsedFact[],                                    // 8 at most
 *   check?: Check,                                        // missing when there was nothing to check
 *   outside?: boolean,                                    // used a file or web page, or one stands further up in the chat; show addresses before opening
 *   phone?: string,                                       // a notice of the server itself: the phone with this name can use it now
 *   open?: { title: string, links: { label: string, url: string }[] },   // the button that stays when the phone opened nothing
 *   talk?: { name: string, number: string, seconds: number, outcome: string, text: string, lines: { who: 'us'|'them'|'ask'|'you', text: string }[], read?: string, money?: string[] },   // a call, word for word
 *   brief?: object, why?: string, mute?: string,          // what Beeko said by itself: see from-hub/itself.js
 *   cost?: { input: number, cached: number, output: number }   // tokens
 * }} ChatMessage */

/** @typedef {{ id: string, kind: 'allow'|'question', at: number,
 *   messageId?: string,                                   // the reply that waits; missing for a scheduled run
 *   job?: { id: string, name: string },                   // the scheduled run that waits
 *   about?: 'file'|'command'|'home'|'web'|'screen'|'memory'|'schedule'|'mail'|'calendar'|'connection'|'browser'|'message'|'call'|'order'|'skill',   // allow only: picks the icon
 *   title: string,
 *   exact?: string,                                       // what will happen, letter for letter, fixed width
 *   change?: { before: string, after: string, more: number },   // a file change: 40 lines at most, more = lines not shown
 *   detail?: string, said?: string, warning?: string,
 *   options?: string[],                                   // question only
 *   always?: string,                                      // text of the "Always allow" button; missing when not offered
 *   machine?: string,                                    // where it happens, when it is not this server
 *   picture?: string,                                    // a JPEG as base64, such as the button that would be pressed
 *   sign?: { id: string, text: string, by: 'tap'|'finger', must?: boolean, always?: string, no?: string },   // the phone shows title and exact text out of this text, signs it and answers with the proof. by: with its quiet key, or with the one behind finger, face or PIN. must: the text comes from another machine and nothing else is a yes, so the phone draws the card from the text alone and shows the rest as words of the server. A text that says so itself (yes.js) needs no must. always: what it signs for "Always allow", when it is the same text with what lasts behind it. no: why nothing that this phone signs would count, and what to do
 *   hand?: { open?: { label: string, url: string }[], copy: [string, string][] },   // the person finishes it in another app of the phone: see from-hub/base.js. open: each is a yes button and a real link, and the answer says what it did
 *   pick?: 'contact'|'search',                            // question only: the phone offers its contacts, or the page where a search is chosen
 *   serious?: boolean,                                    // the button must be held for one second
 *   expires: number }} Card
 *  said is text the model wrote; show it in quotation marks. The iPhone and Android app asks for the fingerprint,
 *  face or phone code before it answers yes to a card with about 'command' or with serious. */

/** @typedef {{ id: string, kind: 'reminder'|'task'|'watch', name: string, what: string, words: string,
 *   on: boolean, running: boolean, next: number|null, target?: string, order?: object,   // order: a standing order, see from-hub/itself.js
 *   last?: { at: number, outcome: 'done'|'nothing_new'|'blocked'|'failed', message: string } }} Job
 *  words is the time in plain words, such as "Weekdays at 07:30". */

/** @typedef {{ id: string, at: number, text: string }} Upcoming   A reminder the phone can set as its own notification. */
/** @typedef {{ id: string, file: 'memory'|'you', date: string, text: string, when: string[] }} Fact */
/** @typedef {{ id: string, name: string, pairedAt: number, lastSeen: number, here: boolean, thisOne: boolean, keys?: ('tap'|'finger')[] }} Phone   keys: which keys of it the server knows */
/** @typedef {{ id: string, label: string, kind: string, at: number, lastUsed: number }} AllowedEntry */
/** @typedef {{ name: string, description: string, mine: boolean, off?: string, foreign?: true }} SkillInfo   off says why it is hidden. foreign: somebody else wrote it. */

/** @typedef {{ baseUrl: string, model: string, ready: boolean,
 *   thinking: boolean, tools: 'native'|'text'|'none', images: boolean, local: boolean, note?: string, zone: string,
 *   home: { url: string, ready: boolean } | null,
 *   voice?: Voice,                                        // missing on an older server, and that one ends the connection when it gets sound
 *   quiet: { from: string, to: string } | null, checkIn: string[],
 *   names: { person: string, beeko: string }, webSearch: boolean }} Settings */

/** @typedef {{ state: 'none'|'loading'|'checking'|'trying'|'ready', size: number, got?: number, error?: string, weak?: string, again?: boolean, later?: string }} VoiceFile
 *  Beeko's own voice as a file on the server. size and got in bytes. The others are whole sentences for the person. error: loading or deleting did not work.
 *  weak: this server cannot speak itself. again: because a file is damaged, so only a new download helps. later: not at this moment, and it is tried again each time somebody wants to listen. */
/** @typedef {{ by: 'phone'|'own'|'service', voice: string, file: VoiceFile, service: { id: string, ready: boolean, voice: string, name?: string, error?: string }|null }} Voice
 *  How the server speaks. by: who was chosen. voice: which of Beeko's own voices, see voices.js. */

// ---- From the phone ----

/** @typedef {{ type: 'send', id: string, text: string, voice?: boolean, mail?: string, event?: string, heard?: { id: string, upTo: number } }
 *     // heard: the person interrupted. id: the message of Beeko that was being said, upTo: how many characters of its text had been said. Passed over when it does not fit
 * | { type: 'stop', messageId?: string, job?: string }
 * | { type: 'setModel', baseUrl: string, model: string, key?: string }
 * | { type: 'clear' } | { type: 'unpair' } | { type: 'getPhones' }
 * | { type: 'removePhone', id: string } | { type: 'renamePhone', id: string, name: string }
 * | { type: 'ping' }                                                                  // asks for "pong". Connection does this by itself
 * | { type: 'phoneInfo', zone: string, lang?: string, app: 'web'|'ios'|'android', version: number, can?: string[] }   // can: place, photo, contact, calendar, open, sign, push
 * | { type: 'answer', id: string, choice?: 'once'|'always'|'no', text?: string, note?: string, more?: boolean, proof?: Proof, did?: 'opened'|'sent'|'cancelled'|'nothing' }
 *     // more, only with 'no': the no counts at once, and the reason may still follow in a second answer { id, choice: 'no', note? }
 *     // proof: for a card with sign. did: what became of a link of hand.open
 * | { type: 'getChallenge' }                                                          // asks for "challenge"
 * | { type: 'phoneKey', by: 'tap'|'finger', key?: string, spki?: string, clientData?: string, authData?: string, proof?: Proof }
 *     // a new key of this phone. tap: key, the open half of an Ed25519 key. finger: spki from the app, clientData and authData of a new passkey from a browser.
 *     // proof: the finger key that was there before, over the challenge. Answered with "phones", where keys names it, or with settingsError about 'key'
 * | { type: 'opened', proof: Proof }                                                  // the app was opened with finger, face or PIN: the finger key over the challenge
 * | { type: 'older', before: string }
 * | { type: 'getFile', id: string, from: number }
 * | { type: 'getMemory' }
 * | { type: 'editFact', id: string, text: string, when?: string[] }                   // an empty text forgets it
 * | { type: 'addFact', id?: string, file: 'memory'|'you', text: string, when?: string[] }   // id: any new one, so that "refused" can name it
 * | { type: 'undo', id: string }
 * | { type: 'getAllowed' } | { type: 'removeAllowed', id: string }
 * | { type: 'setJob', id: string, on?: boolean, remove?: boolean, runNow?: boolean }
 * | { type: 'getSkills' }
 * | { type: 'setHome', url: string, token?: string, print?: string, remove?: boolean }  // print: the certificate that the person compared
 * | { type: 'setOptions', thinking?: boolean, quiet?: { from: string, to: string }|null, checkIn?: string[],
 *     names?: { person: string, beeko: string }, webSearch?: boolean }
 * | { type: 'shown', jobs: { id: string, at: number }[] }
 *     // The voice. text is written the way it is spoken, 600 characters at most. first: little sound is waiting, so quick is better than perfect. id: a new number for each piece, also the id of its sound
 * | { type: 'wakeVoice' }                                                             // somebody is about to listen. Answered by "awake"
 * | { type: 'say', id: number, text: string, lang?: string, speed?: number, first?: boolean }   // speed: 0.7 to 1.4. Answered by "saying" and sound, or by "unsaid"
 * | { type: 'hush' }                                                                  // nothing more of what this phone asked for
 * | { type: 'setVoice', by: 'phone'|'own'|'service', voice?: string, service?: 'elevenlabs'|'cartesia'|'deepgram', key?: string, remove?: boolean }
 * | { type: 'voiceFile', do: 'load'|'stop'|'remove'|'check'|'again', of?: 'voice'|'ear' }
 * | { type: 'getVoices' } | { type: 'trySay', id: number, voice: string }               // the voices of the service, and one of them to listen to
 * | { type: 'setEar', by: 'phone'|'own' } | { type: 'ear', do: 'open'|'finish'|'close', id: number, lang?: string }   // not used yet
 * } FromPhone
 * The messages of the abilities stand in from-phone/<name>.js. */
/** @typedef {{ key: string, sig: string, clientData?: string, authData?: string }} Proof   base64url. key: the hash of the key. The last two come from a passkey */

// ---- From the hub ----

/** @typedef {{ type: 'ready', version: number, now?: number, hubName: string, settings: Settings, history: ChatMessage[], more: boolean, busy: boolean,
 *     status: { id: string, verb: Verb, text?: string }|null, cards: Card[], jobs: Job[], upcoming: Upcoming[],
 *     screen?: boolean,                                               // false: the server has no screen, so do not offer a picture of it
 *     pair?: string,                                                  // the whole command that prints a new pairing code there, such as "sudo beeko pair"
 *     folder?: string }                                               // where the server keeps what Beeko knows, such as "/var/lib/beeko/.beeko"
 * | { type: 'message', message: ChatMessage }                         // new, or replaces the one with the same id
 * | { type: 'delta', id: string, text: string }
 * | { type: 'aside', id: string, step?: Step, drop?: boolean }        // empty the bubble; with step, its text became that step
 * | { type: 'status', id: string, verb: Verb, text?: string }
 * | { type: 'step', id: string, step: Step }                          // id is the message
 * | { type: 'plan', id: string, steps: PlanStep[] }
 * | { type: 'used', id: string, facts: UsedFact[] }                   // all of them each time
 * | { type: 'check', id: string, check: Check }                       // the answer stays in the bubble. A better one comes with "done"
 * | { type: 'seen', ids: string[] }
 * | { type: 'ask', card: Card }
 * | { type: 'asked', id: string, outcome: 'once'|'always'|'no'|'answered'|'expired'|'closed' }
 * | { type: 'done', message: ChatMessage }
 * | { type: 'history', messages: ChatMessage[], more: boolean }
 * | { type: 'file', id: string, file: FileInfo }                      // id is the message
 * | { type: 'filePart', id: string, from: number, data?: string, last?: boolean, error?: string }   // data is base64url
 * | { type: 'memory', facts: Fact[], full?: boolean,
 *     changed?: { id: string, how: 'saved'|'changed'|'forgotten'|'tidied', text: string, undo?: string } }
 * | { type: 'phones', phones: Phone[], told?: { text: string, by: string, at: number }[] }   // told: what phones changed lately, 20 at most, newest first
 * | { type: 'jobs', jobs: Job[], upcoming: Upcoming[], changed?: { id: string, undo?: string } }
 * | { type: 'allowed', entries: AllowedEntry[] }
 * | { type: 'skills', skills: SkillInfo[] }
 * | { type: 'settings', settings: Settings }
 * | { type: 'settingsError', error: string, about?: string, of?: string, print?: string }  // print: a certificate that the person has to compare
 *     // about 'locked': this phone is closed. It opens with "opened", and then sends the message of the type in of once more
 * | { type: 'challenge', challenge: string } | { type: 'told', text: string, by: string, at: number }
 * | { type: 'voice', voice: Voice }                                   // how far the file is, or what it can do now
 * | { type: 'awake', ready: boolean, why?: 'busy'|'weak'|'failed'|'service' }   // who will speak: the server, or without ready the phone
 * | { type: 'saying', id: number, seconds: number }                   // this piece is made and takes so long. Comes before its sound, and only for the own voice
 * | { type: 'unsaid', ids: number[], why: 'busy'|'weak'|'failed'|'service', error?: string }   // these will not come
 * | { type: 'voices', voices: { id: string, name: string, about?: string }[], error?: string }
 * | { type: 'cleared' }
 * | { type: 'pong' } | { type: 'removed' }                            // Connection keeps these two for itself. removed: this phone was taken off the list
 * | { type: 'refused', id: string, error: string, about?: 'send'|'answer'|'fact'|'undo'|'job'|'phone'|'sign'|'call' }} FromHub
 * The messages of the abilities stand in from-hub/<name>.js. */

/** What the app tells the person when the hub and the app do not have the same version, or an empty string. */
export function updateNote(hubVersion, appVersion = VERSION) {
  const hub = hubVersion ?? 1; // The first hub did not send a version.
  return hub === appVersion ? '' : hub < appVersion ? 'Update Beeko on your server' : 'Update this app';
}

// ---- Encryption ----

/** @typedef {{ t: 'challenge', v: number, key: string } | { t: 'pair', id: string, key: string, box: string } | { t: 'paired', box: string }
 *   | { t: 'hello', device: string, key: string, box: string } | { t: 'denied', reason: 'device'|'code'|'wait' } | { t: 'box', box: string }} Envelope
 *  Unencrypted envelopes. None of them carries anything private, and anyone on the network can send them. So "denied" is only a hint.
 *  wait: too many wrong codes came from the same address. key is the open half of a fresh pair of keys. */

/** @typedef {{ deviceId: string, key: string, hubName: string }} PairReply */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** @param {Uint8Array} bytes */
export function toBase64(bytes) {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @param {string} text */
export function fromBase64(text) {
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export const randomId = (bytes = 12) => toBase64(nacl.randomBytes(bytes));

/** @param {Uint8Array} key @param {unknown} value */
export function seal(key, value) {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(encoder.encode(JSON.stringify(value)), nonce, key);
  const out = new Uint8Array(nonce.length + box.length);
  out.set(nonce);
  out.set(box, nonce.length);
  return toBase64(out);
}

/** Returns null for anything that was not sealed with this key. */
export function open(key, text) {
  try {
    const bytes = fromBase64(text);
    const size = nacl.secretbox.nonceLength;
    const plain = nacl.secretbox.open(bytes.slice(size), bytes.slice(0, size), key);
    return plain ? JSON.parse(decoder.decode(plain)) : null;
  } catch {
    return null;
  }
}

/** What came in, or an empty object when it is no envelope. */
export function readEnvelope(data) {
  try { return Object(JSON.parse(String(data))); } catch { return {}; }
}

/** A key for one connection. half may be seen by everyone. */
export function freshKey() {
  const { publicKey, secretKey } = nacl.box.keyPair();
  return { half: toBase64(publicKey), secret: secretKey };
}

/** The key of one connection, the same on both sides, or null when something is not a key.
 *  known is what both sides had before: the secret of a pairing code or the key of a phone. It proves who is there.
 *  @param {string} known @param {ReturnType<typeof freshKey>} mine @param {string} theirs @param {'hub'|'phone'} side */
export function sharedKey(known, mine, theirs, side) {
  const old = keyBytes(known), other = keyBytes(theirs);
  if (!old || !other) return null;
  const halves = side === 'hub' ? [mine.half, theirs] : [theirs, mine.half];
  const parts = [encoder.encode('beeko-connection-v3'), old, nacl.box.before(other, mine.secret), encoder.encode(halves.join('.'))];
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return nacl.hash(all).slice(0, nacl.secretbox.keyLength);
}
/** Every key here has 32 bytes, which are 43 letters. */
function keyBytes(text) { return typeof text === 'string' && /^[\w-]{43}$/.test(text) ? fromBase64(text) : null; }

/** One encrypted connection, seen from one side. */
export class Channel {
  #sent = 0;
  #received = 0;
  #key;
  #side;

  /** @param {Uint8Array} key @param {'hub'|'phone'} side */
  constructor(key, side) {
    this.#key = key;
    this.#side = side;
  }

  /** Returns the text to send. */
  seal(message) {
    return JSON.stringify({ t: 'box', box: seal(this.#key, { from: this.#side, n: this.#sent++, m: message }) });
  }

  /** Returns the message, or null when it was changed, repeated, out of order or not from the other side. */
  open(box) {
    const value = open(this.#key, box);
    if (!value || value.from === this.#side || value.n !== this.#received || !value.m) return null;
    this.#received++;
    return value.m;
  }
}

/** The key for sound (sound-line.js), made from the key of this one connection. Nobody can get back from it to that key. @param {Uint8Array} key @returns {Uint8Array} */
export function soundKey(key) {
  const label = new TextEncoder().encode('beeko-sound-v1'), all = new Uint8Array(label.length + key.length);
  all.set(label); all.set(key, label.length);
  return nacl.hash(all).slice(0, 32);
}

/** @typedef {{ origin: string, id: string, secret: string }} PairLink */

/** @param {PairLink} link */
export const pairLink = (link) => `${link.origin}/#pair=${link.id}.${link.secret}`;

/** @returns {PairLink|null} */
export function parsePairLink(text) {
  const match = /^(https?:\/\/[^/#?\s]+)\/?#pair=([\w-]+)\.([\w-]+)$/.exec(text.trim());
  if (!match || !keyBytes(match[3])) return null;
  return { origin: match[1], id: match[2], secret: match[3] };
}
