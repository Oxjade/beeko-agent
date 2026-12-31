// One copy of Beeko for each data folder, one hand at a time on a file, and tidying up what a crash left behind.
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DRAFT_MS = 60_000, TURN_MS = 10_000;

/** Keeps the data folder for this copy. Null when another copy has it. The system gives it free when the program ends, however it ends. */
export const hold = (store) => take(store.path('beeko.lock'), 500); // A copy that is just ending gets a moment.
/** Does this while no other program does something under the same lock, and waits for its turn. */
export function alone(path, work) {
  const lock = take(path, TURN_MS);
  if (!lock) throw new Error('Another program is changing this right now. Try it again.');
  try { return work(); } finally { lock.close(); }
}
function take(path, timeout) {
  const lock = new DatabaseSync(path, { timeout });
  try {
    // The change is never saved. It is there because a file that belongs to somebody else opens without a word and then locks nothing.
    lock.exec('PRAGMA journal_mode = MEMORY; BEGIN EXCLUSIVE; PRAGMA user_version = 1');
    return lock;
  } catch (error) {
    lock.close();
    if (error.errcode === 5) return null;
    throw error;
  }
}
/** Removes drafts that a crash left behind, see writePrivate. They can hold a key. A young one may belong to the command beeko. */
export function sweep(folder) {
  for (const file of readdirSync(folder).filter((name) => /\.\d+\.tmp$/.test(name))) {
    const path = join(folder, file), made = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (Math.abs(Date.now() - made) > DRAFT_MS) rmSync(path, { force: true });
  }
}
