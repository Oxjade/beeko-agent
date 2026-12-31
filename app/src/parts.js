// The shared pieces of every screen: bar, page header, rows, switch, field, buttons and the empty list. Styles are in pages.css.
import { el } from './dom.js';
import { icon } from './icons.js';
import { bar as plainBar, round } from './screens.js';

let count = 0;

/** The bar of home and the chat, kept up to date. The seat in the pill opens for Beeko and closes when it leaves.
 *  onwho makes the pill a button. ends: two other round things in place of the menu and the sound. */
export function bar(app, { onwho, seat = 1, ends } = {}) {
  const { hub, prefs } = app;
  const head = plainBar({ name: 'Beeko', status: ' ', sound: prefs.get('aloud'), onmenu: () => app.go('menu'), onsound: () => { const on = !prefs.get('aloud'); prefs.set('aloud', on); app.toast(on ? 'Answers are read aloud.' : 'Answers are no longer read aloud.'); } });
  let who = head.querySelector('.who');
  if (onwho) { const button = el('button.who', { type: 'button', onclick: onwho }, ...who.childNodes); who.replaceWith(button); who = button; }
  const [name, status, spark] = ['strong', 'small', '.spark'].map((query) => who.querySelector(query));
  const offs = [
    hub.watch((state) => {
      name.textContent = app.name;
      status.textContent = app.demo ? 'Demo' : { online: 'Connected', connecting: 'Connecting', offline: 'Offline' }[state.link] ?? '';
      if (onwho) who.setAttribute('aria-label', `${app.name}, ${status.textContent}. Go to the start.`);
    }),
    !ends && prefs.follow('aloud', (on) => {
      const old = head.lastElementChild, fresh = round(on ? 'sound' : 'mute', on ? 'Stop reading answers aloud' : 'Read answers aloud');
      old.replaceChildren(...fresh.childNodes); old.setAttribute('aria-label', fresh.getAttribute('aria-label'));
    }),
  ];
  /** 0 closed, 1 open. */
  head.seat = (at) => {
    const v = Math.max(0, at);
    spark.style.width = `${(33 * v).toFixed(2)}px`; spark.style.marginRight = `${(-11 * (1 - v)).toFixed(2)}px`;
    who.style.paddingLeft = `${(20 - 11 * v).toFixed(2)}px`;
    who.classList.toggle('empty', v < 0.02);
  };
  head.seat(seat);
  if (ends) { head.firstElementChild.replaceWith(ends[0]); head.lastElementChild.replaceWith(ends[1]); }
  head.end = () => offs.forEach((off) => off && off());
  return head;
}

/** The top of a page: back, Beeko in the corner, the title, and maybe one line under it. */
export function header(app, title, note) {
  return el('header.top', {},
    el('div.bar', {}, round('back', 'Back', () => app.back()), el('i.spark', { 'aria-hidden': 'true' })),
    el('h1', { tabindex: '-1' }, title), note && el('p.soft', {}, note));
}
/** A whole page: header and a part that scrolls. */
export function page(app, title, { note, label = title } = {}, ...children) {
  return el('section.screen.page', { 'aria-label': label }, el('div.scroll', {}, header(app, title, note), el('div.stuff', {}, children)));
}

/** Rows that belong together share one panel. title is a small heading above it. */
export function group({ title, note } = {}, ...rows) {
  const id = `g${++count}`;
  return el('section.group', title ? { 'aria-labelledby': id } : {}, title && el('h2', { id }, title), el('div.rows', {}, rows), note && el('p.note', {}, note));
}

/** One line of a list. With onclick the text is a button that covers the row. end stands on the right: a switch, a round button, or a short text. */
export function row({ icon: name, title, text, onclick, end, more = Boolean(onclick) && !end }) {
  const words = [name && el('i.tile', { 'aria-hidden': 'true' }, icon(name, 24)), el('span.words', {}, el('b', {}, title), text && el('small', {}, text))];
  return el('div.row-line', {}, onclick ? el('button.hit', { type: 'button', onclick }, words) : el('div.hit', {}, words),
    end && el('div.end', {}, end), more && el('i.go', { 'aria-hidden': 'true' }, icon('next', 20)));
}

/** A switch. It is a real checkbox. onchange(on) may return a promise of false, or of { ok: false }, and the switch then goes back. */
export function toggle({ label, on = false, onchange }) {
  const box = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: on, onchange: async () => {
    const wanted = box.checked, result = await onchange?.(wanted);
    if (result === false || result?.ok === false) box.checked = !wanted;
  } });
  const whole = el('label.switch', {}, box, el('i', { 'aria-hidden': 'true' }));
  Object.defineProperty(whole, 'on', { get: () => box.checked, set: (value) => { box.checked = value; } });
  return whole;
}

