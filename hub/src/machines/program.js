// Beeko as a program on a machine that belongs to another one: it keeps the line and works there. It opens no port, shows no page, asks no AI and keeps no chat.
import { rmSync } from 'node:fs';
import brand from '../../../brand.json' with { type: 'json' };
import { hold, sweep } from '../hold.js';
import { typed } from '../says.js';
import { Store } from '../store.js';
import { Arm } from './arm.js';
import { labelOf, LINE_FILE, readJoined, saveTold } from './joined.js';

const FIRST_MS = 5000;

/** @param {{ onEvent: (event: { type: 'log', text: string }) => void, onOver: () => void, store?: Store }} options   onOver: the server no longer has this machine
 *  @returns {Promise<{ about: () => string, stop: () => Promise<void> }>} Rejects with a sentence for the person. final: another try would end the same way */
export async function startArm({ onEvent, onOver, store = new Store() }) {
  const joined = readJoined(store.folder), wrong = (message) => Object.assign(new Error(message), { final: true });
  if (joined.removed) throw wrong(`${joined.server} no longer has this machine. To let it in again, choose Add a machine on your phone, and type the line that it shows. For a ${brand.name} of its own: ${typed('join', '--leave')}`);
  const lock = hold(store);
  if (!lock) throw new Error(`${brand.name} is already running on this machine.`);
  sweep(store.folder);
  const log = (text) => onEvent({ type: 'log', text }), about = () => `This machine belongs to ${joined.server}, as ${labelOf(readJoined(store.folder) ?? joined)}.`;
  let was, first;
  const linked = new Promise((resolve) => { first = resolve; });
  const arm = new Arm({ store, on({ type, state, why, text }) {
    if (type === 'log') return log(text);
    first();
    const now = `${state} ${why ?? ''}`;
    if (now === was) return undefined; // It tries again and again, but says it once.
    was = now;
    store.write(LINE_FILE, { state, at: Date.now(), ...(why && { why }) });
    if (state !== 'removed') return log(state === 'online' ? `Connected to ${joined.server}.` : `There is no line to ${joined.server}. ${why ? `${why} ` : ''}It goes on trying.`);
    saveTold(store.folder, arm.me.id, { removed: true });
    log(`${joined.server} no longer has this machine. What was always allowed here and the services that were connected here have ended.`);
    return onOver();
  } });
  await Promise.race([linked, new Promise((resolve) => setTimeout(resolve, FIRST_MS).unref())]); // So that "beeko status" right after the start knows how it went.
  return {
    about,
    async stop() { try { await arm.close(); rmSync(store.path(LINE_FILE), { force: true }); } finally { lock.close(); } },
  };
}
