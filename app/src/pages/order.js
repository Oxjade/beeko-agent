// One standing order: the lines of its card, what it did and why, and the ways to try it, change it and stop it.
import { el } from '../dom.js';
import { button, empty, group, inClock, pending, row, when } from '../parts.js';
import { actions, changing, copy, leaf, tellError, unreachable, write } from './leaf.js';
import { isGoing, later, onGoing } from './later.js';
import { inside, nextLine } from './words.js';

const FEW = 5; // So many runs are shown before "Show all".
/** The label says the first words already. A sentence that begins in another way stays whole, and "nginx" keeps its small letter. */
const after = (start, text) => (text.startsWith(`${start} `) ? text.slice(start.length + 1).replace(/^(a|an|the|each|when|before|on) /, (word) => word[0].toUpperCase() + word.slice(1)) : text);

export const isOrder = (job) => Boolean(job.order);
/** A time of the week, or something that happens. */
export const orderIcon = ({ words }) => (/\d\d:\d\d/.test(words) ? 'clock' : 'again');
/** [label, text or list]. Everything here was written by code on the server. */
export const linesOf = ({ order }) => [
  ['When', inClock(after('When', order.when))], ['Does', order.does],
  ['May do without asking', order.may.length ? order.may : 'Nothing. It asks you each time.'],
  ['Asks you', after('It asks you', order.asks)], ['Tells you', after('Tells you', order.tells)],
  ...(order.ends ? [order.over ? ['Ended', after('Ended', order.ends)] : ['Ends', after('Ends', order.ends)]] : []), // An older server does not say it.
];
/** Newest first, whatever way they came in. */
export const runsOf = ({ order }) => [...order.runs].sort((a, b) => b.at - a.at);
/** "Today 03:12, because nginx.service had failed" */
export const ranLine = ({ at, why }, now) => `${when(at, { now })}${why ? `, because ${why}` : ''}`;
/** One line about how it stands. card: it waits for an answer of the person. */
export function stands(job, { card = false, now } = {}) {
  if (card || job.running) return nextLine(job, { card });
  if (job.order.over) return job.order.ends.replace(/\.$/, '');
  if (!job.on) return 'Paused';
  if (job.order.missing) return 'Not allowed on the server yet';
  const [last] = runsOf(job);
  return last ? `${last.bad ? 'Something did not work' : last.text.split('. ')[0]}, ${inside(when(last.at, { now }))}` : job.next ? nextLine(job, { now }) : 'Not needed so far';
}
export const waitsFor = (state, job) => state.cards.some((card) => card.job?.id === job.id);

/** Removes it, with a way back. gone(): what happens at once. */
export function remove(app, job, gone) { later(app, job.id, `“${job.name}” is removed.`, () => app.hub.removeJob(job.id)); gone?.(); }
export async function pause(app, job, on) { const result = await app.hub.switchJob(job.id, on); tellError(app, result); return result; }
/** All of them at once, with one tap and what they are doing. Undo starts again only those that were on. */
export async function pauseAll(app) {
  const ids = app.hub.state.jobs.filter((job) => isOrder(job) && job.on).map(({ id }) => id), set = (wanted) => app.hub.want({ type: 'setOrders', ...wanted }, 'jobs');
  if (tellError(app, await set({ on: false }))) app.toast('All standing orders are paused.', { onaction: async () => tellError(app, await set({ on: true, ids })) });
}

export function order(app, first) {
  const { hub } = app, area = changing(), find = (state) => state.jobs.find((job) => job.id === first.id && isOrder(job));
  let job = first, going = false, written = null, every = false;
  const place = leaf(app, first.name, {}, area.el), title = place.el.querySelector('h1'), small = place.el.querySelector('.now-title');

  const state = el('p.stands', { role: 'status' }), facts = el('dl.facts'), warn = el('div.warning.lacks', { hidden: true }), runs = group({ title: 'What it did' }), rows = runs.querySelector('.rows');
  // The same buttons from beginning to end, so that the one with the focus never goes from under a finger.
  const go = button('Go to the question', () => app.go('chat'), 'small white'), stop = button('Stop', () => hub.stopJob(job.id), 'small white'), flip = button('Pause', () => pause(app, job, !job.on), 'small');
  const run = button('Run now', async () => { if (tellError(app, await hub.runJob(job.id))) app.toast('The result comes in the chat.', { action: 'Open', onaction: () => app.go('chat') }); }, 'small');
  const change = button('Edit', () => write(app, job.order.over ? `Set up my order “${job.name}” again, until ` : `Change my order “${job.name}”: `), 'small');
  const all = row({ title: 'Show all', onclick: () => { every = true; list(); rows.children[FEW]?.focus({ preventScroll: true }); } });
  const foot = actions(go, stop, flip, run, change, button('Remove', () => { going = true; remove(app, job, () => app.back()); }, 'small'));
  const whole = el('div.stack', {}, state, warn, el('div.rows', {}, facts), runs, foot);

  function lacks(line) {
    warn.hidden = !line;
    if (!line || warn.dataset.line === line) return;
    warn.dataset.line = line;
    const take = button('Copy', () => copy(app, line, take), 'small white');
    warn.replaceChildren(el('p', {}, `${app.called({ start: true })} does not allow all of this yet. This line allows it:`), el('pre.exact', {}, line), take);
  }
  /** Newest first. The first ones are enough to see how it goes. */
  function list() {
    const did = runsOf(job), few = every || did.length <= FEW + 1 ? did : did.slice(0, FEW);
    all.querySelector('b').textContent = `Show all ${did.length}`;
    rows.replaceChildren(...(did.length ? few.map((one) => { const line = row({ title: one.text, text: ranLine(one) }); line.classList.toggle('bad', Boolean(one.bad)); line.tabIndex = -1; return line; }) : [row({ title: 'It has not run yet.' })]), ...(few.length < did.length ? [all] : []));
  }
  function show(now) {
    const found = find(now);
    if (found && !isGoing(found.id)) job = found;
    else if (!now.loaded) return now.link === 'offline' ? area.show('away', () => unreachable(app, 'this')) : area.show('pending', () => pending(3));
    else if (going) return; // The page is on its way out, and stays as it was until then.
    else return area.show('gone', () => empty('This standing order is no longer there.', button('Back', () => app.back(), 'small')));
    const card = waitsFor(now, job), last = job.last?.message;
    title.textContent = small.textContent = job.name;
    // When it stopped itself, it said why.
    state.textContent = !job.on && job.last?.outcome === 'blocked' && last ? last : stands(job, { card });
    whole.classList.toggle('off', !job.on);
    lacks(job.order.missing);
    if (JSON.stringify(job.order) !== written) {
      written = JSON.stringify(job.order);
      facts.replaceChildren(...[...linesOf(job), ...(job.order.since ? [['You agreed', when(job.order.since)]] : [])].map(([label, text]) => el('div', {}, el('dt', {}, label), [text].flat().map((one) => el('dd', { dir: 'auto' }, one)))));
      list();
    }
    area.show('order', whole);
    go.hidden = !card; stop.hidden = card || !job.running;
    flip.hidden = Boolean(job.order.over); run.hidden = !job.on || job.running || card;
    flip.say(job.on ? 'Pause' : 'Start again'); flip.classList.toggle('white', !job.on);
  }
  place.keep(
    hub.watch((now, before) => { if (now === before || ['jobs', 'cards', 'loaded', 'link'].some((name) => now[name] !== before[name])) show(now); }),
    onGoing(() => show(hub.state)),
  );
  return place;
}
