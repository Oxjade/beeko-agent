// How well does this server speak? node scripts/voice-check.mjs [folder of the voice]. Takes about a minute. Loads the voice into that folder when it is not there yet, and asks before.
// It uses the same files, the same process and the same numbers as a running Beeko, and changes nothing else.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { lost, VOICES, whyNot } from '../shared/voices.js';
import { freeMemory } from '../hub/src/voice/free-memory.js';
import { Mouth, TOO_SLOW } from '../hub/src/voice/mouth.js';
import { voicePack } from '../hub/src/voice/packs.js';
import { patience, WORD } from '../app/src/turns.js';

const SENTENCES = [ // About 45 characters each, as long as the first piece of an answer.
  'The web server is running again since eight.', 'Two updates are ready, and one is for safety.', 'The backup finished last night without errors.', 'The certificate is good for sixty more days.', 'Memory is at forty percent, that looks normal.',
  'I found three failed logins in the last hour.', 'The disk has plenty of room for this month.', 'The database answers in four milliseconds now.', 'Nothing else has changed since last evening.', 'Shall I restart the mail service right now?'];
const MB = 1024 * 1024, folder = resolve(process.argv[2] ?? 'voice-check'), pack = voicePack(folder), line = (name, text) => console.log(`${`${name}:`.padEnd(28)}${text}`), s = (ms) => `${(ms / 1000).toFixed(2)} s`;
const load = () => (process.platform === 'win32' ? '' : `, load ${loadavg()[0].toFixed(1)}`), memory = () => `${Math.round(freeMemory() / MB)} MB free`, end = (text) => { console.log(text); process.exit(1); };
const proc = (pid, name) => { try { return readFileSync(`/proc/${pid}/${name}`, 'utf8'); } catch { return ''; } }, kept = (pid, name) => Math.round(Number(new RegExp(`${name}:\\s+(\\d+)`).exec(proc(pid, 'status'))?.[1] ?? 0) / 1024);
/** Seconds of processor time the process has used. Less than the time on the clock means that others had the processor. */
const used = (pid) => proc(pid, 'stat').replace(/^.*\) /, '').split(' ').slice(11, 13).reduce((sum, ticks) => sum + Number(ticks) / 100, 0);
const middle = (all) => [...all].sort((a, b) => a - b)[all.length >> 1];

line('Processor', `${availableParallelism()} cores, ${cpus()[0]?.model.trim() || process.arch}${load()}`);
line('Memory', memory());
const never = pack.whyNot(); if (never) end(whyNot[never.why](never));
if (!pack.there()) {
  const no = pack.whyNotLoad(); if (no) end(whyNot[no.why](no));
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const yes = await new Promise((done) => { ask.question(`The voice is not in ${folder}. Load it now? That is ${Math.round(pack.size / 1e6)} MB. [y/N] `, done); ask.once('close', () => done('')); }); ask.close();
  if (!/^y(es)?$/i.test(yes.trim())) end('Nothing was loaded.');
  pack.sweep(); const began = performance.now(); let shown = 0;
  try { await pack.load((bytes) => { const part = Math.floor(bytes / pack.size * 10); if (part > shown) console.log(`${(shown = part) * 10} %`); }, new AbortController().signal); } catch (error) { console.error(error.message); end((lost[error.kind] ?? lost.away)()); }
  line('Loaded and checked', s(performance.now() - began));
}

const came = new Map(), mouth = new Mouth({ folder, onsound: (sound) => came.get(sound.id)(sound), onfail: (ids, why) => end(`The voice stopped: ${why}`) }), { place, speed, gain } = VOICES[0];
async function start() { const from = performance.now(); if (!await mouth.wake()) end('The voice could not be started.'); return performance.now() - from; }
/** Linux forgets what it keeps of these files in memory, so that they come from the disk again. */
const forget = () => process.platform === 'linux' && readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).every((one) => spawnSync('dd', [`if=${join(one.parentPath, one.name)}`, 'iflag=nocache', 'count=0', 'status=none']).status === 0);
if (forget()) { line('Start from the disk', s(await start())); await mouth.close(); }
line('Start from memory', s(await start()));

let id = 0, pace = 0; const { pid } = mouth; // pace: Beeko's own measure, as it was last known. After five slow pieces Beeko forgets it and lets the phone speak for a while.
const say = (text, first) => new Promise((done) => { const from = performance.now(); came.set(++id, ({ pcm, rate }) => { pace = mouth.pace || pace; done({ ms: performance.now() - from, speech: pcm.length / rate * 1000 }); }); mouth.say({ id, text, lang: 'en', place, speed, gain, first }); });
/** All sentences, one after the other. */
async function round(first) {
  const from = used(pid), all = []; for (const text of SENTENCES) all.push(await say(text, first));
  const sum = (key) => all.reduce((so, one) => so + one[key], 0), cpu = used(pid) - from;
  return { times: all.map(({ ms }) => ms), text: `${(sum('ms') / sum('speech')).toFixed(2)} s for a second of speech${cpu ? `, ${(cpu * 1000 / sum('speech')).toFixed(2)} s of processor time` : ''}${load()}` };
}
const quick = await round(true), own = pace, full = await round(false);
line('First words of an answer', `${s(middle(quick.times))} in the middle, ${s(Math.max(...quick.times))} at worst`);
const ended = patience('How is my server') * 1000; // The silence after which the phone knows that a sentence is over.
line('From your last word on', `${s(ended + middle(quick.times))} until Beeko speaks, and what your AI needs for its first sentence. When that takes long, a short word comes after ${s(ended + WORD * 1000)}`);
line('Work, first words', quick.text);
line('Work, the rest', full.text);
if (kept(pid, 'VmRSS')) line('Memory of the voice', `${kept(pid, 'VmRSS')} MB, ${kept(pid, 'VmHWM')} MB at most, ${kept(pid, 'RssAnon')} MB without the files Linux could drop`);
line('Memory at the end', memory());
await mouth.close();
line('Without the voice', memory());
console.log(own <= TOO_SLOW ? `Beeko speaks itself here. Its own measure is ${own.toFixed(2)}: without gaps below 1, with short gaps up to ${TOO_SLOW}.` : `Beeko leaves the talking to the phone here. Its own measure is ${own.toFixed(2)}, and above ${TOO_SLOW} the gaps are too long.`);
console.log(`The voice stays in ${folder}. Delete that folder when you no longer need it.`);
