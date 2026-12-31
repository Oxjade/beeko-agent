// Choosing one of a few: side by side with a knob that slides, or below each other with a tick. Real radio buttons underneath.
import { el } from '../dom.js';
import { icon } from '../icons.js';

let count = 0;
const radios = (group, options, value, onpick) => options.map(([own, text], i) => ({
  i, own, text, input: el('input', { type: 'radio', name: group, checked: own === value, onchange: () => onpick(own, i) }),
}));

/** options: [[value, text]]. set(value) moves the knob without calling onchange. */
export function segments({ label, options, value, onchange }) {
  const all = radios(`c${++count}`, options, value, (own, i) => { box.style.setProperty('--at', i); onchange(own); });
  const box = el('div.segments', { role: 'radiogroup', 'aria-label': label }, el('i', { 'aria-hidden': 'true' }), all.map(({ input, text }) => el('label', {}, input, el('span', {}, text))));
  box.style.setProperty('--of', options.length);
  const set = (wanted) => { const one = all.find(({ own }) => own === wanted) ?? all[0]; one.input.checked = true; box.style.setProperty('--at', one.i); };
  set(value);
  return Object.assign(box, { set });
}
/** options: [[value, text, a second small line]]. set(value) moves the tick without calling onchange. */
export function picks({ label, options, value, onchange }) {
  const all = radios(`c${++count}`, options, value, onchange);
  const box = el('div.picks', { role: 'radiogroup', 'aria-label': label }, all.map(({ input, text, i }) => el('label', {}, input, el('span', {}, options[i][2] ? [el('b', {}, text), el('small', {}, options[i][2])] : text), icon('check', 20))));
  return Object.assign(box, { set: (wanted) => { for (const { input, own } of all) input.checked = own === wanted; } });
}
