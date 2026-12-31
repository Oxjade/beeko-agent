// What Beeko does by itself, and below it reminders, tasks and watches: what comes when, how it went, and a switch for each.
import { dotSign } from '../../../look/signs.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { button, empty, group, pending, row, toggle } from '../parts.js';
import { byItself, itselfOf, silent } from './itself.js';
import { actions, changing, examples, leaf, nothingYet, tellError, under, unreachable } from './leaf.js';
import { isGoing, later, onGoing } from './later.js';
import { list, living, oneOpen } from './living.js';
import { isOrder, order, orderIcon, pause, pauseAll, remove, runsOf, stands, waitsFor } from './order.js';
import { thing } from '../push.js';
import { named } from './parts/connect.js';
import { inClock, isCheckIn, jobIcon, lastTime, nextLine } from './words.js';

/** How this phone hears of it. ring: which phone is called when the app is closed, see shared/from-hub/ring.js. */
export function ringLine({ kind, server, ring, on = 'phone' }) {
  const alone = kind === 'web' ? 'Everything arrives in the chat.' : `Reminders ring on this ${on}, even when ${server} is offline.`;
  if (ring === 'here') return `${alone} This ${on} rings when something needs you, also while the app is closed.`;
  if (ring) return kind === 'web' ? `${alone} Nothing rings on this ${on} while the app is closed. You turn that on under Connections.` : `${alone} Everything else waits in the chat, until you let it ring too under Connections.`;
  return kind === 'web' ? `${alone} A browser cannot ring while this page is closed. The phone app will, but it is not finished yet.` : `${alone} Everything else, also a problem on the server, waits in the chat.`;
}

const ASK = 'Ask Beeko to check something every day, or to remind you.';
const TRY = [['eye', 'Every morning at 8, check the server and report only what is wrong'], ['bell', 'Remind me every Sunday at 10 to check the backups']];
/** Both can be said just like that. */
export const ORDERS = [['again', 'When nginx fails, restart it and tell me.'], ['clock', 'Every Friday at 17:00, tell me which updates are waiting.']];

/** What stands on the page. It hangs on what the server can do and on the lists, never on an answer that is still on its way, so nothing that somebody reads moves down.
 *  @returns {{ alone: boolean, more: boolean, standing: 'list'|'none', others: 'list'|'few'|'none' }} */
export function layoutOf({ abilities }, orders, others) {
  const alone = abilities.includes('itself'), more = alone || orders > 0; // With a server that does nothing by itself the page is only the list.
  return { alone, more, standing: orders ? 'list' : 'none', others: others ? 'list' : more ? 'few' : 'none' };
}

export function schedules(app, { at } = {}) {
  const { hub } = app, among = oneOpen(), area = changing(), standing = changing(), others = changing();
  const alone = byItself(app, among), quiet = silent(app);
  const orders = group({ title: 'Standing orders' }), orderRows = list({ box: orders.querySelector('.rows'), make: (job) => orderRow(app, job) });
  const stopAll = actions(button('Pause all', () => pauseAll(app), 'small'));
  orders.append(stopAll);
  const noOrders = () => nothingYet(app, 'Standing orders', named(app, 'Nothing here yet. Tell Beeko what to do, and when. It asks you once, then it does it alone.'), ORDERS);
  const all = group({ title: 'Reminders and checks', note: ' ' }), reach = all.querySelector('.note');
  const rows = list({ box: all.querySelector('.rows'), make: (job) => jobRow(app, among, job, alone) });
  const few = () => nothingYet(app, 'Reminders and checks', named(app, `Nothing here yet. ${ASK}`), TRY), none = () => empty(named(app, `Nothing here yet. ${ASK}`), examples(app, TRY));
  const whole = el('div.stack', {}, alone.el, standing.el, others.el, quiet.el);
  const place = leaf(app, 'Schedules', { load: () => { if (hub.state.abilities.includes('itself')) hub.tell({ type: 'getItself' }); } }, area.el);

  function show(state, before) {
    if (!state.loaded) return state.link === 'offline' ? area.show('away', () => unreachable(app, 'your schedules')) : area.show('pending', () => pending());
    const jobs = state.jobs.filter((job) => !isGoing(job.id)), alive = jobs.filter(isOrder), rest = jobs.filter((job) => !isOrder(job));
    const now = itselfOf(state), has = layoutOf(state, alive.length, rest.length);
    const fresh = [...orderRows.show(alive), ...rows.show(rest)];
    quiet.el.hidden = true; standing.el.hidden = !has.more;
    alone.show(now, has.alone); if (has.alone && now) quiet.show(now);
    reach.textContent = ringLine({ kind: app.device.kind, server: app.called(), ring: state.last.ring?.phone, on: thing(app.device) });
    stopAll.hidden = !state.abilities.includes('itself') || alive.filter(({ on }) => on).length < 2; // One has its own switch.
    standing.show(has.standing, { list: orders, none: noOrders }[has.standing]);
    others.show(has.others, { list: all, few, none }[has.others]);
    area.show('all', whole);
    if (at) { alone.open[at]?.(); at = null; }
    if (before && state.jobs !== before.jobs && !state.changes.at(-1)?.mine) for (const id of fresh) (rows.get(id) ?? orderRows.get(id)).light();
  }
  place.keep(
    hub.watch((state, before) => { if (state === before || ['jobs', 'cards', 'loaded', 'link', 'last'].some((name) => state[name] !== before[name])) show(state, state === before ? null : before); }),
    onGoing(() => show(hub.state)), rows.end, orderRows.end, alone.end, quiet.end,
  );
  return place;
}

