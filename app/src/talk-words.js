// The words of a spoken conversation. Beeko's light up as they are said, yours come in as they are heard.
import { calm, clamp, onDraw, onMove, Spring } from '../../look/motion.js';
import { el } from './dom.js';

/** set(view, { captions, lit }) shows what the view says. Sentences about the conversation itself are shown even without captions.
 *  lit() says how many words of the sentence have been said by now. It comes from the sound itself, so the words keep step with any voice. */
export function wordsLine(name = 'p.voice-words') {
  const line = el('span.line'), view = el('span.view', {}, line), whole = el(name, {}, view), slide = new Spring(0, { time: 0.36 });
  let shown = '', dark = [], said = 0, lit = () => 0, rows = { tops: [], fits: 1 };
  /** How many rows there are, and how many of them can be seen at once. */
  function measure() {
    view.style.maxHeight = '';
    const tops = [...new Set([...line.children].map((piece) => piece.offsetTop))], tall = tops.length > 1 ? tops[1] - tops[0] : line.offsetHeight, fits = Math.max(1, Math.floor((view.clientHeight + 3) / (tall || 1)));
    rows = { tops, fits };
    if (tops.length > fits) view.style.maxHeight = `${fits * tall}px`;
  }
  /** Long words in large letters do not fit at once, so the rows move along: to this piece, or to the end. */
  function follow(piece) {
    const { tops, fits } = rows, first = clamp((piece ? tops.indexOf(piece.offsetTop) + 2 : tops.length) - fits, 0, Math.max(0, tops.length - fits));
    slide.to = first ? tops[first] - tops[0] : 0;
    if (calm) slide.jump(slide.to);
  }
  const offs = [
    onMove((dt) => slide.move(dt)),
    onDraw(() => {
      let last = null;
      if (dark.length) for (const to = lit(); dark.length && said < to; said++) { last = dark.shift(); last.classList.add('on'); }
      if (last) follow(last);
      line.style.transform = slide.value > 0.5 ? `translateY(${(-slide.value).toFixed(1)}px)` : '';
    }),
  ];
  return {
    el: whole, get empty() { return !shown; },
    set({ is, text, id, hint }, { captions = true, lit: words = () => 0 } = {}) {
      const own = is === 'speaking' || is === 'listening' || is === 'thinking', wanted = own && !hint && !captions ? '' : text, of = hint ? 'hint' : is, key = wanted && `${is === 'thinking' ? 'listening' : of} ${is === 'speaking' ? id : ''} ${wanted}`;
      whole.dataset.is = is;
      if (key === shown) return;
      const grows = is !== 'speaking' && line.dataset.of === of, list = wanted.split(/\s+/).filter(Boolean);
      shown = key; dark = []; said = 0; lit = words;
      whole.classList.toggle('empty', !wanted);
      if (!wanted) return; // The old words stay while the line fades.
      line.dataset.of = of;
      const old = grows ? [...line.children] : [];
      let same = 0;
      while (same < old.length && old[same].textContent === `${list[same]} `) same += 1;
      if (grows) old.slice(same).forEach((piece) => piece.remove()); else { line.replaceChildren(); slide.jump(0); }
      const pieces = list.slice(same).map((word) => el('span', {}, `${word} `));
      line.append(...pieces);
      measure();
      if (is === 'speaking') dark = pieces; else { pieces.forEach((piece) => piece.classList.add('on')); follow(); }
    },
    remove() { offs.forEach((off) => off()); whole.remove(); },
  };
}
