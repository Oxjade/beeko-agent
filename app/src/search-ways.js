// The ways of searching, each with one sentence, and what has to be typed for it. The question in the chat and the row on the page Connections show the same ones.
import { fullAddress } from '../../shared/address.js';
import { MAX } from '../../shared/protocol.js';
import { after, calm } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { button, field } from './parts.js';
import { goTo } from './pages/leaf.js';
import { reveal } from './pages/room.js';

/** The searches there are: [value, name, sentence, what is asked for]. */
export const SEARCHES = [
  ['duckduckgo', 'DuckDuckGo', 'Free, and nothing to set up. It may stop answering when you search a lot.'],
  ['deepseek', 'DeepSeek', 'Uses the key you already have. About USD 0.75 for 1,000 searches.'],
  ['searxng', 'Your own SearXNG', 'Free. You run it yourself and enter its address.', 'address'],
  ['brave', 'Brave', 'The first 1,000 searches a month are free, then USD 5 for 1,000. Needs an account at Brave.', 'key'],
];
const BRAVE = 'https://brave.com/search/api/';
/** DeepSeek searches with the key of the AI, so it is only there when Beeko thinks with DeepSeek. Pure. */
export function searchesFor({ baseUrl = '' } = {}, now = '') {
  const own = /^https:\/\/api\.deepseek\.com(?:[/:]|$)/i.test(baseUrl);
  return SEARCHES.filter(([value]) => value !== 'deepseek' || own || now === 'deepseek');
}
export const searchName = (value) => SEARCHES.find(([own]) => own === value)?.[1] ?? (value ? value[0].toUpperCase() + value.slice(1) : 'Not set up');
const used = (value) => (value === 'searxng' ? 'your own SearXNG' : searchName(value));

let count = 0;
/**
 * @param {any} app
 * card: the question in the chat. The server closes it by itself when a search was saved, also from the page Connections, and the work goes on.
 * setup(): "Let Beeko set it up" was pressed. Without it, one sentence says how. wire(button, act): how a press counts. sent(answer): the choice is on its way.
 * done(): a search was saved. failed(): it was not, and the reason stands here.
 * @param {{ card?: string, setup?: () => void, wire?: (node: HTMLElement, act: () => void) => HTMLElement, sent?: (answer: Promise<any>) => void, done?: () => void, failed?: () => void }} how
 * @returns {{ el: HTMLElement, go: HTMLElement, saved: boolean, say(text?: string): void, end(): void }} go: "Check and save", or "Use DuckDuckGo" when nothing has to be typed
 */
export function searchWays(app, { card, setup, wire = (node, act) => { node.addEventListener('click', act); return node; }, sent = () => {}, done = () => {}, failed = () => {} }) {
  const { hub } = app, now = hub.state.last.browser?.search ?? '', all = searchesFor(hub.state.settings ?? {}, now), name = `way${++count}`;
  let use = all.some(([value]) => value === now) ? now : '', saved = false, busy = false;
  const box = ([value, own, text]) => el('label', {}, el('input', { type: 'radio', name, checked: value === use, 'aria-labelledby': `${name}${value}name`, 'aria-describedby': `${name}${value}`, onchange: () => { pick(value); near(); } }), el('span', {}, el('b', { id: `${name}${value}name` }, own), el('small', { id: `${name}${value}` }, text)), icon('check', 20));
  const keeps = (value) => (value === now ? 'Leave it empty to keep the one you have.' : ''), more = { autocomplete: 'off', autocapitalize: 'off', maxlength: String(MAX.address), onenter: () => save() };
  const address = field({ label: 'Address of your SearXNG', type: 'url', placeholder: 'http://192.168.1.20:8080', hint: keeps('searxng') || `Leave it empty when it runs on ${app.called()} in its usual place.`, ...more });
  const key = field({ label: 'Key from Brave', type: 'password', hint: keeps('brave'), ...more, maxlength: String(MAX.key) });
  const asks = Object.fromEntries(Object.entries({
    searxng: el('div.way-more', {}, address, now === 'searxng' ? null : setup ? el('div.way-setup', {}, el('p.soft', {}, `Beeko can set it up on ${app.called()} after your yes.`), wire(button('Let Beeko set it up', null, 'small'), () => setup())) : el('p.soft', {}, `Beeko can set it up on ${app.called()} after your yes. Ask for it in the chat.`)),
    brave: el('div.way-more', {}, key, el('p.soft', {}, 'You make the key on their page. ', el('button.web-link', { type: 'button', onclick: () => goTo(BRAVE) }, 'Open brave.com'))),
  }).map(([value, part]) => [value, reveal(part, { above: 14 })]));
  const wrong = el('p.below.way-wrong', { role: 'alert' }), radios = el('div.way-list', { role: 'radiogroup', 'aria-label': 'Search' }, all.map(box));
  const go = wire(button('Check and save', null), () => save());
  function pick(value) {
    use = value; go.disabled = !value; go.say(all.find(([own, , , asks_]) => own === value && !asks_) ? `Use ${searchName(value)}` : 'Check and save'); say();
    for (const [own, part] of Object.entries(asks)) part.show(own === value);
  }
  /** On a small phone the field comes up behind the button. */
  const near = () => after(450, () => asks[use]?.el.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }));
  function say(text = '') { wrong.textContent = text; address.error(); key.error(); }
  async function save() {
    if (!use || busy) return;
    say();
    const typed = use === 'searxng' ? address.value.trim() : '', secret = use === 'brave' ? key.value.trim() : '';
    if (use === 'brave' && !secret && now !== use) { key.error('Enter the key.'); return key.input.focus(); }
    if (typed) address.value = fullAddress(typed); // So the person sees what is really used.
    busy = true; radios.inert = true; go.wait(loader('bee', { label: 'Checking', size: 44 }));
    // The page Connections hears news of the browser too, and those are no answer to this.
    const answer = hub.want({ type: 'setSearch', id: card, use, ...(typed && { address: address.value }), ...(secret && { key: secret }) }, ['browser', 'settingsError'],
      (news) => (news.type === 'browser' ? news.search === use || null : news.about === 'search' ? { ok: false, error: news.error } : null));
    sent(answer);
    const { ok, error } = await answer;
    busy = false; radios.inert = false; go.wait(null);
    if (ok) { saved = true; app.orb.happy(); app.device.buzz('done'); done(); return app.toast(`Beeko searches with ${used(use)} now.`); }
    failed();
    const at = { searxng: address, brave: key }[use];
    if (at) { at.error(error); at.input.focus(); } else say(error);
  }
  const whole = el('div.ways-form', {}, radios, ...Object.values(asks).map((part) => part.el), wrong);
  pick(use);
  return {
    el: whole, go, say, get saved() { return saved; },
    end() { address.value = ''; key.value = ''; for (const part of Object.values(asks)) part.end(); }, // Nobody who finds the phone later reads a key here.
  };
}
