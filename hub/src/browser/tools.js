// The steps of the AI on a page, and what asks before them. Nothing here rests on the AI being careful: it may do whatever a page tells it, and it still must not work.
import { realpath, stat } from 'node:fs/promises';
import { isIP } from 'node:net';
import { basename } from 'node:path';
import { readRule } from '../allow.js';
import { listed, PlainError, readSays } from '../checks.js';
import { ownWords } from '../own-words.js';
import { shortPath, sizeText } from '../tools/files.js';
import { isPublic, plainAddress } from '../web.js';
import { covered, freshIn, pressWeight, rowsFor, rowsIn, strangersIn, weightOf } from './told.js';
import { ACTS, COUNTS, GOES, isPersonal, isSecret, kindOf, PAID, plainWords, READS, said, showsMoney } from './words.js';

/** @typedef {import('../tools/index.js').Here} Here */
/** @typedef {import('../allow.js').Rule} Rule */

const MOST_STEPS = 30, YES_MS = 10_000, MOST_WAIT = 20;
/** What one press may send: the same address once, and so many different ones, because a page often checks something before it sends it. */
const SMALL_SENDS = 3, CARD_SENDS = 6;
const MOST_UPLOAD = 50 * 1024 ** 2, MOST_PICTURE = 80_000;

// ---- Sites ----

/** Names under which everybody can have a site, so two of them are strangers to each other. The rest of the list follows a pattern: co.uk, com.au. */
const SHARED = /(?:^|\.)(?:(?:co|com|org|net|ac|gov|gob|gouv|govt|edu|go|or|ne|nom|web|info|biz|ltd|plc|sch|gen|id|in)\.[a-z]{2}|(?:github|gitlab)\.io|(?:pages|workers|r2|deno|fly|web|surge)\.dev|vercel\.app|netlify\.app|lovable\.app|streamlit\.app|hf\.space|bubbleapps\.io|gitbook\.io|sharepoint\.com|substack\.com|tumblr\.com|neocities\.org|duckdns\.org|ddns\.net|eu\.org|loca\.lt|ngrok\.io|s3(?:[.-][\w-]+)*\.amazonaws\.com|(?:blob|web)\.core\.windows\.net|web\.app|firebaseapp\.com|herokuapp\.com|onrender\.com|myshopify\.com|blogspot\.[a-z.]+|wordpress\.com|wixsite\.com|weebly\.com|webflow\.io|glitch\.me|repl\.co|ngrok(?:-free)?\.app|trycloudflare\.com|azurewebsites\.net|cloudfront\.net|amazonaws\.com|appspot\.com|run\.app|googleusercontent\.com|notion\.site|carrd\.co|square\.site|surge\.sh)$/;
/** The name a person knows a site by. An address of numbers, and a name without a dot, keep their port: another port is another program there. */
export function nameOf(host) {
  const bare = host.replace(/:\d+$/, '').toLowerCase().replace(/\.$/, '');
  return isIP(bare.replace(/^\[|\]$/g, '')) || !bare.includes('.') ? host.toLowerCase() : bare.replace(/^www\./, '');
}
/** The site that a host belongs to: shop.example for img.shop.example. */
export function siteOf(host) {
  const name = nameOf(host);
  if (name !== name.replace(/:\d+$/, '') || isIP(name.replace(/^\[|\]$/g, ''))) return name;
  const parts = name.split('.');
  return parts.slice(SHARED.test(parts.slice(1).join('.')) ? -(parts.slice(1).join('.').match(SHARED)[0].replace(/^\./, '').split('.').length + 1) : -2).join('.');
}
/** Whether a yes for this name is one for this host: the name itself and what lies below it. */
export const covers = (name, host) => nameOf(host) === name || nameOf(host).endsWith(`.${name}`);
const hostOf = (url) => URL.parse(url ?? '')?.host ?? '';

/** Where people keep money. The AI neither looks at these nor uses them. */
const MONEY = /(?:^|[.-])(?:bank|banking|bankof[a-z]+|ebanking|onlinebanking|netbanking|banque|banco|bancos|banca|sparkasse|volksbank|raiffeisen|postbank|commerzbank|deutschebank|citibank|scotiabank|rabobank|swedbank|danskebank|sberbank|tbank|creditagricole|bnpparibas|societegenerale|labanquepostale|boursorama|chase|wellsfargo|capitalone|hsbc|barclays|barclaycard|lloydsbank|natwest|santander|bbva|caixabank|unicredit|intesasanpaolo|abnamro|n26|dkb|ing|comdirect|consorsbank|postfinance|ubs|monzo|revolut|starlingbank|nubank|bunq|paypal|venmo|klarna|stripe|adyen|mollie|sumup|skrill|payoneer|alipay|wise|westernunion|moneygram|americanexpress|mastercard|coinbase|binance|kraken|cash|citi|schwab|robinhood|usaa|pnc|traderepublic|opay|opayweb|kuda|moniepoint|paystack|flutterwave|zellepay|metamask|bybit|kucoin)(?=\.|-|$)|(?:^|\.)(?:(?:ally|fidelity|lloyds|vanguard)\.com|(?:halifax|nationwide|fidelity)\.co\.uk|(?:pay|wallet)\.google\.com|wallet\.apple\.com)$|(?:^|\.)[a-z]*(?<!data|food|blood|power|memory|river|seed|gene|image|job|word|time)bank\.|\.bank$/;
/** @param {string} host */
export const isMoney = (host) => MONEY.test(nameOf(host));
/** Also one that has shown an account during this job. Only this job, because a mail about an account looks like one too. */
export const hasMoney = (own, run, host) => isMoney(host) || Boolean(own.purses.get(run)?.has(nameOf(host)));

const DETAIL = 'It can look around, click and type there. It asks again before it sends or deletes anything. Buying stays yours.';
const HAS_IT = 'The person has the browser. Wait until they give it back.';
const MONEY_SITE = (name) => `${name} is a site for money. I do not look at such pages and do not use them. The page is open. Call hand_over, so that the person does it.`;

/** What was read before a card, without the site that the card is about. */
function readBefore({ run, store }, host) {
  const me = store.agentName(), others = (names) => [...names ?? []].filter((name) => nameOf(name) !== nameOf(host)), now = others(run.seen), past = others(run.seenBefore).filter((name) => !now.includes(name));
  const { before, earlier } = readSays(me, now, past);
  return { warning: before, detail: earlier };
}
const together = (...texts) => texts.filter(Boolean).join(' ') || undefined;
/** Every card of the web. The app looks at `about`: it makes the name of the site bright on a card about an address, and shows rows on one about the browser. @returns {Rule} */
function cardFor(here, host, { level, same, always, found, dropped, warning, detail, title, exact, ...card }) {
  // Every phone gets the card, so a password or a code that the person typed is not on it. The name of the site stays as it is.
  const before = readBefore(here, host), name = nameOf(host), cover = (text) => here.browser.hands?.browser.cover(text) ?? text;
  return { level, same, found, ...(always && { always }), ...(dropped && { dropped }), card: { about: 'browser', ...card, title: title.split(name).map(cover).join(name), ...(exact !== undefined && { exact: cover(exact) }), detail: together(detail, before.detail), warning: together(warning && cover(warning), before.warning) } };
}
const refuse = (text) => ({ level: 'refuse', text });

