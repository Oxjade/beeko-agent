// The place "At work": one reply, seen from the inside. Which sign has its turn, where Beeko is working, and what was done.
// What is shown is decided in work-state.js. Here it only gets its shape, and nothing moves unless the state says that it happens.
import { after, calm, now, onMove, smooth, span } from '../../look/motion.js';
import { thinkingSphere } from '../../look/spheres.js';
import { heard, loadCard, mark, planCard, spentOn, tied } from './chat-steps.js';
import { browserSeat } from './abilities.js';
import { reasonOf } from './away.js';
import { el } from './dom.js';
import { follow } from './follow.js';
import { icon } from './icons.js';
import { bar, group, row } from './parts.js';
import { round } from './screens.js';
import { listCard, standing, travel } from './work-card.js';
import { jobOf, plainWords, shorten, workOf } from './work-state.js';

// The blocks set out for a thing when it has been wanted for a moment, and stay with it for a moment. So quick steps do not make them flicker, and what is over already is left out.
const SOON = 0.35, SOON_BRAIN = 0.9, STAY = 0.45, TRIP = 1.35; // Seconds. A trip takes no longer than this.
const LIST = 190, LAP = 40, ROOM = 150, SMALL = 96; // Heights: a card without a plan, how far it stands in front of the picture, and the least room of the picture, smaller on a low screen with an answer or a question below it.
const KINDS = { remembers: 1, plans: 2, does: 3, checks: 4 }, STARTS = [0, 0.6, 1.4, 0.3];
const HEADS = { remembers: 'What you told me that also comes up here', plans: 'My plan', does: 'What I did', checks: 'How I checked it' };

/** One of the four signs: a button that opens what is behind it. */
function wayOf(key, onclick) {
  const ball = thinkingSphere(KINDS[key], { size: 36, start: STARTS[KINDS[key] - 1] }), tick = el('i.tick', { 'aria-hidden': 'true' }), count = el('small'), word = el('b');
  const button = el('button.way', { type: 'button', 'aria-expanded': 'false', onclick }, el('span.ball', {}, ball, tick), el('span.name', { 'aria-hidden': 'true' }, word, count));
  let state = '', stop = null;
  const run = (on) => ball.run?.(on);
  run(false);
  return {
    el: button,
    show(sign, first) {
      word.textContent = sign.word; count.textContent = sign.count || '';
      button.setAttribute('aria-label', sign.say);
      if (sign.state === state) return;
      const before = state;
      state = button.dataset.state = sign.state;
      stop?.(); stop = null;
      const shape = { done: 'check', stopped: 'stop', failed: 'close', part: 'part', unsure: 'maybe' }[state]; // What only comes up here is bright, without a mark.
      if (shape) { tick.replaceChildren(icon(shape, 16)); tick.querySelector('path').setAttribute('pathLength', '1'); }
      tick.classList.toggle('on', Boolean(shape)); tick.classList.toggle('still', first);
      // What has just happened moves a moment longer, while its check is drawn.
      if (state === 'now' || (state === 'done' && !first && ['now', 'not', 'wait', 'pause'].includes(before))) run(true); else run(false);
      if (state === 'done' && !first) stop = after(1100, () => run(false));
    },
    open(on) { button.setAttribute('aria-expanded', String(on)); },
    end() { stop?.(); ball.remove(); },
  };
}

/** A line of words that changes: the old one goes up, the new one comes from below. When much happens at once, only the newest is shown.
 *  Two pieces of news that belong together come one after the other, like an answer and what follows, so a word is not said before a breath has passed. An end is said at once. */
function saying(kind, props) {
  const box = el(kind, props), tall = follow(box, { time: 0.4 });
  let text = '', since = -9, turning = null, wanted = '';
  return { el: box, end() { turning?.(); tall.end(); }, show(news, urgent) {
    wanted = news;
    const left = text && !urgent ? Math.max(0.09, 0.6 - (now() - since)) : 0;
    if (left) { turning ??= after(left * 1000, () => { turning = null; say(); }); return; }
    turning?.(); turning = null;
    say();
  } };
  function say() {
    if (wanted === text) return;
    const first = !text;
    text = wanted; since = now();
    const change = () => {
      for (const old of box.children) if (!old.classList.contains('old')) { old.classList.add('old'); after(calm ? 200 : 260, () => old.remove()); }
      box.append(el('span', { dir: 'auto' }, tied(text)));
    };
    if (first) change(); else tall.change(change);
  }
}

