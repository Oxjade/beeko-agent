// What Beeko did for a reply: single lines while it works, one line afterwards, and how it went. The card for a plan is in plan-card.js.
import { el, fitWords } from './dom.js';
import { icon } from './icons.js';
import { inClockOf } from './parts.js';

/** The word for a status, when it is another one than that of its verb: a call is no text that is sent. */
export const wordOf = ({ verb, text = '' }) => (verb === 'sending' && /^Calling /.test(text) ? 'Calling' : undefined);
/** What Beeko said before it did something is kept among the steps, with the verb "thinking". */
export const spoken = (step) => step.verb === 'thinking';
/** How the server ends a step about an appointment: "Added "Lunch", Friday, 25 December, 12:00 to 13:00". */
const MOMENT = /(?<=day, \d\d? \p{Lu}\p{L}+(?: \d{4})?, )\d\d:\d\d(?: to (?:\p{Lu}\p{L}+day, \d\d? \p{Lu}\p{L}+(?: \d{4})?, )?\d\d:\d\d)?$/u;
const timely = (text) => text.replace(MOMENT, (part) => inClockOf(part));
/** Helpers have a card of their own, see chat-helpers.js. */
export const stepsOf = (message) => (message.steps ?? []).filter((step) => step.text && !step.helper).map((step) => (MOMENT.test(step.text) ? { ...step, text: timely(step.text) } : step));
/** What was really done. */
export const thingsOf = (message) => stepsOf(message).filter((step) => !spoken(step));
const count = (n) => (n === 1 ? '1 step' : `${n} steps`);
/** Nobody can see whether the AI leaned on what it was told, only that it comes up. */
const comesUp = (n) => (n === 1 ? '1 thing you told me comes up here' : `${n} things you told me come up here`);
/** A number stays on one line with what it counts. */
export const tied = (text) => timely(text).replace(/(\d) (?=\p{L}{1,8}(?!\p{L}))/gu, '$1\u00a0');

/** What the person said no to was not done, and that is no failure of anybody. */
const saidNo = ({ text, state }) => state === 'failed' && /^You said no\b/.test(text);
/** A first try that failed while a later one worked left nothing undone. */
const wasPutRight = ({ state, later }) => state === 'failed' && Boolean(later);
export const seen = (step) => (saidNo(step) ? 'refused' : wasPutRight(step) ? 'again' : step.state);
const LOOKS = ['reading', 'searching', 'checking', 'thinking', 'waiting'];
/** It changes something, or it should have. */
export const changes = ({ verb }) => !LOOKS.includes(verb);
/** Something that should have been changed was not, and no check says that all is well. */
export const isLost = ({ steps = [], check }) => steps.some((step) => changes(step) && seen(step) === 'failed') && !(check?.state === 'done' || (check?.state === 'fixed' && !check.fine?.includes(null)));

/** It was open when the reply ended. Then the computer closes it, and nobody said that it went wrong. */
const wasOpen = ({ state, ended }, message) => state === 'doing' || (state === 'blocked' && ended !== undefined && ended === message.ended);
/** Did the reply end in another way than Beeko wanted? */
const broke = (message) => Boolean(message.status || message.error || message.cut || message.plan?.some((step) => ['blocked', 'failed'].includes(step.state) && !wasOpen(step, message)));
/** Nothing went wrong, only the last tick was forgotten. When the computer looked and found something, that counts and not this. */
const forgot = (message) => !broke(message) && message.check?.state !== 'failed' && Boolean(message.plan?.every((step, i, { length }) => (i < length - 1 ? step.state === 'done' : wasOpen(step, message))));

/** The computer looked, and the result is not what it should be. That is more than a check that could not be made. */
export const isWrong = ({ check }) => check?.state === 'failed' && Boolean(check.fine?.includes(false));

/** How each step of the plan stands: 'done', 'doing', 'todo', 'blocked' or 'stopped', for who stops something has not failed, and what was cut off has not
 *  either. Once a reply is over without anything wrong, a step that was never ticked is 'left', and when it is only the last one 'unticked'. */
