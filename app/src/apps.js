// What another app of the phone does: Messages, WhatsApp, Phone, the contacts. Its links are real ones, because a browser opens another app only
// from a tap on a link. The phone app needs nothing of its own for them: Capacitor hands such a link to the phone.
import { after } from '../../look/motion.js';
import { has, native } from './device.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { button } from './parts.js';

const WAIT = 3000, CALL = 9000; // Milliseconds. An iPhone asks once more before it calls.

/** link: { label, url }. kind: the classes of a button, such as 'wide'. */
export const appLink = ({ label, url }, kind) => el(`a.app-link.${kind.split(' ').join('.')}`, { href: url, ...(url.startsWith('https:') && { target: '_blank', rel: 'noopener noreferrer' }) }, el('span', {}, label));

/** Right after a tap on such a link. over('opened') comes in the moment this page goes behind the other app, over('nothing') when it stays in front. Exactly one of them. */
export function watchOpening(url, over) {
  const end = (did) => { late(); document.removeEventListener('visibilitychange', look); removeEventListener('pagehide', gone); over(did); };
  const look = () => { if (document.hidden) end('opened'); }, gone = () => end('opened'), late = after(url.startsWith('tel:') ? CALL : WAIT, () => end('nothing'));
  document.addEventListener('visibilitychange', look); addEventListener('pagehide', gone);
}

/** One line to take along: its name, the text, and "Copy". */
export function copyRow(app, name, value) {
  const take = button('Copy', async () => {
    if (!(await app.device.copy(value))) return void app.toast('Copying is not allowed here. Hold the text to select it.', { bad: true });
    app.announce('Copied'); app.device.buzz('light'); take.say('Copied'); after(1600, () => take.say('Copy'));
  }, 'small soft-button', { 'aria-label': `Copy ${name || value}` });
  return el('div.copy-row', {}, el('span', {}, name && el('small', {}, name), el('b', { dir: 'auto' }, value)), take);
}

/** Under an answer: what was allowed and has not been opened yet, or not on this phone. */
export function waitingLinks({ app }, { open: { title, links } }) {
  const line = el('small', { role: 'status' }, 'Not opened yet. Tap to open it.');
  return el('div.app-links', {}, el('b', { dir: 'auto' }, title), line, el('div.app-row', {}, links.map((link, i) => {
    const node = appLink(link, i ? 'small soft-button' : 'small white');
    node.addEventListener('click', () => watchOpening(link.url, (did) => { line.textContent = did === 'opened' ? (/^tel:/.test(link.url) ? 'It is open in your phone app.' : 'It is ready in your messages app.') : 'Nothing opened. Try it on your phone.'; }));
    return node;
  })));
}

/** Under an answer: a phone call, word for word. */
export function talkFold({ app }, { talk: { name, seconds, lines, money = [], read } }) {
  const who = { us: app.name, them: name, ask: `${app.name} asked you`, you: 'You' }, long = seconds < 60 ? `${seconds} seconds` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} minutes`;
  return el('details.call-fold', {}, el('summary', {}, el('span', { dir: 'auto' }, `The call with ${name}, ${long}`), el('i.turn', { 'aria-hidden': 'true' }, icon('next', 18))),
    read && el('p.call-key', {}, el('b', {}, 'Agreed on the phone'), read), money.length > 0 && el('p.call-key', {}, el('b', {}, 'About money'), money.join(' ')),
    el('div.call-lines', {}, spokenLines(lines, who).map((node, i) => { node.classList.toggle('same', lines[i - 1]?.who === lines[i].who); return node; })));
}
export const spokenLines = (lines, who) => lines.map((line) => el(`p.call-${line.who}`, {}, el('b', {}, who[line.who]), el('span', { dir: 'auto' }, line.text)));

/** The phone shows its own list, and Beeko gets only the one that was chosen. @returns {Promise<{ name: string, numbers: string[] } | null>} */
export async function pickContact() {
  try {
    if (has('Lend')) return await native('Lend', 'contact', {});
    const [one] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
    return one ? { name: one.name?.[0] ?? '', numbers: [...new Set((one.tel ?? []).map((number) => number.trim()))].slice(0, 6) } : null;
  } catch { return null; }
}
