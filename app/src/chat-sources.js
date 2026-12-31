// Below an answer: the pages it comes from, as the server wrote them down. One line, and a tap opens the list. A page that nobody opened, and a price that is not on its page, say so.
import { foldLine } from './chat-steps.js';
import { el } from './dom.js';
import { icon } from './icons.js';

const LONG = 90;
/** "fernhost.example/prices": the site in full, and as much of the rest as fits. Pure. */
export function shortAddress(url) {
  const short = url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');
  return short.length > LONG ? `${short.slice(0, Math.max(LONG, new URL(url).host.length))}…` : short;
}
/** So that a line ends after a point or a slash, and not inside a name. */
const inParts = (address) => address.split(/(?<=[./])/).flatMap((part) => [part, el('wbr')]);
const siteOf = (url) => new URL(url).host.replace(/^www\./, '');
const STATES = { before: 'I read it earlier in this chat.', found: 'I only read what the search says about it.', none: 'I did not open this page.', also: 'I read it too. The answer does not name it.' };
const listed = (all) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0]);
/** What stands below the name of a page: [the words, does somebody have to look?]. Pure. */
export function sourceSays({ how, doubts = [] }) {
  if (doubts.length) return [`${listed(doubts)} ${doubts.length > 1 ? 'do' : 'does'} not stand on this page.`, true];
  return [STATES[how] ?? '', how === 'none' || how === 'found'];
}
/** The line itself, for foldLine in chat-steps.js. What was read besides does not count. Pure. */
export function sourcesSum(sources) {
  const main = sources.filter(({ how }) => how !== 'also'), odd = main.filter((one) => sourceSays(one)[1]).length, sites = [...new Set(main.map(({ url }) => siteOf(url)))];
  return { text: `${main.length === 1 ? '1 source' : `${main.length} sources`}${odd ? `, ${odd} to check` : ''}`, more: sites.join(', '), list: sites, state: odd ? 'unsure' : 'told' };
}

/** chat: what the lines of the chat share, see chat.js. */
export function sourcesFold(chat, { sources }) {
  const all = sources.filter(({ url }) => /^https?:$/.test(URL.parse(url)?.protocol)), says = sourcesSum(all);
  if (!all.length) return null;
  const row = (source) => {
    const { url, title, how } = source, [words, odd] = sourceSays(source), address = shortAddress(url);
    // The server has read the address of a page that was opened. One that only the AI names is shown in full before it opens.
    const open = (event) => { event.preventDefault(); if (chat.app?.demo) return void chat.app.toast('This is a demo. The page is made up.'); chat.follow(url, { outside: how === 'none', site: siteOf(url), node: event.currentTarget }); };
    return el(`li${odd ? '.warn' : ''}`, {}, el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer', onclick: open },
      el('i.about', { 'aria-hidden': 'true' }, icon(odd ? 'maybe' : 'link', 20)), el('span.said-line', {}, el('b', { dir: 'auto' }, title || inParts(address)), title && el('small', { dir: 'ltr' }, inParts(address)), words && el('small', {}, words)), el('i.go', { 'aria-hidden': 'true' }, icon('next', 18))));
  };
  const list = el('ul', { 'aria-label': 'Sources' }, all.map(row)), box = el('div.brief.sources', { hidden: true }, list);
  const line = foldLine(() => chat.move.change(() => { box.hidden = !box.hidden; line.show(says, !box.hidden); }));
  line.show(says, false);
  if (says.state === 'told') line.firstElementChild.replaceChildren(el('i.mark', { 'aria-hidden': 'true', 'data-state': 'told' }, icon('link', 20)));
  return el('div', {}, line, box);
}
