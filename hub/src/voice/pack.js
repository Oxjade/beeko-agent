// Loads Beeko's voice when the person switches it on: the native part for this machine and the voice pack, from fixed addresses, each checked.
// Runs as a process of its own (node pack.js <folder>), because unpacking keeps a core busy for half a minute. Tells its parent how far it is.
import { createHash } from 'node:crypto';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, setPriority } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { opened, untar } from './unpack.js';

const NPM = 'https://registry.npmjs.org', V = '2.0.4';
const native = (name, bytes, sum) => ({ url: `${NPM}/${name}/-/${name}-${V}.tgz`, bytes, algorithm: 'sha512', sum, into: `node_modules/${name}`, cut: 'package/' });
export const VOICE = 'supertonic-3-2026-05-11';
const PROGRAM = native('sherpa-onnx-node', 15399, 'VAwp1vsgjFH7k9OyLiAldKujzEGW7fUqXxBLgYfxIA4nQoJL5sHbpuMA+xfT0bo6XIIlOMPQUMTHaVR96++BhA==');
const NATIVE = {
  'linux-x64': native('sherpa-onnx-linux-x64', 11957555, 'jN2ZD8zg7WNLJtE9+qBytyQ6okyppEEfnjOZYE2dRQL1fLlfCwpA94y2W1RoF99dI6KxYHanvWILIqs0jsRSBQ=='),
  'linux-arm64': native('sherpa-onnx-linux-arm64', 14753238, 'iou2bxfwlEhQ+mx5D44dBL3RtpkZGdPmpFUrNEy2wORZRVJHZKSI4o+GyafWw/IkCpRF9eCGGZtFM0K1Nx6eMA=='),
  'win32-x64': native('sherpa-onnx-win-x64', 9321134, 'Lf1A2KpglbuiGpGDZYmZmsCmo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g=='),
  'win32-arm64': native('sherpa-onnx-win-arm64', 8901508, 'kYLuNMj2Gl+smZhqwrxeVa1t+TyM4Q/flcQ05aAWgt9xZp82augzRZCOozrROZ+Ez/z4teI1d92KmNp5tB/lww=='),
  'darwin-arm64': native('sherpa-onnx-darwin-arm64', 10822267, 's4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q=='),
  'darwin-x64': native('sherpa-onnx-darwin-x64', 12045255, '5xy7EAeHETMxumpvH9XVNCu6ObK9SuSdqgYUoU73Ov3POAh7VM0axUGjPrfenRrdfkoomcs2jaTg48NvHama1Q=='),
};
const PACK = {
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2',
  bytes: 128774318, algorithm: 'sha256', sum: '82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427', hex: true, into: 'pack', cut: 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11/',
};
const MB = 1024 * 1024, here = `${process.platform}-${process.arch}`;
export const bytesFor = (machine = here) => PACK.bytes + PROGRAM.bytes + (NATIVE[machine]?.bytes ?? 0);
const note = (folder) => { try { return JSON.parse(readFileSync(join(folder, 'ready.json'), 'utf8')); } catch { return null; } };
export const isThere = (folder) => note(folder)?.voice === VOICE;
/** The files that are gone or have another size than when they came. Then no trying helps, only a new download. */
export function damaged(folder) { return Object.entries(note(folder)?.files ?? {}).filter(([name, size]) => { try { return statSync(join(folder, name)).size !== size; } catch { return true; } }).map(([name]) => name); }

/** It is loaded into a folder of its own, with the number of the loader in the name: one that Beeko could not end any more does not disturb the next one. */
const fresh = (folder, pid) => `${folder}.new-${pid}`;
/** Deletes what is left of earlier loading, and ends a loader that is still at work there. The number may belong to another program by now, so on Linux it is looked at first. Elsewhere the loader notices
 *  by itself that Beeko is gone. @returns {boolean} whether there was something */