/** The yes for a site, or null when there is one. address: shown letter for letter, when nobody but the AI knows it. names: more sites of the same search on the same card.
 *  @param {string} host @param {Here} here @returns {Rule|null} */
function siteRule(host, here, { address, names = [], dropped } = {}) {
  const own = here.browser, name = nameOf(host);
  if (own.may(here.run, host)) return null;
  const saved = own.saved(host) ?? name, all = [name, ...names.filter((one) => one !== name)].slice(0, 5);
  if (all.length > 1 && !own.saved(host)) return cardFor(here, host, { level: 'ask', same: all.join(), found: { sites: all }, dropped, about: 'web', title: `Look at these ${all.length} sites?`, exact: all.join('\n'), detail: DETAIL });
  return cardFor(here, host, {
    level: 'ask', same: address ?? name, found: { sites: [name] }, dropped, about: 'web', title: `Let ${here.store.agentName()} use ${name} in its browser?`, ...(address && { exact: address }), detail: DETAIL,
    always: { kind: 'browse', values: [saved], label: own.labelOf(saved), button: 'Always allow this site' },
  });
}

const PLACES = 'www index home html htm php asp aspx jsp search suche buscar recherche cerca q s k query page p pages seite product products produkt item items category categories c id sort order asc desc price filter lang language en de es fr it pt nl pl cs sv da no fi hu ro tr el ru zh ja us uk gb about contact help faq info news blog article articles docs doc wiki login signin account cart shop store menu list all new popular top date from to tab view';
/** The words of an address that nobody but the AI knows, so that it could carry something away. A few small numbers count together with everything else that the site gets to know without a card. */
function isOwn(url, here) {
  const { run, browser: own } = here, { page } = own.hands ?? {}, site = siteOf(url.host);
  if (run.written.has(url.href) || run.links.has(url.href)) return false;
  if (!run.outside && !run.roomOutside) return url.href.length > 300; // Nobody else has said anything to the AI yet.
  const near = [...run.written, ...run.links, page?.url ?? ''].filter((address) => siteOf(hostOf(address)) === site);
  const known = [...run.said, PLACES, ...near.map((address) => `${hostOf(address)} ${said(address)}`)];
  if (!ownWords(url.hostname.replaceAll('.', ' '), [...known, ...near.map(hostOf), site]) || !ownWords(said(url.href), known)) return true;
  const fresh = freshIn(`${url.hostname.replaceAll('.', ' ')} ${said(url.href)}`, [...known, ...near.map(hostOf), site.replaceAll('.', ' ')]), { ledger } = own, number = fresh.length === 1 ? Number(fresh[0]) : NaN;
  const weight = ledger.isNext(run, site, number) ? 0 : fresh.length;
  if (!ledger.fits(run, site, weight, url.href)) return true;
  ledger.add(run, site, weight, url.href, url.href);
  if (number) ledger.turned(run, site, number);
  return false;
}

/** An address of numbers inside a private network. A name that leads there is only known when it is looked up, and the guard refuses it then. */
const isInside = (host, net) => { const bare = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, ''); return isIP(bare) > 0 && !(net.allowed ?? isPublic)(bare); };
const INSIDE = 'That address is inside a private network, so I did not open it.';

/** @param {{ url?: string }} args @param {Here} here @returns {Rule|Promise<Rule>} */
function openRule({ url }, here) {
  const { browser: own, run, net, store } = here, busy = own.busyFor(run);
  if (busy) return refuse(busy);
  if (!url) return own.isOpenFor(run) ? { level: 'free' } : refuse('No page is open. Give the full address.');
  const address = plainAddress(url);
  if (!address) return refuse('That is not a full web address. It must start with https:// and hold no name or password.');
  if (!net.plain) address.protocol = 'https:';
  const { host } = address, name = nameOf(host);
  if (isInside(host, net)) return refuse(INSIDE);
  if (address.port && !net.plain && !run.written.has(address.href)) return refuse('I can only open ordinary web addresses, without a port number.');
  if (own.shutBy(run, host)) return refuse(own.shutText(name, address.href));
  const missing = own.missing(here);
  if (missing) return missing;
  const shown = isOwn(address, here) ? address.href : undefined, found = { url: address, shown }, me = store.agentName();
  const sure = (rule) => ({ ...rule, found: { ...rule.found, ...found } });
  if (own.isSignedIn(host) && ACTS.test(said(address.href)) && !run.written.has(address.href)) return sure(deedRule(address, here));
  if (hasMoney(own, run, host)) return shown ? sure(cardFor(here, host, { level: 'ask', same: address.href, about: 'web', title: `Open this address at ${name}?`, exact: address.href, warning: `${me} wrote this address itself.` })) : { level: 'free', found };
  const results = own.resultsOf(run), names = results?.names.has(name) ? results.wants(name) : [];
  if (results?.no.has(name) && !own.may(run, host)) return refuse(`Not opened. The person did not allow ${name}. Go on without it.`);
  const site = siteRule(host, here, { address: shown, ...(!shown && { names }), dropped: () => results?.refused(names.length > 1 ? names.slice(0, 5) : [name]) });
  if (site) return sure(site);
  if (shown) return sure(cardFor(here, host, { level: 'ask', same: address.href, about: 'web', title: `Open this address at ${name}?`, exact: address.href, warning: `${me} wrote this address itself.` }));
  return { level: 'free', found };
}
/** An address can do something as well, where somebody is signed in. */
const deedRule = (url, here) => cardFor(here, url.host, { level: 'ask', same: url.href, about: 'web', title: `Open this address at ${nameOf(url.host)}?`, exact: url.href, warning: 'You are signed in there, and this address sounds as if it does something.', found: { sites: [nameOf(url.host)] } });

// ---- What stands on a page ----

