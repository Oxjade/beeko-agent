// Loads the ear of a call when the person asks for it: what turns English speech into text, and what notices a pause. From fixed addresses, each checked. The native part is the one of the voice.
// It listens to calls only, and only on this server. Runs as a process of its own (node ear-pack.js <folder>), because unpacking keeps a core busy.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createWriteStream, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { sweep } from '../voice/pack.js';
import { opened, untar } from '../voice/unpack.js';

const FROM = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models', MODEL = 'sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27';
export const EAR = 'moonshine-tiny-en-2026-02-27';
/** The licence of the first one lies in its pack (MIT for English). It knows only English, and so does Beeko on the phone. */
const PARTS = [
  { url: `${FROM}/${MODEL}.tar.bz2`, bytes: 29858559, sum: '9ec31b342d8fa3240c3b81b8f82e1cf7e3ac467c93ca5a999b741d5887164f8d', cut: `${MODEL}/` },
  { url: `${FROM}/silero_vad.onnx`, bytes: 643854, sum: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6', name: 'silero_vad.onnx' },
];
export const EAR_BYTES = PARTS.reduce((sum, { bytes }) => sum + bytes, 0);
const note = (folder) => { try { return JSON.parse(readFileSync(join(folder, 'ready.json'), 'utf8')); } catch { return null; } };
/** Whole, and the one this version wants. A file that is gone or shorter than it was does not count. */
export function isThere(folder) {
  const found = note(folder); if (found?.ear !== EAR) return false;
  return Object.entries(found.files).every(([name, size]) => { try { return statSync(join(folder, name)).size === size; } catch { return false; } });
}
const wrong = (text) => Object.assign(new Error(text), { kind: 'wrong' }), full = ({ code }) => code === 'ENOSPC' || code === 'EDQUOT';

/** onpart(bytes) while it comes. A part that is not exactly the expected one is never unpacked. parts: other ones only in tests. */
export async function load(folder, onpart = () => {}, parts = PARTS) {
  if (isThere(folder)) return;
  const into = `${folder}.new-${process.pid}`, files = {}; let done = 0; mkdirSync(into, { recursive: true, mode: 0o700 });
  for (const part of parts) {
    const file = join(into, part.name ?? 'part.bz2'), hash = createHash('sha256'), answer = await fetch(part.url, { signal: AbortSignal.timeout(20 * 60_000) }); let size = 0;
    if (!answer.ok) throw Object.assign(new Error(`${new URL(part.url).host} answered ${answer.status}.`), { kind: 'away' });
    await pipeline(Readable.fromWeb(answer.body), async function* (chunks) {
      for await (const chunk of chunks) { size += chunk.length; if (size > part.bytes) throw wrong('More came than expected.'); hash.update(chunk); done += chunk.length; onpart(done); yield chunk; }
    }, createWriteStream(file, { mode: 0o600 }));
    if (hash.digest('hex') !== part.sum) throw wrong('The checksum is wrong. Nothing was installed.');
    if (part.name) { files[part.name] = size; continue; }
    const names = await untar(opened(file), into, (name) => { const n = name.replaceAll('\\', '/'); return n.startsWith(part.cut) && !/test_wavs/.test(n) ? n.slice(part.cut.length) : null; }).catch((error) => { throw full(error) ? error : Object.assign(error, { kind: 'wrong' }); });
    rmSync(file); for (const name of names) files[name] = statSync(join(into, name)).size;
  }
  copyFileSync(new URL('./pauses-license.txt', import.meta.url), join(into, 'LICENSE-SILERO.txt')); // It comes without one.
  writeFileSync(join(into, 'ready.json'), JSON.stringify({ ear: EAR, files }));
  rmSync(folder, { recursive: true, force: true }); renameSync(into, folder); // Whole or not at all.
}

/** Starts the loader. onpart(bytes). signal ends it at once. Rejects with an error whose kind is in lost (shared/voices.js). start: other processes only in tests. */
export function loadEar(folder, onpart, signal, start = fork) {
  return new Promise((done, failed) => {
    sweep(folder); let told = null;
    const { PATH, SystemRoot, TEMP, HTTPS_PROXY, https_proxy, NODE_EXTRA_CA_CERTS, NODE_USE_ENV_PROXY } = process.env, env = Object.fromEntries(Object.entries({ PATH, SystemRoot, TEMP, HTTPS_PROXY, https_proxy, NODE_EXTRA_CA_CERTS, NODE_USE_ENV_PROXY }).filter(([, value]) => value)); // No keys.
    const child = start(fileURLToPath(import.meta.url), [folder], { env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }), stop = () => child.kill('SIGKILL'); signal.addEventListener('abort', stop, { once: true });
    child.on('message', (message) => { if (message.is === 'part') onpart(message.bytes); else told = message; });
    child.on('error', () => {});
    child.on('exit', () => (child.connected ? child.once('disconnect', end) : end())); // Its last words may still be on their way.
    function end() { signal.removeEventListener('abort', stop); if (told?.is === 'ready') return done(); sweep(folder); return failed(Object.assign(new Error(told?.why ?? 'The loader ended.'), { kind: told?.kind ?? 'away' })); }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tell = (message) => new Promise((done) => (process.send ? process.send(message, done) : done())); let told = -Infinity;
  try { setPriority(10); } catch { /* Not allowed everywhere. */ }
  process.on('disconnect', () => process.exit(1)); // The hub has ended. Its next start deletes what is there by now.
  try { await load(process.argv[2], (bytes) => { if (performance.now() - told > 250 || bytes === EAR_BYTES) { told = performance.now(); void tell({ is: 'part', bytes }); } }); await tell({ is: 'ready' }); process.exit(0); } catch (error) { await tell({ is: 'failed', why: error.message, kind: error.kind ?? (full(error) ? 'full' : 'away') }); process.exit(1); }
}
