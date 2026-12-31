// What every page here has: the title that stays in sight, a word when the computer cannot be reached, and parts that follow each other in.
import { after, calm, clamp, span } from '../../../look/motion.js';
import { reasonOf } from '../away.js';
import { el } from '../dom.js';
import { icon } from '../icons.js';
import { inClock, page } from '../parts.js';
import { reveal } from './room.js';

const FOLLOW = '.top h1, .top p, .slot .words, .slot .tile, .slot .end, .group > :is(h2, .note, .nothing-yet), .coulds > p, .chip, .ask-field, .stuff .wide, .stuff > p';

/**
 * load()   asks the computer for what the page shows. Called now and whenever the computer is back
 * alone    nothing from the server stands on this page, not even its name in the word about the line. See BARE in places.js for what lies over it
 * The result is a place for places.js, with more:
 *   keep(off, ...)   functions to call when the page goes       ways: onback() may return true, onhide()
 */
export function leaf(app, title, { note, load, onback, alone = false } = {}, ...children) {
  const { hub } = app, offs = [];
  const away = el('p.away', {}), hint = reveal(away);
  const screen = page(app, title, { note }, ...children);
  screen.classList.add('leaf');
  const scroll = screen.querySelector('.scroll'), stuff = screen.querySelector('.stuff'), bar = screen.querySelector('.bar');
  const small = el('b.now-title', { 'aria-hidden': 'true' }, title);
  bar.firstElementChild.after(small);
  stuff.before(hint.el);

  // The large title goes up with the page, and a small one takes its place in the bar.
  const place = () => { bar.style.setProperty('--over', span(scroll.scrollTop, 0, 16).toFixed(3)); bar.style.setProperty('--up', span(scroll.scrollTop, 34, 62).toFixed(3)); };
  scroll.addEventListener('scroll', place, { passive: true });

  // Away: said only when it lasts, because a phone that wakes up is without its server for a moment.
  let soon = null;
  function say() {
    const { link, loaded } = hub.state;
    if (link === 'connecting') away.textContent = `Connecting to ${app.called()}.`;
    else if (link !== 'online') away.textContent = `${reasonOf(hub.state)}${loaded ? ' This is how things were before.' : ''}`;
    hint.show(!alone && link !== 'online');
  }
  function tell(link) {
    soon?.(); soon = null;
    if (link === 'connecting') soon = after(1400, say); else say();
    if (link === 'online') load?.();
  }
  offs.push(hub.follow((state) => state.link, tell), hub.follow((state) => state.why, () => { if (hub.state.link === 'offline') say(); }), () => soon?.(), hint.end);

  let parts = [];
  return {
    el: screen, scroll, stuff,
    keep(...more) { offs.push(...more); },
    back: () => onback?.() ?? false,
    /** at runs from 0 to 1 while the page comes in, and back when it goes or is pulled away. What stands lower comes later. */
    move(at) {
      if (calm) return;
      if (at === 1 && !parts.length) return;
      const high = screen.clientHeight || 1, late = clamp(1 - at) ** 0.72;
      if (!parts.length) parts = [...screen.querySelectorAll(FOLLOW)].slice(0, 40).map((node) => ({ node, low: node.getBoundingClientRect().top / high }));
      for (const { node, low } of parts) node.style.translate = at === 1 ? '' : `${(late * (14 + low * 115)).toFixed(1)}px`;
      if (at === 1) parts = [];
    },
    remove() { offs.forEach((off) => off?.()); },
  };
}

/** One of several contents at a time, for a list that has not arrived, is empty, or cannot be asked for. */
export function changing() {
  const box = el('div.changing');
  let now = null;
  return {
    el: box, get name() { return now?.name; },
    show(name, make) {
      if (now?.name === name) return;
      const old = now, node = typeof make === 'function' ? make() : make;
      now = { name, node };
      node.classList.remove('leaving'); node.inert = false;
      box.append(node);
      if (!old || old.node === node) return;
      old.node.classList.add('leaving'); old.node.inert = true;
      after(calm ? 0 : 260, () => { if (now.node !== old.node) old.node.remove(); });
    },
  };
}
/** Shown when the list was never loaded and the server is not there. */
export const unreachable = (app, what) => el('div.empty-list', {}, el('p', {}, `You see ${what} here when ${app.called()} is back.`));

/** Puts words in the message field and goes there, with the keyboard open. */
export function write(app, text) {
  const { list } = app.places, below = list.at(-2);
  app.draft = text;
  if (below === 'home' || below === 'chat') app.back(); else app.go('chat');
  const input = document.querySelector('.place:not([inert]) .composer textarea');
  if (!input) return;
  input.focus({ preventScroll: true });
  input.setSelectionRange(text.length, text.length);
}
/** Sentences to try, as chips like on the first screen and in quotes, so that nobody takes them for something that is there already. Tapping one writes it in the field. Sending it stays with the person. */
export const tries = (app, all) => el('div.chips', {}, all.map(([name, words]) => { const text = inClock(words); return el('button.chip', { type: 'button', onclick: () => write(app, text) }, el('i', { 'aria-hidden': 'true' }, icon(name, 20)), el('span', {}, `“${text.replace(/\.$/, '')}”`)); }));
export const examples = (app, all) => el('div.coulds', {}, el('p.soft', {}, 'You could say:'), tries(app, all));
/** A group that is still empty. */
export const nothingYet = (app, title, words, all) => el('section.group', { 'aria-label': title }, el('h2', {}, title), el('p.soft.nothing-yet', {}, words), examples(app, all));
/** Words inside a sentence that lead to another page. */
export const way = (words, onclick) => el('button.way', { type: 'button', onclick }, words);

/** A second small line in a row. Returns the line, so that it can change. */
export function under(line, text = '') {
  const small = el('small', {}, text);
  line.querySelector('.words').append(small);
  return small;
}
/** Shows an error, or takes it as done. */
export function tellError(app, result) { if (!result.ok) app.toast(result.error, { bad: true }); return result.ok; }
/** What the button "Copy" does on every page. */
export async function copy(app, text, go, name = 'Copy') {
  if (!(await app.device.copy(text))) return void app.toast('Copying is not allowed here. Hold the text to select it.', { bad: true });
  app.announce('Copied'); app.device.buzz('light'); go.say('Copied'); after(1600, () => go.say(name));
}
/** A link that opens in the browser of the phone. */
export const goTo = (address) => window.open(address, '_blank', 'noopener');
export const actions = (...all) => el('div.actions', {}, all);
