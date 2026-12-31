// The computer cannot take everything back. What it cannot is sent only after the time for Undo is over, and hidden until then.
import { after } from '../../../look/motion.js';

/** Undo goes away with its note. So the focus moves on to the row that came back, or to the title of the page. */
function moveOn(app, id) {
  const place = app.root?.querySelector('.place:not([inert])'), now = place && document.activeElement;
  if (!place || (now && now !== document.body && !now.closest('.toast'))) return; // The person is somewhere else already.
  const row = [...place.querySelectorAll('.slot[data-id]:not(.going)')].find((slot) => slot.dataset.id === id)?.querySelector('.hit'), next = row ?? place.querySelector('h1');
  if (!next) return;
  if (!row) next.tabIndex = -1;
  next.focus({ preventScroll: true });
}

const waiting = new Map(), ears = new Set();
let listening = false;
const tell = () => { for (const ear of [...ears]) ear(); };

export const isGoing = (id) => waiting.has(id);
/** fn() whenever something starts or stops waiting. Returns a function that ends it. */
export const onGoing = (fn) => { ears.add(fn); return () => ears.delete(fn); };

/**
 * Shows text with Undo and calls run() after a while, unless Undo was pressed. run() may return a promise: until it is over, the id counts as going.
 * It also runs when the app goes to the background, because nobody knows whether it comes back.
 */
export function later(app, id, text, run, { seconds = 6 } = {}) {
  if (waiting.has(id)) return;
  if (!listening) { listening = true; app.device.onsleep(() => { for (const finish of [...waiting.values()]) finish(); }); }
  let over = false, clear = () => {};
  const stop = after(seconds * 1000, finish);
  async function finish() {
    if (over) return;
    over = true; stop(); clear();
    const result = await run();
    waiting.delete(id); tell();
    if (result?.ok === false && app.hub?.state.link !== 'none') app.toast(result.error, { bad: true }); // Nothing to say when the phone was disconnected meanwhile.
  }
  waiting.set(id, finish);
  clear = app.toast(text, { seconds: seconds + 1, onaction() { if (over) return; over = true; stop(); waiting.delete(id); tell(); moveOn(app, id); } });
  tell();
}

/** After a change that the computer can take back itself: the note with Undo. */
export function undoable(app, text, about = 'memory') {
  const change = app.hub.state.changes.findLast((item) => item.about === about && item.mine);
  if (!change?.undo) return app.toast(text);
  return app.toast(text, { async onaction() {
    const { ok, error } = await app.hub.undo(change.undo);
    if (!ok) app.toast(error, { bad: true });
    moveOn(app, ok ? app.hub.state.changes.findLast((item) => item.about === about)?.id : undefined);
  } });
}
