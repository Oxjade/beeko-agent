// The card with the face, for a reply with a plan. It is loaded after everything else, see loadCard() in chat-steps.js.
import { after, now as time } from '../../look/motion.js';
import { stepsCard } from '../../look/steps.js';
import { outcome, placeIn, planOf, spentOn, tied, TITLES, watchButton } from './chat-steps.js';
import { el } from './dom.js';
import { icon } from './icons.js';

const MOOD = { thinking: 'thinking', searching: 'reading', reading: 'reading', writing: 'writing', checking: 'checking', sending: 'writing', running: 'thinking', waiting: 'wander' };
/** A still copy. The names inside the face are changed, because the browser looks for each only once in a page. */
function pictureOf(node) {
  const copy = node.cloneNode(true);
  for (const part of copy.querySelectorAll('svg *')) for (const { name, value } of [...part.attributes]) if (value.includes('bk-face-') && name !== 'class') part.setAttribute(name, value.replace('bk-face-', 'bk-still-'));
  return copy;
}

const ENDING = { thinking: 'Thinking', writing: 'Writing', checking: 'Checking', waiting: 'One moment' }, ROWS = { done: 'done', unticked: 'done', doing: 'now', todo: 'wait', left: 'wait', blocked: 'bad', stopped: 'stop' };
/** Seconds that also pass while the page is hidden. In frozen time they stand still with everything else. */
const clock = () => (window.beekoManual ? time() : performance.now() / 1000);

/** The things that were done since the open step of the plan began. */
const insideOf = ({ plan, steps = [] }, at) => steps.filter((step) => step.verb !== 'thinking' && step.state !== 'open' && step.at >= (plan[at]?.started ?? Infinity)).length;

/** The card for a message with a plan. show(message, verb, { over, away, done }) brings it up to date. Before the reply is over it never says "Done", even when every step is. Afterwards it says how it went.
 *  away: the computer cannot be reached, so nothing runs. done: other words for "Done". onover() is called when everything is done and could be read.
 *  spent: the seconds that had gone by before. onopen() makes it a way to the place "At work". The card itself can go there: lend() gives it away and keeps its room, back() puts it back.
 *  lend(true) leaves a picture of it behind, for a place that only fades in. ontaken() is called when somebody else borrows it before it is back. Then measure(node) tells where
 *  it stands at that moment, and that is given back as "was". */
export function planCard(message, { onover, onopen, spent = 0 } = {}) {
  const frame = el('div.frame'), box = el('div.plan', {}, frame, onopen && watchButton(onopen, null)), key = ({ plan }) => plan.map((step) => step.text).join('\n');
  const arrow = onopen && icon('next', 18); // It goes along with the card and fades on the way.
  let card = null, texts = null, at = -1, off = null, mood = '', held = false;
  // The seconds stand still while Beeko waits, and while nobody sees the page. What went by in a hidden page is made up for at once. What went by while it waited counts only when the computer says so.
  let began = clock() - spent, stood = null;
  const count = () => (stood ?? clock()) - began, seen = () => { if (!document.hidden && !held) card.spent(count()); };
  document.addEventListener('visibilitychange', seen);
  function show(next, verb = 'thinking', { away = false, done, over = false } = {}) {
    if (texts !== key(next)) { card?.remove(); card = stepsCard({ steps: next.plan.map((step) => ({ label: tied(step.text), mood: 'thinking' })), tone: 'dark', idle: 'One moment', finished: 'Done', real: true }); frame.replaceChildren(card, ...(arrow ? [arrow] : [])); texts = key(next); at = -1; mood = ''; held = false; }
    const states = planOf(next, !over), now = placeIn(states), end = away ? 'away' : over ? outcome(next) : '', news = now !== at;
    if (news) { at = now; mood = ''; off?.(); off = now === states.length && onover && !away ? after(1150, onover) : null; }
    card.marks(states.map((state) => ROWS[state])).inside(insideOf(next, now));
    // What nobody could compare is done, but it is no reason to be happy.
    if (end === 'done' && next.check?.state !== 'failed') card.done(done);
    else if (end) { card.over(end === 'done' ? done ?? TITLES.done : TITLES[end], Math.min(now, states.length - 1)); at = -1; mood = ''; }
    else if (now === states.length) card.ending(ENDING[verb] ?? 'Working');
    else if (news) card.to(now);
    const fresh = news && !end && !card.spent(), was = held;
    card.hold(held = verb === 'waiting' || Boolean(end && end !== 'done'));
    if (held !== (stood !== null)) { if (held) stood = clock(); else { began += clock() - stood; stood = null; } }
    const behind = spentOn(next) - count(), late = behind > 0.5 || (over && spentOn(next) > 0);
    if (late) began -= behind;
    if (fresh || late || (was && !held)) card.spent(count());
    if (!end && MOOD[verb] !== mood) card.face.mood(mood = MOOD[verb]); else if (away) card.face.mood('asleep');
  }
  let lent = false, over = false, picture = null, told = null, taken = null;
  const gone = () => { document.removeEventListener('visibilitychange', seen); card.remove(); };
  show(message);
  return Object.assign(box, {
    show(...news) { told = news; if (!lent) show(...news); }, // Whoever has borrowed the card tells it the news.
    lend(stay, ontaken, measure) { const was = taken && measure?.(frame); if (taken) { taken(); this.back(); } taken = ontaken; box.style.height = `${box.offsetHeight}px`; lent = true; if (stay) box.prepend(picture = pictureOf(frame)); return { el: frame, show, end: gone, was }; },
    back() { box.style.height = ''; lent = false; taken = null; picture?.remove(); picture = null; if (over) gone(); else { box.prepend(frame); if (told) show(...told); } },
    end() { over = true; off?.(); if (!lent) gone(); },
  });
}
