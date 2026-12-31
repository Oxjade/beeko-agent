// Beeko's voice as a file on the server, in the shape voice-file.js wants: is it there, may it be loaded, load it, delete it.
import { fork } from 'node:child_process';
import { rmSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { freeMemory } from './free-memory.js';
import { NEED } from './mouth.js';
import { bytesFor, damaged, isThere, room, sweep, whyNot } from './pack.js';

const MB = 1024 * 1024, DISK = 500;
/** Windows keeps a program that has just ended for a moment, and then nothing in its folder can be renamed or deleted. */
const again = async (work) => { for (let i = 0; ; i++) try { return await work(); } catch (error) { if (i === 9 || !['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(error.code)) throw error; await new Promise((done) => setTimeout(done, 200)); } };

export function voicePack(folder, { start = fork } = {}) {
  return {
    keeps: false, size: bytesFor(), there: () => isThere(folder),
    /** Deletes what is left when Beeko ended in the middle of loading or deleting. True when it was loading. */
    sweep() { try { rmSync(`${folder}.old`, { recursive: true, force: true }); } catch { /* Held by another program. The next start tries again. */ } return sweep(folder); },
    /** The names of its files that are gone or not whole any more. */
    damaged: () => damaged(folder),
    /** For good, as long as this is the same machine. */
    whyNot() { const why = whyNot(); return why && { why }; },
    /** Only before loading. */
    whyNotLoad() { const mb = Math.floor(freeMemory() / MB), disk = room(folder); return mb < NEED / MB ? { why: 'memory', mb } : disk < DISK ? { why: 'disk', mb: disk } : null; },
    load: (onpart, signal) => new Promise((done, failed) => {
      sweep(folder); // Another loader may still be there, when Beeko was ended hard and started again.
      const child = start(fileURLToPath(new URL('./pack.js', import.meta.url)), [folder]), stop = () => child.kill('SIGKILL'); let told = null;
      signal.addEventListener('abort', stop, { once: true });
      child.on('message', (message) => { if (message.is === 'part') onpart(message.bytes); else told = message; });
      child.on('exit', () => (child.connected ? child.once('disconnect', end) : end())); // Its last words may still be on their way when it is already gone.
      function end() {
        signal.removeEventListener('abort', stop);
        if (told?.is === 'ready') return done();
        sweep(folder);
        failed(Object.assign(new Error(told?.why ?? 'The loader ended.'), { kind: told?.kind ?? 'away' }));
      }
    }),
    /** The process that uses the files has to be gone before, see voice-file.js. First another name, so that a half deleted voice is never taken for a whole one. When it is gone already, for
     *  example because somebody removed it on another phone a moment ago, all is done. */
    async remove() { const old = `${folder}.old`; await rm(old, { recursive: true, force: true }); await again(() => rename(folder, old)).catch((error) => { if (error.code !== 'ENOENT') throw error; }); await rm(old, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); },
  };
}