/** Its switch stops it with one tap. Everything about it stands on its own page. */
function orderRow(app, first) {
  const { hub } = app;
  let job = first;
  const turn = toggle({ label: `${job.name}, on`, on: job.on, onchange: (on) => pause(app, job, on) });
  const line = row({ icon: orderIcon(job), title: job.name, text: inClock(job.words), onclick: () => app.open('order', order(app, job)), end: turn, more: true });
  const [title, words] = line.querySelectorAll('b, small'), how = under(line);
  const mine = living(line, { swipe: { icon: 'trash', text: 'Remove', run: () => remove(app, job), buzz: app.device.buzz } });
  mine.update = (now) => {
    job = now;
    title.textContent = job.name; words.textContent = inClock(job.words); turn.on = job.on;
    const card = waitsFor(hub.state, job);
    how.textContent = stands(job, { card });
    turn.hidden = Boolean(job.order.over); // It cannot be started again as it was.
    mine.el.classList.toggle('off', !job.on);
    mine.el.classList.toggle('busy', card || Boolean(job.on && (job.order.missing || runsOf(job)[0]?.bad)));
  };
  mine.update(job);
  return mine;
}

function jobRow(app, among, first, alone) {
  const { hub } = app;
  let job = first;
  const turn = toggle({ label: `${job.name}, on`, on: job.on, onchange: async (on) => { const result = await hub.switchJob(job.id, on); tellError(app, result); return result; } });
  const line = row({ icon: jobIcon(job), title: job.name, text: inClock(job.words), onclick: () => {}, end: turn, more: true });
  const [title, words] = line.querySelectorAll('b, small'), next = under(line);
  const remove = () => later(app, job.id, `“${job.name}” is removed.`, () => hub.removeJob(job.id));

  function inside() {
    const what = el('p', {}, ''), last = el('div.last'), foot = actions();
    let form = '';
    /** Fills it, now and when something changes while it is open. */
    function fill() {
      what.textContent = job.kind === 'reminder' ? `The words: ${job.what}` : job.kind === 'watch' && job.target ? `${job.what} ${app.name} looks at ${job.target === 'server' ? app.called() : job.target}.` : job.what;
      const went = lastTime(job);
      last.hidden = !went;
      if (went) last.replaceChildren(el(`i.${job.last.outcome}`, { 'aria-hidden': 'true' }, icon(went.icon, 20)), el('div', {}, el('small', {}, went.title), went.text && el('p', {}, went.text)));
      const now = waits() ? 'card' : job.running ? 'running' : 'rest';
      if (now === form) return;
      form = now;
      foot.replaceChildren(...{
        card: () => [button('Go to the question', () => { app.go('chat'); }, 'small white')],
        running: () => [dotSign('running', { size: 46, enter: true }), button('Stop', () => hub.stopJob(job.id), 'small')],
        rest: () => [button('Run now', run, 'small white'), isCheckIn(job) ? button('Change the time', alone.open.checkIns, 'small') : button('Remove', remove, 'small')],
      }[now]());
    }
    async function run() {
      const result = await hub.runJob(job.id);
      if (tellError(app, result)) app.toast(job.kind === 'reminder' ? 'It is in the chat.' : 'The result comes in the chat.', { action: 'Open', onaction: () => app.go('chat') });
    }
    fill();
    return { el: el('div.inside', {}, what, last, foot), fill };
  }
  const waits = () => hub.state.cards.some((card) => card.job?.id === job.id);
  const mine = living(line, { inside, among, swipe: isCheckIn(job) ? undefined : { icon: 'trash', text: 'Remove', run: remove, buzz: app.device.buzz } });
  mine.update = (now) => {
    job = now;
    title.textContent = job.name; words.textContent = inClock(job.words); turn.on = job.on;
    next.textContent = nextLine(job, { card: waits() });
    mine.el.classList.toggle('off', !job.on);
    mine.el.classList.toggle('busy', job.running && !waits());
    mine.content?.fill();
  };
  mine.update(job);
  return mine;
}