export function work(app, { id, from } = {}) {
  const { hub } = app, known = () => hub.state.messages.find((message) => message.id === id);
  id ??= hub.state.reply ?? hub.state.messages.findLast((message) => message.plan?.length || message.steps?.length)?.id ?? hub.state.messages.findLast((message) => message.role === 'assistant')?.id;

  const stop = round('stop', 'Stop', () => { if (!hub.stop()) app.toast(reasonOf(hub.state), { bad: true }); }), top = bar(app, { ends: [round('back', 'Back', () => app.back()), stop] });
  const title = el('h1', { dir: 'auto', tabindex: '-1' }), line = saying('p.line', { role: 'status' });
  const ways = Object.keys(KINDS).map((key) => [key, wayOf(key, () => toggle(key))]), room = el('div.world', { role: 'img' });
  const slot = el('div.slot-card'), answer = el('button.answer', { type: 'button', hidden: true, onclick: () => (from ? app.back() : app.go('chat')) }, el('span', { dir: 'auto' }), icon('next', 18));
  const details = el('div.details'), site = browserSeat(app), desk = el('div.desk', {}, site, slot, answer), signs = el('div.ways', { role: 'group', 'aria-label': 'How I work' }, ways.map(([, way]) => way.el));
  const scroll = el('div.scroll', {}, title, signs, details, line.el, room, desk);
  const screen = el('section.screen.work', { 'aria-label': 'At work' }, top, scroll);

  let picture = null, last = null, watched = false, opened = '', shown = '', card = null, path = null, at = 0, gone = false;
  const offs = [];

  // ---- The card ----
  let ready = false, taken = false, tall = null; // taken: whoever tapped again at once has a new place, and the card is there. tall: the card is as high as what is on it, and gets there without a jump.
  const cardIn = () => slot.querySelector('.bk-steps-card');
  function give(kind, make) {
    if (card?.kind === kind) return;
    card?.end(); tall?.end();
    card = make && { kind, ...make() };
    slot.replaceChildren(...(card ? [card.el] : []));
    card?.el.classList.toggle('fresh', at === 1);
    card?.el.querySelector('.bk-steps')?.classList.add('bk-compact');
    tall = path = null;
  }
  const newPlan = (message) => { const { el: node, show, end } = planCard(message, { spent: spentOn(message) }).lend(); return { el: node, show, end }; };
  function showCard(work) {
    if (taken) return;
    const { card: next, verb, ended, well, away } = work, message = known(), from = cardIn()?.getBoundingClientRect().height, old = cardIn();
    // The card that counts is for a plan at work, and it stays when that ends. What was over before is told by the other one.
    if (!next) give('', null);
    else if (!next.plan || (ended && card?.kind !== 'plan')) { give('list', listCard); card.show(next, { verb, well, away }); }
    else if (ready || card?.kind === 'plan') { give('plan', () => newPlan(message)); card.show(message, verb, { over: Boolean(ended), away, done: tied(next.title) }); }
    // On the way here the travel does it.
    if (path?.flies) return void path.changed();
    const box = cardIn();
    if (box !== old) { tall?.end(); tall = box && follow(box); }
    if (from && at === 1) tall?.glide(from);
  }

  // ---- Details, directly below the signs ----
  const drawer = follow(details, { time: 0.5 });
  function toggle(key) {
    opened = opened === key ? '' : key;
    detail();
  }
  function detail() {
    for (const [key, way] of ways) way.open(key === opened);
    const sign = last.signs.find((item) => item.key === opened), told = sign ? JSON.stringify([sign.key, sign.why, sign.lines]) : '';
    if (told === shown) return;
    const same = shown && sign && shown.startsWith(JSON.stringify([sign.key]).slice(0, -1));
    shown = told;
    if (!sign) { details.inert = true; return void drawer.glide(drawer.height(), 0, () => { if (!shown) details.replaceChildren(); }); }
    details.inert = false;
    const why = sign.why && row({ title: sign.why }), lines = sign.lines.map(({ id: fact, text, state, note }) => row({ title: [tied(text), heard({ text, state }) && el('span.said', {}, heard({ text, state }))], text: note, end: state && mark(state), onclick: fact && (() => app.go('memory', { fact })) }));
    const panel = group({ title: HEADS[sign.key] }, why, ...lines, sign.more && row({ title: 'See what I remember', onclick: () => app.go('memory') }));
    panel.classList.toggle('fresh', !same);
    drawer.change(() => details.replaceChildren(panel));
  }

  // ---- The blocks ----
  const area = () => (app.places.wide ? app.root.querySelector('.side') : room).getBoundingClientRect();
  let wanted = '', asked = 0, left = -9, came = 0, chase = null;
  function setOut() { chase?.(); chase = null; picture.thing = wanted; left = now(); came = 0; picture.to(wanted); }
  function build(thing, urgent) {
    if (thing !== wanted) { wanted = thing; asked = now(); }
    if (picture.thing === wanted) { chase?.(); chase = null; return; }
    if (urgent) return void setOut();
    chase ??= onMove(() => {
      if (!came && (picture.there() || now() - left > TRIP)) came = Math.min(now(), left + TRIP);
      if (came && now() - came > STAY && now() - asked > (wanted === 'brain' ? SOON_BRAIN : SOON)) setOut();
    });
  }
  function showWorld(work, before) {
    room.setAttribute('aria-label', work.image);
    if (!picture) return;
    if (!work.away) build(work.world, ['stopped', 'error'].includes(work.ended));
    picture.dark(work.waiting || work.away);
    picture.awake(work.live && !work.waiting && !work.away);
    if (before?.live && work.well) picture.pulse();
  }
  async function loadWorld() {
    if (!app.stage) return;
    const { world } = await import('./work-world.js');
    if (gone) return;
    picture = world(app.stage, { box: area, wide: () => app.places.wide, at: last.world, top: () => (app.places.wide ? -999 : scroll.getBoundingClientRect().top), card: () => (app.places.wide ? null : cardIn()?.getBoundingClientRect() ?? null) });
    picture.thing = wanted = last.world; left = now();
    showWorld(last, null);
  }
  /** The picture gets the room that the words and the card leave. It changes when a plan or the answer comes, not with every line. */
  let spare = '';
  const below = (box) => parseFloat(getComputedStyle(box).paddingBottom) || 0; // Kept free: the end of the page, and the note that Beeko waits.
  function share() {
    if (!app.stage || app.places.wide || !scroll.clientHeight || (at < 1 && spare)) return;
    const box = cardIn(), much = scroll.clientHeight - (signs.getBoundingClientRect().bottom - scroll.getBoundingClientRect().top + scroll.scrollTop) - below(scroll) - below(desk) + LAP - 11 - parseFloat(getComputedStyle(line.el).lineHeight);
    const used = (box ? Math.max(card.kind === 'list' ? LIST : 0, box.scrollHeight) : 0) + (answer.hidden ? 0 : answer.offsetHeight + 12), next = `${Math.round(Math.max(innerHeight < 600 && (below(desk) || (last?.ended && !answer.hidden)) ? SMALL : ROOM, Math.min(460, much - used)))}px`;
    if (next === spare) return;
    room.style.height = spare = next;
  }
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((all) => { if (!last || gone) return; if (all.some(({ target }) => target === scroll)) { cut = ''; words(known()); } share(); });

  // ---- The answer ----
  // It can be read as soon as it is being written, and then it stays.
  let spoken = false, cut = '';
  function words(message) {
    spoken ||= Boolean(last.ended || message.check || last.verb === 'writing');
    const text = spoken ? plainWords(message.text) : '', box = answer.firstElementChild;
    answer.hidden = !text;
    if (!text || (cut && text.startsWith(cut))) return;
    const fits = (part) => { box.textContent = part; return box.scrollHeight <= box.clientHeight + 1; }, short = shorten(text, fits);
    box.textContent = short; cut = short === text ? '' : text;
  }

  // ---- Everything together ----
  function show() {
    const message = known();
    if (!message) { if (last && !gone) app.back(); return; }
    const { reply, status, cards, messages, last: { browserLive: web } } = hub.state, before = last;
    watched ||= reply === id;
    last = workOf(message, { live: reply === id, watched, status, asking: cards.find((item) => item.messageId === id) ?? (web?.state === 'asks' || (web?.state === 'open' && !web.by) ? { kind: 'browser' } : undefined), name: app.name, server: hub.state.hubName, away: app.away.now });
    title.textContent = jobOf(messages, id) || 'At work'; title.classList.toggle('long', title.textContent.length > 38);
    ways.forEach(([, way], i) => way.show(last.signs[i], !before));
    line.show(last.line, Boolean(last.ended) || last.away);
    screen.dataset.now = last.ended ?? (last.away ? 'away' : last.waiting ? 'waiting' : 'live');
    words(message);
    showCard(last);
    const idle = !last.live || last.away;
    stop.classList.toggle('away', idle); stop.inert = idle;
    share();
    if (opened) detail();
    showWorld(last, before);
  }
  offs.push(
    hub.watch((state, before) => { if (state === before || state.messages !== before.messages || state.status !== before.status || state.cards !== before.cards || state.reply !== before.reply || state.last !== before.last) show(); }), app.away.follow(() => { if (last) show(); }),
    line.end, drawer.end, () => chase?.(), () => sizes?.disconnect(),
  );
  if (last) loadWorld();
  sizes?.observe(scroll); sizes?.observe(desk);
  loadCard().then(() => { ready = true; if (!gone && last) showCard(last); }, () => {});

  const late = [title, ...ways.map(([, way]) => way.el), line.el, answer, details];
  /** The first moment: the card is still in the chat, so it can be seen from where it comes. */
  function leaveChat() {
    if (!from) return;
    const lent = card?.kind !== 'list' && last?.card?.plan && from.lend(calm, () => { taken = true; from.lent = null; path?.end(); tall?.end(); card?.el.querySelector('.bk-steps')?.classList.remove('bk-compact'); path = tall = card = null; }, standing);
    let there = { box: from.box() };
    if (lent) {
      there = standing(lent.el);
      if (lent.was) there.off = { x: lent.was.box.left - there.box.left, y: lent.was.box.top - there.box.top, h: lent.was.box.height - there.box.height, parts: lent.was.parts };
      card?.end(); tall?.end();
      card = { kind: 'plan', ...lent }; slot.replaceChildren(lent.el); lent.el.querySelector('.bk-steps').classList.add('bk-compact');
      tall = follow(cardIn());
      showCard(last); spare = ''; share();
    }
    path = !calm && slot.firstElementChild && travel(slot.firstElementChild, there);
    from.lent = lent; from.there = there;
  }
  /** The chat may have moved on in the meantime, so the way back leads to where the card belongs now. */
  const spot = () => (from.lent && from.has() ? { ...from.there, off: null, box: from.box() } : { box: from.box() });
  let begun = false, home = false;
  return {
    el: screen, near: true, about: id, orb: top.querySelector('.spark'), focus: title,
    move(next) {
      // The picture has its room at once, because where the card belongs is measured now.
      if (!begun) { begun = true; room.style.transition = 'none'; share(); if (next < 1) leaveChat(); void room.offsetHeight; room.style.transition = ''; }
      at = next;
      const v = home ? smooth(span(at, 0.2, 1)) : smooth(span(at, 0.42, 0.96));
      late.forEach((part, i) => { const k = smooth(span(at, 0.36 + 0.025 * Math.min(i, 6), 0.84 + 0.025 * Math.min(i, 6))); part.style.opacity = k < 1 ? k.toFixed(3) : ''; part.style.translate = k < 1 && !calm ? `0 ${((1 - k) * 18).toFixed(1)}px` : ''; });
      picture?.cover(1 - v, home);
      for (const end of [top.firstElementChild, stop]) end.style.opacity = at < 1 ? smooth(span(at, 0.25, 0.75)).toFixed(3) : '';
      if (!calm) { path ??= at < 1 && from && slot.firstElementChild ? travel(slot.firstElementChild, { box: from.box() }) : null; if (home && from) path?.aim(spot()); const left = path?.draw(at); if (left) (tall ??= follow(cardIn())).glide(left.from, undefined, undefined, left.speed); }
      if (at === 1) share();
    },
    cover(v) { picture?.below(v); },
    closing() {
      gone = home = true;
      if (!from || calm || !slot.firstElementChild) return;
      const high = cardIn()?.getBoundingClientRect().height;
      room.style.height = `${room.offsetHeight}px`; room.style.transition = 'none'; tall?.end(); // From here on nothing moves but the card.
      path ??= travel(slot.firstElementChild, spot());
      path.back(spot(), high);
    },
    remove() {
      gone = true;
      for (const off of offs) off();
      picture?.remove(); site.end(); top.end(); tall?.end();
      for (const [, way] of ways) way.end();
      const node = card?.el;
      path?.end?.();
      node?.querySelector('.bk-steps')?.classList.remove('bk-compact');
      if (!(from?.lent && card?.kind === 'plan' && from.back())) card?.end();
    },
  };
}
