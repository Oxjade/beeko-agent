// The small size of a spoken conversation: the panel from look/voice.js, hanging from the pill where Beeko sits.
// Beeko itself flies from the pill into the panel and is the face there, so there is never more than one.
import { after, calm, clamp, mix, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';
import { voicePanel } from '../../look/voice.js';
import { el } from './dom.js';
import { drag } from './places.js';
import { wordsLine } from './talk-words.js';
import { below } from './turns.js';

// The panel's own measures, in its units: the edge it falls from, where it comes to rest, its size, and the row with the speed.
const EDGE = 35, TOP = 46, WIDE = 262, TALL = 142, ROW = 58;

/** on: { tap, mute(muted), captions(on), speed(v), close, settings } and pull: { start, move(dy), end(dy, vy) } for the finger that makes it large. */
export function panelView(app, { on, pull, large }) {
  const { places, prefs, orb, root } = app, column = root.querySelector('.column');
  const panel = voicePanel({ name: app.name, captions: prefs.get('captions'), on: { close: on.close, mute: on.mute, captions: on.captions, speed: on.speed } });
  const $ = (query) => panel.el.querySelector(query), mic = $('[data-key=mute]'), gear = $('[data-key=settings]'), skin = $('.bk-panel-skin');
  const tap = el('button.voice-tap', { type: 'button', onclick: on.tap }), grip = el('button.voice-grip', { type: 'button', 'aria-label': 'Make it large', onclick: large }, el('i'));
  const words = wordsLine('p.voice-words'), note = el('p.voice-hint', { 'aria-live': 'polite' }), fix = el('button.small', { type: 'button', hidden: true, onclick: () => app.device.openSettings?.() }, 'Open settings');
  const strip = el('div.voice-strip', {}, words.el, note, fix), veil = el('div.voice-veil', { 'aria-hidden': 'true' });
  const spot = el('i.voice-spot', { 'aria-hidden': 'true' }); // The seat of Beeko in the panel.
  const layer = el('div.voice-layer', {}, veil, spot, panel.el, strip);
  $('.bk-panel-pill').append(tap); $('.bk-panel-body').prepend(el('i.voice-hand', { 'aria-hidden': 'true' })); $('.bk-panel-body').append(grip);
  [...panel.el.querySelectorAll('.bk-panel-speed button')].find((button, i) => [0.8, 1, 1.3][i] === prefs.get('speed'))?.click();
  column.append(layer);

  const seat = new Spring(1, { time: 0.42 }), more = new Spring(0, { time: 0.5, bounce: 0.18 }), text = new Spring(0, { time: 0.34 }), low = new Spring(0, { time: 0.3 }); // low: how tall the words below it are.
  let unit = 1, hang = 27, frame = { left: 0, top: 0, width: 390, height: 844 }, held, giveBack = null, turn = 0, fade = 1, alone = false, seated = null, drawn = 1, used = false, cut = false, landed = false, floor = Infinity; // floor: where the message field begins, from the top of the veil.

  /** With large letters the words for the speed are made to fit. */
  gear.addEventListener('click', () => {
    const range = document.createRange(), row = $('.bk-panel-speed');
    row.style.setProperty('--fit', 1);
    const over = Math.max(...[...row.querySelectorAll('button')].map((button) => { range.selectNodeContents(button); return range.getBoundingClientRect().width / (button.getBoundingClientRect().width - 10); }));
    if (over > 1) row.style.setProperty('--fit', (1 / over).toFixed(3));
  });
  /** Finds the pill it hangs from. */
  function measure() {
    const bars = [...column.querySelectorAll('.place .who')], pill = bars.findLast((node) => node.offsetHeight), box = column.getBoundingClientRect();
    frame = { left: box.left, top: box.top, width: box.width, height: box.height };
    unit = Math.min(1, (box.width - 24) / WIDE);
    hang = (pill ? pill.getBoundingClientRect().bottom - box.top : 62) - EDGE * unit;
    const field = column.querySelector('.place:not([inert]) .composer')?.getBoundingClientRect();
    floor = field?.height ? field.top - box.top - hang - EDGE * unit : Infinity;
    layer.style.setProperty('--unit', `${unit}px`); layer.style.setProperty('--hang', `${hang.toFixed(1)}px`);
  }
  const size = new ResizeObserver(() => { measure(); if (panel.opened && fade === 1 && places.wide !== alone) arrive(); }), tall = new ResizeObserver(() => { low.to = strip.offsetHeight; if (text.value < 0.05) low.jump(low.to); });
  size.observe(column); tall.observe(strip);

  // ---- Where Beeko is: an element, or undefined for wherever the page wants it ----
  function hold(node) {
    if (node === held) return;
    held = node;
    const old = giveBack;
    giveBack = node === undefined ? null : places.claim(node);
    old?.();
  }
  /** On a wide screen Beeko is large beside the panel, so there is no small one. */
  function choose() { alone = places.wide; layer.classList.toggle('alone', alone); return alone; }
  function arrive() {
    turn += 1;
    if (choose()) { hold(undefined); seat.to = 1; return; }
    used = true; seat.to = 0;
    hold(spot);
  }
  function depart() {
    const mine = ++turn;
    seat.to = 1;
    if (held === undefined || calm) { hold(undefined); return; }
    after(110, () => { if (mine === turn) hold(undefined); });
  }

  /** While it hangs on the pill, the pill is left out of the drop, so that it falls from behind it. */
  function behind(pill) {
    const hangs = Boolean(pill) && (panel.opened ? panel.amount < 0.97 : panel.amount > 0);
    if (!hangs) { if (cut) skin.style.clipPath = ''; cut = false; return; }
    const box = pill.getBoundingClientRect(), own = skin.getBoundingClientRect(), x = box.left - own.left, y = box.top - own.top, w = box.width, h = box.height, r = Math.min(h / 2, 26);
    cut = true;
    skin.style.clipPath = `path(evenodd, "M-60 -60H${own.width + 60}V${own.height + 60}H-60ZM${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z")`;
  }
  const offMove = onMove((dt) => {
    more.to = gear.getAttribute('aria-expanded') === 'true' ? 1 : 0;
    text.to = words.empty && fix.hidden && !note.textContent ? 0 : 1;
    for (const spring of [seat, more, text, low]) spring.move(dt);
  });
  const offDraw = onDraw(() => {
    const open = clamp(panel.amount), at = smooth(span(open, 0.5, 1)) * fade * smooth(clamp(text.value)), foot = hang + (panel.edge + clamp(more.value, 0, 1.1) * ROW) * unit;
    grip.style.opacity = calm ? skin.style.opacity : smooth(span(open, 0.7, 1)).toFixed(3);
    grip.style.transform = `translateY(${(clamp(more.value, 0, 1.1) * ROW * unit).toFixed(1)}px)`;
    strip.style.opacity = at.toFixed(3);
    strip.style.transform = `translate(-50%,${(foot + 9 - (calm ? 0 : (1 - at) * 9)).toFixed(1)}px)`;
    strip.inert = at < 0.5;
    veil.style.opacity = (open * fade).toFixed(3);
    // Behind the panel and its words nothing of the chat is seen, so no line sticks out half. On a phone on its side, where less than two lines are left above the field, the black goes down to it.
    const end = foot - hang - EDGE * unit + at * (9 + low.value), room = floor - end;
    veil.style.setProperty('--foot', `${(room < 110 ? mix(end, floor, smooth(span(room, 110, 60))) : end).toFixed(1)}px`);
    veil.style.maxHeight = floor < 430 ? `${floor.toFixed(1)}px` : '';
    const bar = column.querySelector('.chat .bar'), v = seat.still ? seat.to : seat.value;
    if (used && !alone && bar && (v < 1 || drawn !== v)) { bar.seat(v); seated = bar; drawn = v; }
    behind(column.querySelector('.place:not([inert]) .who'));
  });

  drag(panel.el, { start: pull.start, move: (dx, dy) => pull.move(dy), end: (dx, dy, vx, vy) => pull.end(dy, vy),
    ready: (dx, dy) => (dy > Math.abs(dx) ? true : Math.abs(dx) > 12 || dy < -12 ? false : null) });

  return {
    hold, measure, get opened() { return panel.opened; },
    open() {
      measure(); arrive(); root.classList.add('talking'); panel.open();
    },
    /** Into the pill again. The conversation may go on. */
    close() { depart(); root.classList.remove('talking'); panel.close(); },
    /** The place below is another one now. */
    settle() { if (panel.opened && choose() !== (held === undefined)) arrive(); },
    /** How far the finger has pulled it to the full screen, 0 to 1, and the ribbon there. */
    pulled(p, ribbon, leaving) {
      fade = 1 - smooth(span(p, 0, 0.16));
      panel.el.style.opacity = fade < 1 ? fade.toFixed(3) : '';
      layer.style.setProperty('--edge', (1 - smooth(span(p, 0, 0.12))).toFixed(3)); // The full screen has the same edge, and it takes over here.
      layer.inert = p > 0;
      if (p === 0 && leaving && !landed) { landed = true; arrive(); } else if (p > 0) landed = false;
      if (p > 0 && more.to) gear.click();
      if (p <= 0) return;
      turn += 1; seat.to = alone ? 1 : 0;
      hold(p >= 1 || (alone && leaving) ? undefined : !alone && ((calm && leaving) || p < (leaving ? 0.36 : held === ribbon ? 0.06 : 0.1)) ? spot : ribbon);
    },
    /** It is small again. */
    landed() { const done = landed; this.pulled(0); if (!done) arrive(); landed = false; },
    /** Straight away, without being seen: the full screen is over it. */
    ready() { measure(); choose(); root.classList.add('talking'); panel.open(); },
    /** Where the panel is in the window, for the full screen that grows out of it. */
    get box() { return { x: frame.left + (frame.width - WIDE * unit) / 2, y: frame.top + hang + TOP * unit, w: WIDE * unit, h: (TALL + ROW * clamp(more.value)) * unit, foot: frame.top + frame.height }; },
    set(view, how) {
      words.set(view.hint === 'first' ? { ...view, text: '' } : view, how); // The small size waits quietly.
      const under = below(view, how.teach && 'howSmall'); if (note.textContent !== under) note.textContent = under;
      const { is, muted, who } = view, call = is === 'speaking' ? 'Interrupt' : is === 'resting' || is === 'lost' ? 'Go on' : 'I am done';
      fix.hidden = !(view.rest === 'failed' && app.device.openSettings);
      if (panel.muted !== muted) panel.mute(muted);
      panel.who(who);
      tap.setAttribute('aria-label', call);
      mic.setAttribute('aria-label', is === 'speaking' ? 'Interrupt' : muted ? 'Switch the microphone on' : 'Switch the microphone off');
    },
    level: (v) => panel.level(v),
    mute: (yes) => panel.mute(yes),
    /** The conversation is over. hidden: the full screen was over it. away: another page is coming, so it fades instead of closing on top of that page. */
    leave(hidden, away) {
      if (hidden) { layer.style.visibility = 'hidden'; seat.jump(1); } else this.close();
      if (away) layer.classList.add('away');
      after(hidden ? 40 : 900, () => this.remove());
    },
    /** For a moment, when something is done. */
    smile() { orb.happy(); },
    remove() { offMove(); offDraw(); size.disconnect(); tall.disconnect(); hold(undefined); words.remove(); panel.remove(); layer.remove(); root.classList.remove('talking'); if (seated) seated.seat(1); },
  };
}
