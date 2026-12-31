// The rules of a spoken conversation, without sound, screen or clock.
// turn(state, event, at) gives { state, orders }: what is true now, and what has to be done. at is the time in seconds.
import { LINES } from '../../shared/lines.js';
import { forScreen } from '../../shared/say.js';
import { PARAGRAPH } from '../../shared/voices.js';
import { goTogether, notices, toSpeech } from './aloud.js';
import { called } from './called.js';

const PAUSE = 1.2, LONGER = 2.8, ANSWERED = 0.4; // Silence that ends a turn: after a sentence that is complete, after "and" or "the", and after yes, no or stop.
const LATE = 0.8;                     // The ear had its chance to correct the last words.
export const WORD = 2; const STILL = 18;           // When Beeko says what it is doing, and when it says so again. Two seconds of silence are the most a person takes for thinking, so it does not wait for a slow AI service.
const GONE = 2.5;                     // A connection that comes back sooner is not worth a word.
const DEAF = 8;                       // Listening so long without a word, it says so.
const BREATH = 0.25;                  // Between Beeko's last word and the open microphone, so that it does not hear itself.
const ECHO = 3, SAME = 3;             // So long after Beeko's last word the ear may still hear it. Fewer words than this in the same order are never taken for that.
const QUIET = 2;                      // So many times nothing was said, and the microphone closes until it is tapped.

export const lines = {
  hint: 'I am listening. Just talk.', late: 'I cannot hear you yet.',
  off: 'Your microphone is off.', how: 'Tap to interrupt.', howSmall: 'Tap the microphone to interrupt.',
  hand: LINES.confirm, handAgain: LINES['confirm-again'], still: LINES.still, done: LINES.done, gone: LINES.gone, back: LINES.back,
};
const OPEN = new RegExp(`(^|\\s)(${[
  'and|or|but|the|an?|to|of|for|from|with|in|on|at|by|my|your|our|his|her|their|because|if|which|is|are|um+|uh+|erm?|please',
  'und|oder|aber|weil|dass|wenn|der|die|das|den|dem|des|ein|eine|einen|einem|einer|mein|meine|meinen|mit|von|vom|zu|zum|zur|für|auf|im|am|ist|sind|äh+m*|bitte',
  'y|o|pero|porque|que|si|el|la|los|las|un|una|de|del|con|para|por|en|mi|es|son|eh',
  'et|ou|mais|parce que|le|les|une|du|au|aux|avec|pour|sur|dans|est|sont|mon|ma|mes|euh',
].join('|')})$|(,|:|…|\\.\\.\\.)$`, 'iu');
const WHOLE = /(^|\s)(turn|switch|log|sign|it|them|that|lights?) (on|in)$/i; // "Turn it on" is complete.
const ALONE = /^(please )?(re-?start|start|stop the|delete|remove|open|close|check|show|show me|tell me|update|renew|re-?boot|run|turn|look|find|read|write|what|why|when|how|how much|who|where)$/i; // Something is still to come.
/** Will the person go on? The words say it, long before a silence does. */
export const unfinished = (words) => { const said = words.trim(); return (OPEN.test(said) && !WHOLE.test(said)) || ALONE.test(said); };
const ANSWER = /^(yes|yeah|yep|yes please|no|nope|no thanks|no thank you|stop|stop it|ja|ja bitte|nein|nein danke|stopp|halt|s[ií]|s[ií] por favor|no gracias|para|basta|oui|oui merci|non|non merci|arr[êe]te)$/i;
const bare = (words) => words.trim().replace(/,(?=\s)/g, '').replace(/[.!?…]+$/, '');
/** Yes, no and stop need no long silence, but "yes," goes on. In English, German, Spanish and French. */
export const answers = (words) => ANSWER.test(bare(words));
/** Seconds of silence after these words that end the turn. */
export const patience = (words) => (answers(words) ? ANSWERED : unfinished(words) ? LONGER : PAUSE);

