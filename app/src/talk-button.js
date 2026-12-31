// The round button beside the message field is Talk, Send and Stop. screens.js, which the website shares, swaps its drawing at once.
// Here the old drawing stays a moment longer, so that it shrinks and fades while the new one grows. The two discs are in pages.css.
import { after, calm } from '../../look/motion.js';

const INK = { wave: '#fff', send: 'var(--black)', stop: 'var(--black)' };
const glow = (button) => Number(getComputedStyle(button, '::before').opacity);

/** place: the element of a new place. before: the same button in the place that was open until now. */
export function lively(place, before) {
  const button = place.querySelector('.composer .speak');
  if (!button) return;
  let mode = button.dataset.mode;
  function goes(old, ink) {
    old.classList.add('was');
    old.style.color = ink;
    button.append(old);
    after(240, () => old.remove());
  }
  new MutationObserver((changes) => {
    const ink = INK[mode];
    mode = button.dataset.mode;
    if (calm) return;
    // Send becomes Talk and then Stop in one go. Only the first one that goes was ever seen.
    const old = changes.flatMap(({ removedNodes }) => [...removedNodes]).find((node) => node.nodeType === 1 && !node.classList.contains('was'));
    if (old) goes(old, ink);
  }).observe(button, { childList: true });
  // Another field takes over in the middle of a change, for example when the first message is sent from the home screen.
  if (calm || !before?.isConnected) return;
  const seen = glow(before), was = before.dataset.mode;
  queueMicrotask(() => { // By then both of them have changed as far as they do.
    const now = button.dataset.mode, old = before.querySelector('.was') ?? (was !== now && before.querySelector('.icon'));
    if (old && !button.querySelector('.was')) goes(old.cloneNode(true), old.style.color || INK[was]);
    if (seen !== (now === 'wave' ? 1 : 0)) button.animate([{ opacity: seen }, {}], { duration: 300, delay: now === 'wave' ? 90 : 0, easing: 'ease-out', fill: 'backwards', pseudoElement: '::before' });
  });
}
