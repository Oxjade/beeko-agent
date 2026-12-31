// Texts and calls to other people, and what a phone lends.
import { flag, isId, list, number, oneOf, plain, some, words } from '../checks.js';
import { MAX_PHOTO } from '../protocol.js';

/** Whether an object holds these fields and no others. A "?" marks one that may be missing. */
const of = (fields) => (value) => value !== null && typeof value === 'object' && Object.keys(value).every((key) => Object.hasOwn(fields, key) || Object.hasOwn(fields, `${key}?`)) && Object.entries(fields).every(([key, check]) => { const one = value[key.replace('?', '')]; return one === undefined ? key.endsWith('?') : check(one); });

export const messages = {
  lent: {
    id: isId, ok: flag, 'why?': words(200),   // no: the person said no. denied: the settings of the phone. none: the phone cannot
    'lat?': number, 'lon?': number, 'near?': number, 'photo?': words(MAX_PHOTO),   // photo: a JPEG as base64
    'contact?': of({ name: some(200), 'numbers?': list(10, words(40)), 'mails?': list(10, words(200)), 'notes?': words(1000) }),   // the one whom the person tapped
    'events?': list(100, of({ title: words(200), start: some(40), end: some(40), 'whole?': flag, 'where?': words(200), 'notes?': words(500) })),   // start and end like 2026-12-24T18:00:00+01:00, for whole days 2026-12-24, and then end is the last one
  },
  getLine: {}, addNever: { number: words(32) }, removeNever: { number: words(20) },   // addNever: written by hand, so with spaces and without a country code
  callVoice: { do: oneOf('load', 'stop', 'remove') },   // the voice and the ear of calls: a file on the server
  callDo: { id: isId, do: oneOf('stop', 'take', 'tell'), 'text?': words(500) },   // tell: a line for the one who speaks, never read out word for word
  setLine: {
    'service?': oneOf('twilio', 'telnyx'), 'account?': words(64), 'key?': words(64), 'secret?': words(128), 'token?': words(128), 'number?': words(32), 'address?': words(2000), 'owner?': plain(40), 'own?': words(32), 'voicemail?': flag,
    'incoming?': oneOf('off', 'forward', 'message'), 'sender?': oneOf('own', 'number'), 'detect?': flag, 'cost?': (value) => number(value) && value >= 0.01 && value <= 50, 'replace?': flag, 'remove?': flag,   // cost: the most one text or call may cost, in USD. replace: calls to the number lead somewhere else today, and the person has agreed
  },
};