const plain = (words) => words.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean);
const NEVER = new Set('stop no yes wait stopp halt nein ja warte para sí si espera alto non oui arrête attends'.split(' ')); // These always count.
/** Are these only words of Beeko's own last sentence, three or more in the same order? Then the phone heard itself. */
export function echoes(words, said) {
  const heard = plain(words), all = plain(forScreen(said));
  return heard.length >= SAME && !heard.some((word) => NEVER.has(word)) && all.some((_, i) => heard.every((word, k) => all[i + k] === word));
}
/** What is said of the warning on a card. The commands that are listed behind "This can change how atlas works" stay on the screen, where the whole command stands: a name like systemctl says nothing to an ear. */
const warned = (text) => text.replace(/\b(This can change how [^:\n]{1,80} works): .+?\.(?=\s|$)/g, '$1.');
const join = (one, two) => [one, two].map((part) => part.trim()).filter(Boolean).join(' ');

/**
 * online, awake    the server can be reached; the app is in front
 * muted            the person switched the microphone off
 * rest             null, or why nothing happens until a tap: 'quiet' nobody spoke, 'failed' the ear had a problem, 'away' the app was
 *                  in the background, 'stopped' something else took the voice, such as a phone call
 * ear              number of the open microphone, or 0. mouth: number of the sentence that is being said, or 0
 * words, before    what was heard in this turn, and the part of it from earlier looks at the same turn. last: the words that went out
 * hushed, unheard  since when it listens without hearing a word, or 0, and that this takes long
 * sent             they went out, and Beeko has not begun with them yet
 * reply, busy      the answer Beeko is writing. text, read: what is written, and how far it was handed to the voice
 * so               what toSpeech() has to know about the text before: how long a list is, and whether the part that is only shown has begun
 * said, again      what was said of it, and that its text was replaced, so those sentences are left out. skip: do not read this answer
 * whole            all of its words are there. Beeko only checks it, so the person may already speak
 * queue            sentences to say, the first one is being said: [{ id, text, turn, about?, from?, to?, step?, pause?, exact? }]. turn: all with the same number have one voice.
 *                  from, to: where it stands in text, and step: which text that was. exact: a warning or a question, where every word counts
 * turn, turns      number of the answer that is being given, and the highest one so far. step: counts how often text was replaced
 * cut, heard       what was being said when the person interrupted, and how far they heard that answer: { id, upTo }, for the next words that go out
 * spoke, spokeAt   the last sentence that was heard and when it ended. echo: words that were dropped, because they were only that sentence
 * card             the card that is open: { id, kind, options? }. kind: 'allow', 'question', or 'answered' once words went out for it
 * barge            the person tapped while Beeko was at work: listen all the same
 */
export const begin = (now = {}) => ({
  online: true, awake: true, muted: false, rest: null, problem: '', over: false, ear: 0, mouth: 0, count: 0, openAt: 0,
  words: '', before: '', last: '', heardAt: 0, finish: 0, tapped: false, longer: 0, silent: 0, trouble: 0, hushed: 0, unheard: false, sent: false, barge: false,
  reply: null, busy: false, verb: null, note: false, text: '', read: 0, so: { hidden: true }, said: [], again: false, whole: false, skip: null, queue: [], card: null, cards: 0,
  turn: 0, turns: 0, step: 0, cut: null, heard: null, spoke: '', spokeAt: 0, echo: '',
  since: 0, told: 0, goneAt: 0, toldGone: false, ...now,
});

