// Beeko asks before it does something that matters. The cards come one after another, each in its own sheet (card-sheet.js).
// A card that was pulled away still waits. A small bar over the message field leads back to it.
import { after, calm, clamp, now, onDraw, onMove, Spring } from '../../look/motion.js';
import { el } from './dom.js';
import { icon } from './icons.js';

// No card comes up here: the person is still connecting, or the app is closed. It waits until they are in.
const early = new Set(['welcome', 'connect', 'scan', 'handshake', 'ai', 'door']);
/** Is it still the same question? The times may differ. */
const same = (a, b) => { const plain = (card) => JSON.stringify({ ...card, at: 0, expires: 0 }); return plain(a) === plain(b); };

/** How long a card still waits. The clocks of phone and computer may differ, so a card that came live is timed by when it came. */
export function createTimer({ clock = now, date = Date.now } = {}) {
  const came = new Map(); // id: when it came, on both clocks. The one of the page stands still while the phone sleeps.
  return {
    live(card) { came.set(card.id, { page: clock(), date: date() }); },
    keep(cards) { for (const id of came.keys()) if (!cards.some((card) => card.id === id)) came.delete(id); },
    /** Milliseconds, or null when nothing certain can be said. */
    left(card) {
      const whole = card.expires - card.at, start = came.get(card.id);
      const passed = start ? Math.max((clock() - start.page) * 1000, date() - start.date) : date() - card.at;
      return passed < 0 || passed > whole ? null : whole - passed;
    },
  };
}

export function cards(app) {
  const { hub, device, root } = app, column = root.querySelector('.column');
  const aside = new Set(), sending = new Set(), outcomes = new Map(), timer = createTimer(); // aside: ids of cards that were pulled away. sending: their answer is on its way
  let open = null, settled = 0, soon = null, lock = null, gone = -9; // gone: when the last one went
  device.lock().then((by) => { lock = app.prefs.get('lock') ? by : null; });
  // The sheet comes a moment after the app itself, or with the first card.
  let sheet = null, first = null, coming = null;
  const load = () => (coming ??= import('./card-sheet.js').then(async (module) => { await module.learn(); ({ offerFinger: first, cardSheet: sheet } = module); sync(); }, () => { coming = null; }));
  app.prefs.follow('lock', (on) => { if (on) device.lock().then((by) => { lock = by; }); else lock = null; });

  const bar = waitingBar(app, column, () => show(hub.state.cards.find((card) => aside.has(card.id))));
  /** Nothing else is in the way: no other sheet, and the person is in. Over the live view nothing comes by itself, because a password may be half typed there. asked: they tapped a notification for it. */
  const free = (asked = false) => { const { top } = app.places; return top && top !== 'sheet' && !early.has(top) && !app.places.bare && (asked || top !== 'live'); };

  const waits = ({ id }) => aside.has(id) || sending.has(id);

  function show(card, more) {
    if (!card || open) return;
    if (!sheet) return void load();
    if (card.serious && first(app)) return; // Once: this phone could ask for a finger. The card comes when that sheet is gone.
    aside.delete(card.id); soon?.(); soon = null;
    const mine = open = sheet(app, card, { lock, next: now() - gone < 2, left: () => timer.left(card), ...more, onleave(reason) {
      if (open !== mine) return; // Another one took its place.
      open = null; gone = now();
      if (reason === 'answered' && mine.sent === 'change') { /* The same card comes again with the new text, so nothing is settled. */ }
      else if (reason === 'answered' || reason === 'over') settled += 1;
      else if (mine.reply) deliver(card, mine.reply); // Pulled away right after the answer.
      else if (reason !== 'left' && reason !== 'gone') aside.add(card.id); // Not a no. It waits. When another page swept it away it comes again there.
      soon = after(20, () => { soon = null; sync(); keepPlace(); });
      sync();
    } });
    if (globalThis.navigator?.userActivation?.hasBeenActive !== false || device.kind !== 'web') device.buzz('medium');
    sync();
  }

  /** The sheet is gone, and the answer is still on its way. When it does not arrive, the card goes on waiting. */
  function deliver({ id }, reply) {
    sending.add(id); settled += 1;
    reply.then(({ ok, error }) => {
      sending.delete(id);
      if (!ok && hub.state.cards.some((card) => card.id === id)) { aside.add(id); settled -= 1; app.toast(`${error} ${app.name} still waits.`, { bad: true }); }
      sync();
    });
  }

  /** Brings the screen in step with the cards that are open on the computer. */
  function sync() {
    const { cards: list, link } = hub.state;
    timer.keep(list);
    for (const id of aside) if (!list.some((card) => card.id === id)) { aside.delete(id); if (outcomes.get(id) === 'expired') app.toast(`What ${app.name} asked ran out. Nothing was done.`); }
    if (!list.length && !open) settled = 0;
    if (open) {
      const { card } = open, fresh = list.find((item) => item.id === card.id), outcome = outcomes.get(card.id);
      if (fresh && !same(fresh, card)) { const old = open; open = null; old.close('changed'); show(fresh, { changed: true }); } else if (fresh) open.count(settled + 1, settled + 1 + list.filter((item) => item !== fresh && !waits(item)).length);
      else if (link === 'none') open.close('left');
      else if (open.telling && (!outcome || outcome === 'no')) { /* It is refused already. The sheet goes when the reason is there. */ }
      else if (open.sent && (outcome === open.sent || !outcome)) open.done();
      else open.over(outcome);
    } else if (!soon && free()) show(list.find((card) => !waits(card)));
    const left = bar.set(open || !free() ? [] : list.filter((card) => aside.has(card.id)));
    if (left && !open) keepPlace();
  }

  // The sheet gives the focus back to what had it before. The bar may be gone by then, and then the keys and a screen reader would start at the top of the page.
  let keys = false; // A real keyboard is in use. The one on the screen only writes in fields.
  addEventListener('keydown', ({ key, target }) => { if (key === 'Escape' || !target.closest('input, textarea')) keys = true; }, true);
  addEventListener('pointerdown', () => { keys = false; }, true);
  function keepPlace() {
    const { activeElement: now, body } = document, here = column.querySelector('.place:not([inert])');
    if (open || !here || (now && now !== body && !now.closest('[inert]')) || bar.focus()) return;
    const field = here.querySelector('.composer textarea'), quiet = here.querySelector('[role=log], h1, h2') ?? here;
    const next = field && (keys || matchMedia('(pointer: fine)').matches) ? field : quiet; // On a phone the field would open the keyboard on the screen.
    if (next.tabIndex < 0) next.tabIndex = -1;
    next.focus({ preventScroll: true });
  }

  let due = false;
  /** A moment later, because the outcome arrives right after the list has changed. */
  const later = () => { if (due) return; due = true; queueMicrotask(() => { due = false; sync(); }); };
  hub.hear('ask', ({ card }) => timer.live(card));
  hub.hear('asked', ({ id, outcome }) => { outcomes.set(id, outcome); if (outcomes.size > 60) outcomes.delete(outcomes.keys().next().value); });
  hub.follow((state) => state.cards, later);
  // Another place is on top. A new first place takes the sheet away without a word, and then the card comes again there.
  new MutationObserver(() => { if (open && app.places.top !== 'sheet' && !open.gone) { open.close('left'); open = null; } sync(); }).observe(root, { attributes: true, attributeFilter: ['data-place'] });

  return { load, free: () => free(), show: (id) => { const card = hub.state.cards.find((item) => item.id === id); if (card && !open && free(true)) show(card); }, get waiting() { return hub.state.cards.length; } };
}