export function planOf(message, live) {
  const { plan = [], status } = message, last = plan.findLastIndex(({ state }) => state === 'doing' || state === 'blocked'), open = !live && !broke(message) && (forgot(message) ? 'unticked' : 'left');
  return plan.map(({ state }, i) => (live || state === 'done' ? state : open || ((status === 'stopped' && i === last) || wasOpen(plan[i], message) ? 'stopped' : state)));
}
/** The step that Beeko is at: the one it is doing, otherwise the next one. After the last one it is their number. A step that did not work is not the place where it is. */
export function placeIn(states) {
  const doing = states.findIndex((state) => state === 'doing' || state === 'stopped'), next = doing < 0 ? states.findIndex((state) => state === 'todo' || state === 'left') : doing;
  return next < 0 ? states.length : next;
}

/** So many steps of the plan were done once the reply is over. */
const didOf = (message) => (forgot(message) ? message.plan.length : (message.plan ?? []).filter((step) => step.state === 'done').length);

/** @typedef {'done'|'stopped'|'error'|'wrong'|'none'|'left'|'look'|'part'} Outcome how a reply went that is over
 *  wrong: the computer looked, and it is not right.  none: nothing worked.  left: parts of the plan are open.
 *  look: the person should look at something.  part: some things did not work, and they were not put right. */
export function outcome(message) {
  const { plan = [], check, status, error } = message, steps = thingsOf(message).filter(({ verb }) => verb !== 'waiting');
  const good = steps.some((step) => step.state === 'done'), bad = steps.some((step) => step.state === 'failed' && !wasPutRight(step)), done = didOf(message);
  if (status === 'stopped') return 'stopped';
  if (status === 'error' || error) return 'error';
  if (isWrong(message)) return 'wrong';
  if (done < plan.length && done) return 'left';
  if (bad && !good) return 'none';
  if (done < plan.length) return good ? 'left' : 'none';
  if (isLost(message)) return 'part';
  if (check?.state === 'failed' && check.fine?.includes(null)) return 'look';
  if (steps.some((step) => step.state === 'stopped')) return 'look'; // Something broke off, and nobody knows how far it got.
  return bad && !['done', 'fixed'].includes(check?.state) ? 'part' : 'done';
}

/** One line for many steps: { text, more, state }. more is what to know about it, or the texts of the steps for those who have room to read them. Then they
 *  are in list too, so that the line can end between two of them. live: it is not over yet. */
export function sum(message, steps = thingsOf(message), { live = false } = {}) {
  const { plan = [], used = [] } = message, { state: check, text: found = '' } = message.check ?? {}, how = outcome(message);
  // Whether the result was checked belongs to it. That it could not be is said too, and then nothing is green.
  const checked = ['done', 'fixed'].includes(check) && how === 'done' ? ', checked' : '', unsure = check === 'failed' ? found : '';
  const well = { wrong: 'failed', none: 'failed', part: 'part', left: 'part', stopped: 'stopped', error: unsure ? 'unsure' : 'failed' }[how] ?? (unsure ? 'unsure' : 'done');
  const good = live ? plan.filter((step) => step.state === 'done').length : didOf(message);
  if (plan.length && good < plan.length) {
    const at = Math.min(placeIn(planOf(message, live)), plan.length - 1), open = plan.findIndex((step) => step.state !== 'done');
    if (live) return { text: `Got to step ${at + 1} of ${plan.length}`, more: plan[at].text, state: 'open' };
    if (how === 'stopped') return { text: `Stopped at step ${at + 1} of ${plan.length}`, more: plan[at].text, state: 'stopped' };
    // The AI service or the server broke off. What was done until then may be all of it, so nothing says that it did not work.
    if (how === 'error' && !good && steps.some((step) => step.state === 'done')) return { text: `Got to step ${at + 1} of ${plan.length}`, more: unsure || plan[at].text, state: 'stopped' };
    return { text: good ? `${good} of ${plan.length} steps done` : 'Not done', more: unsure || plan[open].text, state: well };
  }
  if (plan.length && how === 'part') return { text: TITLES.part, more: unsure || steps.find((step) => seen(step) === 'failed')?.text || '', state: well };
  if (plan.length && how !== 'none') return { text: count(plan.length) + checked, more: unsure, state: well === 'done' && forgot(message) && !checked ? 'unticked' : well };
  if (!steps.length) return used.length ? { text: comesUp(used.length), more: used.map(({ text }) => text).join(', '), state: 'told' } : { text: found || 'Nothing to tell', more: '', state: well };
  if (steps.length === 1 && !['done', 'fixed'].includes(check)) return { text: steps[0].text, more: unsure, state: steps[0].state === 'done' ? well : seen(steps[0]) };
  const all = (state) => steps.filter((step) => step.state === state && !wasPutRight(step)).length, [bad, cut] = ['failed', 'stopped'].map(all), fine = all('done') + all('open');
  const parts = [fine && count(fine + bad), bad && `${fine ? bad : count(bad)} did not work`, cut && (fine || bad ? 'then stopped' : 'Stopped')].filter(Boolean);
  const list = unsure || parts.length > 1 || (check && steps.length > 1) ? [] : steps.map((step) => step.text);
  return { text: parts.join(', ') + (parts.length === 1 && fine ? checked : ''), more: unsure || list.join(', '), ...(list.length && { list }), state: cut ? 'stopped' : well };
}