export function turn(state, event, at) {
  if (state.over) return { state, orders: [] };
  const s = { ...state }, orders = [], order = (what, more) => orders.push({ do: what, ...more });
  const say = (texts, more) => { for (const text of texts) s.queue = [...s.queue, { id: ++s.count, text, turn: s.turn, ...more }]; };
  const alone = () => ({ turn: ++s.turns }); // Belongs to no answer.
  const aloud = (text) => toSpeech(text, true).sentences;
  const hush = () => { if (s.ear) order('hush', { id: s.ear }); s.ear = s.finish = 0; s.tapped = false; };
  const quiet = () => { if (s.mouth) order('quiet', { id: s.mouth }); s.mouth = 0; };
  const keepWords = () => { s.before = s.words; };

  /** Hands what is complete to the voice. */
  function read(last) {
    const begins = s.read, { sentences, ends, rest, so } = toSpeech(s.text.slice(begins), last, s.so);
    s.read = s.text.length - rest.length; s.so = so;
    if (s.skip === s.reply) return;
    const fresh = [...sentences.entries()].filter(([, text]) => !(s.again || notices.includes(text)) || !s.said.includes(text)), two = !s.said.length && goTogether(fresh[0]?.[1] ?? '', fresh[1]?.[1]);
    for (const [k, [i, text]] of fresh.entries()) {
      const from = begins + (i ? ends[i - 1] : 0), to = begins + ends[two && !k ? fresh[1][0] : i];
      s.said = [...s.said, text]; s.told = Math.max(s.told, 1); if (two && k === 1) continue;
      say([two && !k ? `${text} ${fresh[1][1]}` : text], { from, to, step: s.step, ...(/^[ \t]*\n\s*\n/.test(s.text.slice(to)) && { pause: PARAGRAPH }) });
    }
  }
  function open(id) {
    if (s.reply === id) return;
    if (!s.sent) { s.since = at; s.told = 0; s.turn = ++s.turns; }
    Object.assign(s, { heard: null, cut: null, step: s.step + 1, reply: id, busy: true, sent: false, verb: 'thinking', note: false, text: '', read: 0, so: { hidden: true }, said: [], again: false, whole: false, cards: 0 });
  }
  /** The person is done: everything they said goes out. */
  function send(words) {
    hush();
    Object.assign(s, { words: '', before: '', silent: 0, trouble: 0, longer: 0, barge: false });
    if (!words) return;
    const { heard } = s;
    Object.assign(s, { last: words, sent: true, since: at, told: 0, turn: ++s.turns, heard: null, cut: null });
    if (s.card?.kind === 'question') s.card = { ...s.card, kind: 'answered' };
    order('send', { text: words, ...(heard && { heard }) });
  }
  /** Did the ear only hear Beeko? When the person really says the same again, it counts. */
  const own = (text) => Boolean(s.spoke) && !s.before && at - s.spokeAt < ECHO && echoes(text, s.spoke) && !s.card?.options?.some((option) => plain(option).join(' ') === plain(text).join(' '));

  const on = {
    // ---- The ear ----
    heard({ id, text }) { if (id !== s.ear) return; if (own(text)) { s.echo = text; return; } const words = join(s.before, text); if (words !== s.words) s.heardAt = at; s.words = words; s.silent = s.trouble = 0; },
    silence({ id, text }) {
      if (id !== s.ear) return;
      if (text && (own(text) || (s.echo && plain(text).join(' ') === plain(s.echo).join(' ')))) { s.ear = s.finish = 0; s.spoke = s.echo = ''; s.tapped = false; return; }
      const words = join(s.before, text), more = words.length > s.before.length && !s.tapped;
      s.ear = s.finish = 0; s.tapped = false;
      if (!words) { if (!s.barge && ++s.silent >= QUIET) s.rest = 'quiet'; s.barge = false; return; }
      if (more && unfinished(words) && s.longer < 2) { s.longer += 1; s.before = words; return; }
      send(words);
    },
    deaf({ id, why, text }) {
      if (id !== s.ear) return;
      s.ear = s.finish = 0; s.barge = false; keepWords();
      if (why === 'failed' && ++s.trouble < 2) return;
      s.rest = 'failed'; s.problem = text; s.trouble = 0;
    },
    // ---- The hand ----
    tap() {
      if (!s.online) return order('wake');
      const held = s.rest === 'away' || s.rest === 'stopped';
      if (s.ear) { if (s.words && !s.tapped) { s.tapped = true; s.finish = at; order('finish', { id: s.ear }); } return; }
      s.rest = null; s.silent = 0; s.openAt = at; if (!s.mouth) s.muted = false; // Who has switched the microphone off and stops Beeko wants quiet.
      if (held && s.queue.length) return; // It goes on with what it had to say.
      if (s.busy && s.verb === 'writing' && !s.note && s.queue.length) order('stop'); // It was only talking. Work goes on.
      on.skip();
      s.barge = true;
    },
    /** Nothing more of this answer is read. What comes after a new step is. */
    skip() {
      const [one] = s.queue; if (one) s.skip = s.reply;
      if (s.mouth) { s.cut = one.to && one.step === s.step ? { ...one, reply: s.reply } : null; s.spoke = one.text; s.spokeAt = at; }
      quiet(); s.queue = [];
    },
    /** The voice is quiet, and this is how far the sentence was heard. */
    quieted({ id, part }) { if (s.cut?.id !== id) return; const { reply, from, to } = s.cut; s.heard = { id: reply, upTo: Math.round(from + (to - from) * part) }; s.cut = null; },
    mute({ on: off }) { s.muted = off; if (!off) { s.rest = null; s.silent = 0; } else if (s.ear) { keepWords(); hush(); } },
    // ---- The answer ----
    reply({ id }) { open(id); },
    text({ id, text }) { open(id); s.text = text; s.verb = 'writing'; s.note = false; read(false); },
    aside({ id, keep }) { if (id !== s.reply) return; if (keep) read(true); else s.again = true; s.text = ''; s.read = 0; s.step += 1; s.heard = s.cut = null; s.so = { hidden: true }; },
    status({ id, verb, note }) { open(id); s.verb = verb; s.note = Boolean(note); },
    whole({ id }) { if (id !== s.reply || s.whole) return; s.whole = true; read(true); },
    done({ id, text, status, error }) {
      if (id !== s.reply) return;
      if (!text.startsWith(s.text.slice(0, s.read))) { s.read = 0; s.step += 1; s.so = { hidden: true }; s.again = true; }
      s.text = text;
      if (status !== 'stopped') read(true); else s.queue = s.queue.filter((item) => item.id === s.mouth);
      if (error) say(aloud(error)); else if (!status && !text.trim() && s.skip !== id) say([lines.done]);
      s.busy = false; s.verb = null;
    },
    /** The words that waited were read during the present answer. */
    seen() { s.sent = false; },
    news({ text }) { say(aloud(text), alone()); },
    cleared() { quiet(); Object.assign(s, { reply: null, busy: false, sent: false, queue: [], text: '', read: 0, heard: null, cut: null, so: { hidden: true } }); },
    refused({ error }) { s.sent = false; if (s.card?.kind === 'answered') s.card = { ...s.card, kind: 'question' }; say(aloud(error)); },
    card({ card }) {
      if (s.card && s.card.id !== card?.id) { const old = s.card.id; if (s.queue[0]?.about === old) quiet(); s.queue = s.queue.filter((item) => item.about !== old); }
      const fresh = card && card.id !== s.card?.id;
      s.card = card && { id: card.id, kind: card.kind, ...(card.options && { options: card.options }) }; s.since = at; s.told = 0;
      if (!fresh) return;
      if (card.kind === 'question') { const { options = [] } = card, spoken = options.map((option) => `“${option}”`); say([...aloud(card.title), ...(spoken.length > 1 ? [`You can say ${spoken.slice(0, -1).join(', ')} or ${spoken.at(-1)}.`] : [])], { about: card.id, exact: true }); } else {
        if (s.ear && !s.words) hush();
        say([s.cards++ ? lines.handAgain : lines.hand, ...(card.serious && card.warning ? aloud(warned(card.warning)) : [])], { about: card.id, exact: true });
      }
    },
    // ---- The voice ----
    spoken({ id, stopped }) {
      if (id !== s.mouth) return;
      s.mouth = 0;
      if (stopped) { s.rest = 'stopped'; return; }
      s.spoke = s.queue[0].text; s.spokeAt = at;
      s.queue = s.queue.slice(1); s.openAt = at + BREATH; s.since = at;
    },
    // ---- The world ----
    lost() { if (!s.online) return; s.online = false; s.goneAt = at; s.toldGone = false; if (s.words) send(s.words); hush(); s.barge = false; },
    /** The connection is back. reply: the answer that is open or that we were reading, as the computer knows it now. */
    back({ reply, busy, verb }) {
      if (s.online) return;
      s.online = true; s.since = at; s.told = 0; s.queue = s.queue.filter((item) => item.text !== lines.gone || item.id === s.mouth);
      if (reply) { if (reply.id !== s.reply) open(reply.id); if (busy) { s.busy = true; s.verb = verb; s.text = reply.text; read(false); if (reply.check) on.whole(reply); } else on.done(reply); } else { s.busy = false; }
      if (s.toldGone && !s.busy && !s.queue.length) say([lines.back], alone());
    },
    sleep() { s.awake = false; hush(); quiet(); Object.assign(s, { words: '', before: '', barge: false }); },
    /** The microphone never opens by itself after the app was away. */
    wake() { if (s.awake) return; s.awake = true; if (s.queue.length || (!s.rest && !s.muted)) s.rest = 'away'; },
    time() {
      if (s.ear && !s.words && s.hushed && at - s.hushed > DEAF) s.unheard = true;
      if (s.ear && s.finish && at - s.finish > LATE) send(s.words);
      else if (s.ear && s.words && !s.finish && at - s.heardAt > patience(s.words)) { s.finish = at; order('finish', { id: s.ear }); }
      if (!s.awake || s.queue.length || s.mouth) return;
      if (!s.online) { if (!s.toldGone && at - s.goneAt > GONE) { s.toldGone = true; say([lines.gone], alone()); } return; }
      if (((!s.busy || s.whole) && !s.sent) || s.ear || s.card) return;
      if (s.told < 2 && at - s.since > (s.told ? STILL : WORD)) { say([s.told ? lines.still : LINES[s.verb ?? 'thinking'] ?? LINES.thinking]); s.told += 1; }
    },
    end() { s.over = true; hush(); quiet(); s.queue = []; },
  };
  on[event.type]?.(event);

  // What should be going on follows from what is true.
  const held = s.over || !s.awake || s.rest === 'away' || s.rest === 'stopped';
  const free = !held && s.online && !s.muted && !s.rest && !s.queue.length;
  if (s.ear && !s.words && s.queue.length) hush();
  if (!held && s.queue.length && !s.mouth && !s.ear) { s.mouth = s.queue[0].id; order('say', { id: s.mouth, text: s.queue[0].text }); }
  const may = s.barge || s.card?.kind === 'question' || ((!s.busy || s.whole) && !s.sent && !s.card);
  if (free && may && !s.sent && !s.ear && at >= s.openAt) { s.ear = ++s.count; s.heardAt = at; s.echo = ''; s.words = s.before; order('listen', { id: s.ear }); }
  if (s.words || !(free && may)) { s.hushed = 0; s.unheard = false; } else if (s.ear) s.hushed ||= at;
  if (s.ear && !s.words && !may) hush();
  return { state: s, orders };
}

