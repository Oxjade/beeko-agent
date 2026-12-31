// A link that connects this phone to a server came from outside: from another app, a mail or a web page. Before it does anything the
// person sees whose address it is, and says yes with a tap that cannot happen by accident.
import { called } from './called.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { confirmSheet } from './sure.js';

const LONGEST = 80; // Letters of a name. Nobody checks a longer one.
const CALM = 1.5;   // Seconds without a tap before "Connect" counts.
const SHARED = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or']); // Before the ending of a country these belong to nobody, as in "example.co.uk".

/** Splits a host into { front, main, port }: main is the part that says whose it is, such as "example.com" in "home.example.com". */
export function partsOfHost(host) {
  const [, name, port = ''] = /^(\[.*\]|[^:]*)(:\d+)?$/.exec(host) ?? [null, host], pieces = name.split('.');
  if (name.startsWith('[') || pieces.every((piece) => /^\d+$/.test(piece))) return { front: '', main: name, port };
  const main = pieces.slice(pieces.at(-1).length < 3 && SHARED.has(pieces.at(-2)) ? -3 : -2).join('.');
  return { front: name.slice(0, -main.length), main, port };
}

const read = (address) => { try { return new URL(address); } catch { return {}; } }; // Empty when it leads nowhere.
/**
 * What to ask before this link is used. Pure.
 * origin: where the link leads. own: { origin, online } of the server this phone belongs to, or null. name: what it is called, or null when there is none.
 * @returns {{ error: string } | { title, text, yes, where?: { front, main, port }, note?: string }} error: it is not even asked
 */
export function questionOf(origin, { own = null, name = null, demo = false, page = false } = {}) {
  const { host = '', origin: address } = read(origin);
  if (!host) return { error: 'That link does not lead to a server.' };
  if (host.length > LONGEST) return { error: 'That link leads to a name that is too long to check, so I did not open it.' };
  const where = partsOfHost(host), note = /(^|\.)xn--/.test(host) ? 'This name is written with letters of another alphabet, which can look like ours.' : '';
  // Only while they talk to each other is it certain that this address is still the same server.
  if (!demo && own && read(own.origin).origin === address) {
    if (own.online) return { title: `This phone is already connected to ${called(name, { whole: 'title' })}.`, text: 'You only need to connect it again when something does not work.', yes: 'Connect again' };
    return { title: 'Connect to this server?', text: `This is the address of ${called(name, { whole: true })}, which is offline right now. Go on only when you made this code yourself.`, yes: 'Connect', where, note };
  }
  if (page) return { title: 'Open the page of this server?', text: 'Each server has its own page. Go on only when this one is yours.', yes: 'Open', where, note };
  const gone = demo ? ' The demo ends then.' : name !== null ? ` ${called(name, { start: true, whole: true })} will no longer be connected.` : '';
  return { title: 'Connect to this server?', text: `Something opened a link that connects this phone to a server. Go on only when it is yours.${gone}`, yes: 'Connect', where, note };
}

/** Asks. Resolves true or false. */
export const askFirst = (app, { title, text, yes, where, note }) => confirmSheet(app, { title, yes, no: 'Not now', danger: false, calm: CALM, children: [
  where && el('p.sure-where', { dir: 'ltr' }, el('i', { 'aria-hidden': 'true' }, icon('server', 22)), el('span', {}, where.front && el('span', {}, where.front), el('b', {}, where.main), where.port && el('span', {}, where.port))),
  note && el('p.warning', {}, note), el('p.soft', {}, text)] });

/** After connecting again: the entry this phone had before goes from the list of the server, and the new one gets its name. */
export async function replaceEntry(hub, old, fresh) {
  if (!old || old === fresh) return;
  const { ok } = await hub.loadPhones(), before = ok && hub.state.phones.find(({ id }) => id === old);
  if (!before || !(await hub.removePhone(old)).ok) return;
  await hub.renamePhone(fresh, before.name);
}
