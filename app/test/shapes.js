// Whether a message to the phone has the fields that shared/protocol.js describes. Used for the made-up server and for the messages in the tests.
import assert from 'node:assert/strict';
import { messages, more } from '../../shared/from-hub/index.js';
import { VERBS } from '../../shared/protocol.js';

const text = (v) => typeof v === 'string', yes = (v) => typeof v === 'boolean', number = (v) => Number.isFinite(v), id = (v) => text(v) && /^[\w-]{1,64}$/.test(v);
const of = (...all) => (v) => all.includes(v), or = (...all) => (v) => all.some((check) => check(v)), none = (v) => v === null;
const list = (check) => (v) => Array.isArray(v) && v.every(check), like = (fields) => (v) => { fit(v, fields); return true; };

/** A "?" marks a field that may be missing. A field that is not listed is a mistake. */
function fit(value, fields, where = '') {
  assert.equal(typeof value, 'object', `${where} is not an object`);
  for (const [key, check] of Object.entries(fields)) {
    const name = key.replace('?', '');
    if (value[name] === undefined && name !== key) continue;
    assert.ok(check(value[name]), `${where || 'message'}: ${name} is ${JSON.stringify(value[name])?.slice(0, 80)}`);
  }
  const known = Object.keys(fields).map((key) => key.replace('?', ''));
  for (const key of Object.keys(value)) assert.ok(known.includes(key), `${where || 'message'} has an unknown field ${key}`);
}
const kit = { like, list, text, number, yes, of, or, none, id }, extra = more(kit);
const verb = of(...VERBS), short = (max) => (v) => text(v) && v.length <= max;
// What Beeko itself said before it did something comes whole. The lines written by code are short.
const line = like({ id, verb, text: short(160), state: of('open', 'done', 'failed', 'stopped'), at: number, 'ended?': number, 'waited?': number, 'later?': of(true), 'where?': of('mind', 'computer', 'web', 'home'), 'helper?': like({ 'doing?': short(160), 'found?': short(1200), 'why?': text, 'spent?': number, 'sent?': number }) });
const said = like({ id, verb: of('thinking'), text, state: of('done'), at: number, 'ended?': number }), step = (v) => (v?.verb === 'thinking' ? said : line)(v);
const plan = list(like({ text, state: of('todo', 'doing', 'done', 'blocked'), 'started?': number, 'ended?': number }));
const file = like({ id, name: text, type: text, size: number, until: number });
const used = (v) => list(like({ id, text }))(v) && v.length <= 8;
const check = like({ state: of('open', 'done', 'fixed', 'failed'), text: (v) => text(v) && v !== '', looked: (v) => list(short(160))(v) && v.length <= 10, 'fine?': list(or(yes, none)) });
const chat = like({
  id, role: of('user', 'assistant'), text, at: number, 'ended?': number, 'status?': of('stopped', 'error'), 'error?': text, 'state?': of('waiting'), 'voice?': yes, 'cut?': yes, 'about?': of('model'), 'phone?': text,
  'from?': like({ job: id, name: text }), 'steps?': list(step), 'plan?': plan, 'files?': list(file), 'used?': used, 'check?': check, 'outside?': yes, 'cost?': like({ input: number, cached: number, output: number }), ...extra.chat,
});
const card = like({
  id, kind: of('allow', 'question'), at: number, 'messageId?': id, 'job?': like({ id, name: text }), 'about?': of('file', 'command', 'home', 'web', 'screen', 'memory', 'schedule', 'mail', 'calendar', 'connection', 'browser', 'message', 'call', 'order', 'skill'),
  title: text, 'exact?': text, 'change?': like({ before: text, after: text, more: number }), 'detail?': text, 'said?': text, 'warning?': text, 'options?': list(text), 'always?': text, 'serious?': yes, 'edit?': text, expires: number,
  ...extra.card,
});
const job = like({ id, kind: of('reminder', 'task', 'watch'), name: text, what: text, words: text, on: yes, running: yes, next: or(number, none), 'target?': text, 'last?': like({ at: number, outcome: of('done', 'nothing_new', 'blocked', 'failed'), message: text }), ...extra.job });
const upcoming = list(like({ id, at: number, text })), clock = (v) => text(v) && /^\d\d:\d\d$/.test(v);
const voice = like({
  by: of('phone', 'own', 'service'), voice: text, file: like({ state: of('none', 'loading', 'checking', 'trying', 'ready'), size: number, 'got?': number, 'error?': text, 'weak?': text }),
  service: or(none, like({ id: of('elevenlabs', 'cartesia', 'deepgram'), ready: yes, voice: text, 'name?': text, 'error?': text })),
});
const settings = like({
  'voice?': voice,
  baseUrl: text, model: text, ready: yes, thinking: yes, tools: of('native', 'text', 'none'), images: yes, local: yes, 'note?': text, zone: text, home: or(none, like({ url: text, ready: yes })),
  quiet: or(none, like({ from: clock, to: clock })), checkIn: list(clock), names: like({ person: text, beeko: text }), webSearch: yes, ...extra.settings,
});
const shapes = {
  ready: { version: number, 'now?': number, hubName: text, settings, history: list(chat), more: yes, busy: yes, status: or(none, like({ id, verb, 'text?': text })), cards: list(card), jobs: list(job), upcoming, 'screen?': yes, 'abilities?': list(text), 'pair?': text, 'folder?': text },
  ...messages(kit),
  message: { message: chat }, done: { message: chat }, delta: { id, text }, aside: { id, 'step?': step, 'drop?': yes }, status: { id, verb, 'text?': short(60) }, step: { id, step }, plan: { id, steps: plan }, used: { id, facts: used }, check: { id, check },
  seen: { ids: list(id) }, ask: { card }, asked: { id, outcome: of('once', 'always', 'no', 'change', 'answered', 'expired', 'closed') }, history: { messages: list(chat), more: yes }, file: { id, file },
  filePart: { id, from: number, 'data?': text, 'last?': yes, 'error?': text },
  memory: { facts: list(like({ id, file: of('memory', 'you'), date: text, text, when: list(text) })), 'full?': yes, 'changed?': like({ id, how: of('saved', 'changed', 'forgotten', 'tidied'), text, 'undo?': id }) },
  phones: { phones: list(like({ id, name: text, pairedAt: number, lastSeen: number, here: yes, thisOne: yes, 'keys?': list(of('tap', 'finger')) })), 'told?': list(like({ text, by: text, at: number })) }, jobs: { jobs: list(job), upcoming, 'changed?': like({ id, 'undo?': id }) },
  allowed: { entries: list(like({ id, label: text, kind: text, at: number, lastUsed: number })) }, skills: { skills: list(like({ name: text, description: text, mine: yes, 'off?': text, 'foreign?': of(true) })) },
  voice: { voice }, sound: { id, 'data?': text, 'last?': yes, 'error?': text }, voices: { voices: list(like({ id: text, name: text, 'about?': text })), 'error?': text },
  settings: { settings }, settingsError: { error: text, 'about?': of('model', 'home', 'options', 'voice', 'locked', 'key', 'connection', 'browser', 'search', 'line', 'machine', 'itself', 'push', 'skill'), 'of?': text, 'print?': text }, cleared: {}, refused: { id, error: text, 'about?': of('send', 'answer', 'fact', 'undo', 'job', 'phone', 'sign', 'call', 'helper') },
};
export function checkToPhone({ type, ...message }) {
  assert.ok(Object.hasOwn(shapes, type), `The protocol has no message ${type}`);
  fit(message, shapes[type], type);
}
export const TYPES = Object.keys(shapes);
