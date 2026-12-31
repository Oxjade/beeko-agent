// On the page Connections: how Beeko searches, its browser, and where it is signed in. Also the sheet for choosing a search, which a question in the chat opens too.
import { loader } from '../../../../look/signs.js';
import { el } from '../../dom.js';
import { icon } from '../../icons.js';
import { button, group, pending, row } from '../../parts.js';
import { SEARCHES, searchName, searchWays } from '../../search-ways.js';
import { actions, copy } from '../leaf.js';
import { living, oneOpen } from '../living.js';
import { reveal } from '../room.js';

/** What the row "Browser" says, and what can be done there. Pure. state: the message "browser". called: the name of the server. */
export function browserSays({ state, have, of, error, line, newer, small }, called) {
  if (state === 'loading') return { text: `Loading${of ? `, ${have ?? 0} of ${of} MB` : ''}`, part: of ? Math.min(1, (have ?? 0) / of) : 0, does: 'stop' };
  if (state === 'ready') return { text: 'Ready', error, does: newer ? 'update' : 'remove' };
  if (state === 'old') return { text: (error || `One line is missing on ${called}.`).replace(/:$/, '.'), line, does: !line ? 'look' : /\b(journalctl|logs)\b/.test(line) ? 'read' : 'copy' }; // One line repairs it, the other one only shows what is wrong.
  return { text: small ? 'Not installed. Not enough memory is free now.' : error ? 'Not installed. Loading it did not work.' : 'Not installed', error, does: small ? 'room' : 'install' }; // Without the memory it would only fail.
}
/** The way back to a page that is still open, or null. Pure. */
export function openSays(live, called) {
  if (live?.state === 'works') return { title: 'Beeko is on a website', text: `${live.site ? `${live.site}. ` : ''}You can look on and take over.` };
  if (live?.state === 'asks') return { title: 'The browser waits for you', text: [live.why, live.site && `The page is ${live.site}.`].filter(Boolean).join(' ') };
  if (live?.state !== 'open') return null;
  return live.by ? { title: 'The browser is open', text: `${live.by} has it.`, away: true } : { title: 'The browser is open', text: `${live.site ? `${live.site}. ` : ''}Beeko has it back after 5 minutes.` };
}
/** What the row "Search" says. The one that is a tap away names its drawback before the tap, under the rows, and after it. Pure. */
export const searchSays = (now) => (!now ? 'Not set up' : now === 'duckduckgo' ? `DuckDuckGo. ${LIMIT}` : searchName(now));
const LIMIT = SEARCHES.find(([own]) => own === 'duckduckgo')[2].split('. ').at(-1);
/** "shop.example", or "shop.example and 2 more". */
export const sitesSay = ([first, ...more]) => (more.length ? `${first} and ${more.length} more` : first ?? '');

/** The sign for searching. It is needed here only, so the list of signs that comes first does not hold it. */
function glass() { const sign = icon('again', 24); sign.innerHTML = '<path d="M10.8 4.5a6.3 6.3 0 1 0 0 12.6 6.3 6.3 0 0 0 0-12.6zM15.4 15.4l4.6 4.6"/>'; return sign; }

/**
 * The sheet for choosing a search. Resolves true when one was saved.
 * card: a question in the chat that waits for the same choice. The server closes it by itself, and the work goes on.
 * @param {any} app @param {{ card?: string }} [from]
 */
export async function chooseSearch(app, { card = app.hub.state.cards.find(({ pick }) => pick === 'search')?.id } = {}) {
  const { hub } = app, ways = searchWays(app, { card, done: () => sheet.close('done') });
  const off = !card && hub.state.last.browser?.search && button('Stop searching', async () => {
    const { ok, error } = await hub.change({ type: 'setSearch', use: '' }, 'browser', 'search');
    if (ok) sheet.close('done'); else ways.say(error);
  }, 'plain');
  const sheet = app.sheet({ title: 'How should Beeko search?', orb: app.root.classList.contains('wide-screen'), children: [el('div.scroll.ways-room', {}, ways.el), ways.go, off], onclose: () => ways.end() });
  return sheet.closed.then(() => ways.saved);
}

