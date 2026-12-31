// Speaks. Runs as a process of its own, started by mouth.js: the native part ends the whole process when something is wrong with a file,
// and it uses a core fully while it works. Neither may touch the hub.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { level, pcm16, trim } from './sound.js';

const { folder, threads = 1 } = JSON.parse(process.argv[2]);
try { setPriority(5); } catch { /* Not allowed everywhere. */ }
try { writeFileSync('/proc/self/oom_score_adj', '900'); } catch { /* Only Linux: when memory runs out, this process goes first. */ }

const at = (name) => join(folder, 'pack', name);
const { OfflineTts } = createRequire(join(folder, 'node_modules', 'x.js'))('sherpa-onnx-node');
const tts = new OfflineTts({ maxNumSentences: 1, model: { numThreads: threads, provider: 'cpu', debug: 0, supertonic: {
  durationPredictor: at('duration_predictor.int8.onnx'), textEncoder: at('text_encoder.int8.onnx'), vectorEstimator: at('vector_estimator.int8.onnx'),
  vocoder: at('vocoder.int8.onnx'), ttsJson: at('tts.json'), unicodeIndexer: at('unicode_indexer.bin'), voiceStyle: at('voice.bin') } } });

const waiting = []; let working = false;
process.on('message', (message) => { if (message.do === 'say') { waiting.push(message); work(); } });
process.on('disconnect', () => process.exit(0)); // The hub is gone.
async function work() {
  if (working) return;
  working = true;
  for (let job; (job = waiting.shift());) {
    const began = performance.now(), { id, text, place: sid, lang, speed, steps, gain, seed = 7 } = job;
    let sound = new Int16Array(0), rate = tts.sampleRate;
    try {
      const { samples } = await tts.generateAsync({ text, enableExternalBuffer: false, generationConfig: { sid, speed, numSteps: steps, extra: { lang, seed } } });
      if (samples.length) sound = pcm16(level(trim(samples, rate), rate, gain));
    } catch { /* Nothing comes, and the hub notices. */ }
    process.send({ is: 'sound', id, rate, pcm: sound, took: (performance.now() - began) / 1000 });
  }
  working = false;
}
process.send({ is: 'ready', rate: tts.sampleRate, voices: tts.numSpeakers });
