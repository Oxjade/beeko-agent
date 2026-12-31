// What stands in the chat when Beeko wrote by itself: the morning brief as a card, and under every such message why it came and how to stop it.
import { after as later, calm } from '../../look/motion.js';
import { later as coming } from '../../shared/later.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { button, inClock, when } from './parts.js';
import { isOrder, order } from './pages/order.js';
import { inSentence, itselfOf, MORNING, mute, setItself, sourceName } from './pages/itself.js';
import { answerIt, openThing } from './thing.js';

const SIGNS = { wait: 'finger', done: 'check', server: 'server', internet: 'network', line: 'network', sites: 'globe', machines: 'server', mail: 'mail', calendar: 'calendar', home: 'home', page: 'link', pages: 'link', texts: 'chat', reminders: 'bell' };

/** What can be asked about a line that has nothing else behind it, or null. The words of the line never go into it: they may come from a mail, and
 *  what the person writes counts as their own. */
export const questionFor = ({ from, warn }, server) => ({
  server: warn ? `What needs attention on ${server}?` : `How is ${server} doing?`, internet: 'How was the internet connection last night?', line: 'How is the internet at home?', sites: 'Do my websites work?', mail: 'Which mails need an answer?',
  calendar: 'What is in my calendar today?', page: 'What is new on the pages you watch?', pages: 'What is new on the pages you watch?', texts: 'Which texts came in?', reminders: 'What did I want to be reminded of today?', weather: 'What will the weather be like today?',
})[from] ?? null;

/** The server writes the time of an appointment or a reminder as "17:00" in front, and that of an invitation behind its name: 'Mia waits for your answer: "Dinner", Friday, 15:00 to 16:00'. The words between are the person's.
 *  What it says about itself and the machines is its own from the first word to the last. */
export const timed = ({ from, text }, how) => (['server', 'internet', 'line', 'machines'].includes(from) ? inClock(text, how) : ['calendar', 'reminders'].includes(from) ? text.replace(/^\d\d:\d\d\b|(?<=waits for your answer: .*", )[^"]*$/, (time) => inClock(time, how)) : text);
/** One line with its sign. opens: what a tap does. note: a second line, below the first. above: what stands over this row and the next ones. */
const lineOf = ({ from, warn, note }, words, { opens, fine = false, above } = {}) => {
  const inner = [el(`i.about${fine ? '.fine' : ''}`, { 'aria-hidden': 'true' }, icon(warn ? 'warn' : fine ? 'check' : SIGNS[from] ?? 'spark', 20)), el('span.said-line', { dir: 'auto' }, words, note && el('small', { dir: 'auto' }, inClock(note)))];
  return el(`li${warn ? '.warn' : ''}`, {}, above && el('p.brief-day', {}, above), opens ? el('button', { type: 'button', onclick: opens }, inner, el('i.go', { 'aria-hidden': 'true' }, icon('next', 18))) : el('div', {}, inner));
};
/** The rows of a card, and behind "3 more" the others. */
function rowsOf(chat, lines, rest, make) {
  const all = el('ul', {}, lines.map(make)), more = rest.length > 0 && button(`${rest.length} more`, () => chat.move.change(() => {
    const [first, ...others] = rest.map(make);
    all.append(first, ...others); more.remove();
    const next = first.querySelector('button') ?? first; if (next === first) first.tabIndex = -1;
    next.focus({ preventScroll: true });
  }), 'small brief-more');
  return [all, more];
}
/** What the rounds found, when it is more than one thing. What is over has a check mark. */
export function foundCard(chat, { found: { lines, rest = [] } }) {
  let past = false;
  const make = (line) => {
    const above = line.past && !past && 'While I was quiet';
    past ||= Boolean(line.past);
    return lineOf(line, timed(line), { fine: !line.warn && !line.past, above });
  };
  const wrong = [...lines, ...rest].filter(({ warn }) => warn).length, title = wrong > 1 ? `${wrong} problems` : wrong ? '1 problem' : 'News';
  return el('div.brief', { role: 'group', 'aria-label': title }, el('p.brief-day', {}, title), rowsOf(chat, lines, rest, make));
}
/** The card of the morning brief. chat: what the lines of the chat share, see chat.js. */
export function briefCard(chat, { brief }) {
  const { app } = chat, { lines, rest = [] } = brief;
  /** What a tap opens, or null. Nothing of it asks the AI: that costs, and only the person decides it. */
  function behind(line) {
    const { cards, jobs } = app.hub.state, { card: wanted, job: id, mail, event } = line.open ?? {};
    if (mail || event) return () => openThing(chat, line);
    if (line.from === 'wait' || wanted) { const card = wanted ? cards.find((one) => one.id === wanted) : cards[0]; return card ? () => app.cards.show(card.id) : null; } // Answered in the meantime: nothing to open.
    const job = id && jobs.find((one) => one.id === id);
    if (id) return () => (job && isOrder(job) ? app.open('order', order(app, job)) : app.go('schedules'));
    if (line.from === 'home' && coming.smartHome) return () => app.go('house');
    const question = questionFor(line, app.called());
    return question && (() => openThing(chat, line, question));
  }
  const item = (line) => lineOf(line, [line.from && !['wait', 'done'].includes(line.from) && el('span.heard', {}, `${sourceName(line.from)}: `), timed(line)], { opens: behind(line), fine: line.from === 'done' });
  return el('div.brief', { role: 'group', 'aria-label': `Morning brief, ${brief.day}` }, el('p.brief-day', {}, brief.day), rowsOf(chat, lines, rest, item));
}

