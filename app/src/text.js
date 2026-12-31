// Turns Beeko's light Markdown into elements, and into words to be spoken. Everything is set as text, never as HTML.
import { now as time } from '../../look/motion.js';
import { el } from './dom.js';
import { parse } from './markdown.js';

/** @typedef {{ onlink?: (address: string, more: { lies: boolean, site: string, node: HTMLElement }) => void, oncopy?: (text: string) => (void | Promise<any>) }} Options
 *  lies: the words of the link name another site. */

/** Brings the elements in host up to date with a text that grows. Only what is new is touched, so nothing that can be read already moves by itself.
 *  open: more will come. fresh: new words fade in. @param {HTMLElement} host @param {string} text @param {Options & { open?: boolean, fresh?: boolean }} [options] */
export function grow(host, text, { open = false, fresh = false, ...options } = {}) {
  const before = host.tree ?? [], next = parse(text, { open, before });
  patch(host, before, next, { options, fresh, count: 0 });
  host.tree = next;
}
/** Makes one piece again of the many the words came in, so that a long answer does not become thousands of elements.
 *  age: only of words that are on the page for so many seconds, while more still come. */
export function settle(host, age = 0) {
  const until = time() - age;
  /** Says whether all of it is one piece now. Then it is not looked at again. */
  const visit = (kid) => {
    if (kid.whole) return true;
    if (kid.t === 'text' && kid.nodes) {
      const late = age ? kid.nodes.findIndex((node) => node.born > until) : -1, old = kid.nodes.slice(0, late < 0 ? undefined : late);
      if (old.length > 1 || old[0]?.born !== undefined) {
        const whole = document.createTextNode(old.map((node) => node.textContent).join(''));
        old[0].replaceWith(whole);
        old.slice(1).forEach((node) => node.remove());
        kid.nodes = [whole, ...kid.nodes.slice(old.length)];
      }
      return (kid.whole = late < 0);
    }
    let all = true;
    for (const part of kid.kids ?? []) all = visit(part) && all;
    return (kid.whole = all);
  };
  host.tree?.forEach(visit);
}

const TAG = { p: 'p', head: 'p.head', quote: 'blockquote', list: 'ul.list', li: 'li', row: 'tr', cell: 'td', strong: 'strong', em: 'em', s: 's', code: 'code' };
const alike = (a, b) => a.t === b.t && a.href === b.href && a.depth === b.depth && a.mark === b.mark && a.ticked === b.ticked && (a.lang === b.lang || !a.raw);

function patch(host, before, next, how) {
  let i = 0;
  for (; i < next.length && i < before.length; i++) {
    const old = before[i], now = next[i];
    if (old === now) continue;
    if (!alike(old, now)) break;
    now.nodes = old.nodes; now.inner = old.inner;
    if (now.t === 'text') { if (!lengthen(old, now, how)) break; } else if (now.kids) patch(now.inner, old.kids ?? [], now.kids, how);
  }
  for (const old of before.slice(i)) old.nodes.forEach((node) => node.remove());
  for (const now of next.slice(i)) host.append(...make(now, how));
}
function lengthen(old, now, how) {
  if (now.text === old.text) return true;
  if (!now.text.startsWith(old.text)) return false;
  const more = pieces(now.text.slice(old.text.length), how);
  now.nodes.at(-1).after(...more);
  now.nodes = [...now.nodes, ...more];
  return true;
}
/** New words, each in a piece of its own that fades in a moment after the one before it. */
function pieces(words, how) {
  if (!how.fresh) return [document.createTextNode(words)];
  const list = words.match(/\s*\S+|\s+$/g) ?? [words], size = Math.ceil(list.length / 40), out = [];
  for (let i = 0; i < list.length; i += size) { const piece = el('span.fresh', {}, list.slice(i, i + size).join('')); piece.style.setProperty('--n', Math.min(how.count++, 24)); piece.born = time(); out.push(piece); }
  return out;
}

function make(now, how) {
  const { options, fresh } = how;
  now.whole = false;
  if (now.t === 'text') return (now.nodes = pieces(now.text, how));
  let whole;
  if (now.t === 'br') whole = el('br');
  else if (now.t === 'rule') whole = el('hr');
  else if (now.t === 'a') whole = now.inner = link(now, options);
  else if (now.t === 'pre') whole = codeBlock(now, options);
  else if (now.t === 'table') { now.inner = el('tbody'); whole = el('div.table', { tabindex: '0', role: 'region', 'aria-label': 'Table' }, el('table', {}, now.inner)); } else {
    whole = now.inner = el(now.t === 'cell' && now.head ? 'th' : TAG[now.t], { dir: ['p', 'head', 'li', 'cell'].includes(now.t) && 'auto', ...(now.t === 'head' && { role: 'heading', 'aria-level': '3' }), ...(now.t === 'list' && { role: 'list' }) });
    if (now.t === 'li') {
      if (now.depth) whole.style.setProperty('--in', now.depth);
      if (now.mark) { whole.classList.add('counted'); whole.append(el('span.mark', {}, `${now.mark} `)); } else whole.append(el(`i.dot${now.ticked ? '.ticked' : now.ticked === false ? '.empty' : ''}`, { 'aria-hidden': 'true' }), now.ticked !== undefined && el('span.said', {}, now.ticked ? 'Done: ' : 'Open: ') || '');
    }
  }
  if (fresh && ['li', 'pre', 'table', 'quote', 'rule', 'code'].includes(now.t)) whole.classList.add('fresh');
  now.nodes = [whole];
  if (now.t === 'a') { const site = now.inner.querySelector('.site'); patch({ append: (...nodes) => (site ? site.before(...nodes) : whole.append(...nodes)) }, [], now.kids, how); } else if (now.kids) patch(now.inner, [], now.kids, how);
  return now.nodes;
}

/** A link says which site it leads to. The real address goes to onlink, which decides whether to show it first. */
function link({ href, site, bare, lies }, { onlink }) {
  const node = el('a', { href, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' }, !bare && el('small.site', { dir: 'ltr' }, site));
  if (bare) node.dir = 'ltr';
  if (onlink) node.addEventListener('click', (event) => { event.preventDefault(); onlink(href, { lies, site, node }); });
  return node;
}
function codeBlock(now, { oncopy }) {
  const code = now.inner = el('code'), copy = oncopy && el('button', { type: 'button', onclick: () => oncopy(code.textContent, copy) }, 'Copy');
  return el('div.code', { dir: 'ltr' }, el('div.code-top', {}, el('span', {}, now.lang || 'Code'), copy), el('pre', { tabindex: '0', role: 'region', 'aria-label': 'Code' }, code));
}
