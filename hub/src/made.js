// Which files Beeko wrote itself, with a print of what stood in them. The rules for files and commands go by it, so nothing is dropped while the file is there.
import { statSync } from 'node:fs';
import { dirname } from 'node:path';

/** made: the newest, read and written with every file. older: the rest, which is written once in HALF files. */
export const MOST = 2000;
const HALF = MOST / 2;

/** All of them. @param {{ state: (name: string, fallback?: any) => any }} log @returns {Record<string, string>} */
export const madeIn = (log) => ({ ...log.state('made:older', {}), ...log.state('made', {}) });
/** The print of one file, or undefined when Beeko did not write it. */
export const madeAs = (log, path) => log.state('made', {})[path] ?? log.state('made:older', {})[path];
/** Beeko wrote this file. Without a print it belongs to the person now. */
export function noteMade(log, path, print) {
  const { [path]: _, ...made } = log.state('made', {}), older = log.state('made:older', {}), all = print ? [...Object.entries(made), [path, print]] : Object.entries(made), out = all.length > MOST ? all.splice(0, HALF) : [];
  if (out.length || Object.hasOwn(older, path)) { delete older[path]; log.setState('made:older', { ...older, ...Object.fromEntries(out) }); }
  log.setState('made', Object.fromEntries(all));
}
/** Once a day: forgets files that are gone. One whose folder is gone too may lie on a disk that is not connected right now, so it stays. */
export function forgetGone(log) {
  const is = (path) => { try { return Boolean(statSync(path, { throwIfNoEntry: false })); } catch { return true; } };
  for (const name of ['made', 'made:older']) {
    const all = Object.entries(log.state(name, {})), left = all.filter(([path]) => is(path) || !is(dirname(path)));
    if (left.length !== all.length) log.setState(name, Object.fromEntries(left));
  }
}
