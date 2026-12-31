// A call that Beeko makes or answers: what both sides say, line by line, with the ways to help, to take over and to end it.
// It comes up by itself over any page. Pulled away it goes on, and a small bar leads back to it. It is loaded with the first call.
import { MAX } from '../../shared/protocol.js';
import { loader } from '../../look/signs.js';
import { after, onDraw } from '../../look/motion.js';
import { spokenLines } from './apps.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { button } from './parts.js';
import { composer } from './screens.js';

const EARLY = new Set(['welcome', 'connect', 'scan', 'handshake', 'ai', 'door']);
const BACK = 2000;  // After a new line the server says at once when a call is still going on.
const READ = 2600;  // So long the last words stay after the end.
/** What stands under the name. {me} is the name of the agent. */
const STATES = {
  preparing: 'Getting ready', calling: 'Calling', ringing: 'Ringing', greeting: 'Somebody picked up', talking: 'Talking', menu: 'Working through a menu', hold: 'They asked {me} to wait',
  asking: 'Waiting for your answer', machine: 'A machine answered', answering: 'Somebody calls. {me} takes a message.', over: 'The call is over',
};
/** Somebody is on the line, so it can be handed over. */
const TAKEN_FROM = new Set(['greeting', 'talking', 'menu', 'hold', 'asking']);

/** Pure. */
export const stateSays = ({ state, joined }, me = 'Beeko') => (state === 'taken' ? (joined ? 'You are on the phone yourself' : 'Your phone rings. Press 1 there.') : (STATES[state] ?? 'On the phone').replace('{me}', me));
/** "0:07" and "12:40". Pure. */
export const clockSays = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** What can be done now. own: false when the person has not given their own number. The button stays then, and the server says what is missing. Pure. */
export const canDo = ({ state }) => ({ tell: !['answering', 'taken', 'over'].includes(state), take: TAKEN_FROM.has(state), stop: state !== 'over' });
/** The lines that are new, or null when the list has to be written again, because an older one went. Pure. */
export function freshLines(before, now) {
  if (now.length < before.length || before.some(({ who, text }, i) => now[i].who !== who || now[i].text !== text)) return null;
  return now.slice(before.length);
}

