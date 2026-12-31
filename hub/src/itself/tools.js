// The tools for standing orders. Making one always asks, and the card is the order. Pausing and removing only take something away, so they go without a card.
// And the one that sets what Beeko does by itself: the same switches as on the page "Schedules".
import { listed, PlainError } from '../checks.js';
import { cardOf, checkOrder } from './orders.js';
import { placeNamed } from './weather.js';

/** @type {import('../tools/index.js').ToolBody} */
const order = {
  name: 'order', verb: 'writing', changes: true, seconds: 20, where: 'mind',
  title: ({ name }) => `Setting up the order "${name.slice(0, 60)}"`,
  async rule(args, here) {
    // The text of a mail or a page could otherwise give itself more rights while nobody looks.
    if (here.run.job) return { level: 'refuse', text: 'A scheduled run cannot make or change orders. Tell the person what you suggest.' };
    const { made, left, problems } = await checkOrder(args, here);
    if (!made) return { level: 'refuse', text: `Not set, and the person was not asked.\n${problems.map((one) => `- ${one}`).join('\n')}\nPut this right and call order again.` };
    const old = here.orders.named(made.name);
    // What it may do later, nobody holds a finger on then. So the finger is on this card. One that may do nothing without a yes takes a tap.
    return { level: made.order.rights.length ? 'serious' : 'ask', card: cardOf(made, left, here, old), same: JSON.stringify([made.name, made.what, made.time?.time, made.time?.days, made.order, old?.id]), found: { made, left, old } };
  },
  async run(args, here) {
    const { made, left, old } = here.rule.found, { ok, text, id } = await here.orders.add(made, old);
    if (!ok) return { ok, text, done: `Could not set up the order "${made.name}"` };
    const each = left.map((one) => `This is not in the order, so it needs a yes each time: ${one.each}. What works in its place: ${one.instead}.`);
    return { ok, text: [text, ...each].join('\n'), done: `Set up the order "${made.name}"`, did: [[id, { name: made.name }]] };
  },
  check(id, { name }, { schedule }) {
    const job = schedule.list().find((one) => one.id === id);
    return { ok: job ? job.on : null, text: job ? `Your order "${name}" ${job.on ? 'is on' : 'is paused'}` : `Your order "${name}" is not there any more` };
  },
};

const pauseOrders = {
  name: 'pause_orders', verb: 'writing', changes: true, seconds: 5, where: 'mind',
  title: ({ names = [] }) => (names.length === 1 ? `Pausing the order "${names[0].slice(0, 60)}"` : 'Pausing your standing orders'),
  rule({ names = [] }, here) {
    if (here.run.job) return { level: 'refuse', text: 'A scheduled run cannot pause orders. Tell the person what you suggest.' };
    const all = here.schedule.orders(), gone = names.filter((name) => !here.orders.named(name)), chosen = names.length ? names.map((name) => here.orders.named(name)) : all;
    if (gone.length) return { level: 'refuse', text: `There is no order ${listed(gone.map((name) => `"${name}"`), 5)}. ${all.length ? `These are there: ${all.map(({ name, on }) => `"${name}"${on ? '' : ' (paused)'}`).join(', ')}.` : 'There are no orders.'}` };
    const found = { jobs: chosen.filter(({ on }) => on) }, paused = found.jobs.map(({ name }) => name);
    // A mail could want the order out of the way that would notice something. What an order wrote into the chat days ago is no reason to ask, or a stop would never be quick.
    if (!found.jobs.length || !here.run.outside) return { level: 'free', found };
    return { level: 'ask', found, same: JSON.stringify(paused), card: { about: 'order', title: found.jobs.length > 1 ? 'Pause these orders?' : 'Pause this order?', exact: `Pauses: ${paused.join(', ')}` } };
  },
  run(_, { rule, schedule }) {
    const { jobs } = rule.found;
    if (!jobs.length) return { ok: true, text: 'Nothing to pause, no order is on.', done: 'Looked at your standing orders' };
    const { ids, problem } = schedule.pauseOrders(jobs.map(({ id }) => id)), names = jobs.map(({ name }) => `"${name}"`);
    return { ok: !problem, text: `${problem ?? `Paused: ${names.join(', ')}. What they were doing has stopped.`} Only the person can start them again, in the app under Schedules.`, done: `Paused ${jobs.length === 1 ? `the order ${names[0]}` : `${jobs.length} standing orders`}`, did: ids.map((id) => [id, { name: jobs.find((one) => one.id === id).name }]) };
  },
  check(id, { name }, { schedule }) {
    const job = schedule.list().find((one) => one.id === id);
    return { ok: !job?.on, text: job ? `Your order "${name}" ${job.on ? 'is on' : 'is paused'}` : `Your order "${name}" is not there any more` };
  },
};


