// The sentences about the voice: the page "Voice", the row in Settings, a conversation before the voice is there. And what is shown when.
// No elements here, so all of it is tested without a browser.
import { offered, serviceOf, voiceOf, VOICES } from '../../../shared/voices.js';
import { speedOf, speeds } from './words.js';

export const megabytes = (bytes) => `${Math.round(bytes / 1e6)} MB`;
const some = (got, size) => `${Math.round(got / 1e6)} of ${megabytes(size)}`;
const chosen = (service) => offered().includes(serviceOf(service?.id));

/** The name of the chosen voice, for the row in Settings. */
export function nameOf(voice) {
  if (voice?.by === 'own') return voiceOf(voice.voice)?.name ?? VOICES[0].name;
  if (voice?.by === 'service' && voice.service?.ready && chosen(voice.service)) return `${serviceOf(voice.service.id).name}, ${voice.service.name || 'its first voice'}`;
  return 'The voice of your phone';
}
export const speedName = (speed) => speeds.find(([value]) => value === speedOf(speed))[1];
/** The row in Settings: who speaks, or how far the file is that is needed for it. */
export function voiceLine(voice, speed) {
  if (voice?.by === 'own') {
    const { state, size, got = 0, error, weak, again } = voice.file;
    if (again) return 'The voice needs a new download';
    if (weak) return 'Your server cannot make this voice';
    if (state === 'loading') return got ? `The voice is on its way, ${some(got, size)}` : 'The voice is on its way';
    if (state === 'checking' || state === 'trying') return 'The voice is almost ready';
    if (state === 'none') return error ? 'The download stopped' : got ? `The download stopped at ${some(got, size)}` : `${nameOf(voice)}, needs one download`;
  }
  return `${nameOf(voice)}, ${speedName(speed).toLowerCase()} speed`;
}

const instead = (has) => (has ? 'your phone speaks' : 'I answer in writing');
/** What a conversation says while the voice is on its way, or '' when there is nothing to wait for. has: whether this phone has a voice of its own. */
export function untilReady(voice, { has = true } = {}) {
  if (voice?.by !== 'own' || voice.file.weak) return '';
  const { state, size, got = 0 } = voice.file;
  if (state === 'loading') return `My voice is on its way${got ? `, ${some(got, size)}` : ''}. Until then ${instead(has)}.`;
  return state === 'checking' || state === 'trying' ? `My voice is almost ready. Until then ${instead(has)}.` : '';
}
const few = (n) => 'no one two three four five six seven eight nine ten eleven twelve'.split(' ')[n] ?? String(n), DAY = 86_400_000, MOST = 600; // MOST: the server keeps no more signs of a result, see schedule.js there.
/** What a line of problemsOf() in health.js there means for somebody who only listens: [how the line reads, one of them, more of them]. $1 stands for what was found in the brackets. */
const HEARD = [
  [/ has failed| fails again and again/, 'one service had failed', '# services had failed'],
  [/^The container .* keeps restarting/, 'one container kept restarting', '# containers kept restarting'],
  [/^The container .* (?:is dead|reports that it is unhealthy)/, 'one container was not well', '# containers were not well'],
  [/^(?:Disk|The disk) .* has .* free/, 'one disk was almost full', '# disks were almost full'],
  [/ out of inodes/, 'one disk had almost no room for new files', '# disks had almost no room for new files'],
  [/^The certificate .* expired /, 'one certificate had expired', '# certificates had expired'],
  [/^The certificate .* expires in (.+?)\.?$/, 'one certificate expires in $1', '# certificates were about to expire'],
  [/^Memory is almost full/, 'memory was almost full'], [/^The system ended /, 'a program was ended because memory ran out'], [/^The processors cannot keep up/, 'the processors could not keep up'],
];
/** What the voice says the first time it sounds: what the last look at the server found, or '' when nobody looked yet. It is made for the ear: how many things, and what kind of things. The names, the times and the causes are in the chat.
 *  It says "your server", because nobody understands srv482913. now: whether days that were counted then still fit. */
