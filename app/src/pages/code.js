// The code of this phone, for another machine that asks for it. Every word here is from the app: nothing from the server stands on this page, and nothing of it lies over it. So a server that somebody took over cannot show another code here.
import { codeOf } from '../../../shared/code.js';
import { el } from '../dom.js';
import { group, row } from '../parts.js';
import { able, keys, learn } from '../sign.js';
import { leaf } from './leaf.js';

/** What brought this page. Only the app brings its own. Pure. */
export const broughtBy = (isPage) => (isPage
  ? { icon: 'globe', title: 'This is a browser', text: 'The page comes from your server. Whoever controls your server could show another code here. The Beeko app does not have this problem.' }
  : { icon: 'phone', title: 'This is the Beeko app', text: 'It works this code out by itself. Your server has no part in it.' });
/** What is missing before the code stays as it is, or ''. Pure. */
export const before = ({ finger, cannot }) => (finger || cannot ? '' : 'This phone has no fingerprint set up for Beeko yet. Do that first, in Settings under "Use your fingerprint", because it changes this code.');

export function code(app) {
  const shown = el('p.exact.phone-code', { 'aria-label': 'The code of this phone' }, ' '), first = el('p.warning', { hidden: true });
  const place = leaf(app, 'This phone\'s code', { alone: true }, el('div.stack.fields', {}, shown,
    el('p.soft', {}, 'Another machine knows this phone by this code. Type or compare it when that machine, or a card on another phone, asks for it.'),
    el('p.soft', {}, 'It stands only on this page. A code that you read anywhere else does not count, and one in a notification does not either.'), first), group({}, row(broughtBy(app.device.kind === 'web'))));
  const fit = async () => {
    const mine = await keys(); await learn();
    if (mine) shown.textContent = codeOf({ tap: mine.tap.key, finger: mine.finger?.key });
    first.textContent = before(able); first.hidden = !first.textContent;
  };
  fit();
  place.keep(app.prefs.follow('finger', () => fit()));
  return place;
}