export function sweep(folder) {
  const home = dirname(folder), begin = `${basename(folder)}.new`; let old = []; try { old = readdirSync(home).filter((name) => name.startsWith(begin)); } catch { /* There is no such place yet. */ }
  for (const name of old) {
    const pid = Number(name.slice(begin.length + 1)); if (pid > 1) try { if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').includes(folder)) process.kill(pid, 'SIGKILL'); } catch { /* It is gone, or this is not Linux. */ }
    try { rmSync(join(home, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* Held by another program. The next start tries again. */ }
  }
  return old.length > 0;
}

/** Which glibc runs here, or undefined. Asked once, when this file is loaded: the report also looks up a name for the other end of every open connection, and nothing else happens in Beeko until the
 *  name server has answered. With two phones and a name server that is away that was three minutes. Without connections it still takes a few milliseconds each time. */
const GLIBC = (() => {
  const { report } = process; if (process.platform !== 'linux' || !report) return undefined;
  const was = report.excludeNetwork; report.excludeNetwork = true;
  try { return report.getReport().header.glibcVersionRuntime; } finally { report.excludeNetwork = was; }
})();
/** Why this machine can never speak itself, or null. Memory is not asked here: it comes and goes, so mouth.js asks for it each time before it starts. */
export function whyNot({ machine = here, cores = availableParallelism(), glibc = GLIBC, window = process.versions.electron } = {}) {
  if (!NATIVE[machine] || window) return 'system'; // In the computer app Beeko runs inside the program of the window, and that one is locked against being used as Node.js. So fork() would only open it once more.
  if (machine.startsWith('linux') && !(parseFloat(glibc?.split('.')[1]) >= 17 || +glibc?.split('.')[0] > 2)) return 'system'; // Alpine has no glibc.
  return cores < 2 ? 'cores' : null;
}
/** Megabytes that are free where the voice goes. Only asked before it is loaded: afterwards its own 174 MB would count against it. */
export function room(folder) { try { const { bavail, bsize } = statfsSync(existsSync(folder) ? folder : join(folder, '..')); return Math.floor(bavail * bsize / MB); } catch { return Infinity; } }

/** Loads what is missing. onpart(bytes) while it comes. A part that is broken is never unpacked. parts: other ones only in tests. still(): called again and again, also while nothing else gets a turn. */
export async function load(folder, onpart = () => {}, parts = [PROGRAM, NATIVE[here], PACK], still = () => {}) {
  if (isThere(folder)) return;
  const into = fresh(folder, process.pid); mkdirSync(into, { recursive: true, mode: 0o700 });
  let done = 0; const files = {};
  for (const part of parts) {
    const file = join(into, `part${/\.\w+$/.exec(part.url)[0]}`), hash = createHash(part.algorithm);
    const answer = await fetch(part.url, { signal: AbortSignal.timeout(30 * 60_000) });
    if (!answer.ok) throw Object.assign(new Error(`${new URL(part.url).host} answered ${answer.status}.`), { kind: 'away' });
    let size = 0;
    await pipeline(Readable.fromWeb(answer.body), async function* (chunks) {
      for await (const chunk of chunks) { size += chunk.length; if (size > part.bytes) throw Object.assign(new Error('More came than expected.'), { kind: 'wrong' }); hash.update(chunk); done += chunk.length; onpart(done); yield chunk; }
    }, createWriteStream(file, { mode: 0o600 }));
    if (hash.digest(part.hex ? 'hex' : 'base64') !== part.sum) throw Object.assign(new Error('The checksum is wrong. Nothing was installed.'), { kind: 'wrong' });
    const names = await untar(watched(opened(file), still), join(into, part.into), (name) => { const n = name.replaceAll('\\', '/'); return n.startsWith(part.cut) && !/test_wavs/.test(n) ? n.slice(part.cut.length) : null; })
      .catch((error) => { throw full(error) ? error : Object.assign(error, { kind: 'wrong' }); });
    rmSync(file); for (const name of names) files[`${part.into}/${name}`] = statSync(join(into, part.into, name)).size;
  }
  copyFileSync(new URL('./voice-license.txt', import.meta.url), join(into, 'pack', 'LICENSE-VOICE.txt')); // The pack itself brings only the licence of its code.
  writeFileSync(join(into, 'ready.json'), JSON.stringify({ voice: VOICE, program: V, files }));
  still(); rmSync(folder, { recursive: true, force: true }); renameSync(into, folder); // Whole or not at all.
}
async function* watched(source, still) { for await (const data of source) { still(); yield data; } }

const full = ({ code }) => code === 'ENOSPC' || code === 'EDQUOT';
/** The whole life of this process. */
export async function main(folder, parts) {
  const tell = (message) => new Promise((done) => (process.send ? process.send(message, done) : done())), of = parts ? parts.reduce((sum, { bytes }) => sum + bytes, 0) : bytesFor(); let told = -Infinity;
  try { setPriority(10); } catch { /* Not allowed everywhere. */ }
  const parent = process.ppid, still = () => { let there = process.ppid === parent; try { process.kill(parent, 0); } catch (error) { there &&= error.code !== 'ESRCH'; } if (!there) process.exit(1); };
  process.on('disconnect', () => process.exit(1)); // Beeko has ended. Its next start deletes what is there by now. While a file is unpacked this is not noticed for half a minute, so still() asks as well.
  try {
    await load(folder, (bytes) => { if (performance.now() - told > 250 || bytes === of) { told = performance.now(); void tell({ is: 'part', bytes }); } }, parts, still);
    await tell({ is: 'ready' }); process.exit(0);
  } catch (error) { await tell({ is: 'failed', why: error.message, kind: error.kind ?? (full(error) ? 'full' : 'away') }); process.exit(1); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2]);