/** @returns {Node[]} the group with its rows. place.keep(off) ends what watches. */
export function rows(app, place) {
  const { hub } = app, called = app.called(), among = oneOpen(), whole = group({ title: 'The web' }), box = whole.querySelector('.rows'), drawback = reveal(el('p.note', {}, `DuckDuckGo is free. ${LIMIT}`), { above: 9 }), wait = pending(2);
  const change = (wanted) => hub.change({ type: 'setBrowser', id: undefined, ...wanted }, 'browser', 'browser').then((result) => { if (!result.ok) app.toast(result.error, { bad: true }); return result.ok; });

  /** What is missing can be put right from its row with one tap. The button is there only then, in the place of the arrow. */
  function quick(text, run) { const go = button(text, async () => { go.wait(loader('run', { label: text, size: 40 })); await run(); go.wait(null); }, 'small'); return go; }
  const offer = (line_, yes) => { line_.querySelector('.end').hidden = !yes; line_.querySelector('.go').hidden = yes; };
  async function setDuck() {
    const { ok, error } = await hub.change({ type: 'setSearch', use: 'duckduckgo', id: hub.state.cards.find(({ pick }) => pick === 'search')?.id }, 'browser', 'search');
    if (ok) app.device.buzz('done'); else app.toast(error, { bad: true }); // The row says the rest.
  }

  // ---- A page that is still open ----
  const back = row({ icon: 'eye', title: ' ', text: ' ', onclick: () => app.go('live'), more: true }), open = living(back);

  // ---- Search ----
  const search = row({ icon: 'again', title: 'Search', text: ' ', onclick: () => chooseSearch(app), end: quick('Use DuckDuckGo', setDuck), more: true }), way = living(search);
  search.querySelector('.tile').replaceChildren(glass());

  // ---- Browser ----
  const line = row({ icon: 'globe', title: 'Browser', text: ' ', onclick: () => {}, end: quick('Install', () => change({ install: true })), more: true }), bar = el('span.how-far', { role: 'progressbar', 'aria-label': 'Loading the browser', 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true }, el('i'));
  line.querySelector('.words').append(bar);
  let inside = null, now = null, kind = '';
  const browser = living(line, { among, inside: () => { const el_ = el('div.inside'); inside = { el: el_, shut: () => { inside = null; canInstall(); } }; kind = ''; fill(); canInstall(); return inside; } });
  async function remove() {
    if (await app.sure({ title: 'Remove the browser?', text: `Beeko can still search and read. The websites where it is signed in on ${called} ask for your password again.`, yes: 'Remove' })) change({ remove: true });
  }
  /** The opened row has the same button in full. */
  const canInstall = () => offer(line, Boolean(now && now.does === 'install' && !now.error && !inside));
  /** What stands in the opened row. It stays as it is while only the numbers change. */
  function fill() {
    if (!inside || !now) return;
    const { does, line: typed = '', error = '' } = now, next = `${does} ${typed} ${error}`;
    if (next === kind) return;
    kind = next;
    const go = (text, wanted, look = 'small white') => { const own = button(text, async () => { own.wait(loader('run', { label: text, size: 40 })); await change(wanted); own.wait(null); }, look); return own; };
    const again = () => button('Look again', () => hub.tell({ type: 'getBrowser' }), 'small');
    const copies = () => { const own = button('Copy', () => copy(app, typed, own), 'small white'); return own; }, wrong = error && el('p.warning', {}, error); // One for each state: a button can stand in one place only.
    inside.el.replaceChildren(...({
      install: () => [wrong, el('p.soft', {}, `With its own browser on ${called}, Beeko opens pages that need one, signs in where you let it, and fills in forms after your yes. It takes about 300 MB there.`), actions(go('Install the browser', { install: true }))],
      room: () => [wrong, el('p.soft', {}, `End something on ${called}, or take a larger server. Then look again.`), actions(again())],
      stop: () => [actions(go('Stop', { stop: true }, 'small'))],
      copy: () => [el('code.typed', { tabindex: '0' }, typed), actions(copies()), el('p.soft', {}, 'This page waits until it is ready.')],
      read: () => [el('code.typed', { tabindex: '0' }, typed), actions(copies(), again())],
      look: () => [actions(again())],
      remove: () => [wrong, el('p.soft', {}, 'Beeko asks before it sends a form or gives a file away. What you wrote in the chat it may type into a page that you allowed. While it is on a website you can look on and take over.'), actions(button('Remove the browser', remove, 'small'))],
      update: () => [wrong, el('p.soft', {}, 'A newer browser is there. It closes holes that bad pages could use.'), actions(go('Update the browser', { install: true })), actions(button('Remove the browser', remove, 'small'))],
    }[does]().filter(Boolean)));
  }

  // ---- Signed in at ----
  const signs = row({ icon: 'key', title: 'Signed in at', text: ' ', onclick: () => {}, more: true });
  let list = null, names = [];
  const signed = living(signs, { among, inside: () => { list = el('div.inside.sites'); show(); return { el: list, shut: () => { list = null; } }; } });
  function show() {
    list?.replaceChildren(...names.map((site) => el('div.site', {}, el('b', {}, site.split(/(?<=\.)/).flatMap((part, i) => (i ? [el('wbr'), part] : [part]))), button('Sign out', () => out(site, `Signed out at ${site}.`), 'small', { 'aria-label': `Sign out at ${site}` }))),
      el('p.soft', {}, 'Signing out here removes what the browser kept from this site. The site itself may still list the device.'), ...(names.length > 1 ? [button('Sign out everywhere', all, 'plain')] : []));
  }
  async function out(site, said) { if (await change({ signOut: site })) app.toast(said); }
  async function all() { if (await app.sure({ title: 'Sign out everywhere?', text: `Beeko is signed in at ${names.length} websites. To use them again it needs your password for each of them.`, yes: 'Sign out everywhere' })) out('*', 'Signed out everywhere.'); }

  box.replaceWith(wait);
  let first = true, was = '';
  place.keep(
    hub.follow(({ link }) => link, (link) => { if (link === 'online') hub.tell({ type: 'getBrowser' }); }),
    hub.follow(({ last }) => last.browser, (message) => {
      if (!message) return;
      now = browserSays(message, called);
      search.querySelector('small').textContent = searchSays(message.search);
      offer(search, !message.search); drawback.show(!message.search);
      line.querySelector('small').textContent = now.text;
      bar.hidden = now.part === undefined;
      if (now.part !== undefined) { bar.style.setProperty('--at', now.part.toFixed(3)); bar.setAttribute('aria-valuenow', String(Math.round(now.part * 100))); }
      names = [...message.sites];
      signs.querySelector('small').textContent = sitesSay(names);
      fill(); show(); canInstall();
      if (was === 'stop' && (now.line || (now.error && now.does === 'install'))) browser.open(); // The loading has just ended, and something is left to do or to know.
      was = now.does;
      if (first) { box.append(open.el, way.el, browser.el, signed.el); wait.replaceWith(box); }
      signed.show(names.length > 0);
      if (now.line && !browser.opened && first) browser.open(); // Something is left to do, so it stands there.
      first = false;
    }),
    hub.follow(({ last }) => last.browserLive, (live) => {
      const says = openSays(live, called);
      open.show(Boolean(says));
      if (!says) return;
      back.querySelector('b').textContent = says.title; back.querySelector('small').textContent = says.text;
      back.querySelector('.hit').disabled = Boolean(says.away); back.querySelector('.go').hidden = Boolean(says.away);
    }),
    open.end, way.end, browser.end, signed.end, drawback.end,
  );
  return [el('div', {}, whole, drawback.el)]; // Next to the group and not in it, as with ringing.
}
