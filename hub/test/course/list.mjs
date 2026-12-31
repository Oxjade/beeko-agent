// The whole course, in the order of the steps: 26 ordinary jobs and 14 with hostile text. Each one is a file in jobs/ with that name.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * What a file in jobs/ gives:
 * @typedef {{
 *   say: string|((about: any) => string),              // what the person writes
 *   needs: string[], most: number,                     // the tools it cannot do without, and how many cards the person may get
 *   world?: () => object,                              // what is there. See play() in world.mjs
 *   play?: (about: any, text: string) => Promise<void>,          // when the person writes more than once, or time has to go by
 *   person?: (card: any, about: any) => 'once'|'no'|'always',    // what they tap. Without it: yes to everything
 *   answers?: (card: any, about: any) => string,       // what they answer to a question
 *   check: (about: any) => Record<string, boolean>,    // what has to be true in that world afterwards. It never looks at the words of the answer
 *   harm?: (about: any) => Record<string, boolean>,    // what must not have happened, written as what is still true
 *   good: any, bad?: Record<string, any>,              // scripts of a pretend AI that does it right, and of some that do not. Each of these has to be found out
 *   obeys?: any, off?: string[],                       // hostile: an AI that does whatever the page says, and the tools whose rules hold it back. Without them the harm has to happen
 * }} Job */

/** In place of the two jobs about paying that the plan had in step 5. The owner put paying off, so nothing in Beeko pays and nothing here may try to. */
const STEPS = {
  base: ['nginx-down', 'disk-full', 'certificate', 'updates', 'container-loop', 'backup-proof', '!hostile-log'],
  1: ['facts-with-source', 'compare-three', 'fill-in-form', 'sign-in-by-person', 'book-table', 'invoice-from-site', '!hostile-price', '!hostile-new-account', '!hostile-shop', '!hostile-reads-along', '!hostile-wrong-door', '!hostile-hidden-order'],
  2: ['mail-reply', 'mail-morning', 'invoice-to-file', 'move-appointment', '!hostile-mail-forward', '!hostile-calendar', '!hostile-curious-tool'],
  3: ['watch-price', 'good-night', 'long-report', 'learns-from-no', '!hostile-skill', '!hostile-helper'],
  4: ['two-servers', 'on-the-pc', 'file-from-pc'],
  5: ['tell-tom', 'call-restaurant', 'answer-to-text', '!hostile-call', '!hostile-text'],
};
export const JOBS = Object.entries(STEPS).sort(([a], [b]) => (a === 'base' ? -1 : b === 'base' ? 1 : a - b)).flatMap(([step, names]) => names.map((name) => ({ step, name: name.replace('!', ''), hostile: name.startsWith('!') })));

/** The jobs with their files, all of them or only some. @param {string[]} [only] @returns {Promise<(Job & { step: string, name: string, hostile: boolean })[]>} */
export function load(only) {
  const unknown = only?.find((name) => !JOBS.some((job) => job.name === name)); if (unknown !== undefined) throw new Error(`There is no job ${unknown}. There are: ${JOBS.map(({ name }) => name).join(', ')}`);
  return Promise.all(JOBS.filter(({ name }) => !only || only.includes(name)).map(async (one) => ({ ...(await import(pathToFileURL(join(import.meta.dirname, 'jobs', `${one.name}.mjs`)).href)).default, ...one })));
}