/** What "Nothing more about this" stops: { run(), back(), said() }, or null when there is nothing to stop. run and back answer like the hub. */
export function stopping(app, { brief, mute: id, from }) {
  const { hub } = app, now = () => itselfOf(hub.state);
  if (id) return { run: () => mute(app, id), back: () => mute(app, id, true), said: () => `I will not write about ${inSentence(now()?.muted.find((one) => one.id === id)?.text ?? 'this')} again. You find it under Schedules.` };
  if (brief) { const time = now()?.brief ?? MORNING; return { run: () => setItself(app, { brief: null }), back: () => setItself(app, { brief: time }), said: () => 'I will not write the morning brief again. You find it under Schedules.' }; }
  const job = from && hub.state.jobs.find((one) => one.id === from.job && isOrder(one) && !one.order.over); // One that has ended says so itself, and nothing more comes.
  return job ? { run: () => hub.switchJob(job.id, false), back: () => hub.switchJob(job.id, true), said: () => `“${job.name}” is paused. You find it under Schedules.` } : null;
}

/** What a tap brought is seen, also when it came right above the field for writing. */
const inSight = (node) => later(500, () => node.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })); // Once it stands.

/** The page where the person says what I may do with a mailbox. The way goes over Connections, because that one asks for finger or face first, and the page itself may still lie open below the chat. */
const toRights = async (app, id) => { if (await app.go('connections')) await (await import('./pages/parts/connect.js')).open(app, { id }); };
/** Asks for what is behind an alarm. Its words never go along: names in it may come from outside, and what the person writes counts as their own. */
export const askAbout = (at, now) => `You wrote to me about a problem (${when(at, { now })}). What is behind it, and what would you do?`;
/** What a message by itself is about: read it, and answer when it is one mail. With several, each says whose it is. An alarm can be looked into. */
function ways(chat, { opens = [], problem, at }) {
  const things = opens.filter(({ mail, event }) => mail || event).slice(0, 4), [one] = things, whose = ({ who }) => (things.length > 1 && who ? ` from ${who.slice(0, 40)}` : '');
  const { allow } = opens.find((item) => item.allow) ?? {};
  const { app } = chat, simple = !app.demo && !app.hub.state.settings?.ready;
  if (problem && simple) return el('div.asks.ways-in', {}, button('Show me', () => app.go('home'), 'small soft-button'));
  if (problem) return el('div.asks.ways-in', {}, button('Look into it', () => chat.say(askAbout(at)), 'small soft-button'));
  if (!one && !allow) return null;
  return el('div.asks.ways-in', {}, allow && button('Allow sending', () => toRights(chat.app, allow), 'small soft-button'), things.length === 1 && one.mail && button('Answer', () => answerIt(chat, one.mail), 'small soft-button'),
    things.map((thing) => button(thing.mail ? `Read the mail${whose(thing)}` : `Look at the appointment${whose(thing)}`, () => openThing(chat, { open: { ...(thing.mail ? { mail: thing.mail } : { event: thing.event }) } }), 'small soft-button', { dir: 'auto' })));
}
/** Why it came, on the clock of this phone. Only the time that code wrote at the end, because the name of an order may hold one too. */
export const whyOf = ({ why }, how) => why.replace(/\b(on for|at) \d\d:\d\d( [^"]*)?\.$/, (words) => inClock(words, how));
/** Under a message: what it is about. Under one that Beeko wrote by itself also the reason, when it is asked for, and the way to hear no more of it. */
export function whyLine(chat, message) {
  if (!message.why) { const all = ways(chat, message); return all && el('div.by-itself', {}, all); }
  const { app, move } = chat, stop = stopping(app, message), reason = el('p.reason', { dir: 'auto', hidden: true }, whyOf(message)), after = el('div.tail.stopped', { hidden: true }), said = el('small', { role: 'status' });
  const why = button('Why this?', () => move.change(() => { reason.hidden = !reason.hidden; why.setAttribute('aria-expanded', String(!reason.hidden)); if (!reason.hidden) inSight(reason); }), 'small quiet', { 'aria-expanded': 'false' });
  const end = stop && button('Nothing more about this', async () => { if (await go(stop.run)) { show(true); inSight(after); } }, 'small quiet');
  // One that was only asked for has nothing to stop. It can come every day from now on.
  const daily = message.brief && button(`Every morning at ${inClock(MORNING)}`, async () => { if (await go(() => setItself(app, { brief: MORNING }))) app.toast(`The morning brief comes every day at ${inClock(MORNING)}.`, { action: 'Change', onaction: () => app.go('schedules', { at: 'brief' }) }); }, 'small quiet', { hidden: true });
  const undo = button('Undo', async () => { if (await go(stop.back)) show(false); }, 'small soft-button');
  /** One at a time, and only what the server has confirmed is said. */
  let busy = false;
  async function go(run) {
    if (busy) return false;
    busy = true;
    const { ok, error } = await run();
    busy = false;
    if (!ok) app.toast(error, { bad: true });
    return ok;
  }
  function show(stopped) {
    if (after.hidden === !stopped) return;
    move.change(() => { if (stopped) said.textContent = stop.said(); after.hidden = !stopped; end.hidden = stopped; if (daily && stopped) daily.hidden = true; });
  }
  after.append(said, undo);
  const line = el('div.by-itself', {}, ways(chat, message), el('div.asks', {}, why, end, daily), reason, after);
  // Another phone may have stopped it, or this one yesterday.
  if (daily) {
    if (!itselfOf(app.hub.state)) app.hub.tell({ type: 'getItself' });
    line.end = app.hub.follow((state) => itselfOf(state)?.brief, (time) => { const on = time !== null; if (on && !after.hidden) show(false); end.hidden = !on || !after.hidden; daily.hidden = on || !after.hidden; });
  }
  if (message.mute) line.end = app.hub.follow((state) => Boolean(itselfOf(state)?.muted.some((one) => one.id === message.mute)), show);
  return line;
}
