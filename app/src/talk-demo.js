// The spoken conversation of the demo. What the person says is written here and no microphone is opened. Beeko speaks only with its own voice, from the clips
// in the app: never with the voice of the phone. An answer without a clip is shown in words, without a sound.
import { after, now, onMove } from '../../look/motion.js';
import { speech } from '../../look/voice.js';
import { BEEKO, clipOf, LINES } from '../../shared/lines.js';
import { PAUSE } from '../../shared/voices.js';
import { toSpeech } from './aloud.js';
import { reader } from './chat-aloud.js';
import { soundOf } from './sound.js';
import { silentMouth } from './talk-run.js';

export const lines = ['How is my server doing?', 'Yes, start it.', 'Send me the backup report.', 'Remind me at six to rotate the keys.', 'Thank you. That is all for now.'];
const AGAIN = 'Start the backup again.'; // Instead of "Yes, start it.", when Beeko was interrupted before its question.
const FIRST = 0.9, SILENCE = 1.1; // Before the words begin, and after them.

/** Whether Beeko can say all of this in the demo. */
export function heardInDemo(text) { const { sentences } = toSpeech(text, true); return sentences.length > 0 && sentences.every((one) => clipOf(one, 'beeko')); }

/** speak() has the shape of the one in device.js: text, { speed, onstart, onat, onlevel, onend }, and returns stop(). onat: how far it is, from 0 to 1. The clips are brought at once, because a phone allows sound only in the moment of a tap. */
export function demoMouth(app) {
  const still = globalThis.beekoManual; // Pictures in frozen time have no sound.
  if (!still) for (const text of [...Object.values(BEEKO), ...Object.values(LINES)]) soundOf(app).bring(clipOf(text, 'beeko'));
  let told = false; // that nothing can be heard. Once is enough.
  return {
    speak(text, on = {}) {
      const url = still ? null : clipOf(text, 'beeko');
      if (!url) return silentMouth(text, on);
      let over = false, began = false, quiet = null; // quiet: ends what is going on, which is the clip, the rest after it, or the words without a sound
      const end = (stopped) => { if (over) return; over = true; on.onend?.(stopped); };
      const playing = soundOf(app).clip(url, { speed: on.speed ?? 1, onlevel: on.onlevel, onat(v) { if (v > 0 && !began) { began = true; on.onstart?.(); } on.onat?.(v); }, onend(stopped, refused) {
        if (over) return;
        if (!stopped) quiet = after(PAUSE * 1000, () => end(false)); // The rest between two sentences is as long as on a server.
        else if (began) end(true);
        else { // The clip did not come, or the browser keeps it quiet: the words are still there.
          if (refused && !told) { told = true; app.toast?.('There is no sound here, so I write what I say.'); }
          quiet = silentMouth(text, { ...on, onend: end });
        }
      } });
      quiet ??= playing;
      return () => { if (over) return; over = true; quiet(); on.onend?.(true); };
    },
  };
}

/** Reading aloud in the chat of the demo. Same shape as reader() in chat-aloud.js, which cuts the answer into sentences. */
export function demoReader(app, how) {
  const it = reader(Object.create(app, { device: { value: { ...app.device, canSpeak: true, speak: demoMouth(app).speak } }, speaking: { value: null, writable: true } }), how); // speaking: made anew with this mouth, see speaking.js.
  const wake = () => soundOf(app).wake(); // In the tap itself: the clips come after it.
  return { toggle(message) { wake(); it.toggle(message); }, hear(message, all) { if (heardInDemo(message.text)) it.hear(message, all); }, end() { it.end(); if (app.prefs.get('aloud') && !app.talk.active) wake(); } };
}

/** ?hear= in the address gives other words. */
export function demoVoice(app) {
  const given = new URLSearchParams(location.search).getAll('hear'), script = given.length ? given : lines;
  const mouth = demoMouth(app); let turn = 0, heard = ''; // heard: the last sentence that was heard to its end.
  /** The next words of the person. A yes is said only when something was asked, and the question was heard. */
  function next() {
    const asked = /\?\s*$/.test(app.hub.state.messages.at(-1)?.text ?? '');
    if (script === lines && turn === 1 && !asked) turn += 1;
    else if (script === lines && turn === 1 && heard !== BEEKO['demo-ask']) { turn += 1; return AGAIN; }
    return script[turn++];
  }

  /** Same shape as listen() in device.js. */
  function listen({ onlevel, onwords, onend }) {
    const card = app.hub.state.cards[0], text = card?.kind === 'question' ? card.options?.[0] ?? 'Yes' : next(), start = now() + FIRST;
    if (!text) turn = 0;
    const said = text ? speech(text) : { words: [], seconds: 5, loud: () => 0 };
    let have = '';
    const off = onMove((_, t) => {
      const at = t - start, words = said.words.filter((word) => word.at + 0.12 < at).map((word) => word.text).join(' ');
      onlevel?.(at > 0 ? said.loud(at) : 0);
      if (words !== have) { have = words; onwords?.(have, have === text); }
      if (at > said.seconds + SILENCE) end();
    });
    function end() { if (!off()) return; onlevel?.(0); onend?.(have); }
    return end;
  }
  return { listen, speak: (text, on = {}) => mouth.speak(text, { ...on, onend(stopped) { if (!stopped) heard = text; on.onend?.(stopped); } }) };
}
