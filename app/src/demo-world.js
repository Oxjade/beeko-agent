// What the made-up server knows. All of it is made up.
import { later } from '../../shared/later.js';
import { randomId } from '../../shared/protocol.js';
import { lost, whyNot } from '../../shared/voices.js';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const isoDay = (at) => new Date(at).toISOString().slice(0, 10);
const chat = (role, text, at, more) => ({ id: randomId(), role, text, at, ...more });

export const welcome = (at) => chat('assistant', 'This is a demo: atlas is a made-up server, and nothing here reaches a real one.', at - 2 * MIN);

/** The server of the demo. What the visitor repaired stays repaired. Sizes are in GB. backup: whether the service of the last night runs again. certificate: the days until the one of files.example.org expires. */
export const atlas = (at) => ({ size: 160, images: 24, backups: 52, log: 4, other: 19, backup: false, immich: 'restarting', certificate: 9, updates: 18, security: 4, kernel: false, since: at - 41 * DAY - 6 * HOUR });
export const freeOn = ({ size, images, backups, log, other }) => size - images - backups - log - other;
export const runningOn = ({ immich }) => (immich === 'running' ? 6 : 5);
const days = (n) => `${n}\u00A0days`;
/** What needs attention now. It is the same as on a real server, see problemsOf in hub/src/health.js: a certificate counts below 14 days, and updates can wait. */
export const problemsOn = ({ backup, immich, certificate }) => [!backup && '1 failed service', immich === 'restarting' && '1 container restarting', certificate < 14 && `1 certificate expires in ${days(certificate)}`].filter(Boolean);
/** The judgement in one line, for the answer and for the last result of a check. */
export const verdict = (server, name = 'atlas') => { const wrong = problemsOn(server); return wrong.length ? `${name} needs attention: ${wrong.join(', ')}` : `${name} is healthy`; };
/** The answer about the whole server. */
export function health(server, at) {
  const up = at - server.since, [count, unit] = up >= DAY ? [Math.floor(up / DAY), 'day'] : up >= HOUR ? [Math.floor(up / HOUR), 'hour'] : [Math.max(1, Math.floor(up / MIN)), 'minute'];
  return [`${verdict(server, '**atlas**')}.\n`, !server.backup && '- **Failed:** backup.service, since 02:10',
    `- **Disk:** ${freeOn(server)} of ${server.size} GB free`, '- **Memory:** 3.1 of 8 GB used', '- **Load:** 0.42 on 4 cores', `- **Containers:** ${runningOn(server)} of 6 running${{ restarting: ', immich-ml keeps restarting', stopped: ', immich-ml is stopped' }[server.immich] ?? ''}`,
    `- **Certificates:** ${server.certificate < 14 ? `files.example.org expires in ${days(server.certificate)}` : `all 3 have time, the next expires in ${days(61)}`}`,
    `- **Updates:** ${server.updates ? `${server.updates} waiting, ${server.security} for security` : 'none waiting'}`, server.kernel && '- **Restart:** pending, because of a new kernel',
    `- **Up:** ${count} ${unit}${count === 1 ? '' : 's'}`].filter(Boolean).join('\n');
}

const SIZE = 140_747_272; // Supertonic 3 and the speaking program for Linux.
const sounds = (by, more = {}, file = {}) => ({ by, voice: 'beeko', service: null, ...more, file: { state: 'none', size: SIZE, ...file } });
export const settings = {
  voice: sounds('own', {}, { state: 'ready' }), // As it sounds in the demo, see talk-demo.js.
  baseUrl: 'https://ai.example', model: 'Simulated AI', ready: true, thinking: false, tools: 'native', images: true, local: false, zone: 'UTC',
  home: later.smartHome ? { url: 'http://homeassistant.local:8123', ready: true } : null, quiet: { from: '22:00', to: '08:00' }, checkIn: ['08:30'], names: { person: '', beeko: 'Beeko' }, webSearch: false,
};

