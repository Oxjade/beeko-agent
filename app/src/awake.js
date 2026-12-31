// The screen stays on while somebody talks with Beeko or listens to an answer. Otherwise the phone goes dark after half a minute, and then it stops listening and speaking.
import { keepAwake } from './device.js';

const wanted = new Set(); let lock = null, asking = false, watching = false;

/** In a browser. It works only on a page with HTTPS, and the browser takes it away when the page is not in front, so it is asked again. */
async function hold() {
  if (!navigator.wakeLock || asking || lock || !wanted.size || document.hidden) return;
  asking = true;
  try {
    const mine = lock = await navigator.wakeLock.request('screen');
    mine.addEventListener('release', () => { if (lock === mine) lock = null; });
  } catch { /* The battery is low, or this browser does not want it. The screen then goes dark as usual. */ }
  asking = false;
  if (!wanted.size) free();
}
function free() { const old = lock; lock = null; old?.release().catch(() => {}); }

/** Two may want it at the same time: 'talk' and 'read'. It ends when both are done. @param {boolean} on @param {string} [who] */
export function stayAwake(on, who = 'talk') {
  const before = wanted.size;
  if (on) wanted.add(who); else wanted.delete(who);
  if (Boolean(before) === Boolean(wanted.size)) return;
  if (keepAwake) return void keepAwake(on);
  if (!on) return free();
  if (!watching) { watching = true; document.addEventListener('visibilitychange', hold); }
  void hold();
}