/** The way back to a card that was pulled away. It stands over the message field, and at the bottom of a page without one. */
function waitingBar(app, column, onopen) {
  const head = el('b'), text = el('span'), button = el('button.card-bar', { type: 'button', onclick: () => onopen() }, el('i.card-lamp', { 'aria-hidden': 'true' }), el('span.words', {}, head, text), el('i.card-up', { 'aria-hidden': 'true' }, icon('next', 20)));
  const at = new Spring(0, { time: 0.5, bounce: 0.2 });
  let foot = null, painted = -1;
  column.append(button);
  button.inert = true;
  onMove((dt) => { if (calm) at.jump(at.to); else at.move(dt); });
  onDraw(() => {
    if (at.still && at.to === 0 && painted === 0) return;
    painted = at.still ? at.to : at.value;
    const field = column.querySelector('.place:not([inert]) .composer'), under = field ? column.getBoundingClientRect().bottom - field.getBoundingClientRect().top + 8 : null;
    if (under !== foot) { foot = under; button.style.bottom = under === null ? '' : `${under.toFixed(1)}px`; }
    button.style.opacity = clamp(at.value * 1.6 - 0.2).toFixed(3);
    button.style.transform = `translateY(${((1 - at.value) * 62).toFixed(1)}px) scale(${(0.9 + 0.1 * at.value).toFixed(3)})`;
    button.style.visibility = at.to || at.value > 0.02 ? 'visible' : 'hidden';
  });
  return {
    /** False when it is not there. */
    focus() { if (at.to) button.focus({ preventScroll: true }); return at.to === 1; },
    /** Returns true when the focus was on it and it goes. */
    set(list) {
      const on = list.length > 0, [first] = list;
      if (on) {
        head.textContent = list.length > 1 ? `${list.length} things wait for you` : first.kind === 'question' ? `${app.name} waits for your answer` : `${app.name} waits for your yes or no`;
        text.textContent = first.title;
      }
      if (on === (at.to === 1)) return false;
      const had = document.activeElement === button;
      at.to = on ? 1 : 0; button.inert = !on;
      if (on) button.style.visibility = 'visible'; // At once, because only what can be seen takes the focus.
      room(on);
      return had && !on;
    },
  };
  /** The list above makes room, and stays at its end when it was there. */
  function room(on) {
    const list = column.querySelector('.place .chat .scroll'), low = list && list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    app.root.classList.toggle('holding', on);
    if (low) list.scrollTop = list.scrollHeight;
  }
}
