// When Beeko writes first: rows that open in place and hold an hour of the day. The quiet hours and the check-ins are here, the morning brief is in itself.js.
import { after } from '../../../look/motion.js';
import { el } from '../dom.js';
import { field, row, toggle } from '../parts.js';
import { tellError } from './leaf.js';
import { living } from './living.js';
import { checkInLine, quietLine, tidyTimes } from './words.js';

/** Saves a moment after the last change, because a time is often set in several turns. now() saves at once, for a page that goes. */
export function settling() {
  let soon = null;
  return {
    get waits() { return Boolean(soon); },
    later(save) { soon?.stop(); soon = { stop: after(700, () => { soon = null; save(); }), save }; },
    now() { const last = soon; soon = null; last?.stop(); last?.save(); },
  };
}
/** A row with a switch that opens under its line. inside() makes { el, fill() }. fill() runs when it opens, and whenever the row is told what stands there now. */
export function opening({ among, icon, title, end, inside }) {
  const line = row({ icon, title, text: ' ', onclick: () => {}, end, more: true }), small = line.querySelector('small'), mine = living(line, { among, inside(row) { const made = inside(row); made.fill(); return made; } });
  mine.say = (text) => { small.textContent = text; mine.content?.fill(); };
  return mine;
}
/** What the server has now, unless somebody is writing there. */
export const fill = (one, value) => { if (one.input !== document.activeElement) one.value = value; };

/** { quiet, checkIns, end }. They follow the settings, which are the same on every phone. kept: what the quiet hours keep, as a sentence. */
export function hours(app, among, kept) {
  const { hub } = app, soon = settling(), set = async (options) => { const result = await hub.setOptions(options); tellError(app, result); return result; };
  let last = { from: '22:00', to: '08:00' }, times = ['08:30'];

  const hush = toggle({ label: 'Quiet hours', onchange: (on) => set({ quiet: on ? last : null }) });
  const quiet = opening({ among, icon: 'sleep', title: 'Quiet hours', end: hush, inside() {
    const from = field({ label: 'From', type: 'time', value: last.from }), to = field({ label: 'To', type: 'time', value: last.to });
    for (const one of [from, to]) one.input.addEventListener('change', () => soon.later(async () => {
      if (!from.value || !to.value) return;
      if (from.value === to.value) return void to.error('Choose two different times.');
      to.error(); await set({ quiet: { from: from.value, to: to.value } });
    }));
    const words = el('p');
    return { el: el('div.inside', {}, words, el('div.pair', {}, from, to)), fill() { words.textContent = kept(); if (soon.waits) return; fill(from, last.from); fill(to, last.to); } };
  } });

  const ask = toggle({ label: 'Check-ins', onchange: (on) => set({ checkIn: on ? times : [] }) });
  const checkIns = opening({ among, icon: 'chat', title: 'Check-ins', end: ask, inside() {
    const fields = ['First time', 'Second time'].map((label, i) => field({ label, type: 'time', value: times[i] ?? '', ...(i && { hint: 'Leave it empty for one a day.' }) }));
    for (const one of fields) one.input.addEventListener('change', () => soon.later(() => set({ checkIn: tidyTimes(fields.map((item) => item.value)) })));
    return { el: el('div.inside', {}, el('p', {}, `${app.name} looks at your open requests and reminders, and writes to you only when something needs you.`), el('div.pair', {}, fields)), fill() { if (soon.waits) return; fields.forEach((one, i) => fill(one, hub.state.settings.checkIn[i] ?? '')); } };
  } });

  const off = hub.follow((state) => state.settings, (all) => {
    if (!all) return;
    if (all.quiet) last = all.quiet;
    if (all.checkIn.length) times = all.checkIn;
    hush.on = Boolean(all.quiet); ask.on = all.checkIn.length > 0;
    quiet.say(quietLine(all.quiet)); checkIns.say(checkInLine(all.checkIn));
  });
  return { quiet, checkIns, end() { soon.now(); off(); quiet.end(); checkIns.end(); } };
}
