// What drops from the pill instead of the panel: when this phone cannot listen, and before the microphone is used for the first time.
import { calm, clamp, onDraw, onMove, smooth, span, Spring } from '../../look/motion.js';
import { el } from './dom.js';
import { button } from './parts.js';
import { canRead } from './who-speaks.js';

const MAKERS = { google: 'Google', apple: 'Apple', microsoft: 'Microsoft' };

/** actions: [[words, what it does, kind]]. Each of them closes the note. Returns { close }. */
function dropNote(app, { title, text, actions }) {
  const { root, places } = app, column = root.querySelector('.column'), before = document.activeElement;
  const act = (fn) => () => { close(); fn?.(); };
  // On the home screen Beeko stands where the note comes down, so it goes and sits in the note.
  const seat = places.top === 'home' && !places.wide ? el('span.spark', { 'aria-hidden': 'true' }) : null, giveBack = seat && places.claim(seat);
  const head = el('h2', { tabindex: '-1' }, title);
  const box = el('section.voice-note', { role: 'dialog', 'aria-label': title }, el('div.voice-head', {}, seat, head), el('p', {}, text), el('div.voice-answers', {}, actions.map(([words, fn, kind = 'wide']) => button(words, act(fn), kind))));
  const layer = el('div.voice-layer', {}, el('div.voice-veil', { 'aria-hidden': 'true' }), box), bits = [...box.children];
  const pill = [...column.querySelectorAll('.place .who')].findLast((node) => node.offsetHeight), foot = pill ? pill.getBoundingClientRect().bottom - column.getBoundingClientRect().top : 62;
  layer.style.setProperty('--hang', `${foot.toFixed(1)}px`);
  const at = new Spring(0, { time: 0.6, bounce: 0.26 });
  let over = false;
  column.append(layer);
  at.to = 1;
  head.focus({ preventScroll: true });
  const offs = [
    onMove((dt) => { at.move(dt); if (over && at.still) end(); }),
    onDraw(() => {
      const v = at.value, seen = clamp(v);
      layer.firstChild.style.opacity = smooth(seen).toFixed(3);
      box.style.opacity = smooth(span(seen, 0, calm ? 1 : 0.4)).toFixed(3);
      if (calm) return;
      box.style.transform = `translate(-50%,${((1 - v) * -34).toFixed(1)}px) scale(${(0.56 + 0.44 * v).toFixed(4)},${(0.4 + 0.6 * v).toFixed(4)})`;
      bits.forEach((bit, i) => { bit.style.opacity = smooth(span(seen, 0.42 + i * 0.12, 0.76 + i * 0.12)).toFixed(3); });
    }),
  ];
  const outside = (event) => { if (!box.contains(event.target)) close(); };
  const key = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } };
  const moved = new MutationObserver(() => close());
  root.addEventListener('pointerdown', outside, true); root.addEventListener('keydown', key, true);
  moved.observe(root, { attributes: true, attributeFilter: ['data-place'] });
  function end() { offs.forEach((off) => off()); layer.remove(); }
  function close() {
    if (over) return;
    over = true; layer.inert = true;
    root.removeEventListener('pointerdown', outside, true); root.removeEventListener('keydown', key, true); moved.disconnect();
    if (box.contains(document.activeElement) || document.activeElement === document.body) before?.focus?.({ preventScroll: true });
    at.tune(0.34).to = 0;
    giveBack?.();
  }
  return { close };
}

/** This phone cannot listen. It says why, and what works. */
export function cannotNote(app, { text, why }) {
  const { prefs, device } = app, voice = canRead(app), aloud = prefs.get('aloud') && voice;
  const read = ['Read answers aloud', () => { prefs.set('aloud', true); app.toast('Answers are read aloud.'); }];
  const type = ['Write instead', () => app.root.querySelector('.place:not([inert]) .composer textarea')?.focus(), aloud || !voice ? 'wide' : 'plain'];
  return dropNote(app, {
    title: 'I cannot listen here', text: `${text} ${aloud ? 'Writing works, and I read my answers aloud.' : voice ? 'Writing works, and I can read my answers aloud.' : 'Writing works.'}`,
    actions: [why === 'denied' && device.openSettings && ['Open settings', () => device.openSettings()], voice && !aloud && read, type].filter(Boolean),
  });
}
/** Some browsers send the sound to their maker. The person hears of it once, before the first time. */
export function askNote(app, sends, onyes) {
  return dropNote(app, {
    title: 'May I listen?', text: `Your browser turns your voice into words, and may send the sound to ${MAKERS[sends] ?? 'its maker'} for that. ${app.name} only gets the words.`,
    actions: [['Yes, listen', () => { app.prefs.set('mic', true); onyes(); }], ['Not now', null, 'plain']],
  });
}