export function lastFound(jobs = [], now = Date.now()) {
  const { last } = jobs.filter((job) => job.target?.trim().toLowerCase() === 'server' && ['done', 'nothing_new'].includes(job.last?.outcome)).sort((a, b) => b.last.at - a.last.at)[0] ?? {};
  if (!last) return '';
  if (last.outcome === 'nothing_new') return 'The last time I looked, nothing was wrong on your server.';
  const lines = (last.message ?? '').split('\n').map((line) => line.trim()).filter(Boolean), all = HEARD.map(([rule, one, more = one]) => ({ rule, one, more, found: lines.filter((line) => rule.test(line)) })).filter(({ found }) => found.length);
  if (!lines.length) return '';
  const parts = all.map(({ rule, one, more, found }) => {
    if (found.length > 1) return more.replace('#', few(found.length));
    const [, days] = rule.exec(found[0]); return !days ? one : now - last.at < DAY ? one.replace('$1', days) : 'one certificate was about to expire';
  });
  const begin = 'The last time I looked at your server,', known = all.reduce((sum, { found }) => sum + found.length, 0);
  if (last.message.length >= MOST) return `${begin} several things needed you. The details are in the chat.`; // The end is missing, so nobody can count.
  if (!known) return `${begin} something needed you. The details are in the chat.`;
  if (parts.length === 1 && known === lines.length) return `${begin} ${parts[0]}.`;
  const list = [...parts, ...(known < lines.length ? ['there was something else'] : [])], said = list.length > 1 ? `${list.slice(0, -1).join(', ')}${list.length > 2 ? ',' : ''} and ${list.at(-1)}` : list[0];
  return `${begin} ${few(lines.length)} things needed you. ${said[0].toUpperCase()}${said.slice(1)}.`;
}

/** The panel under Beeko's voices: { title, text, bar, act: [words, what], tone }, or null when there is nothing to say.
 *  bar runs from 0 to 1. what goes to hub.voiceFile(). has: whether this phone has a voice of its own. */
export function panelOf(voice, { has = true } = {}) {
  if (voice?.by !== 'own') return null;
  const { state, size, got = 0, error, weak, again, later } = voice.file, name = nameOf(voice), until = has ? 'your phone speaks' : 'the answers come in writing';
  if (again && !error) return { tone: 'bad', title: 'The voice needs a new download', text: `${weak} Until it is there again, ${until}.`, act: ['Download again', 'again'] };
  if (weak && !again) return { tone: 'weak', title: 'This server cannot make the voice', text: `${weak} So ${until}.`, act: ['Measure again', 'check'] };
  if (state === 'ready' && error) return { tone: 'bad', title: 'The voice could not be deleted', text: error, act: ['Try again', 'remove'] };
  if (state === 'ready') return later ? { tone: 'weak', title: 'Not enough memory right now', text: `${later} So ${until}. Beeko looks again each time you talk.` } : null;
  if (state === 'checking') return { title: 'Checking the file', text: 'It is only used when it is exactly the right one.', bar: 1 };
  if (state === 'trying') return { title: 'Trying it on your server', text: 'Beeko says a sentence there and measures how long it takes.', bar: 1 };
  if (state === 'loading') return { title: 'Downloading the voice', text: `${some(got, size)}. You can leave this page, it goes on.`, bar: got / size, act: ['Stop', 'stop'] };
  if (error) return { tone: 'bad', title: 'The download stopped', text: `${error}${got ? ` ${some(got, size)} are already there.` : ''}`, ...(got && { bar: got / size }), act: [got ? 'Go on' : 'Try again', 'load'] };
  if (got) return { title: 'The download is not finished', text: `${some(got, size)} are on your server. Until the rest is there, ${until}.`, bar: got / size, act: ['Go on', 'load'] };
  return { title: `${name} needs one download`, text: `${megabytes(size)} for your server, from GitHub and npm. All voices are in it. Until it is there, ${until}.`, act: [`Download ${megabytes(size)}`, 'load'] };
}

/** What a person has to know before the key is saved. */
export const toldOf = (service) => `Everything that is said out loud is then sent to ${service.name} (${service.host}) as text. Your key stays on your server.`;
const dollars = (hour) => (Number.isInteger(hour) ? `${hour}` : hour.toFixed(2));
export const costOf = (service) => `An hour of listening costs about ${dollars(service.hour)} US dollars there. Prices from December 2026.`;
/** What is missing in the form, before the server is asked. */
export const gapIn = (key) => (!key.trim() ? 'Paste your key here.' : /\s/.test(key.trim()) || key.length > 2000 ? 'That does not look like a key. Copy only the key.' : '');