/** The time a schedule in plain words comes next (way 1) or came last (way -1), or null when it was only once. */
function timeOf(words, at, way) {
  const every = words.match(/^Every (\d+) minutes$/) ?? (words === 'Every hour' ? [0, 60] : null);
  if (every) return at + way * every[1] * MIN;
  const clock = words.match(/^(Every day|Weekdays|Weekends|\w+day) at (\d\d):(\d\d)$/);
  if (!clock) return null;
  for (let day = 0; day < 8; day++) {
    const then = new Date(at); then.setDate(then.getDate() + way * day); then.setHours(clock[2], clock[3], 0, 0);
    const name = then.toLocaleDateString('en', { weekday: 'long' }), weekend = then.getDay() % 6 === 0;
    if ((then - at) * way > 0 && (clock[1] === 'Every day' || (clock[1] === 'Weekdays' && !weekend) || (clock[1] === 'Weekends' && weekend) || clock[1] === name)) return +then;
  }
  return null;
}
export const nextTime = (words, at) => timeOf(words, at, 1);
export const lastTime = (words, at) => timeOf(words, at, -1);
export const upcomingOf = (list) => list.filter((job) => job.kind === 'reminder' && job.on && job.next).map((job) => ({ id: job.id, at: job.next, text: job.name })).sort((a, b) => a.at - b.at);

/** last: how it ended the last time, [outcome, message]. ago: minutes since then, when the words do not say it. */
const job = (id, kind, name, what, words, at, [outcome, message], { ago = 0, ...more } = {}) => {
  const last = ago ? at - ago * MIN : lastTime(words, at);
  return { id, kind, name, what, words, on: true, running: false, next: nextTime(words, ago ? last : at), last: { at: last, outcome, message }, ...more };
};
const MORNING = 'Weekdays at 07:30';
/** What the last morning check said. The backup stopped in the night at 02:10, so a check before that did not see it, and the certificate had a little longer. */
function lastCheck(at) {
  const then = lastTime(MORNING, at), before = then < new Date(at).setHours(2, 10, 0, 0), server = atlas(at);
  return ['done', verdict(before ? { ...server, backup: true, immich: 'running', certificate: server.certificate + Math.round((at - then) / DAY) } : server)];
}
export const jobs = (at) => [
  job('demo-backups', 'reminder', 'Check the backups', 'check the backups', 'Sunday at 10:00', at, ['done', 'Told you in the chat']),
  job('demo-morning', 'watch', 'Morning check', 'Check disk, services, containers and certificates. Write only when something is wrong.', MORNING, at, lastCheck(at), { target: 'server' }),
  job('demo-news', 'watch', 'Security notices', 'Tell me when there is a new notice about nginx or PostgreSQL.', 'Every hour', at, ['nothing_new', 'Nothing new'], { target: 'https://www.debian.org/security/', ago: 25 }),
];
export const facts = (at) => [
  ['you', 'Is on call on weekdays', 40], ['you', 'Wants to be asked before a restart', 31], ['you', 'Prefers short answers', 12],
  ['memory', 'Backups from 2024 and later stay in /srv/backup', 22, ['backup', 'disk']], ['memory', 'The wiki runs on port 8080 behind the reverse proxy', 9, ['wiki', 'port']], ['memory', 'Disk reports belong in the folder reports', 3, ['report', 'disk']],
].map(([file, text, days, when = []], i) => ({ id: `demo-fact-${i}`, file, date: isoDay(at - days * DAY), text, when }));
export const phones = (at) => [
  { id: 'demo-this', name: 'My phone', pairedAt: at - 40 * DAY, lastSeen: at, here: true, thisOne: true },
  { id: 'demo-tablet', name: 'Tablet', pairedAt: at - 18 * DAY, lastSeen: at - 26 * HOUR, here: false, thisOne: false },
];
/** What the other phone changed, the newest first. */
export const told = (at) => [{ text: 'Tablet connected a calendar.', by: 'Tablet', at: at - 26 * HOUR }, { text: 'Tablet connected a mailbox.', by: 'Tablet', at: at - 27 * HOUR }];
export const skills = [
  { name: 'server-check', description: 'Looks over the whole server and names what needs attention.', mine: false },
  { name: 'slow-internet', description: 'Finds out step by step why the network is slow or down.', mine: false },
  { name: 'publish-site', description: 'Copies a new version of my website to the server and checks that it opens.', mine: true },
  { name: 'free-up-space', description: 'Finds what fills the disk and asks before it removes anything.', mine: false },
];
export const allowed = (at) => [
  { id: 'demo-allow-1', label: 'Read, send and open everything in ~/reports', kind: 'folder', at: at - 20 * DAY, lastUsed: at - 2 * DAY },
  { id: 'demo-allow-2', label: 'df -h', kind: 'command', at: at - 11 * DAY, lastUsed: at - DAY },
];

