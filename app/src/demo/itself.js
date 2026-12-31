// The made-up server: what Beeko does by itself.
import { dateWords } from '../../../shared/dates.js';
import { later } from '../../../shared/later.js';
import { randomId } from '../../../shared/protocol.js';
import { freeOn, nextTime, problemsOn, upcomingOf } from '../demo-world.js';
import { linesOf } from '../pages/order.js';
import { inClock } from '../parts.js';
import { inBrief } from './connect.js';

const HOUR = 3_600_000;
const asIs = { asks: 'It asks you before everything else.', tells: 'Tells you each time it is done.', ends: 'Ends when you stop it.' };
/** One that already ran, so that its page has something to show. */
const nginx = (at) => ({
  id: 'demo-order', kind: 'task', name: 'nginx', what: 'Restart nginx.', words: 'When nginx.service fails', on: true, running: false, next: null,
  order: { ...asIs, when: 'When nginx.service fails', does: 'Restart nginx.', may: ['Restart nginx.service'], since: at - 200 * HOUR, runs: [77, 9].map((ago) => ({ at: at - ago * HOUR, text: 'Restarted nginx.service. It is running', why: 'nginx.service had failed' })) },
});

const jobs = ({ world }) => ({ type: 'jobs', jobs: world.jobs, upcoming: upcomingOf(world.jobs) });
/** What the visitor set. The order comes with the first look at the page. */
function known(demo) {
  const { world } = demo;
  if (!world.itself) {
    world.itself = { every: 2, brief: '08:00', sources: ['server', 'internet', ...(later.smartHome ? ['home'] : [])].map((name) => ({ name, on: true })), muted: [] };
    world.jobs = [...world.jobs, nginx(demo.at())];
    demo.tell(jobs(demo));
  }
  return world.itself;
}
const tell = (demo) => demo.tell({ type: 'itself', ...known(demo) });

function brief(demo) {
  const { atlas, jobs: list } = demo.world, wrong = problemsOn(atlas), at = demo.at(), today = list.find((job) => job.kind === 'reminder' && job.on && job.next - at < 24 * HOUR);
  const [mail, ...day] = inBrief(demo), lines = [
    ...wrong.map((text) => ({ from: 'server', text: `${text} on atlas`, warn: true })), mail, ...day, { from: 'server', text: `${freeOn(atlas)} of ${atlas.size} GB are free on atlas` },
    today && { from: 'calendar', text: `Today: ${today.name}` }, { from: 'internet', text: 'The internet was there all night' }, !wrong.length && !mail && { from: 'done', text: 'Nothing needs you. atlas is running.' },
  ].filter(Boolean);
  const message = { id: randomId(), role: 'assistant', at, text: lines.map(({ text }) => text).join('\n'), why: 'You asked for the morning brief.', brief: { day: dateWords(at), lines } };
  demo.tell({ type: 'message', message }); demo.tell({ type: 'done', message });
}

/** { [type]: (demo, message) => void }. demo.tell(message) sends to the phone, demo.world holds what it knows. */
export const hears = {
  getItself: tell,
  setItself(demo, { every, brief: time, sources, quietNews, wake }) {
    const now = known(demo);
    if (every !== undefined) now.every = every;
    if (time !== undefined) now.brief = time;
    Object.assign(now, quietNews !== undefined && { quietNews }, wake !== undefined && { wake });
    if (sources) now.sources = now.sources.map((source) => ({ ...source, on: sources.includes(source.name) }));
    tell(demo);
  },
  setOrders(demo, { on, ids }) {
    const { world } = demo;
    world.jobs = world.jobs.map((job) => (!job.order || (ids && !ids.includes(job.id)) ? job : { ...job, on, next: on && /\d:\d\d/.test(job.words) ? nextTime(job.words, demo.at()) : null }));
    demo.tell(jobs(demo));
  },
  briefNow: brief,
  mute(demo, { id, off }) { const now = known(demo); now.muted = [...now.muted.filter((one) => one.id !== id), ...(off ? [] : [{ id, text: 'This' }])]; tell(demo); },
};

const NAMES = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
/** For demo-stories.js: both examples of the page can be said there. */
export const stories = [
  // The example of the website. The morning brief is there already, so nothing new is set up: it only gets its time.
  [/\b(?:every|each) (?:morning|day)\b.*\b(?:what matters|what(?:'s| is) important|morning brief)\b/i, function* (me, words) {
    const [, hour, minute = '00', name, half] = /\bat (?:(\d{1,2})(?::(\d\d))?|(\w+))(?:\s*([ap]m))?/i.exec(words) ?? [], known_ = NAMES.indexOf(name?.toLowerCase()), at = hour ? Number(hour) : known_ < 0 ? 8 : known_;
    const time = `${String((/^pm$/i.test(half) && at < 12 ? at + 12 : at) % 24).padStart(2, '0')}:${minute}`;
    const end = me.step('writing', 'Setting the morning brief', 'mind');
    yield 900;
    hears.setItself(me, { brief: time });
    end('done', 'Set the morning brief');
    yield* me.write(`You get your morning brief every day at ${inClock(time)}: what your server, your mail and your calendar have for you. You can change it in the menu, under **Schedules**.`);
  }],
  [/^when .+ fails|every friday at .+ updates/i, function* (me, words) {
    const timed = /^every friday/i.test(words), when = timed ? 'Every Friday at 17:00' : 'When nginx.service fails', does = timed ? 'Tell you which updates are waiting.' : 'Restart nginx.', may = timed ? [] : ['Restart nginx.service'];
    const order = { ...asIs, ...(!may.length && { asks: 'It asks you before it changes anything.' }), when, does, may, runs: [], since: me.at() }; // The card and the page of the order say the same.
    const { yes } = yield { about: 'order', ...(may.length && { serious: true }), title: 'Let Beeko do this by itself?', exact: linesOf({ order }).filter(([label]) => may.length || !label.startsWith('May do')).map(([label, text]) => [label, label === 'When' ? when.replace(/^When /, '') : text]).flatMap(([label, text]) => [text].flat().map((one) => `${label}: ${one}`)).join('\n') };
    if (!yes) return yield* me.write('All right. I will not do that by itself.');
    const end = me.step('writing', `Setting up "${timed ? 'Updates' : 'nginx'}"`, 'mind');
    yield 900;
    me.addJob({ kind: 'task', name: timed ? 'Updates' : 'nginx', what: does, words: timed ? 'Friday at 17:00' : when, next: timed ? nextTime('Friday at 17:00', me.at()) : null, order });
    end('done', 'Saved the standing order');
    yield* me.write(timed ? `It starts on Friday at ${inClock('17:00')}. You find it under **Schedules**.` : 'From now on I restart nginx when it fails, and tell you. You find it under **Schedules**.');
  }],
];