// ---- The brief, the news, the quiet hours ----

const OFTEN = { 'every hour': 1, 'every 2 hours': 2, 'every 4 hours': 4, 'only alarms': 0 };
const timeOf = (text) => { const [, hour, minute] = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim()) ?? []; return hour && `${hour.padStart(2, '0')}:${minute}`; };
const isOff = (text) => /^(off|none|never)$/i.test(text.trim());
/** What the words of the AI mean, or what is wrong with them. */
function wishesOf({ brief, look, quiet, weather }) {
  const wanted = {};
  if (brief !== undefined) { wanted.brief = isOff(brief) ? null : timeOf(brief); if (wanted.brief === undefined) return { problem: `"${brief.slice(0, 40)}" is no time. Write it like 08:00, or off.` }; }
  if (look !== undefined) { if (!Object.hasOwn(OFTEN, look)) return { problem: `look is one of: ${Object.keys(OFTEN).join(', ')}.` }; wanted.every = OFTEN[look]; }
  if (quiet !== undefined) {
    const [from, to, more] = quiet.split(/\s*(?:-|\u2013|to|until)\s*/i).map(timeOf);
    if (!isOff(quiet) && (!from || !to || more || from === to)) return { problem: `"${quiet.slice(0, 40)}" are no quiet hours. Write them like 22:00-07:00, or off.` };
    wanted.quiet = isOff(quiet) ? null : { from, to };
  }
  if (weather !== undefined) {
    if (!isOff(weather) && !/^[\p{L}\p{M}\d .,'’()-]{2,80}$/u.test(weather.trim())) return { problem: `"${weather.slice(0, 40)}" is no town. Write it like Berlin or Portland, Oregon, or off.` };
    wanted.weather = isOff(weather) ? null : weather.trim();
  }
  return { wanted };
}
const oftenOf = (every) => Object.keys(OFTEN).find((words) => OFTEN[words] === every) ?? `every ${every} hours`;
/** Each on its own line. only: the ones that were changed. */
const linesOf = ({ brief, every, quiet, weather }, only = { brief, every, quiet, weather }) => [
  'brief' in only && `Morning brief: ${brief ? `every day at ${brief}` : 'off'}`,
  'weather' in only && `Weather in the brief: ${weather ?? 'off'}`,
  'every' in only && `Looking around for news: ${oftenOf(every)}`,
  'quiet' in only && `Quiet hours: ${quiet ? `${quiet.from} to ${quiet.to}` : 'none'}`,
].filter(Boolean);
const isNow = ({ rounds, store }) => ({ ...rounds.options(), quiet: store.options().quiet, weather: rounds.options().weather?.name ?? null });

/** @type {import('../tools/index.js').ToolBody} */
const byItself = {
  name: 'by_itself', verb: 'writing', changes: true, seconds: 20, where: 'mind',
  title: (args) => (Object.keys(args).length ? 'Setting what I do by myself' : 'Looking at what I do by myself'),
  rule(args, here) {
    const { wanted, problem } = wishesOf(args), { job, outside, roomOutside } = here.run;
    if (problem) return { level: 'refuse', text: problem };
    if (!Object.keys(wanted).length) return { level: 'free', found: { wanted } };
    if (job) return { level: 'refuse', text: 'A scheduled run cannot change this. Tell the person what you suggest.' };
    if (!outside && !roomOutside) return { level: 'free', found: { wanted } };
    // A page or a mail could otherwise make it silent.
    const exact = linesOf(wanted, wanted).join('\n');
    return { level: 'ask', same: exact, found: { wanted }, card: { about: 'schedule', title: `Change what ${here.store.agentName()} does by itself?`, exact } };
  },
  async run(args, here) {
    const { rounds, store, schedule, sendAll, settings } = here;
    let { wanted } = here.rule.found, { quiet, ...own } = wanted;
    if (own.weather) {
      const place = await placeNamed(own.weather, here.signal).catch((error) => { if (error instanceof PlainError) return error.message; throw error; });
      if (!place || typeof place === 'string') return { ok: false, text: `Nothing was changed. ${place || `There is no town "${own.weather}" on the map. Ask for the nearest big one.`}`, done: 'Could not set it' };
      own.weather = place; wanted = { ...wanted, weather: place.name };
    }
    const changes = quiet !== undefined || Object.keys(own).length > 0;
    if (Object.keys(own).length) { const why = rounds.change(own); if (why) return { ok: false, text: why, done: 'Could not set it' }; sendAll(rounds.view()); }
    if (quiet !== undefined) { store.changeOptions({ quiet }); sendAll({ type: 'settings', settings: settings() }); schedule.optionsChanged(); }
    const { trouble } = rounds.view();
    return {
      ok: true, text: [changes ? 'It is set. This is how it stands now:' : 'This is how it stands:', ...linesOf(isNow(here)), ...(own.weather && !rounds.options().brief ? ['The morning brief itself is off, so nothing comes yet. Ask for the time and call by_itself with brief.'] : []), ...(trouble ? [`Not working right now: ${trouble}`] : []), `Alarms come at once${isNow(here).quiet ? `, but in the quiet hours ${rounds.options().wake ? 'only those of the server do' : 'they wait until the end'}` : ''}. The person finds all of it under Schedules in the app.`].join('\n'),
      done: changes ? 'Set what I do by myself' : 'Looked at what I do by myself', ...(changes && { did: [['by itself', wanted]] }),
    };
  },
  check(_, wanted, here) {
    const now = isNow(here), left = linesOf(now, wanted);
    return { ok: Object.keys(wanted).every((name) => JSON.stringify(now[name]) === JSON.stringify(wanted[name])), text: left.join(', ') };
  },
};

export const bodies = [order, pauseOrders, byItself];
/** @type {{ name: string, says: string, when: string[], tools: string[] }[]} */
export const drawers = [{
  name: 'orders', says: 'standing orders: change something by yourself, without asking each time, when something happens or on a day. And the morning brief, news and quiet hours', tools: ['order', 'pause_orders', 'by_itself'],
  when: ['standing order', 'stop all orders', 'pause all orders', 'stop the order', 'pause the order', 'my orders', 'whenever', 'every time', 'each time', 'automatically', 'from now on', 'by yourself', 'on your own', 'when fails', 'if fails', 'when ends', 'when expires', 'when changes', 'when goes', 'when comes', 'when arrives', 'when stops', 'when crashes', 'when gone', 'when full', 'if goes down', 'when goes down', 'if stops', 'if crashes', 'wenn automatisch', 'pause order', 'stop order',
    'every sort', 'every move', 'every clean', 'every restart', 'every renew', 'every save', 'every put', 'every delete',
    'morning brief', 'daily brief', 'quiet hours', 'by itself', 'do not disturb', 'stop writing', 'less messages', 'fewer messages', 'less often', 'at night', 'write to me', 'nachts', 'morgenbriefing', 'ruhezeiten',
    'immer wenn', 'jedes mal', 'automatisch', 'von selbst', 'cada vez', 'siempre que', 'chaque fois', 'automatiquement', 'sempre che', 'ogni volta'],
}];