const SAID = 3; // So many things Beeko said stay on the page after what it did was put away. The others are in the list that opens.
/** Which lines are shown on their own. While Beeko works these are the last few things it did, each below the words that belong to it.
 *  Once it answers, they become a single line, also when there is only one, because behind it stands how it was done.
 *  covered: so many things are in that line. said: the words that stay although what they belong to is put away. */
export function split(list, { answering, covered = 0 }) {
  const did = list.filter((step) => !spoken(step)), ended = answering ? did : did.filter((step) => step.state !== 'open');
  if (answering) covered = did.length; else if (ended.length - covered > 4) covered = ended.length - 3;
  const from = covered ? list.indexOf(did[covered - 1]) + 1 : 0;
  return { covered, said: list.slice(0, from).filter(spoken).slice(-SAID), rows: list.slice(from).filter((step) => answering || step.state !== 'open') };
}

const SIGN = { done: 'check', unticked: 'check', left: 'dot', failed: 'close', stopped: 'stop', again: 'close', blocked: 'close', part: 'part', unsure: 'maybe', refused: 'stop', told: 'brain', open: 'dot', doing: 'dot', todo: 'dot' };
/** What the mark says, for those who only hear it. */
const WORD = { failed: ', this did not work', blocked: ', this did not work', stopped: ', stopped', refused: ', not done', again: ', it worked later', open: ', still going', doing: ', still going', todo: ', not started', unticked: ', not ticked off', left: ', not ticked off' };
export function mark(state) {
  const node = el('i.mark', { 'aria-hidden': 'true', 'data-state': state });
  if (SIGN[state] === 'dot') return node;
  node.append(icon(SIGN[state], 20));
  node.querySelector('path')?.setAttribute('pathLength', '1'); // So that it can be drawn.
  return node;
}
/** Some lines say in their own words that nothing came of it. Then a screen reader does not say it again. */
const tells = (text) => /^(You said no|Did not work|The call (to .+ )?did not work)\b/.test(text);
/** What a screen reader says after the words of a line, because it cannot see the mark. */
export const heard = ({ text, state }) => (tells(text) ? '' : WORD[state] ?? '');
export function stepRow(step, kind = 'div.step') {
  const { text } = step, state = seen(step), more = heard({ text, state });
  return el(kind, { 'data-state': state }, mark(state), el('span', { dir: 'auto' }, text, more && el('span.said', {}, more)));
}