/** What the screen shows: { is, text, hint? }. is: 'listening', 'thinking', 'speaking', 'asking', 'resting' or 'lost'. name: that of the server. hint: these are not
 *  words of the conversation, they say that it can begin. 'late' when nothing was heard for a while. */
export function shown(s, name = '') {
  const waits = s.rest === 'away' || s.rest === 'stopped' || !s.awake;
  if (waits) return { is: 'resting', text: 'Tap the microphone to go on.' };
  if (s.mouth) return { is: 'speaking', text: forScreen(s.queue[0].text) };
  if (s.ear) return s.words ? { is: 'listening', text: s.words } : waiting(s);
  if (!s.online) return { is: 'lost', text: `${called(name, { start: true })} is offline. I'll go on when it's back.` };
  if (s.card?.kind === 'allow') return { is: 'asking', text: 'Your answer on the card is missing.' };
  if (s.before && !s.muted && !s.rest) return { is: 'listening', text: s.before }; // Between two looks at one long sentence.
  if (s.busy || s.sent) return { is: 'thinking', text: s.last };
  if (s.muted) return { is: 'resting', text: lines.off };
  if (s.rest === 'failed') return { is: 'resting', text: s.problem };
  if (s.rest) return { is: 'resting', text: 'Tap the microphone when you want to go on.' };
  return waiting(s);
}
/** What stands below the words: that only the microphone is off while Beeko goes on, and in the first conversations how to interrupt. teach: 'how' or 'howSmall' for the two sizes, or nothing */
export const below = ({ is, muted }, teach) => (muted && ['speaking', 'thinking', 'asking'].includes(is) ? lines.off : is === 'speaking' && teach ? lines[teach] : '');
const waiting = ({ unheard }) => ({ is: 'listening', text: unheard ? lines.late : lines.hint, hint: unheard ? 'late' : 'first' });
