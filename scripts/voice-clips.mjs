// Makes the ready clips of shared/lines.js with the real voice: node scripts/voice-clips.mjs <folder of the loaded voice pack>. Needs ffmpeg. For us, never on a person's server.
// Same process, place, speed, loudness and 8 rounds as on a server, so a clip and a made sentence sound alike. The same text gives the same sound each time.
// What each clip says is written down in app/test/clips.json, so that a test finds a sentence that was changed without its clips. Only those are made again. With --all every clip is.
import { fork, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { clips } from '../shared/lines.js';
import { VOICES } from '../shared/voices.js';

const STEPS = 8, folder = fileURLToPath(new URL('../app/src/voices/', import.meta.url)), list = fileURLToPath(new URL('../app/test/clips.json', import.meta.url));
const wanted = clips(VOICES), sum = (name) => createHash('sha256').update(readFileSync(`${folder}${name}.mp3`)).digest('hex').slice(0, 16);
let old = {}; try { old = process.argv.includes('--all') ? {} : JSON.parse(readFileSync(list, 'utf8')); } catch { /* The first time there is none. */ }
const fits = ([, name, text]) => { try { return old[name]?.[0] === text && old[name][1] === sum(name); } catch { return false; } };

const child = fork(fileURLToPath(new URL('../hub/src/voice/mouth-child.js', import.meta.url)), [JSON.stringify({ folder: process.argv[2] })], { serialization: 'advanced' });
const next = () => new Promise((done, fail) => { child.once('message', done); child.once('exit', () => fail(new Error('The speaking process ended.'))); });
await next();
for (const [id, name, text] of wanted.filter((one) => !fits(one))) {
  const { place, speed, gain } = VOICES.find((voice) => voice.id === id);
  child.send({ do: 'say', id: 1, lang: 'en', place, speed, gain, steps: STEPS, text });
  const { pcm, rate } = await next();
  const made = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', '-', '-b:a', '64k', '-map_metadata', '-1', `${folder}${name}.mp3`], { input: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength) });
  if (made.status) throw new Error(String(made.stderr));
  console.log(`${name}  ${(pcm.length / rate).toFixed(2)} s`);
}
child.removeAllListeners(); child.kill();
for (const file of readdirSync(folder)) if (file.endsWith('.mp3') && !wanted.some(([, name]) => file === `${name}.mp3`)) { rmSync(`${folder}${file}`); console.log(`${file} is not needed any more`); }
writeFileSync(list, `{\n${wanted.map(([, name, text]) => `  ${JSON.stringify(name)}: ${JSON.stringify([text, sum(name)])}`).join(',\n')}\n}\n`);