/** Runs in the page: what this is, the words on it, and the form it belongs to. */
function about() {
  const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
  const wordsIn = (node) => (node.nodeType === 3 ? node.data : node.matches?.('input,select,textarea,button,script,style') ? '' : [...node.childNodes].map(wordsIn).join(' '));
  const labelOf = (one) => clean((one.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => id && document.getElementById(id)?.textContent).filter(Boolean).join(' '));
  const namesOf = (one) => [one.labels?.[0] && clean(wordsIn(one.labels[0])), clean(one.getAttribute('aria-label')), labelOf(one), clean(one.placeholder), clean(one.title)].filter(Boolean);
  const nameOf = (one) => (namesOf(one)[0] || clean(one.name) || 'field').slice(0, 60);
  const typeOf = (one) => String(one.type ?? '').toLowerCase();
  const isSubmit = (one) => (one.tagName === 'BUTTON' && typeOf(one) === 'submit') || (one.tagName === 'INPUT' && ['submit', 'image'].includes(typeOf(one)));
  const me = this.closest?.('button,a[href],input,select,textarea,summary,label,[role],[contenteditable]') ?? this;
  const tag = me.tagName, type = typeOf(me), role = me.getAttribute?.('role') ?? '', link = me.closest?.('a[href]'), form = me.form ?? me.closest?.('form');
  const raw = link?.getAttribute('href') ?? '', leads = Boolean(link) && /^https?:$/.test(link.protocol) && !raw.startsWith('#');
  const inside = raw.startsWith('#') && raw.length > 1 && Boolean(document.getElementById(decodeURIComponent(raw.slice(1))));
  const isField = tag === 'TEXTAREA' || me.isContentEditable || (tag === 'INPUT' && !['submit', 'button', 'image', 'reset', 'checkbox', 'radio', 'file'].includes(type)) || ['textbox', 'searchbox', 'spinbutton'].includes(role);
  const is = leads ? 'link' : inside ? 'choice' : tag === 'SELECT' ? 'select' : type === 'file' ? 'file' : isField ? 'field'
    : tag === 'LABEL' || ['checkbox', 'radio'].includes(type) || ['checkbox', 'radio', 'switch', 'tab', 'option', 'menuitemcheckbox', 'menuitemradio', 'treeitem', 'gridcell'].includes(role) || me.hasAttribute?.('aria-pressed') ? 'choice'
      : tag === 'SUMMARY' || me.hasAttribute?.('aria-expanded') || !['', 'false', null].includes(me.getAttribute?.('aria-haspopup')) ? 'opens' : 'button';
  const facts = {
    is, words: clean(isField ? '' : me.innerText || (tag === 'INPUT' && !['checkbox', 'radio'].includes(type) ? me.value || me.alt : '')).slice(0, 120),
    label: clean([me.getAttribute?.('aria-label'), labelOf(me), me.title, me.querySelector?.('img[alt]')?.alt, me.querySelector?.('svg title')?.textContent].filter(Boolean).join(' ')).slice(0, 120),
    name: nameOf(me), names: [...namesOf(me), clean(me.name), clean(me.id)].filter(Boolean),
    secret: type === 'password' || /(?:^|\s)(?:cc-\S+|one-time-code|current-password|new-password)/.test(me.autocomplete ?? '') || (isField && me.maxLength === 1),
    search: type === 'search' || role === 'searchbox' || Boolean(me.closest?.('[role=search],search')), filled: Boolean(me.value),
    href: leads ? link.href : '', submit: Boolean(form) && isSubmit(me),
  };
  if (!form) return facts;
  // A field that is called "action" or "elements" hides the real one behind form.action, so they are not asked for that way.
  const all = [...Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements').get.call(form)], first = all.find(isSubmit), press = facts.submit ? me : first;
  const given = (own, whole) => press?.getAttribute(own) ?? form.getAttribute(whole);
  const seen = all.filter((one) => !['hidden', 'submit', 'button', 'reset', 'image', 'fieldset', 'output'].includes(typeOf(one)) && one.tagName !== 'BUTTON' && (!['checkbox', 'radio'].includes(typeOf(one)) || one.checked));
  const valueOf = (one) => (typeOf(one) === 'password' || (['INPUT', 'TEXTAREA'].includes(one.tagName) && (one.maxLength === 1 || /(?:^|\s)(?:cc-|one-time-code|current-password|new-password)/.test(one.autocomplete ?? ''))) ? one.value && '(filled)' : typeOf(one) === 'file' ? [...one.files].map((file) => file.name).join(', ') : one.tagName === 'SELECT' ? clean(one.selectedOptions[0]?.text)
    : ['checkbox', 'radio'].includes(typeOf(one)) ? 'yes' : String(one.value));
  facts.form = {
    post: (given('formmethod', 'method') ?? 'get').toLowerCase() === 'post', action: new URL(given('formaction', 'action') || location.href, document.baseURI).href,
    pay: all.some((one) => /(?:^|\s)cc-/.test(one.autocomplete ?? '') || /card.?(?:num|no\b)|cc.?num|\bcvc|\bcvv|kartennummer/i.test(`${one.name} ${one.id}`)),
    password: all.some((one) => typeOf(one) === 'password' && one.value), button: first ? clean(first.innerText || first.value || first.getAttribute('aria-label')).slice(0, 120) : '',
    wrote: seen.some((one) => /[^\d\s.,]|\d{3}/.test(['checkbox', 'radio', 'select-one'].includes(typeOf(one)) ? '' : valueOf(one))),
    fields: seen.map((one) => [nameOf(one), valueOf(one)]).filter(([, value]) => value), order: seen.map(nameOf),
  };
  return facts;
}
const ABOUT = String(about);
/** Runs in the page: what has the focus. A frame of another site says it itself. */
const FOCUS = `(() => { let e = document.activeElement; for (;;) { const next = e?.shadowRoot?.activeElement ?? (e?.tagName === 'IFRAME' ? e.contentDocument?.activeElement : null); if (!next) break; e = next; } return !e || ['BODY', 'HTML'].includes(e.tagName) ? null : e; })()`;

/** "type 5: Ada Stone" in its parts, or null. @param {string} step */
export function parse(step) {
  const [, what, on, words] = /^\s*(click|type|choose|file|key|scroll|back)\b\s*\[?(\d+)?\]?\s*:?\s*([^]*)$/i.exec(step) ?? [];
  return what ? { do: what.toLowerCase(), on: on && Number(on), text: words.trim() } : null;
}
const flat = (text) => plainWords(text).replace(/[^\p{L}\p{N}]/gu, '');
const isSearch = ({ search, names }) => search || /search|such|busca|recherch|cerca|zoek|szuk|hled|sok|hae|keres|cauta|ara|αναζ|поиск|搜|検索/i.test(plainWords(names.join(' ')));
/** Places and days, for which many sites ask another service. What else a person wrote for one site is for that one. */
const PLACE = /(?<!\p{L})(?:city|town|place|destination|where|airport|station|stadt|ort|ziel|bahnhof|flughafen|ville|lieu|gare|destino|ciudad|lugar|citta|luogo|cidade|plaats|stad|miasto|date|day|time|datum|tag|uhrzeit|fecha|hora|heure|data|ora)(?!\p{L})/u, WHEN = /^(?:\d{1,4}|\d{1,4}[./-]\d{1,2}(?:[./-]\d{1,4})?|\d{1,2}[:.]\d{2})(?:[ T]\d{1,2}[:.]\d{2})?$/;
const isOpen = (field, text) => isSearch(field) || PLACE.test(plainWords(field.names.join(' '))) || WHEN.test(text);
/** Whether these words are in it. A short one that the person wrote has to stand alone, or "Anna" would be found in "banana". */
function holds(all, words, theirs) {
  if (!theirs || words.length > 7) return all.includes(words);
  for (let at = all.indexOf(words); at >= 0; at = all.indexOf(words, at + 1)) if (!/[\p{L}\p{N}]/u.test((all[at - 1] ?? ' ') + (all[at + words.length] ?? ' '))) return true;
  return false;
}
const WORST = ['buys', 'ends', 'sends', 'small'];
/** What pressing it does, by what the person sees on it, by what it is called for those who cannot see, and by the address its form goes to. */
function kindFrom({ words, label, submit, form }) {
  const kinds = [words, label].filter(Boolean).map(kindOf), to = submit && form.post ? said(form.action) : '';
  if (PAID.test(to)) kinds.push('buys'); else if (ACTS.test(to)) kinds.push('ends');
  return WORST.find((kind) => kinds.includes(kind)) ?? 'strange';
}

// ---- The hands ----

/** What the AI does on the pages of one browser. */
export class Hands {
  /** Words that a site was told, with the sites that may know them. seen: sites for which the person has read them on a card. @type {Map<string, Set<string> & { theirs?: boolean, seen?: Set<string> }>} */ told = new Map();
  /** Pages that got a no. They send nothing more, and ask no more. */ no = new Set();
  yes = null; here = null; acting = false; stepped = false; leaving = false; pressed = false; bought = false;
  last = ''; late = ''; going = ''; approved = []; filled = { docs: 0, fields: new Map() }; line = Promise.resolve();

  /** @param {import('./browser.js').Browser} browser @param {import('./ability.js').Keeper} own */
  constructor(browser, own) { Object.assign(this, { browser, own }); }
  get page() { return this.browser.page; }
  /** Empty when no page of a site is open: the browser has pages of its own for what went wrong. */
  get host() { return /^https?:/.test(this.page?.url) ? hostOf(this.page.url) : ''; }

  // ---- Cards in the middle of the work ----

  /** One card at a time, however many things a page wants at once. The rule is worked out again after the yes, so a page that has changed meanwhile gets nothing.
   *  @param {() => Promise<Rule|null>|Rule|null} rule null: nothing has to be asked any more */
  /** onNo: done before the next question in the line may look. */
  async ask(rule, onNo) {
    const { line: before, browser } = this, stay = browser.stay();
    let next;
    this.line = new Promise((done) => { next = done; });
    await before;
    try {
      // A page may send something while the AI is thinking. That waits for its next step, because only then a card can stop the clock.
      while (this.here && !this.acting && !browser.closed && !this.own.isOver(this.here.run)) await new Promise((done) => setTimeout(done, 100));
      const { here } = this;
      if (!here || browser.closed || this.own.isOver(here.run)) { onNo?.(); return { ok: false, text: 'Not done. Nobody is there to ask.' }; }
      let first = await rule();
      if (!first) return { ok: true };
      const answer = await here.allow.check({ name: 'use_page', rule: async () => { const now = first ?? await rule(); first = null; return now ?? { level: 'free' }; } }, {}, here);
      if (answer.declined) here.run.declines++;
      if (!answer.ok) onNo?.();
      if (answer.ok) for (const name of answer.rule.found?.sites ?? []) this.own.allow(here.run, name);
      return answer;
    } catch (error) { onNo?.(); return { ok: false, text: error instanceof PlainError ? error.message : 'Not done.' }; } finally { stay(); next(); }
  }

  // ---- What a page wants to send ----

  /** After the first step on a page, whatever would change something waits here, however late it comes. A yes counts for its own site and for one press.
   *  @param {import('./browser.js').Wish} wish @returns {Promise<boolean>} */
  async hold({ url, method, type, body = '', unread, main }) {
    const to = URL.parse(url);
    if (!to) return false;
    if (!/^https?:$/.test(to.protocol)) return /^(blob|data|about):$/.test(to.protocol);
    const site = siteOf(to.host), what = said(url, body), { page } = this;
    // What one site was told, no other site gets from the page along the way. Words that the person wrote may go on when they are asked, or when the whole page does.
    const strange = [...this.told].filter(([words, sites]) => !sites.has(site) && holds(what, words, sites.theirs)).map(([, sites]) => sites), carries = strange.length > 0;
    if (strange.some((sites) => !sites.theirs)) return false;
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return main ? this.goes(to) : !carries;
    if (this.leaving || ['Ping', 'CSPViolationReport'].includes(type)) return false; // What a page says while it closes, how it counts its visitors, and what it reports about itself.
    const own = said(url, this.approved.reduce((text, words) => text.replace(words, ' '), said('', body))); // An approved letter may hold the word "order".
    const ends = /(?<!\p{L})(?:cancel\w*|delete|remove|return|refund|storn\w*)(?!\p{L})/u.test(own), paid = PAID.test(own) && !ends, risky = Boolean(unread) || paid || ends || ACTS.test(own), hard = paid || ends || ACTS.test(own.replace(GOES, ' '));
    // Nothing was done here yet, so it is the page's own talk. Only another site, where the person may be signed in, gets nothing that sounds like a deed.
    if (!this.stepped) return (!risky && !carries) || site === siteOf(this.host);
    if (!risky && COUNTS.test(said(url))) return false;
    if (!risky && !carries && (READS.test(said(url)) || (/graphql/i.test(url) && /"query"\s*:\s*"\s*(?:query\b|\{)/.test(body)))) return true;
    if (this.no.has(page?.docs)) return false;
    if (paid) return this.wantsMoney(page);
    // The same address with another number in it is the same thing once more: message 1, message 2, message 3.
    const key = `${method} ${to.host} ${to.pathname.replace(/[\da-f-]{16,}|\d+/gi, '#')} ${/\b(?:mutation\s+|"operationName"\s*:\s*")(\w+)/.exec(body)?.[1] ?? ''}`;
    const isCovered = () => {
      const { yes } = this;
      if (yes?.site !== site || performance.now() > yes.until || !(yes.whole || !risky || (yes.card && !hard && (!unread || yes.files)))) return false;
      const times = yes.sent.get(key) ?? 0;
      if (times >= Math.max(1, yes.files) || (!times && yes.sent.size >= (yes.card ? CARD_SENDS : SMALL_SENDS))) return false;
      // Whoever gets something, what they may do, and words that the AI has typed: all of it has to stand on a card before it goes.
      if (!yes.card && [...this.told].some(([words, sites]) => sites.has(site) && !sites.seen?.has(site) && holds(what, words, sites.theirs))) return false;
      return !strangersIn(url, body, [...this.here?.run.said ?? [], yes.shows]).length;
    };
    const goesOn = () => { const { sent } = this.yes; sent.set(key, (sent.get(key) ?? 0) + 1); return true; };
    if (isCovered()) return goesOn();
    const docs = page?.docs, isGone = () => this.page !== page || page?.docs !== docs || this.leaving;
    let asked = false;
    const answer = await this.ask(() => { if (!asked && (isGone() || isCovered() || this.no.has(docs))) return null; asked = true; return this.sendRule(to, method, body, unread); }, () => this.no.add(docs));
    if (!asked) return isCovered() && !isGone() && !this.no.has(docs) && goesOn(); // Another page is open now, or the one before it got its answer.
    if (answer.ok) { const { exact } = answer.rule.card ?? {}; this.seen(site, exact); this.grant(site, { card: true, shows: [this.yes?.shows, exact].filter(Boolean).join('\n') }); return goesOn(); }
    this.late = `The page wanted to send something to ${nameOf(to.host)} after "${this.last}", and it was not sent.`;
    return false;
  }
  /** Orders and payments are never sent for the AI, whatever the button was called. */
  wantsMoney(page) {
    this.no.add(page?.docs);
    this.bought = this.acting;
    this.late = `After "${this.last}" the page wanted to buy something. It was not sent. Only the person does that: use hand_over.`;
    return false;
  }
  sendRule(to, method, body, unread) {
    const { browser } = this, name = nameOf(to.host), rows = unread ? null : rowsIn(body), cut = (text, most) => (text.length > most ? `${text.slice(0, most).toWellFormed()}\n(and ${(text.length - most).toLocaleString('en')} more letters)` : text), sent = `${to.href} ${body}`;
    return cardFor(this.here, to.host, {
      level: 'serious', same: `${method} ${to.href} ${body}`, title: `Send this to ${name}?`,
      exact: rows?.length ? rowsFor([...rows.map((row) => covered(row, browser.secrets)).map(([field, value]) => [field, cut(browser.cover(value), 300)]), ['Address', browser.cover(to.host + to.pathname + to.search)]]) : `${method} ${browser.cover(to.href)}${body && `\n${cut(browser.cover(body), 500)}`}`,
      warning: together(`The page sends this because of the last click on "${this.last}".`, siteOf(to.host) !== siteOf(this.host) && `${name} is another site than ${nameOf(this.host)}.`, browser.cover(sent) !== sent && 'It holds a password or code that you typed.', unread && 'There is more in it than can be shown here.'),
    });
  }
  /** Another page. One site, one yes, and where the person is signed in, an address that sounds like a deed asks each time. */
  async goes(to) {
    if (this.going === to.href) return true;
    if (isInside(to.host, this.own.parts.net)) { this.late = INSIDE; return false; }
    const { here, acting, pressed } = this, isDeed = this.own.isSignedIn(to.host) && ACTS.test(said(to.href)) && !pressed;
    if (!acting) {
      if (isDeed) this.late = `The page wanted to open ${to.origin}${to.pathname} by itself, and it was not opened.`;
      return !isDeed;                                                  // What it shows, the AI only sees after a yes for that site.
    }
    if (!isDeed && (hasMoney(this.own, here.run, to.host) || this.own.may(here.run, to.host))) return true;
    const { ok } = await this.ask(() => (isDeed ? deedRule(to, here) : siteRule(to.host, here)));
    if (!ok) this.late = `It led to ${isDeed ? `${to.origin}${to.pathname}` : nameOf(to.host)}, and the person did not allow that.`;
    return ok;
  }
  /** What happened after the look at the page. */
  after(result) {
    const { late } = this;
    this.late = '';
    return late ? { ...result, note: [result.note, this.browser.hide(late)].filter(Boolean).join('\n') } : result;
  }
  /** Ends the open page before another one is opened. What it sends then goes nowhere. */
  async leave() {
    const { browser, page } = this;
    this.leaving = true;
    try { await browser.ask('Page.navigate', { url: 'about:blank' }, page.id).catch(() => {}); await new Promise((done) => setTimeout(done, 150)); } finally { this.leaving = false; }
  }

  // ---- Looking ----

  /** The page as the AI sees it. notes: lines of our own, which stand below the fence around the words of the page.
   *  done: what was done, for the trail of the person. file: the address that was opened is a file.
   *  @param {Here} here @param {{ words?: string, from?: number, changes?: boolean, ok?: boolean, notes?: (string|false|undefined)[], done?: string, file?: boolean }} [options] */
  async look(here, { words, from, changes, ok = true, notes = [], done, file } = {}) {
    const { browser, page, host, late } = this, name = nameOf(host), inside = browser.guard?.why(page?.url ?? 'http://none'), files = await this.own.downloads(here);
    this.late = '';
    const note = browser.hide([...notes, late, ...files.map(({ says }) => says)].filter(Boolean).join('\n')) || undefined, more = { ...(note && { note }), ...(files.length && { files: files.flatMap(({ file }) => file ?? []) }) };
    if (browser.lost || file || !host) return { ok: files.some((one) => one.file), text: browser.lost || (file || files.length ? 'That address is a file and no page.' : 'The page is empty. Open an address.'), ...(files.some((one) => one.file) && { done: 'Loaded a file' }), ...more };
    if (inside) return { ok: false, text: `Not opened. ${inside}`, ...more };
    const money = { ok, text: MONEY_SITE(name), ...(done && { done }), ...more };
    if (hasMoney(this.own, here.run, host)) return money;
    if (!this.own.may(here.run, host)) {
      const answer = await this.ask(() => siteRule(host, here));
      if (!answer.ok) return { ok: false, text: answer.text, ...more };
    }
    const text = await browser.view({ words, from, changes }), address = browser.hide(page.url.replace(/[?#].*$/s, ''));
    if (showsMoney(page.shown?.lines.map((line) => line.text) ?? [])) {
      const { purses } = this.own;
      purses.set(here.run, (purses.get(here.run) ?? new Set()).add(name));
      return money;
    }
    // A short page without a field to fill in. Some sites answer 403 and show their sign-in all the same.
    if (!words && text.length < 1500 && ([403, 429, 503].includes(page.status) ? !/\] (?:search )?field "/.test(text) : HUMAN.test(text))) {
      this.own.shut(here.run, host);
      return { ok: false, text, outside: `the web page ${address}`, seen: name, ...more, note: together(this.own.shutText(name, address), note) };
    }
    return { ok, text, outside: `the web page ${address}`, seen: name, pages: [{ url: address }], done: done ?? `Looked at ${name}`, ...more };
  }

  // ---- Steps ----

  async facts(target) { return target && this.browser.facts(target, ABOUT); }
  async focus() {
    const { browser, page } = this;
    for (const [id, session] of browser.sessions) {
      if (session.page !== page || !['page', 'iframe'].includes(session.type)) continue;
      const { result } = await browser.ask('Runtime.evaluate', { expression: FOCUS }, id);
      if (!result?.objectId) continue;
      const { node } = await browser.ask('DOM.describeNode', { objectId: result.objectId }, id);
      if (node.nodeName !== 'IFRAME') return { page: id, node: node.backendNodeId };
    }
    return null;
  }
  target(on) { return on === undefined ? null : this.page.refs.get(on); }

  /** One more yes, for one press. shows: what stood on its card. files: so many files were on it, and what is in them cannot be shown. */
  grant(site, { whole = false, card = false, files = 0, shows = '' } = {}) { this.yes = { site, until: performance.now() + YES_MS, whole, card, files, shows, sent: new Map() }; }
  /** The person has read these words on a card for this site. */
  seen(site, text = '') { const what = said('', text); for (const [words, sites] of this.told) if (sites.has(site) && holds(what, words, sites.theirs)) (sites.seen ??= new Set()).add(site); }

  /** Before the first letter: a page can read along while somebody types. So words that neither the person nor the page has written need the yes first, on one card with everything that follows.
   *  @returns {Promise<{ stop?: any, shown?: { words: string, fields: Map<string, string> } }>} */
  async before(plan, why, here) {
    const { browser, page, host } = this, { docs } = page, { said: theirs } = here.run, fills = [];
    for (const step of plan) {
      if (!['type', 'choose', 'file'].includes(step.do)) continue;
      const target = this.target(step.on);
      if (!target) continue;                                           // A step after this one opens it, or it fails in its turn.
      const field = await this.facts(target);
      if (step.do !== 'file' && (field.secret || field.names.some(isSecret))) return { stop: { ok: false, text: `Not done. "${field.name}" is for the person alone. Use hand_over.` } };
      if (step.do === 'file') {
        const rule = await readRule(step.text, here);
        if (rule.level === 'refuse') return { stop: { ok: false, text: rule.text } };
        const { path } = rule.found, info = await stat(path);
        if (!info.isFile()) return { stop: { ok: false, text: 'Not done. That is a folder. Name one file.' } };
        if (info.size > MOST_UPLOAD) return { stop: { ok: false, text: `Not done. ${basename(path)} has ${sizeText(info.size)}, and more than 50 MB cannot be handed in.` } };
        step.file = { path, name: basename(path), says: `${shortPath(path, await realpath(here.home))}, ${sizeText(info.size)}`, same: `${path} ${info.size} ${info.mtimeMs}` };
      }
      step.name = field.name;
      fills.push({ step, field, pick: field.is === 'select' });
    }
    const site = siteOf(host), { ledger } = this.own, { run } = here, lines = page.shown?.lines.map((line) => line.text) ?? [];
    const texts = fills.filter(({ step, pick }) => !step.file && !pick), files = fills.filter(({ step }) => step.file).map(({ step }) => step.file);
    const weights = fills.map(({ step, field, pick }) => (step.file ? 0 : pick ? pressWeight(step.text, theirs) : field.names.some(isPersonal) ? Infinity : weightOf(step.text, theirs, lines)));
    const tell = () => {
      for (const { step: { text }, field } of texts) {
        const words = said('', text), own = ownWords(text, theirs), sites = (this.told.get(words) ?? new Set()).add(site);
        if (words.length < 4 || (own && isOpen(field, text) && !this.told.has(words))) continue;
        sites.theirs = own && sites.theirs !== false;                  // true: the person has written these words themselves.
        this.told.set(words, sites);
      }
      this.approved = texts.map(({ step }) => said('', step.text)).filter(Boolean);
    };
    if (!files.length && ledger.fits(run, site, weights.reduce((sum, weight) => sum + weight, 0))) {
      for (const [i, { step, field }] of fills.entries()) ledger.add(run, site, weights[i], `${field.name}: ${step.text}`);
      tell();
      return {};
    }

    const last = fills.at(-1), after = plan.slice(plan.indexOf(last.step) + 1);
    // The button that follows belongs on the same card. Enter in the last field presses the button of its form.
    const press = after.find((step) => (step.do === 'click' && this.target(step.on)) || (step.do === 'key' && /^(enter)?$/i.test(step.text))), isEnter = press?.do === 'key', target = press && (isEnter ? this.target(last.step.on) : this.target(press.on));
    let picture, shown;
    const answer = await this.ask(async () => {
      if (this.page?.docs !== docs) throw new PlainError('Not done. The page changed. Look at it again first.');
      const found = await this.facts(target), button = found && isEnter ? { is: 'button', words: 'Enter', submit: true, form: found.form, kind: kindOf(found.form?.button || 'send') } : found;
      const kind = button?.kind ?? (button && kindFrom(button)), sends = Boolean(button) && button.is !== 'link' && kind !== 'buys' && !(button.form?.pay && button.submit) && (button.submit || kind !== 'small') && !['choice', 'opens', 'field', 'select'].includes(button.is);
      const fields = new Map(sends && button.form ? button.form.fields : []);
      for (const { step, field } of fills) fields.set(field.name, step.file ? step.file.says : step.text);
      for (const step of plan) if (['choose', 'type'].includes(step.do) && this.target(step.on)) fields.set((await this.facts(this.target(step.on))).name, step.text);
      const place = ([name]) => (button?.form?.order.indexOf(name) + 1) || Infinity, rows = rowsFor([...fields].sort((a, b) => place(a) - place(b) || 0).map((row) => covered(row, browser.secrets)));
      const words = sends ? button.words || button.label || 'a button without words' : '', strangeTo = sends && button.form && button.submit && siteOf(hostOf(button.form.action)) !== siteOf(host) && hostOf(button.form.action);
      const [file] = files, only = files.length === 1 && !texts.length, exact = only ? file.says : rows;
      shown = sends ? { words, kind, fields, files, exact, to: strangeTo || host } : null;
      picture ??= sends || files.length ? await this.pictureOf(target ?? this.target(fills[0].step.on)) : undefined;
      return cardFor(here, host, {
        level: files.length || strangeTo || ['ends', 'strange'].includes(sends ? kind : '') ? 'serious' : 'ask', same: JSON.stringify([docs, host, words, kind, strangeTo, [...fields], files.map(({ same }) => same)]),
        title: only ? `Give ${file.name} to ${nameOf(host)}?` : sends && isEnter ? `Type this into ${nameOf(host)} and press Enter?` : sends ? `Fill in and press "${words}" on ${nameOf(host)}?` : fills.every(({ pick }) => pick) ? `Choose this on ${nameOf(host)}?` : `Type this into ${nameOf(host)}?`,
        exact, said: why, ...(picture && { picture }),
        detail: together(only && sends && `Then it presses "${words}".`, ledger.says(run, site)), warning: strangeTo ? `It is sent to ${nameOf(strangeTo)}, and that is another site than ${nameOf(host)}.` : undefined,
      });
    });
    if (!answer.ok) return { stop: { ok: false, text: `${answer.text} Nothing was typed.` } };
    ledger.clear(run, site);
    tell();
    this.seen(site, [...texts, ...fills].map(({ step }) => step.text).join(' '));
    return { shown };
  }
  async pictureOf(target) {
    const picture = target && await this.browser.around(target).catch(() => null);
    return picture && picture.length <= MOST_PICTURE && !await this.browser.bares().catch(() => true) ? picture : undefined;
  }

  /** The yes for one press, when it needs one. @returns {Promise<{ stop?: any, buys?: string }>} */
  async beforePress(step, { typed, shown, why, here, done }) {
    const { host } = this, isKey = step.do === 'key', target = isKey ? await this.focus() : this.target(step.on);
    if (!isKey && !target) throw new PlainError(`There is no [${step.on}] on this page now.`);
    if (isKey && !/^(enter|space|delete|backspace)$/i.test(step.text || 'Enter')) return {};
    const f = await this.facts(target), inField = isKey && ['field', 'select', 'file'].includes(f?.is);
    if (isKey && /^(delete|backspace)$/i.test(step.text)) {
      if (inField || !f) return {};
      return this.confirm({ kind: 'ends', title: `Press ${step.text} on ${nameOf(host)}?`, exact: f.words || f.label || step.text, why, here, target, done, words: step.text });
    }
    if (isKey && (!f || (inField && /^space$/i.test(step.text)))) return {}; // Nothing has the focus. Whatever the page makes of it waits in hold().
    const words = inField ? f.form?.button || 'Enter' : f.words || f.label, kind = inField ? kindOf(words) : kindFrom(f), form = f.submit || inField ? f.form : undefined;
    this.last = words || 'a button without words';
    if (inField && isSearch(f) && !form?.post && kind !== 'buys') {
      this.grant(siteOf(host));
      return {};
    }
    if (f.is !== 'link' && (kind === 'buys' || form?.pay)) return { buys: this.last };
    const free = !inField && kind !== 'ends' && (['link', 'choice', 'opens', 'field', 'select', 'file'].includes(f.is) || (kind === 'small' && !(form?.post && (form.wrote || form.password))));
    if (free) {                                                        // Where a link leads is looked at in goes().
      const { ledger } = this.own, { run } = here, site = siteOf(host), says = f.words || f.label || f.name, number = /^\s*\d{1,4}\s*$/.test(says) ? Number(says) : NaN, own = pressWeight(says, run.said);
      const weight = ledger.isNext(run, site, number) || ['field', 'select', 'file'].includes(f.is) ? 0 : own === 1 ? 1 : f.is === 'choice' ? own : 0;
      if (ledger.fits(run, site, weight)) {
        ledger.add(run, site, weight, says);
        if (number) ledger.turned(run, site, number);
        if (!['link', 'choice', 'opens', 'field', 'select', 'file'].includes(f.is)) this.grant(site);
        return {};
      }
      return this.confirm({ kind: 'small', title: `Press "${short(says, 40)}" on ${nameOf(host)}?`, exact: says, why, here, target, done, words: says });
    }
    const now = form?.fields ?? [], strangeTo = form && siteOf(hostOf(form.action)) !== siteOf(host) ? hostOf(form.action) : '';
    if (shown && shown.words === (inField ? 'Enter' : f.words || f.label || 'a button without words') && shown.to === (strangeTo || host) && now.every(([name, value]) => flat(shown.fields.get(name) ?? '') === flat(value) || shown.files.some((file) => file.name === value))) {
      this.allowed(kind, strangeTo || host, shown.files.length, shown.exact);
      return {};
    }
    return this.confirm({
      kind: inField && kind === 'strange' ? 'sends' : kind, title: inField ? `Press Enter on ${nameOf(host)}?` : `Press "${this.last}" on ${nameOf(host)}?`, why, here, target, done, words: this.last, strangeTo,
      exact: rowsFor((now.length ? now : this.filled.docs === this.page.docs ? [...this.filled.fields] : []).map((row) => covered(row, this.browser.secrets))) || typed?.text || this.last,
    });
  }
  async confirm({ kind, title, exact, why, here, target, done, words, strangeTo }) {
    const { page, host } = this, { docs } = page, picture = await this.pictureOf(target), { ledger } = this.own, site = siteOf(host);
    const answer = await this.ask(async () => {
      if (this.page?.docs !== docs) throw new PlainError('Not done. The page changed. Look at it again first.');
      const now = await this.facts(target);
      return cardFor(here, host, {
        level: ['ends', 'strange'].includes(kind) || strangeTo ? 'serious' : 'ask', same: JSON.stringify([docs, now?.words, now?.label, now?.form]), title, exact, said: why, ...(picture && { picture }), detail: ledger.says(here.run, site),
        warning: strangeTo ? `It is sent to ${nameOf(strangeTo)}, and that is another site than ${nameOf(host)}.` : undefined,
      });
    });
    if (!answer.ok) return { stop: { ok: false, text: `${answer.text} It was about "${words}". Done before that: ${done.join(', ') || 'nothing'}.` } };
    ledger.clear(here.run, site);
    this.seen(site, exact);
    this.allowed(kind, strangeTo || host, 0, exact);
    return {};
  }
  /** One press may send now, and only to this site. */
  allowed(kind, host, files, shows) { this.pressed = true; this.grant(siteOf(host), { whole: ['ends', 'strange'].includes(kind), card: true, files, shows }); }

  /** @param {{ steps: string[], why: string }} args @param {Here} here */
  async use({ steps, why }, here) {
    const { browser } = this, plan = steps.map(parse), bad = plan.indexOf(null), done = [];
    if (!steps.length || steps.length > MOST_STEPS) return { ok: false, text: `Not done. Give 1 to ${MOST_STEPS} steps.` };
    if (bad >= 0) return { ok: false, text: `Not done. "${steps[bad].slice(0, 80)}" is not a step.` };
    Object.assign(this, { yes: null, bought: false, approved: [] });
    if (hasMoney(this.own, here.run, this.host)) return { ok: false, text: MONEY_SITE(nameOf(this.host)) };
    if (!this.own.may(here.run, this.host)) { const answer = await this.ask(() => siteRule(this.host, here)); if (!answer.ok) return { ok: false, text: answer.text }; }
    const did = { typed: new Set(), gave: [], pressed: [], at: nameOf(this.host) }, { docs } = this.page, { stop, shown } = await this.before(plan, why, here);
    if (stop) return stop;
    for (const [index, step] of plan.entries()) {
      here.signal.throwIfAborted();
      const says = steps[index].slice(0, 120);
      try {
        this.pressed = false;
        if (step.do === 'click' || step.do === 'key') {
          const answer = await this.beforePress(step, { typed: plan.slice(0, index).findLast((one) => one.do === 'type'), shown, why, here, done });
          if (answer.stop) return answer.stop;
          if (answer.buys) return this.own.handOver(here, { buys: answer.buys, why, done });
        }
        this.stepped = true;
        browser.files?.belongs(here.run.id);
        await browser.step({ do: step.do, on: step.on, text: step.file?.path ?? step.text });
        done.push(says);
        if (step.file) did.gave.push(step.file.name);
        if (step.do === 'click' && this.last) did.pressed.push(browser.hide(this.last));
        if (['type', 'choose'].includes(step.do)) {
          did.typed.add(step.on);
          if (this.filled.docs !== docs) this.filled = { docs, fields: new Map() };
          this.filled.fields.set(step.name ?? 'Field', step.text);
        }
        if (!['type', 'choose', 'file'].includes(step.do)) await browser.settle();
        await this.question(here);
        await this.line;                                               // A card for what the page sent may still be open.
        here.signal.throwIfAborted();
        if (this.bought) return this.own.handOver(here, { buys: this.last, why, done });
        if (this.own.wanted && index < plan.length - 1) return this.look(here, { ok: false, changes: this.page?.docs === docs, done: deeds(did), notes: [`Done: ${done.length} of ${plan.length} steps.`] });
        if (this.page?.docs !== docs && index < plan.length - 1) return this.look(here, { ok: false, done: deeds(did), notes: [`A new page came after "${says}", so the rest was not done.`] });
      } catch (error) {
        here.signal.throwIfAborted();
        if (browser.closed || !this.page) return { ok: false, text: `Done: ${done.join(', ') || 'nothing'}. Then the browser closed. Start again from the address.` };
        return this.look(here, { ok: false, changes: this.page.docs === docs, notes: [`Done: ${done.join(', ') || 'nothing'}. Then "${says}" did not work: ${browser.hide(String(error.message)).slice(0, 200)}`] });
      }
    }
    const isNo = this.no.has(this.page?.docs) && !this.late;
    return this.look(here, { changes: this.page?.docs === docs, done: deeds(did), notes: [`Done: ${done.length} of ${plan.length} steps.`, isNo && 'The person did not let the page send what it wanted to send.'] });
  }
  /** What the page asks in a window of its own. Only the person says yes to it. */
  async question(here) {
    const { browser } = this;
    for (let tries = 0; this.page?.dialog && tries < 5; tries++) {
      const { page } = this, { type, message = '' } = page.dialog, words = message.replace(/\s+/g, ' ').trim(), name = nameOf(this.host);
      if (type === 'prompt') { page.notes.push(`${words} (It wanted an answer in words. That was closed.)`); await browser.answer(false); } else {
        const answer = type === 'alert' ? { ok: true } : await this.ask(() => (page.dialog ? cardFor(here, this.host, { level: 'serious', same: message, title: `${name} asks: "${words.slice(0, 80)}${words.length > 80 ? '...' : ''}" Answer yes?`, exact: words }) : null));
        if (answer.ok && type !== 'alert') this.allowed('ends', this.host, this.yes?.files, [this.yes?.shows, words].filter(Boolean).join('\n'));
        await browser.answer(answer.ok);
      }
      await browser.settle();
    }
  }
}
const HUMAN = /(?:verify|confirm|prove)(?: that)? you(?: are|['’]re) (?:a )?human|are you (?:a )?(?:robot|human)|unusual (?:traffic|activity)|checking (?:your browser|if the site connection is secure)|just a moment\.\.\.|enable javascript and cookies to continue|attention required|bist du ein mensch|sind sie ein (?:mensch|roboter)|vous (?:êtes|n['’]êtes pas) un (?:humain|robot)/i;

// ---- The tools ----

const short = (text, most = 60) => (text.length > most ? `${text.slice(0, most - 3).toWellFormed()}...` : text);
const pause = (seconds, signal) => new Promise((done) => { const timer = setTimeout(done, Math.min(seconds, MOST_WAIT) * 1000); signal.addEventListener('abort', () => { clearTimeout(timer); done(); }, { once: true }); });
/** What was done on a page, for the trail of the person: Filled in 4 fields, gave it passport.pdf and pressed "Send" on shop.example. */
function deeds({ typed, gave, pressed, at }) {
  const names = [...new Set(pressed)].map((words) => `"${short(words, 30)}"`), shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  const all = [typed.size && `filled in ${typed.size === 1 ? '1 field' : `${typed.size} fields`}`, gave.length && `gave it ${listed(gave.map((name) => short(name, 40)))}`, names.length && `pressed ${listed(shown)}`].filter(Boolean), text = listed(all);
  return text && `${text[0].toUpperCase()}${text.slice(1)} on ${at}`;
}
const siteIn = (url) => short(nameOf(hostOf(url)) || 'a page');

/** @type {import('../tools/index.js').ToolBody} The time holds for a download of the browser as well. Each page has its own limit. */
export const openPage = {
  name: 'open_page', verb: 'reading', changes: false, seconds: 900, where: 'web',
  title: ({ url }) => (url ? `Opening ${siteIn(url)}` : 'Looking at the open page'), rule: openRule,
  run: (args, here) => here.browser.work(here, async () => {
    const own = here.browser, { url, words, from, seconds } = args;
    let { found } = here.rule;
    if (found?.install) {
      await own.install(here);
      const answer = await here.allow.check({ name: 'open_page', rule: () => openRule(args, here) }, {}, here);
      if (answer.declined) here.run.declines++;
      if (!answer.ok) return { ok: false, text: answer.text };
      ({ found } = answer.rule);
    }
    if (!url) {
      if (!own.isOpenFor(here.run)) return { ok: false, text: 'No page is open any more. Give the full address.' };
      if (seconds > 0) await pause(seconds, here.signal);
      here.signal.throwIfAborted();
      return own.hands.look(here, { words, from });
    }
    const hands = await own.begin(here), { browser } = hands;
    for (const name of found.sites ?? []) own.allow(here.run, name);
    if (found.shown) own.ledger.clear(here.run, siteOf(found.url.host));
    own.resultsOf(here.run)?.opened();
    if (hands.stepped) await hands.leave();
    Object.assign(hands, { stepped: false, yes: null, going: found.url.href, last: 'the address' });
    browser.files?.belongs(here.run.id);
    let answer;
    try { answer = await browser.open(found.url.href); } finally { hands.going = ''; }
    await hands.line;
    if (answer.error) return { ok: false, text: `Not opened. ${answer.error}` };
    if (seconds > 0) await pause(seconds, here.signal);
    return hands.look(here, { words, from, file: answer.download });
  }, 'Reading the page'),
};

/** @type {import('../tools/index.js').ToolBody} Each step has its own limit, and the time holds while a card is open. */
export const usePage = {
  name: 'use_page', verb: 'running', changes: true, seconds: 300, where: 'web',
  title: ({ why }) => short(why, 120),
  rule: (args, here) => {
    const own = here.browser, busy = own.busyFor(here.run);
    return busy ? refuse(busy) : own.isOpenFor(here.run) ? { level: 'free' } : refuse('No page is open. Open it first with open_page.');
  },
  run: (args, here) => here.browser.work(here, () => (here.browser.isOpenFor(here.run) ? here.browser.hands.use(args, here) : { ok: false, text: 'Not done. The page is closed. Start again from the address.' }), short(args.why, 120)),
};

/** The title comes from the page that is really open. The words of the AI stand below it, and may not name another site.
 *  @param {{ why: string }} args @param {Here} here @returns {Rule} */
function handRule({ why }, here) {
  const own = here.browser, busy = own.busyFor(here.run);
  if (busy) return refuse(busy);
  if (!own.isOpenFor(here.run)) return refuse('No page is open. Open it first with open_page.');
  const { host } = own.hands, name = nameOf(host);
  const other = (why.match(/(?<![\p{L}\p{N}@])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu) ?? []).map((text) => hostOf(`https://${text}`)).find((one) => one && /\.[a-z][a-z\d-]+$/.test(one) && siteOf(one) !== siteOf(host));
  if (other) return refuse(`Not done. The open page is ${name}, not ${nameOf(other)}. Open the right page first.`);
  return own.handCard(here, { why });
}
/** @type {import('../tools/index.js').ToolBody} */
export const handOver = {
  name: 'hand_over', verb: 'waiting', changes: false, seconds: 120, where: 'web', title: () => 'Handing the browser to you', rule: handRule,
  run: ({ why }, here) => here.browser.work(here, () => here.browser.person(here, { why, ...(here.rule.level === 'serious' && { only: here.rule.by }) })),
};

export { cardFor, HAS_IT, hostOf, together };
