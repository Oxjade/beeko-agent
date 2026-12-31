// Speaks for the telephone. A process of its own, like the mouth of the app: the native part can end the whole process, and it uses a core while it works.
// The same voice as in the app (Supertonic 3, speaker 3, 0.93, 8 rounds, 5 for the first piece), already at 8,000 values a second.
// in: { do: 'say', id, text, quick, later } { do: 'now', id } { do: 'drop', id } { do: 'rest', on }   later: made in advance, and not while the other side speaks. The ear needs the processor then.   out: { is: 'ready' } { is: 'sound', id, pcm: Int16Array, took, long }
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { queue } from './queue.js';
import { toPhone } from './sound.js';

const { library, pack, voice = 'voice-beeko.bin', speaker = 3, speed = 0.93, rounds = 8, quickRounds = 5, lang = 'en', gain = 2.5, threads = 1 } = JSON.parse(process.argv[2]);
try { setPriority(3); } catch { /* Not allowed everywhere. */ }
try { writeFileSync('/proc/self/oom_score_adj', '900'); } catch { /* Only Linux: when memory runs out, this process goes before the engine. */ }
const { OfflineTts } = createRequire(join(library, 'x.js'))('sherpa-onnx-node'), at = (name) => join(pack, name);
const tts = new OfflineTts({ maxNumSentences: 1, model: { numThreads: threads, provider: 'cpu', debug: 0, supertonic: { durationPredictor: at('duration_predictor.int8.onnx'), textEncoder: at('text_encoder.int8.onnx'), vectorEstimator: at('vector_estimator.int8.onnx'), vocoder: at('vocoder.int8.onnx'), ttsJson: at('tts.json'), unicodeIndexer: at('unicode_indexer.bin'), voiceStyle: at(voice) } } });
const jobs = queue(); let working = false;
process.on('message', (job) => { if (job.do === 'say') jobs.put(job); else if (job.do === 'now') jobs.now(job.id); else if (job.do === 'drop') jobs.drop(job.id); else if (job.do === 'rest') jobs.rest(job.on); work(); });
process.on('disconnect', () => process.exit(0));
async function work() {
  if (working) return; working = true;
  for (let job; (job = jobs.next());) {
    const began = performance.now(); let pcm = new Int16Array(0);
    try { const { samples } = await tts.generateAsync({ text: job.text, enableExternalBuffer: false, generationConfig: { sid: speaker, speed, numSteps: job.quick ? quickRounds : rounds, extra: { lang, seed: 7 } } }); pcm = toPhone(trimmed(samples, tts.sampleRate), tts.sampleRate, gain); } catch { /* Nothing comes, and the call goes on without this sentence. */ }
    process.send({ is: 'sound', id: job.id, pcm, took: Math.round(performance.now() - began), long: Math.round(pcm.length / 8) });
  }
  working = false;
}
/** Without the silence at both ends: on the phone it would only be waiting time. */
function trimmed(x, rate) {
  const step = Math.floor(rate / 100); let from = 0, to = x.length;
  const loud = (i) => { for (let k = i; k < i + step && k < x.length; k++) if (Math.abs(x[k]) > 0.004) return true; return false; };
  while (from + step < to && !loud(from)) from += step;
  while (to - step > from && !loud(to - step)) to -= step;
  return x.subarray(Math.max(0, from - 2 * step), Math.min(x.length, to + 8 * step));
}
process.send({ is: 'ready' });
