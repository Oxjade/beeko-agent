// The conversation. Only the messages in and around the picture are on the page, so a chat of a thousand stays as light as one of ten.
import { smooth, span } from '../../look/motion.js';
import { browserSeat } from './abilities.js';
import { el } from './dom.js';
import { reader } from './chat-aloud.js';
import { glide } from './chat-glide.js';
import { beekoLine, yourLine } from './chat-line.js';
import { loadCard } from './chat-steps.js';
import { compose } from './compose.js';
import { conversation } from './hub.js';
import { icon } from './icons.js';
import { bar, button, when } from './parts.js';

const FEW = 40, MANY = 90, PAGE = 16; // Messages on the page: at first, at most while you are at the end, and more with each look further up.
const NEAR_TOP = 900;                 // Pixels from the first message at which older ones are fetched.
const PAUSE = 3 * 3_600_000;          // After such a break the time stands between two messages.

/** The time above a message, or nothing when it follows closely. */
export function dayOf(message, before, now = Date.now()) {
  if (!message.at) return '';
  if (!before) return now - message.at > 600_000 ? when(message.at, { now }) : '';
  const newDay = new Date(message.at).toDateString() !== new Date(before.at).toDateString();
  return message.at - before.at > PAUSE || (newDay && message.at - before.at > PAUSE / 6) ? when(message.at, { now }) : '';
}
/** The message that can still be answered with "Try again" and the like: Beeko's last one, when nothing came after it. */
export const lastOf = (all) => (all.at(-1)?.role === 'assistant' ? all.at(-1).id : null);

/** What the person asked for with this reply. Nobody asked for a message that came by itself, and saying the words before it once more would do something else. */
export const askedFor = (all, { id, from }) => (from ? undefined : all.slice(0, all.findIndex((item) => item.id === id)).findLast((item) => item.role === 'user')?.text);

/** The reply that can still be carried on: the last one that was cut off, until the person has asked for the rest. Other words may have come
 *  since, because whoever writes while the computer is away does not mean "forget the rest". */
export function cutOf(all) {
  const at = all.findLastIndex((message) => message.role === 'assistant' && message.cut && !message.status);
  return at < 0 || all.slice(at + 1).some((message) => message.role === 'user' && /^Continue\b/.test(message.text)) ? null : all[at].id;
}

const KEYS = ['steps', 'plan', 'files', 'status', 'error', 'cut', 'state', 'from', 'outside', 'used', 'check'];
const onlyWords = (a, b) => KEYS.every((key) => a[key] === b[key]);