/** A field with its label above and a hint or an error below. The result has value, error(text) and input. */
export function field({ label, hint, value = '', type = 'text', placeholder, onenter, lines = 0, ...more }) {
  const id = `f${++count}`;
  const input = el(lines ? 'textarea' : 'input', { id, ...(lines ? { rows: String(lines) } : { type }), placeholder, 'aria-describedby': `${id}n`, spellcheck: type === 'text' && !more.autocapitalize ? undefined : 'false', ...more });
  input.value = value;
  const below = el('p.below', { id: `${id}n` }, hint);
  const whole = el('div.ask-field', {}, el('label', { for: id }, label), el('div.box', {}, input), below);
  if (type === 'password') {
    const eye = el('button.eye', { type: 'button', 'aria-pressed': 'false', onclick: () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; eye.textContent = show ? 'Hide' : 'Show'; eye.setAttribute('aria-pressed', show); } }, 'Show');
    input.after(eye);
  }
  whole.error = (text = '') => {
    whole.classList.toggle('wrong', Boolean(text));
    if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    below.textContent = text || hint || ''; below.setAttribute('role', text ? 'alert' : 'note');
  };
  input.addEventListener('input', () => { if (whole.classList.contains('wrong')) whole.error(); });
  if (onenter && !lines) input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); onenter(input.value); } });
  whole.input = input;
  Object.defineProperty(whole, 'value', { get: () => input.value, set: (text) => { input.value = text; } });
  return whole;
}

/** A big button. button.wait(sign) puts a loader in its place while something runs, and wait(null) brings the words back. kind: 'wide', 'white', 'plain', 'small' or 'danger'. */
export function button(text, onclick, kind = 'wide', props = {}) {
  const words = el('span', {}, text);
  const whole = el(`button.${kind.split(' ').join('.')}`, { type: 'button', onclick: (event) => { if (!whole.classList.contains('waiting')) onclick?.(event); }, ...props }, words);
  let sign = null;
  whole.wait = (next) => {
    sign?.remove(); sign = next;
    whole.classList.toggle('waiting', Boolean(next));
    whole.setAttribute('aria-busy', String(Boolean(next)));
    if (next) whole.append(next);
  };
  whole.say = (next) => { words.textContent = next; };
  return whole;
}

/** An empty list: one sentence and one thing to do. */
export const empty = (text, ...actions) => el('div.empty-list', {}, el('p', {}, text), actions);
/** Shown instead of a list until it has arrived. */
export const pending = (rows = 3) => el('div.rows.pending', { 'aria-hidden': 'true' }, Array.from({ length: rows }, () => el('div.row-line', {}, el('div.hit', {}, el('i.tile'), el('span.words', {}, el('b'), el('small'))))));

/** "22:00" or "10:00 PM", whichever is usual where this phone comes from. Its own time fields do the same. */
export function clockOf(lang = []) {
  const { hour12 } = new Intl.DateTimeFormat(lang, { hour: 'numeric' }).resolvedOptions(), style = new Intl.DateTimeFormat(lang, { hour: hour12 ? 'numeric' : '2-digit', minute: '2-digit' });
  return (at) => style.format(at).replace(/\s/g, '\u00A0');
}
/** The same on every screen. */
export const clock = clockOf();
/** The server writes every time as "22:00", also in the middle of a sentence. */
export const inClock = (text, how = clock) => text.replace(/\b([01]\d|2[0-3]):([0-5]\d)\b/g, (all, hour, minute) => how(new Date(2000, 0, 1, hour, minute)));
/** The same in a sentence that also holds words of others. What stands in quotes stays as it is, and so does a time inside an address or a name. The space is an ordinary one, because a card marks every other. */
export const inClockOf = (text, how = clock) => text.split(/("[^"]*")/).map((part, i) => (i % 2 ? part : part.replace(/(?<![^\s(])([01]\d|2[0-3]):([0-5]\d)(?![^\s,.;)])/g, (all, hour, minute) => how(new Date(2000, 0, 1, hour, minute)).replace(/\s/g, ' ')))).join('');
/** "Today 14:05", "Yesterday 09:00", "Friday 09:00", "3 March". In the zone of the phone. */
export function when(at, { time = true, now = Date.now() } = {}) {
  const day = (ms) => { const d = new Date(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000); };
  const far = day(at) - day(now), date = new Date(at);
  const name = far === 0 ? 'Today' : far === 1 ? 'Tomorrow' : far === -1 ? 'Yesterday'
    : Math.abs(far) < 7 ? date.toLocaleDateString([], { weekday: 'long' }) : date.toLocaleDateString([], { day: 'numeric', month: 'long', ...(date.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) });
  return time ? `${name} ${clock(at)}` : name;
}
