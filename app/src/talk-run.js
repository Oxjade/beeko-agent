// One spoken conversation at work: it connects the rules in turns.js with the ear, the voice and the server. It knows nothing of the screen.
import { now, onMove } from '../../look/motion.js';
import { heard, toSpeech } from './aloud.js';
import { session } from './speaking.js';
import { begin, shown, turn } from './turns.js';

export { silentMouth } from './speaking.js';

/** Where to go on in an answer that is being written already. */
const pickedUp = (text) => { const { rest, so } = toSpeech(text, false, { hidden: true }); return { read: text.length - rest.length, so }; };

/**
 * listen has the shape of that in device.js, speaking is what createSpeaking() gives. wait: seconds before the microphone opens, while the first small sound is heard.
 * onchange(view) after each change of what the screen should show: { is, text, muted, who, id, problem }.
 */
export function run(app, { listen, speaking, wait = 0, onchange = () => {}, onvoiceless = () => {} }) {
  const { hub } = app, events = [], mine = new Set(), offs = [];
  const textOf = (id) => hub.state.messages.find((message) => message.id === id)?.text ?? '';
  let ear = null, level = 0, working = false, drawn = '', next = 0, voice = null, ahead = ''; // voice: the turn that has a voice already. ahead: what it was told to have ready.
  // An answer that is being written already is picked up at its next sentence.
  const { link, reply, busy, status } = hub.state, sofar = reply ? textOf(reply) : '';
  let state = begin({ online: link === 'online', goneAt: now(), since: now(), openAt: now() + wait, ...(reply && { reply, busy, verb: status?.verb ?? 'thinking', text: sofar, ...pickedUp(sofar) }) });

  const obey = {
    listen({ id }) {
      level = 0; session('play-and-record');
      speaking.wake(); // The answer comes after these words, so the server loads its voice now.
      const own = (fn) => (...all) => { if (state.ear === id) fn(...all); };
      ear = { id, stop: listen({ onlevel: own((v) => { level = v; }), onwords: (text) => tell('heard', { id, text }), onend: (text) => tell('silence', { id, text }), onerror: (problem) => tell('deaf', { id, ...problem }) }) };
    },
    finish() { ear?.stop(); },
    hush({ id }) { if (ear?.id === id) ear.stop(); level = 0; },
    say({ id }) {
      const item = state.queue[0]; session('playback'); ahead = '';
      if (item.turn !== voice) { voice = item.turn; speaking.answer(); }
      speaking.speak(asked(item), { onlevel: (v) => { if (state.mouth === id) level = v; }, onend: (stopped) => tell('spoken', { id, stopped }), onvoiceless });
    },
    quiet({ id }) { const at = speaking.hush(); level = 0; if (at?.key === id) tell('quieted', { id, part: at.part }); },
    send({ text, heard }) { const sent = hub.say(text, { voice: true, ...(heard && hub.state.settings?.voice && { heard }) }); if (sent.ok) mine.add(sent.id); else tell('refused', { error: sent.error }); },
    stop: () => hub.stop(),
    wake: () => hub.wake(),
  };
  const asked = ({ id, text, pause, exact }) => ({ key: id, text, ...(pause && { pause }), ...(exact && { exact }) });
  /** The next two sentences of the same answer are made while this one is heard, so that there is no silence between them. */
  function prepare() {
    if (!state.mouth) return;
    const next = state.queue.slice(1, 3).filter(({ turn: of }) => of === voice), keys = next.map(({ id }) => id).join(' ');
    if (keys !== ahead) { ahead = keys; speaking.prepare(next.map(asked)); }
  }
  /** One event after the other, also when an order gives the next one at once. */
  function tell(type, more) {
    events.push({ type, ...more });
    if (working) return;
    working = true;
    while (events.length) {
      const step = turn(state, events.shift(), now());
      state = step.state;
      for (const { do: what, ...order } of step.orders) obey[what](order);
    }
    working = false; prepare();
    const view = me.view, plain = JSON.stringify(view);
    if (plain !== drawn) { drawn = plain; onchange(view); }
  }

  const me = {
    get view() { return { ...shown(state, hub.state.hubName), muted: state.muted, who: state.mouth ? 'beeko' : state.ear ? 'you' : null, id: state.mouth || state.ear, rest: state.rest, over: state.over }; },
    get level() { return level; },
    tell,
    end() { if (state.over) return; tell('end'); offs.forEach((off) => off()); },
  };

  offs.push(
    hub.hear('message', ({ message }) => {
      // Words that come back without a waiting mark while an answer is open were read at once: as the answer to a question, or as "stop".
      if (message.role === 'user') { if (mine.has(message.id) && !message.state && state.busy) tell('seen'); return; }
      if (!message.text && !message.status) tell('reply', { id: message.id }); else tell('news', { text: heard(message) });
    }),
    hub.hear('delta', ({ id }) => tell('text', { id, text: textOf(id) })),
    hub.hear('aside', ({ id, step }) => tell('aside', { id, keep: Boolean(step) })),
    hub.hear('check', ({ id }) => tell('whole', { id })),
    hub.hear('done', ({ message: { id, text, status: how, error } }) => tell('done', { id, text, status: how, error })),
    hub.hear('cleared', () => tell('cleared')),
    onMove((_, t) => {
      if (t < next) return;
      next = t + 0.1;
      tell('time');
    }),
    hub.hear('status', ({ id, verb, text }) => tell('status', { id, verb, note: text })),
    hub.hear('seen', ({ ids }) => { if (ids.some((id) => mine.has(id))) tell('seen'); }),
    hub.hear('refused', ({ id, error }) => { if (mine.has(id)) tell('refused', { error }); }),
    hub.follow((now_) => now_.cards[0] ?? null, (card) => { if (card || state.card) tell('card', { card }); }),
    hub.follow((now_) => now_.link, (is, before) => {
      if (is === 'offline' || is === 'connecting') { if (before) tell('lost'); return; }
      if (is !== 'online' || !before) return;
      const { reply: open, busy: going, status: word, messages } = hub.state, last = messages.at(-1), after = state.sent && last?.role === 'assistant' ? last.id : state.reply;
      tell('back', { reply: messages.find((message) => message.id === (open ?? after)), busy: going, verb: word?.verb ?? 'thinking' });
    }),
  );
  tell('time');
  return me;
}
