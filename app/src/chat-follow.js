// The question before a link opens that came from a page or file, or whose words name another site. The part of the address that says
// whose site it is stands in full light, however long the rest is.
import { el } from './dom.js';
import { button } from './parts.js';
import { partsOfHost } from './welcome-link.js';

/** An address in pieces: { before, front, main, after }. main is the part that says whose site it is. Pure. */
export function piecesOf(address) {
  const { host } = new URL(address), start = /^[a-z]+:\/\/(?:[^/?#]*@)?/i.exec(address)?.[0].length ?? 0;
  if (!address.startsWith(host, start)) return { before: address, front: '', main: '', after: '' };
  const { front, main } = partsOfHost(host), at = start + front.length;
  return { before: address.slice(0, start), front, main, after: address.slice(at + main.length) };
}

/** What a link says of itself, without the site that stands behind it. */
export const saysOf = (link) => [...link.childNodes].filter((part) => !part.classList?.contains('site')).map((part) => part.textContent).join('');

/** go: opens it. live: the reply is not over yet, so nobody knows whether it holds something from outside. */
export function askLink(app, address, { lies, live, site, node }, go) {
  const { before, front, main, after } = piecesOf(address), whose = main || site, words = saysOf(node);
  const open = () => { go(); sheet.close('yes'); }, copy = async () => { app.toast(await app.device.copy(address) ? 'Copied.' : 'Copying is not allowed here.'); sheet.close('copy'); };
  const box = el('p.address.scroll', { dir: 'ltr', tabindex: '0', 'aria-label': 'The whole address' }, before, front, main && el('b', {}, main), after);
  const long = el('p.soft.long', { hidden: true }, `The address has ${address.length.toLocaleString('en')} characters.`);
  const more = () => { box.classList.toggle('more', box.scrollTop + box.clientHeight < box.scrollHeight - 4); long.hidden = box.scrollHeight <= box.clientHeight + 4; };
  box.addEventListener('scroll', more, { passive: true });
  const why = live ? 'I am still writing this answer, and the link may come from a page or file I have read.' : `This comes from a page or file ${app.name} has read, not from ${app.name} itself.`;
  const sheet = app.sheet({
    title: `Open ${whose}?`,
    children: [
      box, long,
      lies ? el('p.warning', {}, words.includes('.') && !words.includes(site) ? `The text says “${words.slice(0, 80)}”, but it leads to ${whose}.` : `Look at the address closely. It leads to ${whose}.`) : el('p.soft', {}, why),
      ...(lies ? [button('Cancel', () => sheet.close('no')), button('Copy link', copy, 'small'), button('Open anyway', open, 'plain')]
        : [button('Open link', open), button('Copy link', copy, 'small'), button('Cancel', () => sheet.close('no'), 'plain')]),
    ],
  });
  more();
}