export function chat(app) {
  const { hub } = app;
  const top = bar(app, { onwho: () => app.go('home') }), site = browserSeat(app), field = compose(app, { talk: 'panel' });
  const inner = el('div.lines'), list = el('div.scroll', { role: 'log', 'aria-label': 'Conversation', 'aria-live': 'off', tabindex: '0' }, inner);
  const move = glide(list, inner), lines = new Map(), context = new Map(); // context: what an old line was drawn with
  const number = el('b'), down = el('button.down', { type: 'button', onclick: () => { move.toEnd(); newer(); } }, icon('down', 22), number);
  const nothing = el('div.nothing', { hidden: true }), box = el('div.talk-box', {}, list, nothing, down);
  let first = null, loading = false, seen = null, shownChanges = new Map();
  down.inert = true;

  const onread = (id, on) => lines.get(id)?.reading?.(on), none = () => {};
  let read = app.demo ? { toggle: none, hear: none, end: none } : reader(app, { onread });
  if (app.demo) import('./talk-demo.js').then(({ demoReader }) => { read = demoReader(app, { onread }); }).catch(none); // The demo has only Beeko's own voice.
  const talk = {
    app, move, get reader() { return read; },
    say(text, about) { const sent = hub.say(text, about); if (!sent.ok) app.toast(sent.error, { bad: true }); },
    fill(text) { field.fill(app.draft ? `${text}\n${app.draft}` : text); },
    before: (message) => askedFor(hub.state.messages, message),
    /** The same once more: the words of the person, or the run of a schedule. */
    async again({ from, ...message }) { if (!from) return this.say(this.before(message)); const { ok, error } = await hub.runJob(from.job); if (!ok) app.toast(error, { bad: true }); },
    follow: (address, more) => followLink(app, address, more),
    settled() {},
  };

  // ---- Which messages are on the page ----
  function range(all) {
    let from = first === null ? -1 : all.findIndex((message) => message.id === first);
    if (from < 0) from = Math.max(0, all.length - FEW);
    if (move.atEnd && all.length - from > MANY) from = all.length - FEW;
    return from;
  }
  function render(state, before = state) {
    const all = conversation(state), from = range(all), fresh = all.length && state.messages !== before.messages, last = state.busy ? null : lastOf(all), rest = cutOf(all);
    const known = new Set(), jobs = [];
    first = from > 0 || state.more ? all[from]?.id ?? null : null;
    let calls = false; // Does anything but the words of a reply change?
    if (state.changes !== before.changes) for (const change of state.changes) if (!shownChanges.has(change)) shownChanges.set(change, state.reply ?? all.findLast((message) => message.role === 'assistant')?.id);
    for (let i = from; i < all.length; i++) {
      const message = all[i], { id } = message, old = lines.get(id), live = id === state.reply;
      known.add(id);
      const changes = state.changes.filter((change) => !change.mine && change.undo && placeOf(change, all) === id);
      const now = { live, last: id === last, rest: id === rest, day: dayOf(message, all[i - 1]), status: live ? state.status : null, away: live && app.away.now, changes: changes.length };
      const was = context.get(id), same = was && was.live === live && was.last === now.last && was.rest === now.rest && was.day === now.day && was.status === now.status && was.away === now.away && was.changes === now.changes;
      if (old && old.message === message && same) continue;
      if (!old || !same || !onlyWords(old.message, message)) calls = true;
      context.set(id, now);
      jobs.push(() => {
        let line = lines.get(id);
        if (!line) { line = message.role === 'user' ? yourLine(talk, message) : beekoLine(talk, message, { live, day: now.day }); lines.set(id, line); }
        line.update(message, { ...now, changes });
        return line;
      });
    }
    const gone = [...lines.keys()].filter((id) => !known.has(id));
    const apply = () => {
      for (const id of gone) { const line = lines.get(id); lines.delete(id); context.delete(id); line.el.remove(); line.end(); }
      for (const job of jobs) job();
      let place = inner.firstElementChild;
      for (let i = from; i < all.length; i++) { const node = lines.get(all[i].id).el; if (node === place) place = place.nextElementSibling; else inner.insertBefore(node, place); }
    };
    if (calls || gone.length) move.change(apply); else if (jobs.length) apply();
    if (fresh) aloud(state, before);
    if (calls || gone.length || state === before || state.loaded !== before.loaded || state.link !== before.link) { blank(state, all); newer(); }
  }
  /** Beeko's own changes stand below the reply they were made in. */
  function placeOf(change, all) {
    if (!shownChanges.has(change)) shownChanges.set(change, all.findLast((message) => message.role === 'assistant' && message.at <= change.at)?.id);
    return shownChanges.get(change);
  }

  // ---- Reading aloud ----
  function aloud(state, before) {
    const { reply, messages } = state;
    if (messages.at(-1)?.role === 'user' && messages.length > before.messages.length) read.end();
    const message = messages.find((item) => item.id === (reply ?? before.reply));
    if (message && (reply || !message.status)) { if (message.text) read.hear(message, !reply || Boolean(message.check)); return; } // Once it is being checked, all words are there.
    const own = messages.at(-1);
    if (before.loaded && before.link === 'online' && own?.role === 'assistant' && own.text && !before.messages.some((item) => item.id === own.id)) read.hear(own, true);
  }

  // ---- Nothing yet ----
  function blank(state, all) {
    const mute = state.loaded && !state.settings?.ready && !app.demo; // Without an AI there is nobody to talk to. Everything on the first screen works without one.
    const text = all.length ? '' : mute ? 'What breaks and what works again stands here too. To talk to me as well, choose the AI I should think with.' : state.loaded ? 'Nothing here yet. Tell me what you need done.' : '';
    field.hidden = Boolean(mute);
    nothing.hidden = !text;
    if (!text || nothing.dataset.text === text) return;
    nothing.dataset.text = text;
    nothing.replaceChildren(el('p', {}, text), mute ? button('Choose an AI', () => app.go('ai'), 'small') : state.loaded ? button('What can you do?', () => talk.say('What can you do?'), 'small') : '');
  }

  // ---- Older ones above, newer ones below ----
  async function older() {
    const all = conversation(hub.state), from = range(all);
    if (list.scrollHeight - list.clientHeight + list.scrollTop > NEAR_TOP || loading) return;
    if (from > 0) { first = all[Math.max(0, from - PAGE)].id; render(hub.state); return; }
    if (!hub.state.more) return;
    loading = true;
    list.classList.add('fetching');
    const had = all[0]?.id, result = await hub.older();
    loading = false;
    list.classList.remove('fetching');
    if (!result.ok) return;
    const now = conversation(hub.state), at = now.findIndex((message) => message.id === had);
    first = now[Math.max(0, at - PAGE)]?.id ?? null;
    render(hub.state);
  }
  let away = false, count = -1;
  function newer() {
    const far = !move.atEnd && list.scrollTop < -160, all = conversation(hub.state);
    if (!far) seen = all.at(-1)?.id;
    const since = far ? all.slice(all.findIndex((message) => message.id === seen) + 1).filter((message) => message.role === 'assistant').length : 0;
    if (far !== away) { away = far; down.classList.toggle('here', far); down.inert = !far; }
    if (since === count) return;
    count = since;
    if (since || !far) number.textContent = since > 9 ? '9+' : since || '';
    down.setAttribute('aria-label', since ? `Go to the newest message. ${since} new` : 'Go to the newest message');
  }
  list.addEventListener('scroll', () => { newer(); older(); }, { passive: true });

  let mine = hub.state.kept.at(-1)?.id;
  const off = hub.watch((state, before) => {
    const own = state.kept.at(-1)?.id;
    if (own && own !== mine) { mine = own; read.end(); if (!move.atEnd) move.toEnd(); } // What you send is always seen.
    if (state === before || state.messages !== before.messages || state.kept !== before.kept || state.link !== before.link || state.status !== before.status || state.busy !== before.busy || state.changes !== before.changes || state.loaded !== before.loaded) render(state, before);
  });
  const offAway = app.away.follow(() => render(hub.state));
  move.on = true;
  let over = false;
  loadCard().then(() => { if (over || !context.delete(hub.state.reply)) return; render(hub.state); }, () => {}); // Without it a plan is shown as single steps. One that came earlier is drawn again.
  import('./work.js').catch(() => {}); // The way there starts at once.
  return {
    el: el('section.screen.chat', { 'aria-label': 'Chat' }, top, box, site, field.note, field),
    show() { field.show(); newer(); older(); },
    /** Where the keyboard goes on after a place about one reply, when what it came from is not there any more. After a card, cards.js looks for a place. */
    seat: ({ about }) => (about ? lines.get(about)?.seat?.() ?? list : null),
    // The card grows into the place "At work". Everything else here makes room for it.
    cover(at, kind) { const v = kind === 'grow' ? 1 - smooth(span(at, 0, 0.42)) : 1; for (const part of [top, box, site, field.note, field]) part.style.opacity = v < 1 ? v.toFixed(3) : ''; },
    remove() { over = true; off(); offAway(); read.end(); move.stop(); for (const line of lines.values()) line.end(); site.end(); top.end(); field.end(); },
  };
}

/** A link of a page Beeko has read, or one whose words name another site, is shown in full before it opens. So is every link of a reply that is not over. */
function followLink(app, address, { outside, live, lies, ...more }) {
  const go = () => window.open(address, '_blank', 'noopener,noreferrer');
  if (!outside && !live && !lies) return void go();
  import('./chat-follow.js').then(({ askLink }) => askLink(app, address, { lies, live: live && !outside, ...more }, go));
}
