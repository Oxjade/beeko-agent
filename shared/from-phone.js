// What a phone may send: every message, its fields, and how long they may be. The server checks each one before anything else looks at it.
// The messages of an ability stand in from-phone/<name>.js. A file of its own, because the app does not need it when it starts.
import { between, code, count, flag, isId, isProof, list, oneOf, plain, some, time, whole, words } from './checks.js';
import * as browser from './from-phone/browser.js';
import * as connect from './from-phone/connect.js';
import * as helpers from './from-phone/helpers.js';
import * as itself from './from-phone/itself.js';
import * as machines from './from-phone/machines.js';
import * as people from './from-phone/people.js';
import * as ring from './from-phone/ring.js';
import * as watch from './from-phone/watch.js';
import { MAX, MAX_TEXT } from './protocol.js';

/** @typedef {import('./protocol.js').FromPhone} FromPhone */

const more = Object.assign({}, ...[browser, connect, helpers, itself, machines, people, ring, watch].map((one) => one.messages));
const name = plain(MAX.name);
const triggers = list(MAX.triggers, words(MAX.trigger));
function zone(value) {
  try { return some(64)(value) && Boolean(new Intl.DateTimeFormat('en', { timeZone: value })); } catch { return false; }
}

// What each message must hold. A "?" marks a field that may be missing. A "~" as well, and when it is wrong it is left out, because the rest counts without it.
export const fromPhone = {
  // mail, event: what the message is about, as it stood in opens
  send: { id: isId, text: some(MAX_TEXT), 'voice?': flag, 'mail?': words(500), 'event?': words(60), 'heard~': (value) => isId(value?.id) && whole(value?.upTo) },
  stop: { 'messageId?': isId, 'job?': isId },
  setModel: { baseUrl: some(MAX.address), model: words(MAX.model), 'key?': words(MAX.key) },
  clear: {}, unpair: {}, getPhones: {}, getMemory: {}, getAllowed: {}, getSkills: {}, ping: {},
  removePhone: { id: isId },
  renamePhone: { id: isId, name: (value) => name(value) && value.trim() !== '' },
  phoneInfo: { zone, 'lang?': words(MAX.name), app: oneOf('web', 'ios', 'android'), version: whole, 'can?': list(20, words(20)) },
  answer: { id: isId, 'choice?': oneOf('once', 'always', 'no', 'change'), 'text?': words(MAX_TEXT), 'note?': words(MAX.note), 'more?': flag, 'proof?': isProof, 'did?': oneOf('opened', 'sent', 'cancelled', 'nothing') },
  getChallenge: {},
  phoneKey: { by: oneOf('tap', 'finger'), 'key?': code(64), 'spki?': code(4096), 'clientData?': code(4096), 'authData?': code(4096), 'proof?': isProof },
  opened: { proof: isProof },
  older: { before: isId },
  getFile: { id: isId, from: whole },
  editFact: { id: isId, text: words(MAX.fact), 'when?': triggers },
  addFact: { 'id?': isId, file: oneOf('memory', 'you'), text: some(MAX.fact), 'when?': triggers },
  undo: { id: isId },
  removeAllowed: { id: isId },
  setJob: { id: isId, 'on?': flag, 'remove?': flag, 'runNow?': flag },
  setHome: { url: words(MAX.address), 'token?': words(MAX.key), 'print?': words(120), 'remove?': flag },
  setOptions: {
    'thinking?': flag, 'webSearch?': flag, 'checkIn?': list(2, time),
    'quiet?': (value) => value === null || (time(value?.from) && time(value?.to)),
    'names?': (value) => name(value?.person) && name(value?.beeko),
  },
  // by: 'phone' the voice of the phone, 'own' one of Beeko's voices, 'service' the voice of a service with the person's key.
  setVoice: { by: oneOf('phone', 'own', 'service'), 'voice?': words(80), 'service?': oneOf('elevenlabs', 'cartesia', 'deepgram'), 'key?': words(MAX.key), 'remove?': flag },
  setEar: { by: oneOf('phone', 'own') },
  voiceFile: { do: oneOf('load', 'stop', 'remove', 'check', 'again'), 'of?': oneOf('voice', 'ear') },
  getVoices: {}, trySay: { id: count, voice: words(80) },
  // One sentence, already written the way it is spoken. first: nothing else is being said, so quick is better than perfect.
  wakeVoice: {}, say: { id: count, text: some(MAX.say), 'lang?': words(MAX.name), 'speed?': between(0.7, 1.4), 'first?': flag }, hush: {},
  // id: a new number for each time the person has the word. finish: they tapped, so what was heard counts now. close: throw it away.
  ear: { do: oneOf('open', 'finish', 'close'), id: count, 'lang?': words(MAX.name) },
  shown: { jobs: list(40, (item) => isId(item?.id) && whole(item?.at)) },
  ...more,
};

/**
 * Checks a message from a phone: its fields, their kinds and their sizes. Fields that are not known are left out.
 * @returns {{ message: FromPhone } | { error: string, id?: string } | null} null for a type that is not known. error is written for the person.
 */
export function checkFromPhone(message) {
  const type = message?.type;
  if (typeof type !== 'string' || !Object.hasOwn(fromPhone, type)) return null;
  const clean = { type };
  for (const [key, check] of Object.entries(fromPhone[type])) {
    const field = key.replace(/[?~]$/, '');
    const value = message[field];
    if (value === undefined && field !== key) continue;
    if (!check(value) && key.endsWith('~')) continue;
    if (!check(value)) return { error: problem(type, field, value), id: isId(message.id) ? message.id : undefined };
    clean[field] = value;
  }
  return { message: clean };
}
function problem(type, field, value) {
  if (type !== 'send' || field !== 'text') return 'Something in that was missing, too long or not written correctly.';
  return typeof value === 'string' && value.length > MAX_TEXT ? 'That message is too long. Split it into smaller parts.' : 'That message was empty.';
}
