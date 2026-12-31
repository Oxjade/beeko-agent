// The large size of a spoken conversation: the screen call() of screens.js with Beeko unrolled into a ribbon and light that rises from below.
// It comes in three ways: it grows out of the panel with the finger, it rises from the home screen, and it sinks when you hang up.
import { calm, clamp, mix, now, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';
import { dotSign } from '../../look/signs.js';
import { wordOf } from './chat-steps.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { drag } from './places.js';
import { call as callScreen, round } from './screens.js';
import { wordsLine } from './talk-words.js';
import { below } from './turns.js';

const part = (v, from, to) => smooth(span(v, from, to));

/** on: { tap, mute, captions, end, small } and pull like in talk-panel.js. since: when the conversation began. panel: where the small one is.
 *  from: the button it was opened with. moved(at) is told about every step. */
export function fullView(app, { on, pull, since, panel, from, moved, gone }) {
  const { hub } = app, screen = callScreen({ onback: on.small, onmute: on.mute, onend: on.end });
  const $ = (query) => screen.querySelector(query);
  const bar = $('.bar'), ribbon = $('.ribbon'), time = $('time'), dawn = $('.dawn'), knob = $('.talk'), rings = [...knob.querySelectorAll('b')], disc = knob.querySelector('i'), [hold, end] = [...screen.querySelectorAll('.controls .round')];
  const words = wordsLine('p.caption'), note = el('p.call-note', { 'aria-live': 'polite' }), doing = el('div.doing', { 'aria-hidden': 'true' }), fix = el('button.small', { type: 'button', hidden: true, onclick: () => app.device.openSettings?.() }, 'Open settings');
  const tap = el('button.voice-knob', { type: 'button', onclick: on.tap }), text = round('captions', 'Captions', on.captions, '.glass'), rim = el('i.voice-rim', { 'aria-hidden': 'true' });
  $('.caption').replaceWith(words.el); words.el.after(note, doing, fix);
  bar.lastElementChild.replaceWith(text); knob.prepend(tap); screen.append(rim);
  const lit = new Spring(0.8, { time: 0.9 }), swell = new Spring(0, { time: 0.6 }), beat = new Spring(0, { time: 0.2 }), slow = new Spring(0, { time: 0.36 });
  let way = 'home', at = 0, level = 0, view = null, sign = null, start = null, rest = null, over = 0, verb = null, word = null, lift = 0, tall = 1, giveBack = null;

  const show = (node, v, shift = 0) => { node.style.opacity = v < 1 ? v.toFixed(3) : ''; node.style.transform = shift && v < 1 && !calm ? `translateY(${((1 - v) * shift).toFixed(1)}px)` : ''; };
  /** Everything is laid out for the full size. While it is smaller, the ribbon is drawn nearer to the middle of what can be seen. */
  function growing(wrap, p) {
    const { width, height } = rest.frame, { w, h, ...box } = panel.box, x = box.x - rest.frame.left, y = box.y - rest.frame.top;
    const wide = part(p, 0, 0.62), left = mix(x, 0, wide), right = mix(x + w, width, wide), top = mix(y, 0, part(p, 0.04, 0.7)), foot = mix(y + h, height, p), bend = mix(30, 44, p) * (1 - part(p, 0.86, 1));
    wrap.style.opacity = calm ? p.toFixed(3) : '1';
    wrap.style.clipPath = calm || p >= 1 ? '' : `inset(${top.toFixed(1)}px ${(width - right).toFixed(1)}px ${(height - foot).toFixed(1)}px ${left.toFixed(1)}px round ${bend.toFixed(1)}px)`;
    wrap.style.backgroundColor = calm || p >= 1 ? '' : `color-mix(in srgb, var(--panel) ${((1 - part(p, 0.05, 0.5)) * 100).toFixed(1)}%, var(--black))`;
    Object.assign(rim.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${foot - top}px`, borderRadius: `${bend}px`, opacity: calm ? 0 : (part(p, 0, 0.12) * (1 - part(p, 0.7, 1))).toFixed(3) });
    const middle = rest.ribbon, size = mix(0.4, 1, part(p, 0.04, 0.9)), high = mix(mix(y + h * 0.42, (top + foot) / 2 - (foot - top) * 0.13, part(p, 0, 0.3)), middle, part(p, 0.3, 1));
    // The light and the buttons ride on the lower edge.
    lift = foot - height; tall = mix(0.3, 1, part(p, 0, 1));
    ribbon.style.transform = p < 1 && !calm ? `translateY(${(high - middle).toFixed(1)}px) scale(${size.toFixed(4)})` : '';
    show(bar, part(p, 0.62, 0.96)); show(time, part(p, 0.5, 0.86), -26); show(words.el, part(p, 0.68, 0.97), -30); show(note, part(p, 0.74, 0.98), -30); show(doing, part(p, 0.78, 0.99), -30);
    for (const [node, from_, to] of [[knob, 0.34, 0.74], [hold, 0.44, 0.84], [end, 0.44, 0.84]]) { const v = part(p, from_, to); node.style.opacity = v < 1 ? v.toFixed(3) : ''; node.style.transform = calm || p >= 1 ? '' : `translateY(${(lift + (1 - v) * 44).toFixed(1)}px)`; }
  }
  function rising(wrap, p) {
    wrap.style.opacity = part(p, 0, 0.5).toFixed(3); wrap.style.clipPath = wrap.style.backgroundColor = ''; rim.style.opacity = 0;
    show(bar, part(p, 0.6, 1)); show(time, part(p, 0.46, 0.86), 18); show(words.el, part(p, 0.54, 0.94), 22); show(note, part(p, 0.58, 0.97), 22); show(doing, part(p, 0.6, 1), 22);
    show(hold, part(p, 0.52, 0.94), 70); show(end, part(p, 0.6, 1), 70);
    // The button that was pressed becomes the microphone.
    if (calm || !start || p >= 1) { show(knob, calm ? 1 : part(p, 0.2, 0.7)); return; }
    const go = part(p, 0.02, 0.92), lift = Math.sin(go * Math.PI) * 26;
    knob.style.opacity = '';
    knob.style.transform = `translate(${((1 - go) * start.x).toFixed(1)}px,${((1 - go) * start.y - lift).toFixed(1)}px) scale(${mix(start.size, 1, go).toFixed(4)})`;
  }
  function sinking(wrap, p) {
    wrap.style.opacity = part(p, 0, 0.62).toFixed(3); wrap.style.clipPath = wrap.style.backgroundColor = ''; rim.style.opacity = 0; ribbon.style.transform = '';
    for (const node of [bar, time, words.el, note, doing]) show(node, part(p, 0.55, 1), -10);
    for (const node of [hold, knob, end]) show(node, part(p, 0.3, 0.95), 64);
  }

  const size = new ResizeObserver(() => { rest = null; });
  size.observe(screen);
  const offs = [
    onMove((dt) => { for (const spring of [lit, swell, beat, slow]) spring.move(dt); }),
    onDraw((t) => {
      const passed = Math.max(0, Math.floor(now() - since)), clock = `${Math.floor(passed / 60)}:${String(passed % 60).padStart(2, '0')}`;
      if (time.textContent !== clock) time.textContent = clock;
      const up = way === 'panel' ? part(at, 0.03, 0.42) : way === 'home' ? part(at, 0.12, 1) : part(at, 0.2, 1), loud = clamp(swell.value), breath = calm ? 0 : 0.012 * Math.sin(t * 1.1);
      dawn.style.opacity = (lit.value * (calm ? up : 1)).toFixed(3);
      const high = way === 'panel' ? tall : 1;
      dawn.style.transform = calm ? '' : `translateY(${(way === 'panel' ? lift : 0).toFixed(1)}px) translateY(${((1 - up) * 104 * high).toFixed(2)}%) scale(${(1 + loud * 0.05 + breath).toFixed(4)},${(high * (1 + loud * 0.17 + breath * 2)).toFixed(4)})`;
      rings[0].style.transform = `scale(${(1 + beat.value * 0.13).toFixed(4)})`; rings[1].style.transform = `scale(${(1 + slow.value * 0.2).toFixed(4)})`;
      disc.style.transform = `scale(${(1 + beat.value * 0.05).toFixed(4)})`;
    }),
    // What Beeko does, with the same sign as in the chat.
    hub.follow((state) => (state.busy ? [state.status?.verb ?? 'thinking', wordOf(state.status ?? {}) ?? ''].join() : null), (now) => { [verb, word] = now?.split(',') ?? [null]; working(); }), // word: another one than that of the verb.
  ];
  function working(next = verb) {
    verb = next;
    const wanted = view?.is === 'thinking' ? (verb === 'waiting' ? null : verb ?? 'thinking') : null;
    if (!wanted) { sign?.remove(); sign = null; } else if (sign) sign.verb(wanted, word || undefined); else doing.append(sign = dotSign(wanted, { word: word || undefined, size: 34 }));
  }

  drag(screen, { start: pull.start, move: (dx, dy) => pull.move(dy), end: (dx, dy, vx, vy) => pull.end(dy, vy),
    ready: (dx, dy, event) => (event.target.closest('button') || Math.abs(dx) > 12 ? false : dy < -Math.abs(dx) ? true : dy > 12 ? false : null) });

  const place = {
    el: screen, orb: ribbon, focus: tap,
    back: () => { on.small(); return true; },
    // On a wide screen this place is larger than the column, so it says itself where the ribbon is.
    show() { if (app.places.wide) giveBack ??= app.places.claim(ribbon); },
    hide() { giveBack?.(); giveBack = null; },
    move(v) {
      at = v;
      const wrap = screen.parentNode;
      // The last steps of a spring are slow and small, so the panel is there a little before it: nothing jumps at the end.
      const p = way === 'panel' && !calm && v < 0.1 ? Math.max(0, (v - 0.012) / 0.88) : clamp(v);
      if (!wrap) return;
      rest ??= measure();
      if (way === 'panel') growing(wrap, p); else if (way === 'home') rising(wrap, p); else sinking(wrap, p);
      moved(way, p);
    },
    remove() { if (over) { over -= 1; return; } size.disconnect(); this.hide(); offs.forEach((off) => off()); words.remove(); sign?.remove(); gone(way); },
  };
  function measure() {
    const frame = screen.getBoundingClientRect(), mic = disc.getBoundingClientRect(), old = start ? null : from?.getBoundingClientRect();
    if (old?.height) start = { x: old.left + old.width / 2 - mic.left - mic.width / 2, y: old.top + old.height / 2 - mic.top - mic.height / 2, size: old.width / mic.width };
    return { ribbon: ribbon.offsetTop + ribbon.offsetHeight / 2, frame };
  }

  return {
    place, ribbon, get way() { return way; }, set way(next) { way = next; },
    /** The place moves into another layer, so the next goodbye is not for good. */
    keep() { over += 1; },
    set(next, how) {
      view = next;
      const { is, muted } = next;
      words.set(next, how); working();
      screen.dataset.is = is;
      lit.to = { listening: 0.86, speaking: 1, thinking: 0.7, asking: 0.6, resting: 0.5, lost: 0.34 }[is];
      const under = below(next, how.teach && 'how'); if (note.textContent !== under) note.textContent = under;
      if (disc.dataset.stops !== String(is === 'speaking')) { disc.dataset.stops = is === 'speaking'; disc.replaceChildren(is === 'speaking' ? icon('stop', 48) : icon('mic', 30)); }
      tap.setAttribute('aria-label', is === 'speaking' ? 'Interrupt' : is === 'listening' ? 'I am done' : 'Talk');
      text.setAttribute('aria-pressed', how.captions);
      if (hold.dataset.off !== String(muted)) { hold.dataset.off = muted; hold.setAttribute('aria-label', muted ? 'Switch the microphone on' : 'Switch the microphone off'); }
      fix.hidden = !(next.rest === 'failed' && app.device.openSettings);
    },
    level(v, who) { level = v; swell.to = level; beat.to = slow.to = who === 'you' ? level : 0; },
  };
}
