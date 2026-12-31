// What Beeko does by itself: the rows on top of Schedules, and the sheets behind them.
import { loader } from '../../../look/signs.js';
import { el } from '../dom.js';
import { button, field, group, inClock, row, toggle } from '../parts.js';
import { picks } from './choose.js';
import { fill, hours, opening, settling } from './hours.js';
import { actions, tellError, way } from './leaf.js';
import { list, living } from './living.js';

const OFTEN = [[0, 'Only alarms'], [1, 'Every hour'], [2, 'Every 2 hours'], [4, 'Every 4 hours']];
export const MORNING = '08:00'; // What the switch turns on when no time was ever chosen.
const NAMES = { server: 'The server', internet: 'The internet', line: 'The line at home', sites: 'Websites you named', machines: 'Other machines', mail: 'Mail', calendar: 'Calendar', home: 'Home', weather: 'Weather', page: 'Pages', pages: 'Pages', texts: 'Texts', reminders: 'Reminder' };

export const oftenLine = (every) => (OFTEN.find(([hours]) => hours === every) ?? [0, `Every ${every} hours`])[1];
export const briefLine = (time) => (time ? inClock(time) : 'Off');
export const sourceName = (name) => NAMES[name] ?? name.charAt(0).toUpperCase() + name.slice(1);

export const spentLine = (tokens = 0) => `Looking around used ${tokens.toLocaleString('en-US')} tokens in the last 7 days.`;

/** The two answers of the server about this: how it is now, or why it did not work. */
export const setItself = (app, part) => app.hub.change({ type: 'setItself', ...part }, 'itself', 'itself');
/** off: it may write about this again. */
export const mute = (app, id, off = false) => app.hub.change({ type: 'mute', id, ...(off && { off }) }, 'itself', 'itself');
export const itselfOf = (state) => state.last.itself ?? null;

/** "The disk of atlas" in the middle of a sentence. A name keeps its letter. */
export const inSentence = (text) => text.replace(/^(The|A|An|Your|This|Mails|Invitations) /, (word) => word.toLowerCase());
/** Writes the brief now, as a reply in the chat. Gives { ok, error? } when it is whole. Without mails and pages it is there at once. */
export const writeBrief = (hub) => hub.want({ type: 'briefNow' }, ['message', 'done', 'settingsError'], (answer) => (answer.type === 'settingsError' ? answer.about === 'itself' && { ok: false, error: answer.error } : Boolean(answer.message.brief)));
/** The city of a time zone, when its clock shows another hour than this phone. */
export function otherClock(zone, { here = Intl.DateTimeFormat().resolvedOptions().timeZone, now = Date.now() } = {}) {
  const hour = (timeZone) => new Date(now).toLocaleString('sv-SE', { timeZone });
  try { return zone && hour(zone) !== hour(here) ? (zone === 'UTC' ? 'UTC' : zone.split('/').at(-1).replaceAll('_', ' ')) : null; } catch { return null; } // A zone this phone does not know.
}
/** What the quiet hours keep. Whoever wants to be woken gets the alarms of the server. */
export const quietWords = (wake) => (wake ? 'News wait until the end, and so do questions when you have not used the app for an hour. Reminders and what fails on the server come at once, also at night.' : 'News and alarms wait until the end, and so do questions when you have not used the app for an hour. Reminders come at their time, also at night.');
/** The rows on the page: what I write by myself, and when. They stand there before the server has said how it is, so nothing below them moves when it does. { el, show(itself, able), open, end } */
export function byItself(app, among) {
  const { hub } = app, look = row({ icon: 'eye', title: 'Look around', text: ' ', onclick: () => lookSheet(app, set.quiet.open) }), often = look.querySelector('small'), looks = living(look);
  const brief = briefRow(app, among), set = hours(app, among, () => quietWords(itselfOf(hub.state)?.wake)), rows = [looks, brief, set.checkIns, set.quiet], whole = group({ title: 'By itself', note: ' ' }), note = whole.querySelector('.note');
  whole.querySelector('.rows').append(...rows.map((one) => one.el));
  /** What somebody has to know about these rows right now, or nothing. */
  function tell() {
    const { ready, zone } = hub.state.settings ?? {}, { trouble } = itselfOf(hub.state) ?? {}, city = !app.demo && otherClock(zone); // The made-up server has no clock of its own.
    note.replaceChildren(...[trouble, trouble && ready === false && ' ', trouble && ready === false && way('Choose an AI service', () => app.go('ai')), trouble && ready === false && '.', trouble && city && ' ', city && `These hours are on the clock of ${city}. When you set one here, they follow this phone.`].filter(Boolean));
    note.hidden = !note.childNodes.length;
  }
  const off = hub.follow((state) => state.settings, tell);
  return {
    el: whole, open: { quiet: set.quiet.open, checkIns: set.checkIns.open, brief: brief.open },
    /** able: this server does something by itself. An older one only has the hours. */
    show(now, able) { for (const one of [looks, brief]) one.el.hidden = !able; if (now) { often.textContent = oftenLine(now.every); brief.tell(now); } tell(); },
    end() { off(); brief.save(); set.end(); looks.end(); brief.end(); },
  };
}
/** A sheet that follows what the server says for as long as it is open. */
function following(app, options, show) {
  const sheet = app.sheet({ kind: 'leaf', ...options }), off = app.hub.follow(itselfOf, (now) => { if (now) show(now); });
  sheet.closed.then(off);
  return sheet;
}

