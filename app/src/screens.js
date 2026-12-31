// The app's main screens as plain elements. The app fills them with life, and the website shows the same ones in its phones.
import { el } from './dom.js';
import { icon } from './icons.js';

export const round = (name, label, onclick, extra = '') => el(`button.round${extra}`, { type: 'button', 'aria-label': label, onclick }, icon(name));

/** The most important one first. On a small screen the last ones have no place. */
export const suggestions = [['server', 'Server status'], ['warn', 'Failed services'], ['disk', 'Disk space'], ['box', 'Containers'], ['network', 'Network diagnostics'], ['lock', 'Certificates'], ['down', 'Update packages']];

export function bar({ name, status = 'Connected', onmenu, onsound, sound = true }) {
  return el('header.bar', {},
    round('menu', 'Menu', onmenu),
    el('div.who', {}, el('i.spark', { 'aria-hidden': 'true' }), el('div', {}, el('strong', {}, name), el('small', {}, status))),
    round(sound ? 'sound' : 'mute', sound ? 'Turn voice off' : 'Turn voice on', onsound));
}

export const chip = ([name, text], onpick) => el('button.chip', { type: 'button', onclick: () => onpick?.(text) }, el('i', { 'aria-hidden': 'true' }, icon(name, 20)), text);
export const chips = ({ onpick } = {}) => el('div.chips', {}, suggestions.map((one) => chip(one, onpick)));

export function composer({ placeholder = 'Message', onsend, onvoice, onplus } = {}) {
  const input = el('textarea', { rows: '1', placeholder, 'aria-label': placeholder, enterkeyhint: 'send', autocomplete: 'off' });
  const action = el('button.speak', { type: 'button', 'aria-label': 'Talk' }, icon('wave', 28));
  const form = el('form.composer', { onsubmit: (event) => { event.preventDefault(); submit(); } },
    el('div.field', {}, onplus && round('plus', 'Add something', onplus), input), action);
  let busy = false;
  const typed = () => input.value.trim();
  function refresh() {
    input.style.height = 'auto';
    if (input.value) input.style.height = `${Math.min(140, input.scrollHeight)}px`;
    const mode = busy && !typed() ? 'stop' : typed() || onvoice === null ? 'send' : 'wave'; // null: nobody can talk here, so it only sends.
    if (action.dataset.mode === mode) return;
    action.dataset.mode = mode;
    action.replaceChildren(icon(mode, mode === 'wave' ? 28 : 24));
    action.setAttribute('aria-label', { stop: 'Stop', send: 'Send', wave: 'Talk' }[mode]);
  }
  function submit() { const text = typed(); if (!text) return; input.value = ''; refresh(); onsend?.(text); }
  action.addEventListener('click', () => { if (action.dataset.mode === 'send') submit(); else onvoice?.(action.dataset.mode === 'stop' ? 'stop' : 'talk'); });
  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); } });
  refresh();
  form.busy = (value) => { busy = value; refresh(); };
  form.fill = (text) => { input.value = text; refresh(); input.focus(); };
  return form;
}

export function home({ name = 'Beeko', person = '', ...on }) {
  return el('section.screen.home', { 'aria-label': 'Home' }, bar({ name, ...on }), el('div.orb'),
    el('div.greet', {}, el('p', {}, person ? `Hi ${person}.` : `Hi, I'm ${name}.`), el('h1', {}, 'What do you need done?')),
    chips(on), composer(on));
}

// Beeko asks before it does something that matters. detail is what exactly will happen, shown word for word. note: what that means.
export function ask({ title, detail, note, kind = 'file', yes = 'Allow', no = 'Deny', always, onanswer }) {
  const box = always && el('label.always', {}, el('input', { type: 'checkbox' }), el('span', {}, always));
  const answer = (value) => onanswer?.({ allow: value, always: value && !!box?.querySelector('input').checked });
  return el('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('i.grip', { 'aria-hidden': 'true' }),
    el('h2', {}, title),
    el(`div.what.${kind}`, {}, el('i', { 'aria-hidden': 'true' }, icon({ file: 'file', command: 'server', home: 'bulb', web: 'link' }[kind] ?? 'file', 26)), el('p', {}, detail)),
    note && el('p.means', {}, note),
    box,
    el('button.wide', { type: 'button', onclick: () => answer(true) }, yes),
    el('button.plain', { type: 'button', onclick: () => answer(false) }, no));
}

export function call({ time = '0:00', caption = '', onback, onmute, onend } = {}) {
  return el('section.screen.call', { 'aria-label': 'Talking' },
    el('header.bar', {}, round('back', 'Back to the chat', onback), el('span'), el('span')),
    el('div.ribbon'), el('time', {}, time), el('p.caption', { 'aria-live': 'polite' }, caption),
    el('div.dawn', { 'aria-hidden': 'true' }),
    el('div.controls', {}, round('micoff', 'Switch the microphone off', onmute, '.glass'), el('div.talk', {}, el('b'), el('b'), el('i', {}, icon('mic', 30))), round('close', 'Hang up', onend, '.glass')));
}