/** The line that stands for all steps. A tap opens them. */
export function foldLine(onclick) {
  const text = el('b'), more = el('span.more'), sign = el('span');
  const line = el('button.did', { type: 'button', 'aria-expanded': 'false', onclick }, sign, text, more, el('i.turn', { 'aria-hidden': 'true' }, icon('next', 18)));
  let state = '', said = null, wide = -1;
  /** As much as there is room for: whole steps, or whole words of a sentence. Nothing is cut in the middle, and all of it stands in the list below. */
  function fit() {
    const room = line.parentElement?.clientWidth ?? 0;
    if (!said || (said.done && room === wide)) return;
    wide = room; said.done = true;
    if (said.list) { const parts = [...said.list]; more.textContent = said.more; while (parts.length && more.scrollWidth > more.clientWidth) { parts.pop(); more.textContent = parts.join(', '); } } else fitWords(more, said.more, 3);
  }
  if (globalThis.ResizeObserver) new ResizeObserver(fit).observe(line);
  return Object.assign(line, {
    show(next, open) {
      if (text.textContent !== next.text) text.textContent = next.text;
      const words = open ? '' : next.more;
      if (said?.more !== words) { said = { more: words, list: words && next.list }; more.textContent = words; fit(); }
      if (state !== next.state) { state = next.state; sign.replaceChildren(mark(state)); }
      line.setAttribute('aria-expanded', String(open));
    },
  });
}

/** Everything that was done, in order, with what Beeko said in between. With a plan each step of it comes first, and what belongs to it
 *  stands below. words(step) makes the text of something it said. Above it stands what the person had told Beeko and what comes up again.
 *  When that is all, the line above it has said so already. */
export function allSteps(message, { live = false, words = ({ text }) => el('span', { dir: 'auto' }, text) } = {}) {
  const line = (step, inner = '') => (spoken(step) ? el(`li.told${inner}`, {}, words(step)) : stepRow(step, `li.step${inner}`));
  const list = stepsOf(message), { plan = [], used = [] } = message, states = planOf(message, live), out = el('ol.all-steps', { 'aria-label': 'What was done' });
  if (used.length) out.append(el('li.step.used', {}, el('i.mark', { 'aria-hidden': 'true' }, icon('brain', 20)), el('span', {}, thingsOf(message).length || plan.length ? comesUp(used.length) : null, used.map(({ text }) => el('small', { dir: 'auto' }, text)))));
  let from = 0;
  plan.forEach((step, i) => {
    out.append(stepRow({ ...step, state: states[i] }, 'li.step'));
    const end = plan[i + 1]?.started ?? Infinity;
    for (; from < list.length && list[from].at < end; from++) out.append(line(list[from], '.inner'));
  });
  for (const step of list.slice(from)) out.append(line(step, plan.length ? '.inner' : ''));
  return out;
}

/** The word for each way a reply can end. away: nobody knows, because the computer cannot be reached. */
export const TITLES = { done: 'Done', stopped: 'Stopped', error: 'Not finished', wrong: 'Not everything worked', none: 'Not done', left: 'Not finished', look: 'Have a look', part: 'Partly done', away: 'No connection' };
/** Opens the place "At work". Only a tap that began here counts: a finger that held a card's button may be lifted here, when the card has just gone. */
export function watchButton(open, sign = icon('next', 18)) {
  let begun = false;
  return el('button.watch', { type: 'button', 'aria-label': 'See how I work on this', onpointerdown: () => { begun = true; }, onclick: (event) => { if (begun || !event.detail) open(); begun = false; } }, sign);
}

/** The time in which the person was asked while this went on. It is no work. */
const asked = (steps = [], from = 0, to = Infinity) => steps.reduce((sum, { at, waited = 0 }) => sum + (at >= from && at < to ? waited : 0), 0);
/** How long a step, or a step of the plan, was at work, in milliseconds. steps: all of the reply */
export const tookOf = ({ at, started = at, ended, waited }, steps) => (started && ended ? Math.max(0, ended - started - (waited ?? asked(steps, started, ended))) : 0);
/** The seconds that Beeko worked on a reply, from its beginning to the last thing the computer told about it. There is only this one count, for the card and for the words. */
export function spentOn({ at: begun, ended, plan = [], steps = [] }) {
  const last = ended ?? Math.max(0, ...[...plan, ...steps].flatMap(({ at = 0, started = at, ended: over = 0 }) => [started, over]));
  return begun && last > begun ? Math.max(0, last - begun - asked(steps)) / 1000 : 0;
}

let make = null;
/** The card with the face is only needed for a plan, so it is loaded after everything else. */
export const loadCard = () => import('./plan-card.js').then((module) => { make = module.planCard; });
export const cardReady = () => Boolean(make);
export const planCard = (message, how) => make(message, how);