function lookSheet(app, toHours) {
  const choice = el('div.rows.choice'), sources = group({ title: `What ${app.name} looks at` }), list = sources.querySelector('.rows'), spent = el('p.soft'), trouble = el('p.soft', { role: 'status' });
  const ring = toggle({ label: 'Ring for news too', onchange: (on) => set({ quietNews: !on }) }), sounds = group({}, row({ title: 'Ring for news too', text: 'Alarms and the morning brief ring without this.', end: ring }));
  const wake = toggle({ label: 'Wake me when the server fails', onchange: (on) => set({ wake: on }) }), wakes = row({ title: 'Wake me when the server fails', text: 'Its alarms come in your quiet hours too.', end: wake }), alarms = el('span');
  sounds.querySelector('.rows').append(wakes);
  let ticked = null; // What has the tick on this screen.
  const switches = new Map(), set = (part) => setItself(app, part).then((result) => { tellError(app, result); return result; });
  async function often(every) { ticked = every; if (!(await set({ every })).ok) { ticked = null; show(itselfOf(app.hub.state)); } }
  /** All that are on, with this one changed. The server takes only the whole list. */
  const turned = (name, on) => itselfOf(app.hub.state).sources.filter((one) => (one.name === name ? on : one.on)).map((one) => one.name);
  function show(now) {
    if (now.every !== ticked) { ticked = now.every; choice.replaceChildren(picks({ label: `How often ${app.name} looks`, options: OFTEN, value: now.every, onchange: often })); }
    const names = JSON.stringify(now.sources.map(({ name, problem }) => [name, problem]));
    if (names !== list.names) { // A switch that is only turned stays the same one, so it slides and keeps the focus.
      list.names = names;
      list.replaceChildren(...now.sources.map(({ name, problem }) => { const end = toggle({ label: sourceName(name), onchange: (on) => set({ sources: turned(name, on) }) }); switches.set(name, end); return row({ title: sourceName(name), text: problem, end }); }));
    }
    for (const source of now.sources) switches.get(source.name).on = source.on;
    sources.hidden = !now.sources.length;
    sounds.hidden = now.quietNews === undefined; ring.on = !now.quietNews;
    wakes.hidden = now.wake === undefined; wake.on = now.wake; tellAlarms(now);
    spent.hidden = !now.spent; spent.textContent = spentLine(now.spent); trouble.hidden = !now.trouble; trouble.textContent = now.trouble ?? '';
  }
  /** When an alarm comes hangs on the quiet hours, so it says so and leads to them. */
  function tellAlarms({ wake: on } = {}) {
    const { quiet } = app.hub.state.settings ?? {}, there = way('quiet hours', () => { sheet.close('go'); toHours(); });
    alarms.replaceChildren(...(quiet ? ['Alarms come at once. In your ', there, inClock(`, ${quiet.from} to ${quiet.to}, ${on ? 'only those of the server do' : 'they wait until the end'}.`)] : ['Alarms come at once, also at night. You have no ', there, '.']));
  }
  tellAlarms();
  const sheet = following(app, { title: 'Look around', children: [el('div.scroll.sheet-stack', {},
    el('p.soft', {}, `${app.name} looks at what you have connected, and writes only when it matters. `, alarms, ' They cost nothing, and when many come at once you get them in one message.'), choice, sources, sounds, trouble, spent), button('Close', () => sheet.close(), 'plain')] }, show);
}

/** The brief is turned on with one tap, and opened it has its hour. */
function briefRow(app, among) {
  const { hub } = app, soon = settling(), set = async (brief) => { const result = await setItself(app, { brief }); tellError(app, result); return result; };
  let last = MORNING;
  const on = toggle({ label: 'Morning brief', onchange: (wanted) => set(wanted ? last : null) });
  const mine = opening({ among, icon: 'clock', title: 'Morning brief', end: on, inside() {
    const time = field({ label: 'Time', type: 'time', value: last }), now = button('Preview', ask, 'small white');
    time.input.addEventListener('change', () => soon.later(() => { if (!time.value) return; if (time.value !== itselfOf(hub.state)?.brief) set(last = time.value); }));
    async function ask() {
      now.wait(loader('bee', { label: 'Writing it', size: 36 }));
      const result = await writeBrief(hub);
      now.wait(null);
      if (tellError(app, result) && time.isConnected) app.go('chat');
    }
    const more = el('p', {}, 'Your mail and your calendar stand in it too, once you connect them under ', way('Connections', () => app.go('connections')), '.');
    return { el: el('div.inside', {}, el('p', {}, `What needs you today and how ${app.called()} is doing, in a few lines. It comes into the chat.`), more, time, actions(now)), fill() {
      more.hidden = !itselfOf(hub.state) || itselfOf(hub.state).sources.some(({ name }) => ['mail', 'calendar'].includes(name));
      if (!soon.waits) fill(time, last);
    } };
  } });
  mine.tell = ({ brief }) => { if (brief) last = brief; on.on = Boolean(brief); mine.say(briefLine(brief)); };
  mine.save = soon.now;
  return mine;
}

/** What the person does not want to hear about any more, with the way back. { el, show(itself), end } */
export function silent(app) {
  const whole = group({ title: 'Nothing more about' }), rows = whole.querySelector('.rows');
  const all = list({ box: rows, make: ({ id, text }) => living(row({ title: text, end: button('Write again', async () => { if (tellError(app, await mute(app, id, true))) app.toast(`${app.name} writes about it again.`); }, 'small again-about', { 'aria-label': `Write again about ${inSentence(text)}` }) })) });
  return { el: whole, show({ muted }) { whole.hidden = !muted.length; all.show(muted); }, end: all.end };
}
