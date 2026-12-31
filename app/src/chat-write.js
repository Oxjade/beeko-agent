// Text comes from the computer in bursts. This lets it go again at a calm pace, always in whole words, and never falls far behind.
import { calm, onMove } from '../../look/motion.js';

const PACE = 46, CATCH_UP = 1.7; // Characters a second, and how much faster it gets with everything that waits.
const REST = 0.085;              // At least this long between two portions, so that the page is not laid out for every letter.
const FAR = 900;                 // More than this is not written out again. It was there before.
const ANYWHERE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u; // Written without spaces.

/** Up to where text may be shown when limit characters are allowed. Never in the middle of a word, unless it is a very long one. */
export function wholeWords(text, from, limit, all = false) {
  const end = Math.min(text.length, Math.floor(limit));
  if (all && end === text.length) return end;
  for (let i = end; i > from; i--) if (/\s/.test(text[i] ?? '') || (/\s/.test(text[i - 1]) && i < text.length) || (i < text.length && ANYWHERE.test(text[i - 1]))) return i;
  if (end - from < 48) return from;
  return /[\uD800-\uDBFF]/.test(text[end - 1]) ? end - 1 : end;
}

/** show(text, done) puts the text on the page. done: this is all of it. */
export function writer(show) {
  let text = '', at = 0, last = false, owed = 0, since = 1, quiet = 0, told = '';
  function put(to) {
    at = to; since = 0;
    const done = last && at === text.length, key = `${at} ${done} ${at === text.length ? text.length : ''}`;
    if (key !== told) { told = key; show(text.slice(0, at), done); }
  }
  const off = onMove((dt) => {
    since += dt;
    if (at >= text.length) return;
    const left = text.length - at;
    quiet += dt;
    owed = Math.min(left, owed + (last ? Math.max(110, left * 3.2) : PACE + left * CATCH_UP) * dt);
    if (since < REST) return;
    const to = wholeWords(text, at, at + owed, last || quiet > 0.35);
    if (to > at) { owed = Math.max(0, owed - (to - at)); put(to); }
  });
  return {
    /** final: nothing more will come. now: show it at once. */
    set(next, { final = false, now = false } = {}) {
      if (next === text && final === last && !now) return;
      if (!next.startsWith(text.slice(0, at))) { // Not the text it was. What is the same stays.
        let same = 0;
        while (same < at && next[same] === text[same]) same += 1;
        at = final ? next.length : wholeWords(next, 0, same);
        told = ''; owed = 0;
      }
      text = next; last = final; quiet = 0;
      if (now || calm) put(final ? text.length : wholeWords(text, 0, text.length));
      else if (text.length - at > FAR) put(wholeWords(text, at, text.length - 160));
      else if (!told || at === text.length) put(at);
    },
    get begun() { return at > 0; },
    get done() { return last && at === text.length; },
    stop: off,
  };
}
