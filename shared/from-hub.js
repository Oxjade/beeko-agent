// Checks once, where messages arrive, that each has the fields the app builds on. What does not fit is dropped, so that no other file has to expect it.
// The shapes are described in protocol.js. A field or a type that is not known is no mistake: a newer hub may send more.
import { messages, more } from './from-hub/index.js';
import { VERBS } from './protocol.js';

const text = (value) => typeof value === 'string', number = (value) => Number.isFinite(value), yes = (value) => typeof value === 'boolean';
const of = (...all) => (value) => all.includes(value), or = (...all) => (value) => all.some((check) => check(value)), none = (value) => value === null;
const id = (value) => text(value) && value !== '', verb = of(...VERBS);
const list = (check) => (value) => Array.isArray(value) && value.every(check);
/** A "?" marks a field that may be missing. */
const like = (fields) => {
  const all = Object.entries(fields).map(([key, check]) => [key.replace('?', ''), key.endsWith('?'), check]);
  return (value) => value !== null && typeof value === 'object' && all.every(([key, may, check]) => (may && value[key] === undefined) || check(value[key]));
};

const kit = { like, list, text, number, yes, of, or, none, id }, extra = more(kit);

const step = like({ id, verb, text, state: of('open', 'done', 'failed', 'stopped'), at: number, 'ended?': number, 'waited?': number, 'later?': yes, 'where?': text, 'helper?': like({ 'doing?': text, 'found?': text, 'why?': text, 'spent?': number, 'sent?': number }) });
const plan = list(like({ text, state: of('todo', 'doing', 'done', 'blocked'), 'started?': number, 'ended?': number }));
const file = like({ id, name: text, type: text, size: number, until: number });
const used = list(like({ id, text })), check = like({ state: of('open', 'done', 'fixed', 'failed'), text, looked: list(text), 'fine?': list(or(yes, none)) });
const chat = like({
  id, role: of('user', 'assistant'), text, at: number, 'ended?': number, 'status?': text, 'error?': text, 'about?': text, 'state?': text, 'voice?': yes, 'cut?': yes, 'outside?': yes, 'phone?': text,
  'from?': like({ job: id, name: text }), 'steps?': list(step), 'plan?': plan, 'files?': list(file), 'used?': used, 'check?': check, ...extra.chat,
});
const card = like({
  id, kind: of('allow', 'question'), at: number, title: text, expires: number, 'messageId?': id, 'job?': like({ id, name: text }), 'about?': text,
  'exact?': text, 'change?': like({ before: text, after: text, more: number }), 'detail?': text, 'said?': text, 'warning?': text, 'options?': list(text), 'always?': text, 'serious?': yes, 'edit?': text, // edit: the words that the person may change on the card
  ...extra.card,
});
const job = like({ id, kind: text, name: text, what: text, words: text, on: yes, running: yes, next: or(number, none), 'target?': text, 'last?': like({ at: number, outcome: text, message: text }), ...extra.job });
const upcoming = list(like({ id, at: number, text }));
// How the server speaks. file: Beeko's own voice as a file on the server, with its size and how much has arrived, in bytes.
const pack = like({ state: of('none', 'loading', 'checking', 'trying', 'ready'), size: number, 'got?': number, 'error?': text, 'weak?': text, 'again?': yes, 'later?': text });
const voice = like({
  by: of('phone', 'own', 'service'), voice: text, file: pack, 'ear?': like({ by: of('phone', 'own'), file: pack }),
  service: or(none, like({ id: of('elevenlabs', 'cartesia', 'deepgram'), ready: yes, voice: text, 'name?': text, 'error?': text })),
});
const settings = like({
  baseUrl: text, model: text, ready: yes, thinking: yes, tools: text, images: yes, local: yes, 'note?': text, zone: text, webSearch: yes, checkIn: list(text),
  'voice?': voice, home: or(none, like({ url: text, ready: yes })), quiet: or(none, like({ from: text, to: text })), names: like({ person: text, beeko: text }), ...extra.settings,
});
const status = like({ id, verb, 'text?': text });

const FROM_HUB = Object.fromEntries(Object.entries({
  ready: { version: number, 'now?': number, hubName: text, settings, history: list(chat), more: yes, busy: yes, status: or(none, status), cards: list(card), jobs: list(job), upcoming, 'screen?': yes, 'abilities?': list(text), 'pair?': text, 'folder?': text },
  message: { message: chat }, done: { message: chat }, delta: { id, text }, aside: { id, 'step?': step }, status: { id, verb, 'text?': text }, step: { id, step }, plan: { id, steps: plan }, used: { id, facts: used }, check: { id, check },
  seen: { ids: list(id) }, ask: { card }, asked: { id, outcome: text }, history: { messages: list(chat), more: yes }, file: { id, file },
  filePart: { id, from: number, 'data?': text, 'last?': yes, 'error?': text },
  memory: { facts: list(like({ id, file: text, date: text, text, when: list(text) })), 'full?': yes, 'changed?': like({ id, how: text, text, 'undo?': id }) },
  phones: { phones: list(like({ id, name: text, pairedAt: number, lastSeen: number, here: yes, thisOne: yes, 'keys?': list(text) })), 'told?': list(like({ text, by: text, at: number })) },
  jobs: { jobs: list(job), upcoming, 'changed?': like({ id, 'undo?': id }) },
  allowed: { entries: list(like({ id, label: text, kind: text, at: number, lastUsed: number })) }, skills: { skills: list(like({ name: text, description: text, mine: yes, 'off?': text })) },
  voice: { voice }, awake: { ready: yes, 'why?': of('busy', 'weak', 'failed', 'service') }, saying: { id: number, seconds: number }, unsaid: { ids: list(number), why: of('busy', 'weak', 'failed', 'service'), 'error?': text }, hears: { id: number, is: of('ready', 'began', 'words', 'heard', 'nothing', 'busy', 'gone'), 'text?': text }, voices: { voices: list(like({ id: text, name: text, 'about?': text })), 'error?': text },
  settings: { settings }, settingsError: { error: text, 'about?': text, 'of?': text, 'print?': text }, cleared: {}, refused: { id, error: text, 'about?': text }, pong: {}, removed: {},
  ...messages(kit),
}).map(([type, fields]) => [type, like(fields)]));

/** Whether the app can use this message. A type that is not known here fits: the app passes over it. */
export function fitsPhone(message) {
  const type = message?.type;
  return text(type) && (!Object.hasOwn(FROM_HUB, type) || FROM_HUB[type](message));
}
export const TYPES = Object.keys(FROM_HUB);
