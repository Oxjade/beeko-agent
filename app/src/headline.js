// A headline whose words rise out of a mask, one after another. It can change its words.
import { after, calm } from '../../look/motion.js';
import { el } from './dom.js';

/** headline('Hi there', { delay: ms, tag }) is an h1. .change('Other words') lets the old ones leave upwards. */
export function headline(text, { delay = 0, tag = 'h1' } = {}) {
  let words = null, said = '';
  const line = (wait) => el('span.line', {}, said.split(' ').flatMap((word, i) => [i > 0 && ' ', el('span.word', {}, el('span', { style: `animation-delay:${wait + i * 65}ms` }, word))]));
  const node = el(`${tag}.headline`, { tabindex: '-1' });
  node.change = (next, wait = 230) => {
    if (next === said) return;
    const old = words;
    said = next;
    words = line(old ? wait : delay);
    node.append(words);
    if (!old) return;
    old.setAttribute('aria-hidden', 'true');
    old.classList.add('gone');
    old.querySelectorAll('.word > span').forEach((word, i) => { word.style.animationDelay = `${i * 20}ms`; });
    if (calm) old.remove(); else after(360, () => old.remove());
  };
  node.change(text);
  return node;
}
