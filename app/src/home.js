// The first screen: Beeko large, what it can do, and the field.
import { after, calm, clamp, onMove, smooth, span } from '../../look/motion.js';
import { browserSeat } from './abilities.js';
import { el, fitWords } from './dom.js';
import { conversation } from './hub.js';
import { chip, home as homeScreen } from './screens.js';
import { bar } from './parts.js';
import { compose } from './compose.js';

// A suggestion is the short name of a job. This is the whole sentence that is sent for it.
export const sentences = {
  'Server status': 'Show me the server status', 'Failed services': 'Check for failed services', 'Disk space': 'What is using the disk space?', Containers: 'Check the containers',
  'Network diagnostics': 'Run network diagnostics', Certificates: 'Check when the certificates expire',
};
const AFTER = 0.06, RISE = 0.5; // Seconds between one part and the next when they come in, and how long each one takes.

export function home(app) {
  const { hub } = app, chat = () => app.go('chat');
  const field = compose(app, { onsend: chat, talk: 'full' }), top = bar(app, { seat: 0 });
  const screen = homeScreen({ onpick(text) { if (hub.say(sentences[text] ?? text).ok) chat(); } });
  screen.querySelector('.bar').replaceWith(top);
  screen.querySelector('.composer').replaceWith(field.note, field);
  const greet = screen.querySelector('.greet'), hello = greet.querySelector('p'), chips = screen.querySelector('.chips'), always = [...chips.children];
  // On a server that nothing is connected to, the first question is what there is. Later the chips of what is connected stand there.
  const what = !app.demo && chip(['spark', 'What can you do?'], (text) => { if (hub.say(text).ok) chat(); });
  let jobs = what ? [what, ...always] : always, mine = '';
  if (what) chips.prepend(what);
  const last = el('span'), again = el('button.again', { type: 'button', onclick: chat }, el('b', {}, 'Continue'), last);
  // A new phone is something to look at, so it has a line of its own in full until the person has written something.
  const who = el('span', { dir: 'auto' }), see = el('button.small', { type: 'button', onclick: () => app.go(way) }), news = el('p.news', { role: 'status', hidden: true }, who, see);
  let way = 'phones';
  /** In the first hour the same line says what is not set up yet. Later the chat asks when it needs it. */
  function lacks() {
    const { settings, last: { ring } } = hub.state, no = app.demo ? [] : [settings?.webSearch === false && 'search the web', ring?.phone === 'none' && 'ring'].filter(Boolean);
    const all = !app.demo && !no.length && hub.state.last.connections?.connections;
    return no.length ? `Beeko cannot ${no.join(' or ')} yet.` : all && !all.some(({ kind }) => ['mail', 'calendar'].includes(kind)) ? 'Your mail and calendar are not connected yet.' : '';
  }
  const site = browserSeat(app);
  chips.before(news, site, again);
  function lead() {
    if (covered) return; // Nothing changes under the eyes of someone who is leaving.
    const all = conversation(hub.state), fresh = all.slice(all.findLastIndex(({ role }) => role === 'user') + 1).findLast(({ id, phone }) => phone && id !== hub.state.own); // Only the server itself gives the name of a phone, never a reply of the AI.
    // A greeting that nobody has answered is no conversation to go on with.
    const latest = hub.state.kept.at(-1) ?? (all.some(({ role, from }) => role === 'user' || from) ? all.findLast((message) => message.text) : null);
    const says = fresh ? `A new phone can now use Beeko: ${fresh.phone}.` : latest ? '' : lacks();
    news.hidden = !says;
    if (says && who.textContent !== says) { who.textContent = says; way = fresh ? 'phones' : 'connections'; see.textContent = fresh ? 'See phones' : 'Set up'; }
    again.hidden = !latest || Boolean(fresh);
    fitWords(last, latest?.text.slice(0, 400).replace(/ ?\(https?:\/\/[^\s)]*\)/g, '').replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 20).join(' ') ?? '');
  }

  /** The box is as high as the rows of chips that the screen has room for. A chip below its edge can be neither seen nor reached. */
  function seat() {
    const { clientHeight: high, offsetTop: top } = chips;
    for (const job of jobs) { job.inert = job.offsetTop - top >= high; job.classList.toggle('away', job.inert); }
  }
  const size = new ResizeObserver(() => { seat(); lead(); });
  size.observe(chips);
  document.fonts?.ready.then(seat); // Another font makes other rows, in a box of the same size.

  let covered = false;
  /** The chips for what is connected. They come in like the others, and never while somebody leaves. */
  async function own() {
    if (!mine && !hub.state.last.connections?.connections?.length) return;
    const { ownChips, pickOwn } = await import('./home-own.js').catch(() => ({}));
    if (!ownChips) return;
    const next = ownChips(hub.state), names = String(next);
    if (covered || names === mine) return;
    mine = names;
    for (const job of jobs) if (!always.includes(job)) job.remove();
    jobs = [...next.map((one) => chip(one, (text) => pickOwn(app, text, chat))), ...(what && !next.length ? [what] : []), ...always]; chips.prepend(...jobs.slice(0, jobs.length - always.length)); seat();
    parts = [...parts.slice(0, 4), ...jobs]; all = RISE + turn(parts.length) * AFTER;
    if (since >= 0) { from = since - 4 * AFTER; draw(); }
  }
  const offs = [
    hub.follow((state) => state.settings, (settings) => {
      const person = settings?.names?.person;
      hello.textContent = person ? `Hi ${person}.` : `Hi, I'm ${app.name}.`;
    }),
    hub.watch((state, before) => { if (state === before || state.messages !== before.messages || state.kept !== before.kept || state.own !== before.own || state.settings !== before.settings || state.last.ring !== before.last.ring || state.last.connections !== before.last.connections) after(60, lead); }),
  ];
  lead();

  // ---- Coming in and going: once what was here before is gone, the words and the chips rise one after another ----
  const turn = (i) => (i < 4 ? i : 4 + (i - 4) / 3);
  let parts = [hello, greet.querySelector('h1'), news, again, ...jobs], all = RISE + turn(parts.length) * AFTER, from = 0; // from: when the chips began, for those that came later.
  let since = calm ? all : -1, away = 0;
  offs.push(onMove((dt) => { if (since < 0 || since - from >= all) return; since += dt; draw(); }));
  function draw() {
    parts.forEach((part, n) => {
      const i = turn(n), come = smooth(span(n < 4 ? since : since - from, i * AFTER, i * AFTER + RISE)), go = smooth(span(away, 0.05 * i, 0.4 + 0.05 * i)), seen = clamp(come * (1 - go));
      const y = (1 - come) * (15 + i) + go * (i < 2 ? -46 : 30 + i * 6);
      part.style.opacity = seen < 1 ? seen.toFixed(3) : '';
      part.style.transform = y && !calm ? `translateY(${y.toFixed(1)}px)` : '';
    });
  }
  own(); draw();
  offs.push(
    hub.follow(({ link }) => link, (link) => { if (link === 'online' && hub.state.abilities.includes('connect')) hub.tell({ type: 'getConnections' }); }),
    hub.watch((state, before) => { if (state.last.connections !== before.last.connections) own(); }),
  );
  return {
    el: screen, orb: screen.querySelector('.orb'),
    show() { covered = false; field.show(); lead(); own(); },
    hide() { covered = true; },
    move(at) { if (since < 0 && at > 0.45) since = 0; },
    // The chat opens over it: the words rise after Beeko, the chips sink, one after another.
    cover(at, kind) {
      const chatting = kind === 'morph';
      if (at === 1) { since = all; from = 0; } // It was covered before anybody saw it.
      // The ones of the chat stand in their place. While it leaves, a tap already counts for these.
      top.style.opacity = field.style.opacity = chatting && at > 0 ? '0' : '';
      field.note.style.visibility = chatting && at > 0 ? 'hidden' : '';
      away = chatting ? at : 0;
      draw();
    },
    remove() { size.disconnect(); offs.forEach((off) => off()); site.end(); top.end(); field.end(); },
  };
}
