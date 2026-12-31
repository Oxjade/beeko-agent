// The ear of a call. A process of its own: the native part can end the whole process, and memory comes back only when it ends. Nothing is written to disk. No sound is kept after the turn.
//
// in:  { do: 'open', id }  { do: 'sound', id, pcm: Int16Array 16 kHz }  { do: 'close', id }
// out: { is: 'ready' }  { is: 'began', id }  { is: 'words', id, text, still }  { is: 'heard', id, text, waited }  { is: 'nothing', id }
//      still: they are quiet at this moment, so these may have been all of their words. waited: seconds of silence before the turn counted as over
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { answers, unfinished } from './unfinished.js';

const { folder, library, threads = 1, pauses = {} } = JSON.parse(process.argv[2]);
try { setPriority(1); } catch { /* Not allowed everywhere. */ }
try { writeFileSync('/proc/self/oom_score_adj', '900'); } catch { /* Only Linux: when memory runs out, this process goes before the engine. */ }
const { OfflineRecognizer, Vad } = createRequire(join(library, 'x.js'))('sherpa-onnx-node');
const at = (name) => join(folder, name), RATE = 16000, WINDOW = 512;
const reader = new OfflineRecognizer({ featConfig: { sampleRate: RATE, featureDim: 80 }, modelConfig: { moonshine: { encoder: at('encoder_model.ort'), mergedDecoder: at('decoder_model_merged.ort') }, tokens: at('tokens.txt'), numThreads: threads, provider: 'cpu', debug: 0 } });
const voice = new Vad({ sileroVad: { model: at('silero_vad.onnx'), threshold: 0.5, minSpeechDuration: 0.05, minSilenceDuration: 0.1, windowSize: WINDOW }, sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: 0 }, 30);
const words = (samples) => { const s = reader.createStream(); s.acceptWaveform({ sampleRate: RATE, samples }); reader.decode(s); return reader.getResult(s).text.trim(); };
words(new Float32Array(RATE)); // The first time is slower, so it happens before anybody waits.

// Silence in seconds. LOOK: the words are read at the first pause, while it still waits. So they are there when the turn ends.
const { LOOK = 0.2, SHORT = 0.55, DONE = 0.6, FEW = 0.9, OPEN = 1.5, BEFORE = 0.4, LONGEST = 28, AGAIN = 0.7 } = pauses;
let turn = null;
const fresh = (id) => { voice.reset(); while (!voice.isEmpty()) voice.pop(); return { id, sound: [], size: 0, left: new Int16Array(0), talks: false, began: false, quiet: 0, text: null, readAt: 0, said: '' }; };
const all = ({ sound, size }) => { const out = new Float32Array(size); let k = 0; for (const part of sound) { out.set(part, k); k += part.length; } return out; };
function read(t, still) { t.text = words(all(t)); t.readAt = t.size; if (t.text && (still || t.text !== t.said)) process.send({ is: 'words', id: t.id, text: t.said = t.text, still }); }
function end(t) { if (t.text === null) read(t, false); process.send(t.text ? { is: 'heard', id: t.id, text: t.text, waited: t.quiet + 0.1 } : { is: 'nothing', id: t.id }); turn = null; }
/** How long this pause has to be before the turn is over. An answer goes out at once, one or two words may only be the beginning. */
const patience = (text) => (answers(text) ? SHORT : unfinished(text) ? OPEN : text.split(/\s+/).length < 3 ? FEW : /[.?!]$/.test(text) ? DONE : DONE + 0.2);

function hear(t, window) {
  t.sound.push(window); t.size += window.length;
  voice.acceptWaveform(window); while (!voice.isEmpty()) voice.pop();
  const talks = voice.isDetected();
  if (!t.began) {
    while (!talks && t.size > BEFORE * RATE) t.size -= t.sound.shift().length; // Only a little of what was before the first word is kept.
    if (!talks) return;
    t.began = true; process.send({ is: 'began', id: t.id });
  }
  if (talks) { t.quiet = 0; if (!t.talks) t.text = null; t.talks = true; if (t.size - t.readAt > AGAIN * RATE) { read(t, false); t.text = null; } if (t.size > LONGEST * RATE) end(t); return; } // Words on the screen while somebody speaks.
  t.talks = false; t.quiet += WINDOW / RATE;
  const still = t.quiet + 0.1;                                          // The detector itself needs a tenth of a second.
  if (still >= LOOK && t.text === null) read(t, true);
  if (t.text !== null && still >= (t.text ? patience(t.text) : DONE)) end(t);
}
process.on('message', ({ do: what, id, pcm }) => {
  if (what === 'open') { turn = fresh(id); return; }
  if (!turn || turn.id !== id) return;
  if (what === 'close') { turn = null; return; }
  const joined = new Int16Array(turn.left.length + pcm.length); joined.set(turn.left); joined.set(pcm, turn.left.length);
  let i = 0;
  for (; turn && i + WINDOW <= joined.length; i += WINDOW) hear(turn, Float32Array.from(joined.subarray(i, i + WINDOW), (v) => v / 32768));
  if (turn) turn.left = joined.slice(i);
});
process.on('disconnect', () => process.exit(0)); // The hub is gone.
process.send({ is: 'ready' });
