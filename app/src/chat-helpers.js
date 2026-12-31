// The helpers of one reply: what each of them does now, what it found, and a way to send one of them home. Loaded with the first reply that has some.
import { calm } from '../../look/motion.js';
import { dotSign } from '../../look/signs.js';
import { heard, mark } from './chat-steps.js';
import { el } from './dom.js';
import { icon } from './icons.js';

let count = 0;
export const helpersOf = (message) => (message.steps ?? []).filter((step) => step.helper && !step.helper.sent);
const many = (n) => (n === 1 ? '1 helper' : `${n} helpers`);
/** The line above them. live: the reply is still being written. */
export function headOf(steps, live) {
  const all = steps.length, open = steps.filter(({ state }) => state === 'open').length, good = steps.filter(({ state }) => state === 'done').length;
  if (live && open) return { text: many(all), more: good ? `${good} ready` : 'at work' };
  if (good === all) return { text: `${many(all)} gave a result`, more: '' };
  return { text: good ? `${good} of ${many(all)} gave a result` : `No result from ${many(all)}`, more: '' };
}
/** The small line of one helper: what it does now, or how it ended. */
export const lineOf = ({ verb, state, helper: { doing, why, found } }) => (state === 'open' ? (verb === 'waiting' && !doing ? 'Waits for its turn' : doing ?? 'Thinking') : state === 'done' ? (found ?? '').replace(/\s+/g, ' ').trim() || 'Found nothing to say' : why ?? (state === 'stopped' ? 'Stopped' : 'No result'));
/** What all of them read and wrote together. Whoever pays an AI service by the token wants to know. */
export function spentLine(steps) {
  const spent = steps.reduce((sum, { helper }) => sum + (helper.spent ?? 0), 0);
  return spent < 1000 ? '' : `Together they used about ${(Math.round(spent / 1000) * 1000).toLocaleString('en')} tokens of your AI service.`;
}

export function helpersCard(chat, first) {
  const { app, move } = chat, id = `helpers-${++count}`, rows = new Map();
  let steps = helpersOf(first), live = true, open = null; // open: what the person chose. Otherwise the list is there while they work, and put away afterwards.
  const text = el('b'), more = el('span.more'), list = el('ul', { id }), spent = el('p.spent');
  const head = el('button.did', { type: 'button', 'aria-controls': id, onclick: () => move.change(() => { open = !isOpen(); draw(); }) }, el('span.group', { 'aria-hidden': 'true' }, icon('person', 20)), text, more, el('i.turn', { 'aria-hidden': 'true' }, icon('next', 18)));
  const card = el('div.helpers', { role: 'group', 'aria-label': 'Helpers' }, head, list, spent), isOpen = () => open ?? (live && steps.some(({ state }) => state === 'open'));

  function rowOf(step) {
    const sign = el('span.its-sign'), part = el('b', { dir: 'auto' }), now = el('small', { dir: 'auto' }), said = el('span.said'), result = el('p.found', { dir: 'auto', id: `${id}-${step.id}`, hidden: true });
    const words = el('button.its-words', { type: 'button', 'aria-controls': `${id}-${step.id}`, 'aria-expanded': 'false', onclick: () => { if (row.classList.contains('can')) move.change(() => { full = !full; show(step); }); } }, part, now, said);
    const stop = el('button.home', { type: 'button', onclick: go }, icon('stop', 20)), row = el('li.helper', {}, sign, words, stop, result);
    let dots = null, state = '', full = false;
    async function go() {
      stop.disabled = true;
      const answer = await app.hub.want({ type: 'stopHelper', id: step.id }, 'step', (news) => (news.step?.id === step.id && news.step.state !== 'open' ? { ok: true } : null));
      stop.disabled = false;
      if (answer.ok) { app.device.buzz('light'); words.focus({ preventScroll: true }); } else if (step.state === 'open') app.toast(answer.error, { bad: true });
    }
    function show(next) {
      step = next;
      const { helper, verb } = step, works = step.state === 'open' && verb !== 'waiting', line = lineOf(step), can = Boolean(helper.found) || step.text.length > 70 || line.length > 60;
      const wanted = works ? 'works' : step.state === 'open' ? 'todo' : step.state;
      if (works && dots) dots.verb(verb);
      if (wanted !== state) { row.setAttribute('data-state', state = wanted); dots?.remove(); dots = works ? dotSign(verb, { size: 34, enter: !calm }) : null; sign.replaceChildren(dots ?? mark(wanted)); }
      if (part.textContent !== step.text) part.textContent = step.text;
      if (now.textContent !== line) now.textContent = line;
      said.textContent = step.state === 'done' ? ', ready' : heard({ text: line, state: step.state === 'open' && !works ? 'todo' : step.state });
      row.classList.toggle('can', can); row.classList.toggle('full', full && can);
      words.setAttribute('aria-expanded', String(full && can)); words.setAttribute('aria-disabled', String(!can));
      result.hidden = !(full && helper.found); now.hidden = full && Boolean(helper.found);
      if (result.textContent !== (helper.found ?? '')) result.textContent = helper.found ?? '';
      stop.hidden = step.state !== 'open'; stop.setAttribute('aria-label', `Stop this helper: ${step.text.slice(0, 60)}`);
    }
    return { el: row, show, end: () => dots?.remove() };
  }
  function draw() {
    const { text: words, more: after } = headOf(steps, live), shown = isOpen(), used = spentLine(steps);
    text.textContent = words; more.textContent = after;
    head.setAttribute('aria-expanded', String(shown));
    list.hidden = !shown; spent.textContent = used; spent.hidden = !shown || !used;
    for (const step of steps) {
      let row = rows.get(step.id);
      if (!row) { row = rowOf(step); rows.set(step.id, row); list.append(row.el); }
      row.show(step);
    }
  }
  draw();
  return Object.assign(card, {
    /** The reply goes on, or it is over. What makes the card higher or lower moves the rest of the chat along. */
    show(message, on) {
      const was = isOpen();
      steps = helpersOf(message); live = Boolean(on);
      if (was !== isOpen()) move.change(draw); else draw();
    },
    end() { for (const row of rows.values()) row.end(); },
  });
}