let here = null;
/** Puts the screen of a call into the app. A second call does nothing. */
export function phoneCall(app) {
  if (here) return here;
  const { hub, root } = app, column = root.querySelector('.column');
  let now = null, open = null, aside = false, from = null, ending = null, quiet = null;

  // ---- The way back to it, where a card that was pulled away has its own ----
  const head = el('b'), words = el('span'), bar = el('button.card-bar.call-bar', { type: 'button', inert: true, onclick: () => { aside = false; sync(); } }, el('i.card-lamp', { 'aria-hidden': 'true' }), el('span.words', {}, head, words), el('i.card-up', { 'aria-hidden': 'true' }, icon('next', 20)));
  column.append(bar);
  let foot = '';
  onDraw(() => {
    if (bar.inert) return;
    const field = column.querySelector('.place:not([inert]) .composer'), under = field ? `${(column.getBoundingClientRect().bottom - field.getBoundingClientRect().top + 8).toFixed(1)}px` : '';
    if (under !== foot) { foot = under; if (under) bar.style.setProperty('--foot', under); else bar.style.removeProperty('--foot'); }
    const time = clock();
    if (now && words.dataset.time !== time) { words.dataset.time = time; words.textContent = `${stateSays(now, app.name)}${time ? `, ${time}` : ''}`; }
  });

  const clock = () => (from === null ? '' : clockSays(Math.max(0, performance.now() - from) / 1000));
  /** Nothing else is on top. A card that waits for its yes goes first. */
  const free = () => { const { top } = app.places; return top && top !== 'sheet' && !EARLY.has(top) && !app.places.bare && !app.closed; };

  function show() {
    const { id, name, number, state: begun } = now, coming = begun === 'answering', names = { us: app.name, them: name, ask: `${app.name} asks you`, you: 'You' };
    const says = el('span', { role: 'status' }), time = el('time'), first = el('p.soft.call-first', {}, coming ? 'What they say stands here, line by line.' : `${app.name} is calling ${number || name}. What both sides say stands here, line by line.`);
    const lines = el('div.call-lines.scroll', { role: 'log', 'aria-label': 'What is said', tabindex: '0' }, first), part = el('p.call-part', { 'aria-hidden': 'true', hidden: true }), sent = el('div.call-sent'), wrong = el('p.call-wrong', { role: 'alert' });
    const asks = el('div.call-asks'), note = composer({ placeholder: `Tell ${app.name} something`, onsend: tell, onvoice: null }), input = note.querySelector('textarea');
    input.maxLength = MAX.note;
    let meant = false; // The same finger, let go over the field, must not bring up the keyboard.
    note.addEventListener('pointerdown', () => { meant = true; }); note.addEventListener('mousedown', (event) => { if (!meant) event.preventDefault(); meant = false; });
    lines.append(part, sent);
    let known = [], asked = '', over = false, low = true, touched = false;

    /** Only a finger that came down on it counts: whoever still holds "Hold to call" when this comes up does not hang up by letting go. */
    const sure = (run) => (event) => { if (touched || !event.detail) run(); touched = false; };
    const take = button('Take over', sure(() => act(take, 'take', (call) => call.state === 'taken')), 'wide white', { onpointerdown: () => { touched = true; } });
    const hang = button('Hang up', sure(() => act(hang, 'stop', () => false)), 'wide danger', { onpointerdown: () => { touched = true; } });

    const sheet = app.sheet({ title: name, kind: 'calling', children: [
      el('p.call-now', {}, says, time), el('div.call-room', {}, lines, asks, wrong), !coming && note, el(`div.call-ends${coming ? '.alone' : ''}`, {}, !coming && take, hang),
    ], onclose(why) {
      stop(); open = null;
      if (!['over', 'gone'].includes(why)) aside = true; // It goes on. When another page swept it away it comes again there.
      after(20, sync); // The other sheet, or the page below, is there by then.
    } });
    const stop = onDraw(() => { const next = clock(); if (time.textContent !== next) time.textContent = next; });
    lines.addEventListener('scroll', () => { low = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40; }, { passive: true });
    new ResizeObserver(() => down()).observe(lines);
    /** The newest line stays in sight, unless the person reads further up. */
    function down() { if (low) lines.scrollTop = lines.scrollHeight; }
    const say = (text = '') => { wrong.textContent = text; };

    /** Sends one wish and waits until the call shows it. */
    async function act(go, what, done) {
      say(); app.device.buzz('medium');
      go.wait(loader('run', { label: what === 'stop' ? 'Hanging up' : 'Taking over', size: 40 }));
      const { ok, error } = await hub.want({ type: 'callDo', id, do: what }, 'call', ({ call }) => (call.id !== id || call.state === 'over' || done(call) ? { ok: true } : null));
      go.wait(null);
      if (!ok) say(what === 'stop' && hub.state.link !== 'online' ? `${app.called({ start: true })} cannot be reached, so the call goes on there. Try again when you have a connection.` : error);
    }
    /** It stands there pale until Beeko has read it, which it does between two sentences. */
    async function tell(text) {
      say();
      const pale = spokenLines([{ who: 'you', text }], names)[0], count = known.filter(({ who }) => who === 'you').length;
      sent.append(pale); low = true; down();
      const { ok, error } = await hub.want({ type: 'callDo', id, do: 'tell', text }, 'call', ({ call }) => {
        if (call.id === id && call.lines.filter(({ who }) => who === 'you').length > count && call.lines.some((line) => line.who === 'you' && line.text === text)) return { ok: true };
        return call.id !== id || call.state === 'over' ? { ok: false, error: `The call was over before ${app.name} could use that.` } : null;
      });
      pale.remove();
      if (ok) return;
      say(error);
      if (!over && !input.value) note.fill(text);
    }

    open = {
      id, close: (why) => sheet.close(why),
      set(call) {
        const text = stateSays(call), can = canDo(call);
        if (says.textContent !== text) says.textContent = text;
        // ---- What is said ----
        const fresh = freshLines(known, call.lines);
        if (!fresh) for (const old of lines.querySelectorAll('.call-line')) old.remove();
        const more = spokenLines(fresh ?? call.lines, names);
        for (const [i, node] of more.entries()) {
          const { who } = (fresh ?? call.lines)[i];
          node.classList.add('call-line'); node.classList.toggle('same', (i ? (fresh ?? call.lines)[i - 1] : fresh && known.at(-1))?.who === who);
          part.before(node);
        }
        known = call.lines;
        const half = call.part && call.state !== 'over' ? call.part : null;
        part.hidden = !half;
        if (!half) part.replaceChildren(); else { part.replaceChildren(...spokenLines([half], names)[0].childNodes); part.className = `call-part call-${half.who}${known.at(-1)?.who === half.who ? ' same' : ''}`; }
        first.hidden = known.length > 0 || Boolean(half);
        // ---- What they want to know from the person ----
        const question = call.question?.question ?? '';
        if (question !== asked) {
          asked = question;
          asks.replaceChildren(...(question ? [el('p.warning', { role: 'alert' }, question), el('div.call-row', {}, (call.question.options ?? []).map((option) => button(option, () => tell(option), 'small white')))] : []));
          if (question) app.device.buzz('medium');
        }
        for (const node of lines.querySelectorAll('.call-ask')) node.hidden = Boolean(question) && node.lastChild.textContent === question; // It stands below with its answers, so not twice.
        // ---- What can be done ----
        note.inert = !can.tell; take.disabled = !can.take; hang.disabled = !can.stop;
        over = call.state === 'over';
        if (over) { asks.replaceChildren(); from = null; }
        down();
      },
    };
    root.querySelector('.toasts')?.classList.add('high'); // Nothing ever lies over "Hang up".
    app.device.buzz('light');
    open.set(now);
  }

  /** Brings the screen in step with the call on the server. */
  function sync() {
    if (now && !open && !aside && now.state !== 'over' && free()) show();
    const away = Boolean(now) && now.state !== 'over' && !open && aside && free();
    if (away) { head.textContent = now.name; words.dataset.time = ''; }
    bar.inert = !away; bar.classList.toggle('there', away); root.classList.toggle('call-aside', away);
  }
  function end(why) { if (open) open.close(why); }
  /** The last words stay for a moment, then the chat says what came of it. */
  function over() { from = null; const mine = open; if (!mine || ending) return; app.device.buzz('done'); ending = after(READ, () => { ending = null; if (open === mine) end('over'); }); }
  hub.follow(({ last }) => last.call?.call ?? null, (call) => {
    if (!call) { now = null; end('over'); return sync(); } // This phone belongs to no server any more, or to another one.
    if (call.id !== now?.id) { if (open) end('over'); ending?.(); ending = null; aside = false; from = null; }
    now = call;
    if (call.state !== 'over') { ending?.(); ending = null; }
    if (call.seconds !== undefined && call.state !== 'over') { const begun = performance.now() - call.seconds * 1000; if (from === null || Math.abs(from - begun) > 1500) from = begun; }
    if (open) open.set(call);
    if (call.state === 'over') over();
    return sync();
  });
  // While the line was cut the call may have ended, and nobody could say so here.
  hub.hear('call', () => { quiet?.(); quiet = null; });
  hub.hear('ready', () => { if (!now || now.state === 'over') return; quiet?.(); quiet = after(BACK, () => { quiet = null; now = { ...now, state: 'over', part: undefined, question: undefined }; open?.set(now); over(); sync(); }); });
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-place', 'class'] });
  return (here = { get open() { return Boolean(open); } });
}
