// A question that needs a careful yes, because it cannot be undone or gives something away. Whoever taps on and on never says it.
import { onMove } from '../../look/motion.js';
import { el } from './dom.js';
import { button } from './parts.js';
import { createGuard, press, watchHands } from './press.js';

/**
 * Asks with a sheet. Resolves true or false, and false also when another page takes its place.
 * text      one sentence under the title, or children for more than that
 * calm      seconds without a tap before the yes counts. Until then its button is dim
 */
export function confirmSheet(app, { title, text, children = [el('p.soft', {}, text)], yes, no = 'Cancel', danger = true, calm = 1.5 }) {
  const guard = createGuard(), certain = press(button(yes, null, `wide sure-yes${danger ? ' danger' : ''}`), guard, () => sheet.close('yes'), true);
  guard.read = true; guard.block('coming');
  const sheet = app.sheet({ title, kind: 'sure', children: [...children, certain, button(no, () => sheet.close('no'), 'plain')] }), layer = sheet.el.closest('.place');
  const clear = () => app.root?.querySelector('.toasts')?.classList.add('high'); // A note that is there already makes room, so that it never lies over an answer. See createToast in sheet.js.
  clear();
  sheet.arrived.then(() => { clear(); guard.block('coming', false, calm); });
  const ends = [watchHands(guard, sheet.el), onMove(() => { guard.block('covered', layer.inert, calm); sheet.el.classList.toggle('is-ready', guard.can(true)); })]; // Something else may come up over it.
  return sheet.closed.then((why) => { ends.forEach((end) => end()); return why === 'yes'; });
}
