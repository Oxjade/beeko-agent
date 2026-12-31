// Beeko's own voice on this server: the file and the process that speaks, put together. Nothing is loaded or started until somebody asks for it.
import { fork } from 'node:child_process';
import { VOICES } from '../../../shared/voices.js';
import { tellVoice } from '../phones.js';
import { VoiceFile } from '../voice-file.js';
import { Mouth, TOO_SLOW } from './mouth.js';
import { voicePack } from './packs.js';

/** Said to nobody, only to see whether this server keeps up. */
const TRY = ['Your server is running.', 'The backup finished last night without an error.', 'Shall I look at the log?'];
const TIMES = 3, PAUSE = 5000, FAR = 2 * TOO_SLOW; // A server that was only busy at this moment gets two more tries. One that is far too slow does not.
const rest = (ms, signal) => new Promise((go) => { if (signal?.aborted) return go(); const timer = setTimeout(go, ms); signal?.addEventListener('abort', () => { clearTimeout(timer); go(); }, { once: true }); });

/** folder: where the voice is kept. Needs parts.voice, so call it after the parts were made, and only once this folder is ours. store: { voicePace(), keepVoicePace(pace) }
 *  start: how its processes are started. pause: milliseconds between two measurements. @returns {{ file: VoiceFile, close: () => Promise<any> }} close() ends them at once. The promise says when they are gone. */
export function ownVoice(parts, folder, { start = fork, pause = PAUSE } = {}) {
  const { store } = parts, mouth = new Mouth({ folder, start }), pack = voicePack(folder, { start }), use = (yes) => { parts.voice.mouth = yes ? mouth : null; };
  const file = parts.voiceFile = new VoiceFile({
    pack, cut: pack.sweep(),
    async speak(signal) {
      const { place, speed, gain } = VOICES[0]; let best = null;
      for (let i = 1; ; i++) {
        const got = await mouth.test(TRY, { lang: 'en', place, speed, gain, first: true });
        if (got.why === 'memory' && !best) return { why: 'memory', mb: Math.floor(mouth.free() / 1024 ** 2) };
        if (got.pace === undefined && !best) throw new Error(got.why);
        if (!best || got.pace < best.pace) best = got;
        if (best.pace <= TOO_SLOW || best.pace > FAR || i === TIMES) return best;
        await rest(pause, signal); if (signal?.aborted) throw new Error('Stopped.');
      }
    },
    quit: () => mouth.close(), ready: use, tell: () => tellVoice(parts), took: store.voicePace(), keep: (pace) => store.keepVoicePace(pace),
  });
  mouth.onended = (why, gaveUp) => file.stopped(why, gaveUp);
  use(file.ready); // VoiceFile tells only changes, so a voice that is there already has to be set here.
  return { file, close() { file.do('stop'); return Promise.all([mouth.close(), file.work]); } };
}