const small = (at) => [
  chat('user', 'How full is the disk?', at - 26 * HOUR),
  chat('assistant', '99 of 160 GB are used. That is 2 GB more than last week.', at - 26 * HOUR + MIN, { steps: [{ id: 'demo-s1', verb: 'checking', text: '61 of 160 GB free', state: 'done', at: at - 26 * HOUR, ended: at - 26 * HOUR + MIN / 2 }] }),
];
export const longAgo = (at) => Array.from({ length: 20 }, (_, i) => {
  const [ask, answer] = [
    ['Is the database up?', 'Yes. PostgreSQL is running and answers.'], ['How full is the disk?', '97 of 160 GB are used, so there is room for a while.'],
    later.smartHome ? ['Turn on the hall light', 'The hall light is on.'] : ['Is nginx running?', 'Yes. It has been running for 41 days.'], ['Which port does the wiki use?', 'Port 8080, behind the reverse proxy.'], ['Did anything restart last night?', 'No. atlas and its containers ran through.'],
  ][i % 5];
  const then = at - 3 * DAY - (20 - i) * 5 * HOUR;
  return [chat('user', ask, then), chat('assistant', answer, then + MIN)];
}).flat();

/** How the demo can begin: ?demo&scene=<name>. say: sentences sent at once. */
export const scenes = {
  fresh: {},
  chat: { messages: small },
  long: { messages: small, old: true },
  empty: { empty: true, settings: { home: null, quiet: null, checkIn: [] } },
  new: { empty: true, settings: { ready: false, model: '', home: null, quiet: null, checkIn: [] } }, // Paired, but no AI service yet.
  asleep: { messages: small, away: true },
  status: { messages: small, say: ['Server status'] },
  file: { messages: small, say: ['Send me the backup report'] },
  photo: { messages: small, say: ['Send me the network diagram'] },
  internet: { messages: small, say: ['Network diagnostics'] },
  certificates: { messages: small, say: ['Certificates'] },
  voiceFirst: { settings: { voice: sounds('phone'), ready: false, model: '' } }, // ?demo&scene=voiceFirst&place=handshake leads to the first minute of the voice.
  voiceChosen: { settings: { voice: sounds('own') } }, // Chosen, and the file is not there yet.
  voiceHalf: { settings: { voice: sounds('own', { voice: 'calm' }, { got: 57_300_000, error: lost.away() }) } },
  voiceReady: { settings: { voice: sounds('own', { voice: 'calm' }, { state: 'ready' }) } },
  voiceSmall: { settings: { voice: sounds('own', {}, { weak: whyNot.slow({ took: 1.62 }) }) } },
  voiceLoading: { settings: { voice: sounds('own') }, load: true },
  lights: { messages: small, say: ['Turn off the lights'] },
  plan: { messages: small, say: ['Clean up the disk'] },
  packing: { messages: small, say: ['Write down the disk use and check it every Monday'] },
  question: { messages: small, say: ['Containers'] },
  change: { messages: small, say: ['Raise the limit of immich-ml in compose.yaml'] },
  command: { messages: small, say: ['Update packages'] },
  serious: { messages: small, say: ['Failed services'] },
  screen: { messages: small, say: ['What is on the screen?'] },
  web: { messages: small, say: ['Read example.org for me'] },
  waiting: { messages: small, say: ['Clean up the disk', 'And the server status?'] },
  error: { messages: small, say: ['Show me what an error looks like'] },
};
