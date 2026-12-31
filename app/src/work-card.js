// The card of the place "At work". It is the same one as in the chat: travel() takes it from there to here and back in one movement.
import { after, calm, mix, onMove, smooth, span, Spring } from '../../look/motion.js';
import { face } from '../../look/steps.js';
import { heard, mark, tied } from './chat-steps.js';
import { el } from './dom.js';

const MOOD = { thinking: 'thinking', searching: 'reading', reading: 'reading', writing: 'writing', checking: 'checking', sending: 'writing', running: 'thinking', waiting: 'wander' };
const FEW = 5; // Single steps that are shown. All of them stand under the sign "Does".
const WAY = { open: 'now', doing: 'now', todo: 'wait', left: 'wait' };

/** The same card without the counting: for a reply without a plan it tells what was done so far, and for one that is over how it went. */
export function listCard() {
  const head = face({ tone: 'dark', mood: 'thinking' }), title = el('div.bk-steps-title'), rows = el('ol.bk-steps-list'), lines = new Map();
  head.style.width = '';
  const card = el('section.bk-steps.bk-compact.only-list', { 'data-tone': 'dark', 'aria-label': 'What was done so far' }, el('div.bk-steps-card', {}, head, title, rows));
  let mood = '', said = '', begun = false;
  function lineOf(step) {
    const words = el('span', { dir: 'auto' }, tied(step.text)), heard = el('span.said'), node = el('li.bk-steps-row', {}, el('span.bk-steps-label', {}, words, heard));
    if (begun) node.classList.add('fresh');
    const line = { el: node, text: step.text, state: '', words, heard };
    lines.set(step.id, line);
    return line;
  }
  /** The oldest one makes room: it fades while the others move up. */
  function leave(id) {
    const { el: node } = lines.get(id), high = node.offsetHeight;
    lines.delete(id);
    if (calm || !high) return void node.remove();
    node.classList.add('gone'); node.style.top = `${-high}px`;
    after(220, () => node.remove());
    rows.animate({ transform: [`translateY(${high}px)`, 'none'] }, { duration: 420, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  }
  return {
    el: el('div.frame', {}, card),
    show({ title: words, steps, plan }, { verb, well, away }) {
      if (words !== said) { said = words; title.replaceChildren(el('span', {}, tied(words))); }
      const next = well ? 'done' : away ? 'asleep' : MOOD[verb] ?? 'thinking';
      if (next !== mood) head.mood(mood = next);
      const last = plan ? steps : steps.slice(-FEW), keep = new Set(last.map(({ id }) => id));
      for (const id of [...lines.keys()]) if (!keep.has(id)) leave(id);
      let place = null; // Only what is out of place is touched, because a line that is moved in the page would begin its animation again.
      for (const step of last) {
        const line = lines.get(step.id) ?? lineOf(step);
        if (line.text !== step.text) line.words.textContent = tied(line.text = step.text);
        if (line.state !== step.state) { line.state = step.state; line.heard.textContent = heard(step); line.el.dataset.state = WAY[step.state] ?? 'done'; line.el.querySelector('.mark')?.remove(); line.el.prepend(mark(step.state)); }
        const here = place ? place.nextElementSibling : rows.querySelector(':scope > :not(.gone)');
        if (here !== line.el) rows.insertBefore(line.el, here);
        place = line.el;
      }
      card.classList.toggle('empty', !last.length);
      begun = true;
    },
    end() { head.remove(); },
  };
}

const PARTS = '.bk-face, .bk-steps-title, .bk-steps-meta, .bk-steps-bar, .bk-steps-mark, .bk-steps-label, .mark';
/** Words are measured by their letters, because the box around them is wider. */
const inkOf = (part) => (part.matches('.bk-steps-title') ? part.querySelector('.bk-swap-line:last-child') : part.matches('.bk-steps-meta') && !part.closest('[data-state=idle]') ? part.querySelector('.bk-steps-count') : null) ?? part;

/** Where the card stands, and each of its parts inside it. */
export function standing(node) {
  const card = node.querySelector('.bk-steps-card'), box = card.getBoundingClientRect();
  return { box, parts: new Map([...card.querySelectorAll(PARTS)].map((part) => { const ink = inkOf(part), { left, top, width } = ink.getBoundingClientRect(), x = left - box.left; return [part, { x, y: top - box.top, wide: width, ink, font: parseFloat(getComputedStyle(part).fontSize), middle: part.matches('.bk-steps-title') && Math.abs(2 * x + width - box.width) < 3 }]; })) };
}

// The face makes way first. Then the words come up beside it, and everything below them follows.
const across = (part, at) => (part.matches('.bk-face') ? smooth(span(at, 0, 0.55)) : smooth(span(at, 0.05, 0.75))), up = (at) => smooth(span(at, 0.12, 1));

/** Moves the card between where it stood (from: what standing() told, or only { box }) and where it belongs now. draw(1) is here, draw(0) there. */
export function travel(node, from) {
  const card = node.querySelector('.bk-steps-card'), arrow = node.querySelector(':scope > .icon');
  // What is on the card may change on the way. Then its lower edge follows, and nothing is cut off for longer than that takes.
  const high = new Spring(0, { time: 0.4 });
  let here = standing(node), shown = 1, off = null;
  const clear = () => { if (arrow) arrow.style.opacity = ''; node.style.transform = node.style.opacity = card.style.cssText = ''; for (const part of here.parts.keys()) part.style.transform = part.style.transformOrigin = part.style.opacity = part.style.minWidth = ''; };
  const rest = () => { off?.(); off = null; };
  function begin() { off ??= onMove((dt) => high.move(dt)); }
  /** When it arrives while its height still changes, that is given back: { from, speed }. Whoever has the card then goes on with it. */
  function draw(at) {
    if (at === 1 || calm) {
      const left = shown !== 1 && Math.abs(high.to - high.value) > 0.5 ? { from: high.value, speed: high.speed } : null;
      if (shown !== 1) { clear(); rest(); }
      shown = 1;
      return left;
    }
    if (shown === 1) { high.jump(here.box.height); begin(); }
    shown = at;
    const away = 1 - at, { box } = here, there = from.box;
    const off = 1 - smooth(span(at, 0, 0.6)), dx = (from.off?.x ?? 0) * off, dy = (from.off?.y ?? 0) * off; // It was still on its way when it was called again.
    node.style.transform = `translate(${((there.left - box.left) * away + dx).toFixed(2)}px,${((there.top - box.top) * away + dy).toFixed(2)}px)`;
    card.style.width = `${mix(there.width, box.width, at).toFixed(2)}px`;
    // Close to the end the card has its own height again, whatever comes then.
    const free = at > 0.985 && Math.abs(high.to - high.value) < 0.5;
    card.style.height = free ? '' : `${(mix(there.height, high.value, from.parts ? up(at) : at) + (from.off?.h ?? 0) * off).toFixed(2)}px`;
    if (arrow) arrow.style.opacity = (1 - smooth(span(at, 0, 0.35))).toFixed(3);
    card.style.alignContent = 'start'; card.style.minWidth = '0';
    // Out of a single line the card opens, and what is on it comes after.
    node.style.opacity = from.parts ? '' : smooth(span(at, 0, 0.45)).toFixed(3);
    card.style.clipPath = free || (from.parts && high.still && !(from.off && off)) ? '' : from.parts ? 'inset(-99px -99px 0px)' : 'inset(-99px 0px 0px -99px)';
    for (const [part, spot] of here.parts) {
      const old = from.parts?.get(part);
      if (!old) { part.style.opacity = smooth(span(at, 0.12, 0.7)).toFixed(3); if (part.matches('.bk-steps-title, .bk-steps-label')) part.style.minWidth = `${spot.wide}px`; continue; } // Words break as they will in the end.
      const ink = inkOf(part);
      if (ink !== spot.ink) { spot.ink = ink; spot.wide = ink.offsetWidth; } // Another step has begun on the way.
      const grown = part.matches('.bk-face, .bk-steps-bar') ? old.wide / (spot.wide || 1) : old.font / spot.font, size = mix(grown, 1, at);
      const left = old.middle ? (there.width - spot.wide * grown) / 2 : old.x, was = off ? from.off?.parts?.get(part) : null, lagX = was ? (was.x - left) * off : 0, lagY = was ? (was.y - old.y) * off : 0;
      part.style.transformOrigin = '0 0';
      part.style.transform = `translate(${((left - spot.x) * (1 - across(part, at)) + lagX).toFixed(2)}px,${((old.y - spot.y) * (part.matches('.bk-face') ? away : 1 - up(at)) + lagY).toFixed(2)}px)${size === 1 ? '' : ` scale(${size.toFixed(4)}${part.matches('.bk-steps-bar') ? ',1' : ''})`}`;
    }
  }
  return {
    draw, end() { clear(); rest(); },
    get flies() { return shown !== 1; },
    /** The card itself has changed on the way. */
    changed() {
      if (shown === 1) return;
      const at = shown;
      clear(); here = standing(node); high.to = here.box.height;
      draw(at);
    },
    /** It goes to another spot from now on. */
    aim(next) { from = next; },
    /** The way back begins, from here or in the middle of the way. tall: how high the card is now, which may still change. */
    back(next, tall) {
      from = next;
      if (shown !== 1) return void this.changed();
      here = standing(node); high.jump(tall ?? here.box.height); high.to = here.box.height; begin(); shown = 0.9999;
    },
  };
}
