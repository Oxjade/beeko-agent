// Search, and a browser of its own. Keeper holds what belongs to this server: the one browser, whose it is right now, which sites have a yes, and who of the person's phones has it.
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { madeFolder } from '../allow.js';
import { PlainError, quoted } from '../checks.js';
import { called } from '../name.js';
import { offer, sizeText } from '../tools/files.js';
import { freeMemory } from '../voice/free-memory.js';
import { wrote } from '../web.js';
import { definitions } from './definitions.js';
import { Search, searchWeb } from './search.js';
import { Ledger } from './told.js';
import { cardFor, covers, Hands, handOver, hasMoney, isMoney, nameOf, openPage, siteOf, together, usePage } from './tools.js';

/** @typedef {import('../tools/index.js').Here} Here */
/** @typedef {import('../run.js').Run} Run */

const WAIT_MS = 5 * 60_000;    // for the person to open the browser
const LATE_MS = 3000;          // a phone may ask for the browser in the same moment in which it says yes
const TELL_MS = 500, FILES_MS = 30_000, MOST_PLACES = 300;
const ENDS_MS = 700;           // how soon the phones hear that the job is over
const BESIDE_A_CALL = 1024 ** 3; // Free memory with which a browser may be opened while Beeko is on the phone.
const READING = 'read_page and search_web still work.';

/** Whether the field that is being typed into belongs to a sign-in. Every frame is asked. */
const SIGNS = `(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  const own = 'input[type=password], input[autocomplete*=username], input[autocomplete*=password], input[autocomplete=one-time-code]'; return Boolean(e?.matches?.(own) || e?.form?.querySelector('input[type=password]')); })()`;

/** Whether this page is a place to sign in, whichever way: with a password, a code, a key of the phone, or a button such as "Continue with". */
const DOOR = `Boolean(document.querySelector('input[type=password], input[autocomplete*=one-time-code], input[autocomplete*=webauthn]')) || /(?:^|[/_.-])(?:log-?in|log-?on|sign-?in|anmeld\\w*|connexion|acceso|auth\\w*|sso)(?=$|[/_.-])/i.test(location.pathname)`;

/** The sites that one search has found. */
class Results {
  wanted = new Set(); no = new Set(); count = 0;
  constructor(names) { this.names = new Set(names); }
  /** The sites that belong on one card with this one, from the second one on. Calls of one reply are looked at before the first of them asks. @returns {string[]} */
  wants(name) { this.wanted.add(name); return this.wanted.size > 1 || this.count ? [...new Set([name, ...this.wanted, ...this.names])] : []; }
  opened() { this.count++; }
  /** A no to all of them is a no to each. */
  refused(names) { for (const name of names) this.no.add(name); }
}

export class Keeper {
  /** @type {Hands|null} */ hands = null;
  ledger = new Ledger();
  /** For a job: the sites that have shown an account with money in it. */ purses = new WeakMap();
  /** While Beeko uses it: { run, why, at }. Everybody may look on. */ job = null;
  /** The pictures for those who look on. */ watch = null;
  /** The phone that wants to have it. */ wanted = null;
  /** While the person has the browser, or is asked to take it: { hands, why, only, end, phone, live, away, now, signs, stay }. only: the phone that proved who holds it. */ hand = null;
  installer = null; code = null; possible = true;
  #line = Promise.resolve(); #yes = new Map(); #shut = new WeakMap(); #found = new WeakMap(); #takes = new Set(); #unsaved = {}; #told = null; #again = false; #room = ''; #getting = null; #said = ''; #why = ''; #ends;

  /** @param {any} parts @param {any} [stand] for tests: { program, installer, profile, files, own, limits, memory, wait, late, quiet, search } */
  constructor(parts, { search, ...stand } = {}) {
    Object.assign(this, { parts, stand, search: new Search(parts, search) });
  }
  start() { this.#get().catch((error) => { this.possible = false; console.error('The browser cannot be used:', error.message); }); }
  /** Its code comes when it is needed, and what is missing on this server is looked up once. */
  #get() {
    return this.#getting ??= (async () => {
      const [{ Browser, tooSmall }, { startGuard }, { Live }, { Files }, { Watch }] = await Promise.all(['browser', 'guard', 'live', 'files', 'watch'].map((name) => import(`./${name}.js`)));
      if (!this.stand.program && (this.stand.installer || !this.parts.net.plain)) { // A hub in a test must not load 120 MB from the internet.
        const { Installer } = this.stand.installer ? { Installer: this.stand.installer } : await import('./install.js');
        this.installer = new Installer({ home: this.parts.store.folder, name: this.parts.name, changed: () => this.changed(), release: () => this.stop() });
        await this.installer.look();
      }
      this.code = { Browser, tooSmall, startGuard, Live, Files, Watch };
      const { state, line } = this.installer?.view() ?? {};
      this.possible = state !== 'old' || Boolean(line);
      if (this.installer) this.changed();
      return this.code;
    })();
  }
  close() { clearTimeout(this.#told); clearInterval(this.#ends); this.hand?.end('stopped'); this.installer?.close(); this.stop(); }
  /** The chat was cleared, so its page and its yeses go with it. */
  forget() { if (this.#room === 'main') this.stop().catch(() => {}); this.#yes.delete('main'); }
  async stop() { const { hands } = this; this.hands = null; await hands?.browser.close(); }

  // ---- What this server has ----

  /** sites: where the person stays signed in. out: where the next browser signs out before anything else. places: every address of those sites that may have kept something. */
  get #data() { return { sites: [], out: [], places: [], ...this.parts.store.read('browser.json', {}), ...this.#unsaved }; }
  /** A full disk must not stop the browser, so what could not be saved is kept here and saved with the next change. */
  #save(changes) {
    this.#unsaved = { ...this.#unsaved, ...changes };
    try { this.parts.store.write('browser.json', this.#data); this.#unsaved = {}; } catch (error) { console.error('Could not save where the browser is signed in:', error.message); }
  }
  get #sites() { return [...new Set([...this.#data.sites, ...this.hands?.browser.once ?? []])]; }
  isSignedIn(host) { return this.#sites.includes(siteOf(host)); }
  #small() { return this.hands ? null : this.code?.tooSmall({ name: this.parts.name, ...(this.stand.memory && { free: this.stand.memory() }) }) ?? null; }
  /** The message "browser". */
  view() {
    const own = this.installer?.view() ?? { state: this.stand.program ? 'ready' : 'none' }, small = ['ready', 'none'].includes(own.state) && (this.installer || this.stand.program) ? this.#small() : null;
    return { type: 'browser', ...own, ...(small && (own.state === 'ready' ? { state: 'old', error: small } : { small: true, error: own.error || small })), ...(this.installer?.newer && { newer: true }), search: this.search.use, sites: this.#sites };
  }
  /** Tells all phones, at most twice a second: a download has many small steps. */
  changed() {
    if (this.#told) { this.#again = true; return; }
    this.parts.sendAll(this.view());
    this.#told = setTimeout(() => { this.#told = null; if (this.#again) { this.#again = false; this.changed(); } }, TELL_MS);
    this.#told.unref();
  }
  /** Why there is no browser now, as a rule: a card when it can be installed, else a refusal. @param {Here} here @returns {import('../allow.js').Rule|null} */
  missing({ name }) {
    const small = this.#small();
    if (this.hands) return null;
    if (!this.stand.program) {
      const { state, error, line } = this.installer?.view() ?? { state: 'old' }, { load, disk } = this.installer?.size ?? {};
      if (state === 'loading') return { level: 'free', found: { install: true } };
      if (state === 'none' && !small) return { level: 'ask', same: 'install', found: { install: true }, card: { about: 'browser', title: 'Install the browser?', detail: `${this.parts.store.agentName()} needs its own browser on the server to open this page, sign in where you let it, and fill in forms. ${load} MB to download, ${disk} MB on ${called(name)}.` } };
      if (state === 'old') return { level: 'refuse', text: ['Not opened. The browser cannot be used yet.', error, line && `The person has to type this on ${called(name)}: ${line}`, READING].filter(Boolean).join(' ') };
    }
    return small && { level: 'refuse', text: `Not opened. ${small}` };
  }
  /** Loads it after a yes. Whoever stops the job stops the download too, unless the person started it on the page Connections. @param {Here} here */
  async install(here) {
    const { installer } = this, mine = installer.view().state !== 'loading', stop = () => { if (mine) installer.stop(); };
    const tell = () => { const { state, have, of } = installer.view(); if (state === 'loading') here.emit({ type: 'status', verb: 'reading', text: `Loading the browser, ${have} of ${of} MB` }); };
    const timer = setInterval(tell, 1000);
    here.signal.addEventListener('abort', stop, { once: true });
    try { await installer.load(); } finally { clearInterval(timer); here.signal.removeEventListener('abort', stop); this.changed(); }
    here.signal.throwIfAborted();
    const { state, error, line } = installer.view();
    if (state !== 'ready') throw new PlainError(['The browser is not installed.', error, line && `The person has to type this on ${called(this.parts.name)}: ${line}`, READING].filter(Boolean).join(' '));
  }

  // ---- Whose it is ----

  isOver(run) { return run.gone || run.stop.signal.aborted || !this.parts.log.state(`open:${run.id}`); }
  busyFor(run) {
    if (this.hand) return 'The person has the browser. Wait until they give it back.';
    if (this.parts.people?.call && !this.hands && (this.stand.memory ?? freeMemory)() < BESIDE_A_CALL) return 'I am on the phone. I go on with the browser after that, because this server has too little memory for both.';
    const other = this.hands?.here?.run;
    return other && other !== run && !this.isOver(other) ? 'Another job is using the browser right now. Do the rest first and try again later.' : null;
  }
  isOpenFor(run) { return Boolean(this.hands) && !this.hands.browser.closed && this.#room === run.room && /^https?:/.test(this.hands.page?.url); }
  /** One call after the other: there is one browser with one page. @param {Here} here @param {() => Promise<any>} work @param {string} [why] what it does there, for those who look on */
  async work(here, work, why) {
    const early = this.busyFor(here.run), before = this.#line, { signal } = here;
    if (early) return { ok: false, text: `Not done. ${early}` };
    let next;
    this.#line = new Promise((done) => { next = done; });
    await Promise.race([before, new Promise((done) => signal.addEventListener('abort', done, { once: true }))]);
    if (signal.aborted) { before.then(next); signal.throwIfAborted(); }
    try {
      const busy = this.busyFor(here.run);
      if (busy) return { ok: false, text: `Not done. ${busy}` };
      if (this.hands) Object.assign(this.hands, { here, acting: true });
      this.#why = why;
      this.#works(here);
      if (this.wanted) { const given = await this.#give(here, 'Not done.'); if (given) return given; }
      let result = await work();
      await this.hands?.line;                                        // A card for what the page sent last belongs to this call, and so does its answer.
      this.#works(here);
      if (this.wanted) {
        const given = await this.#give(here, result?.note);
        if (given) result = { ...given, files: [...result.files ?? [], ...given.files ?? []] };
      }
      return this.hands && result ? this.hands.after(result) : result;
    } finally { if (this.hands) this.hands.acting = false; next(); }
  }
  /** The browser for this chat or job. Another one gets a fresh start, so that pages and words do not get from one to the other. @param {Here} here @returns {Promise<Hands>} */
  async begin(here) {
    if (this.hands && (this.hands.browser.closed || this.#room !== here.run.room)) await this.stop();
    if (!this.hands) await this.#open();
    this.#room = here.run.room;
    this.#works(here);
    return Object.assign(this.hands, { here, acting: true });
  }
  async #open() {
    const { Browser, startGuard, Files } = await this.#get(), { parts, stand, installer } = this, { net, home, name } = parts, place = installer?.place() ?? stand;
    const guard = await startGuard({ ...(net.allowed && { allowed: net.allowed }), resolve: net.resolve, path: place.guard, own: stand.own, named: (host, port) => this.#named(host, port), ports: !net.plain });
    let browser;
    try {
      browser = await Browser.start({ program: stand.program ?? await installer.program(), profile: place.profile, proxy: guard, files: new Files(place.files, join(madeFolder(home), 'Downloads')), place: this.#from(), limits: stand.limits, name, ...(stand.memory && { memory: stand.memory }) });
    } catch (error) {
      guard.close();
      if (error.reason === 'memory' || !installer) throw error;
      const { error: why, line } = await installer.look({ prove: true }); // It says what helps, and the page Connections shows the same.
      throw new PlainError(['The browser could not start.', why, line && `The person has to type this on ${called(name)}: ${line}`, READING].filter(Boolean).join(' '));
    }
    const hands = this.hands = new Hands(browser, this);
    browser.on('closed', () => { guard.close(); if (this.hands === hands) { this.hands = null; this.#rests(); } this.#yes.clear(); if (browser.once.size) this.changed(); });
    browser.on('address', () => this.#shows()).on('page', () => this.#shows()).on('touch', ([x, y]) => { if (this.job) { this.job.at = { x: Math.round(x), y: Math.round(y) }; this.#shows(); } });
    browser.last = () => this.#tidy(browser);
    await browser.guardWith((wish) => hands.hold(wish));
    const { out, places } = this.#data;
    for (const site of out) await browser.signOut(site.replace(/:\d+$/, ''), places);
    if (out.length) this.#save({ out: [] });
  }
  /** Whether the person wrote this host in the job that has the browser, or always allows it. With a port: an address with this port. */
  #named(host, port) {
    const { run } = this.hands?.here ?? {}, has = (address) => { const url = URL.parse(address); return url?.hostname.replace(/^\[|\]$/g, '') === host && Number(url.port) === port; };
    return port ? Boolean(run) && [...run.written].some(has) : Boolean(run && wrote(run, host)) || this.saved(host) !== null;
  }
  /** Pages speak the language of the phone and use its clock. */
  #from() {
    const { store, connected } = this.parts, { zone } = store.options(), lang = connected().find((phone) => phone.lang)?.lang ?? this.#data.lang;
    if (!lang || !Intl.DateTimeFormat.supportedLocalesOf(lang).length) return { zone, locale: 'en-US', languages: 'en-US,en' };
    const [short] = lang.split('-');
    if (lang !== this.#data.lang) this.#save({ lang });
    return { zone, locale: lang, languages: [...new Set([lang, short, 'en'])].join(',') };
  }

  // ---- Sites with a yes ----

  labelOf(name) { return `Use ${name} in the browser`; }
  /** The name under which this site is always allowed, or null. It may be the one above it: shop.example for img.shop.example. */
  saved(host) {
    const labels = new Set(this.parts.allow.list().filter(({ kind }) => kind === 'browse').map(({ label }) => label));
    for (let name = nameOf(host); name; name = name.slice(name.indexOf('.') + 1)) {
      if (labels.has(this.labelOf(name))) return name;
      if (!name.includes('.') || name === siteOf(host)) return null;
    }
    return null;
  }
  /** What was always allowed is asked for each time, so it ends in the moment in which the person takes it back. */
  may(run, host) { return this.saved(host) !== null || [...this.#yes.get(run.room) ?? []].some((name) => covers(name, host)); }
  allow(run, name) { if (this.saved(name) === null) this.#yes.set(run.room, (this.#yes.get(run.room) ?? new Set()).add(name)); }

  /** What a search has found, so that several of its sites come on one card. @param {Run} run @param {string[]} hosts */
  found(run, hosts) { this.#found.set(run, new Results([...new Set(hosts.map(nameOf))])); }
  resultsOf(run) {
    const results = this.#found.get(run);
    return results && { names: results.names, no: results.no, opened: () => results.opened(), refused: (names) => results.refused(names), wants: (name) => results.wants(name).filter((one) => one === name || !(this.may(run, one) || isMoney(one))) };
  }

  /** A site that let nobody in is not tried again in the same job. */
  shut(run, host) { this.#shut.set(run, (this.#shut.get(run) ?? new Set()).add(nameOf(host))); }
  shutBy(run, host) { return this.#shut.get(run)?.has(nameOf(host)); }
  shutText(name, address) { return `${name} does not let ${this.parts.store.agentName()}'s browser in. Do not try it again. Tell the person to open it on their phone, with this link, and say what you have found so far: ${address}`; }

  // ---- Files ----

  /** What was loaded since the last look, as files in the chat. Its name was chosen by the site. @param {Here} here */
  async downloads({ log, run }) {
    const { files } = this.hands.browser;
    if (!files) return [];
    const all = await files.settled(FILES_MS), given = [];
    for (const { name, size, path, error, owner } of files.take()) {
      const before = owner && owner !== run.id ? 'This belongs to what was asked before. ' : '';
      if (error) { given.push({ says: `${before}Not downloaded: ${quoted(name)}. ${error}` }); continue; }
      const file = offer(log, path, await stat(path));
      given.push({ file, says: `${before}Downloaded: ${quoted(name)} (${sizeText(size)}), file ${file.id}. The person has it in the chat now.` });
    }
    if (!all) given.push({ says: 'A download is still going on. Look again with seconds: 20' });
    return given;
  }

  // ---- The person looks on ----

  /** Beeko uses the browser for this job. That ends with the job, and not with the call: the page stays open between two of them. @param {Here} here */
  #works({ run }) {
    if (!run || !this.hands || this.hand || this.#room !== run.room) return;
    this.job = { ...(this.job?.run === run && this.job), run, why: this.#why };
    this.#ends ??= setInterval(() => { if (!this.job || this.isOver(this.job.run)) this.#rests(); }, ENDS_MS);
    this.#ends.unref();
    this.#shows();
  }
  #rests() {
    clearInterval(this.#ends);
    this.#ends = null;
    this.wanted = null;
    this.watch?.stop();
    this.watch = null;
    if (!this.job) return;
    this.job = null;
    if (!this.hand) this.#shows();
  }
  /** What every phone hears about it. Nothing twice. */
  #work() {
    const { hands, job } = this, whole = hands?.page?.url ?? '';
    if (!job || !hands?.host) return { type: 'browserLive', state: 'closed' };
    const { origin = '', pathname = '' } = URL.parse(whole) ?? {}, { page } = hands;
    return { type: 'browserLive', state: 'works', site: nameOf(hands.host), address: origin + hands.browser.hide(pathname), ...(job.why && { why: hands.browser.hide(job.why) }), ...(job.at && { at: job.at }), ...(page.bare === page.docs && { hidden: true }), ...(this.wanted && { wanted: true }) };
  }
  #shows() {
    if (this.hand) return;
    const message = this.#work(), said = JSON.stringify(message);
    if (said === this.#said || (message.state === 'closed' && !/works/.test(this.#said))) return;
    this.#said = said;
    this.parts.sendAll(message);
  }
  /** A phone looks on, or does not any more. take: it wants to have the browser. The card for that comes as soon as the step that goes on is done. @returns {string|undefined} why not */
  look(phone, { on, take = false }) {
    if (!on) { if (this.watch?.remove(phone)) { this.watch.stop(); this.watch = null; } return; }
    if (!this.job || this.hand) return this.hand ? undefined : 'Beeko does not use the browser right now.';
    if (take) { this.wanted = phone; return void this.#shows(); }
    this.watch ??= new this.code.Watch(this.hands.browser, (to, picture) => this.parts.send(to, { type: 'browserPicture', ...picture }));
    this.watch.add(phone);
  }
  /** The person has pressed "Take over" and gets it between two steps. That press is their yes. Only where somebody is signed in it is not enough: there it needs the key of the phone,
   *  as when Beeko hands it over. After a no the job goes on. @param {Here} here @param {string} [done] */
  async #give(here, done) {
    this.wanted = null;
    if (!this.isOpenFor(here.run)) return null;
    const card = () => this.handCard(here, { why: '' }), answer = card().level === 'serious' ? await this.hands.ask(card) : null;
    if (answer && !answer.ok) return null;
    return this.person(here, { why: '', only: answer?.rule.by, before: together(done, 'Then the person took the browser over themselves.') });
  }

  // ---- The person takes it over ----

  /** @param {Here} here @param {{ why: string, buys?: string }} what  buys: the words on the button that only they press */
  handCard(here, { why, buys }) {
    const { host } = this.hands, name = nameOf(host), me = here.store.agentName(), known = this.isSignedIn(host);
    const detail = `What you type there goes through ${called(here.name)} to the site. The AI does not get it, and ${me} does not keep it.`, rule = cardFor(here, host, {
      level: buys || known || hasMoney(this, here.run, host) ? 'serious' : 'ask', same: host, title: `Take over the browser at ${name}?`, ...(why && { said: why }),
      warning: buys ? `${quoted(buys)} buys something. Press it yourself.` : known ? undefined : `You have not signed in at ${name} through ${me} before. Look at the address before you type a password.`,
    });
    return { ...rule, card: { ...rule.card, detail } }; // What was read earlier in the chat does not matter here, because the person types.
  }
  /** Only the person buys. @param {Here} here @param {{ buys: string, why: string, done: string[] }} what */
  async handOver(here, { buys, why, done }) {
    const before = `Done before that: ${done.join(', ') || 'nothing'}.`, answer = await this.hands.ask(() => this.handCard(here, { why, buys }));
    if (!answer.ok) return { ok: false, text: `${answer.text} ${quoted(buys)} buys something, and only the person presses that. ${before}` };
    return this.person(here, { why, before: `${quoted(buys)} buys something, so the person was asked to press it. ${before}`, only: answer.rule.by });
  }
  /** Waits until the person gives it back. only: the phone that has to be the one, because it proved with its key who holds it. @param {Here} here @param {{ why: string, before?: string, only?: string }} what */
  async person(here, { why, before, only }) {
    const { hands } = this, { browser } = hands, { sendAll, store } = this.parts, me = store.agentName(), at = nameOf(hands.host), stay = browser.stay();
    const hand = this.hand = { hands, why, only, phone: null, live: null, away: false, now: {}, signs: new Set(), doors: new Map(), end: null };
    const over = new Promise((end) => { hand.end = end; }), stop = () => hand.end('stopped'), closed = () => hand.end('closed');
    const timer = setTimeout(() => hand.end('nobody'), this.stand.wait ?? WAIT_MS);
    this.watch?.stop();
    this.watch = null;
    this.#said = '';
    hand.taken = () => clearTimeout(timer);
    here.signal.addEventListener('abort', stop, { once: true });
    browser.on('closed', closed);
    here.waiting(true);
    let how;
    try {
      this.#tell();
      for (const take of this.#takes) take();
      how = await over;
      await hand.live?.stop().catch(() => {});
      if (hand.signs.size) await this.#signedIn(hand, how === 'back' && hand.stay !== false).catch((error) => console.error('Could not keep where the person signed in:', error.message));
    } finally {
      clearTimeout(timer);
      here.signal.removeEventListener('abort', stop);
      browser.off('closed', closed);
      this.hand = null;
      if (this.job) delete this.job.at;
      hands.yes = null;
      stay();
      here.waiting(false);
    }
    const said = { quiet: `${me} has it back, because nothing happened for 5 minutes.`, nobody: `${me} has it back, because nothing happened for 5 minutes.`, closed: `${me} has it back, because the browser closed.`, removed: `${me} has it back, because the phone that had it was removed.`, stopped: 'You stopped this.' }[how];
    sendAll({ type: 'browserLive', state: 'closed', ...(said && { why: said }) });
    if (hand.signs.size) this.changed();
    here.signal.throwIfAborted();
    this.#works(here);                                               // It goes on with it at once, and who looks on sees that.
    if (how === 'closed') return { ok: false, text: 'The browser closed while the person had it. Start again from the address.' };
    if (how === 'nobody') return { ok: false, text: `${before ? `${before} ` : ''}The person did not open the browser within 5 minutes. Tell them what is waiting.` };
    return hands.look(here, { ok: how !== 'removed', done: `You had the browser at ${at}`, notes: [before, how === 'back' ? 'The person had the browser and gave it back. This is the page as it is now. Never ask what they typed.' : how === 'quiet' ? 'The person had the browser and did nothing for 5 minutes, so you have it back.' : 'The phone that had the browser was removed, so you have it back.'] });
  }
  /** Where the person signed in just now. stays: also when the browser was closed. That needs the person, so whoever only puts the phone away does not stay signed in. Otherwise it is on the list of the next browser at once, so that not even a crash leaves it. */
  async #signedIn({ hands: { browser, host }, signs }, stays) {
    if (host) signs.add(siteOf(host));
    const { sites, out } = this.#data, fresh = [...signs].filter((site) => !sites.includes(site));
    if (!stays) {
      for (const site of fresh) browser.once.add(site);
      return this.#save({ out: [...new Set([...out, ...fresh])], places: this.#places(browser) });
    }
    for (const site of signs) browser.once.delete(site);
    this.#save({ sites: [...new Set([...sites, ...signs])].sort(), out: out.filter((site) => !signs.has(site)) });
    this.#save({ places: this.#places(browser) });
    if (!browser.closed) await browser.lasts(this.#bare(this.#data.sites));
  }
  #bare(sites) { return sites.map((site) => site.replace(/:\d+$/, '')); }
  /** The addresses of the sites where somebody is signed in. What they keep under another name would stay after signing out. */
  #places(browser) {
    const { sites, out, places } = this.#data, all = new Set([...sites, ...out, ...browser.once]);
    return [...new Set([...places, ...browser.origins])].filter((origin) => all.has(siteOf(URL.parse(origin).host))).slice(-MOST_PLACES);
  }
  /** The last thing before the browser closes. */
  async #tidy(browser) {
    const { sites } = this.#data, places = this.#places(browser);
    if (String(places) !== String(this.#data.places)) this.#save({ places });
    for (const site of this.#bare([...browser.once])) await browser.signOut(site, places);
    if (sites.length) await browser.lasts(this.#bare(sites));
  }
  #live(by) {
    const { why, phone, away, now, hands, live, signs } = this.hand, { address: whole = hands.page?.url ?? '', site = nameOf(hands.host), ...more } = now;
    // Some sites write a password into the address, and every phone hears this. The name of the site stays as it is.
    // What stands after it is only for the phone that types: a page can write each letter into it.
    const start = /^\w+:\/\/[^/?#]*/.exec(whole)?.[0] ?? '', address = start + (by || (away && live) ? '' : hands.browser.hide(whole.slice(start.length)));
    if (!by && (!phone || (away && by !== null))) return { type: 'browserLive', state: 'asks', why, site, address };
    const fresh = [...signs].find((one) => !this.#data.sites.includes(one));
    return { type: 'browserLive', state: 'open', site, address, ...(by ? { by } : { why, ...more, ...(fresh && { signs: fresh }) }) };
  }
  /** Every phone hears where it is. Only the one that has it hears what is on the page. */
  #tell() { for (const phone of this.parts.connected()) this.parts.send(phone, this.#for(phone)); }
  /** What this phone gets to know. One that may not open it hears who may. */
  #for(phone) {
    const { phone: has, only, away } = this.hand;
    if (only && only !== phone.deviceId) return this.#live(this.#nameOf({ deviceId: only }));
    return this.#live(phone === has ? null : has && !away ? this.#nameOf(has) : undefined);
  }
  #nameOf({ deviceId }) { return this.parts.store.device(deviceId)?.name || 'Another phone'; }
  now(phone) { return this.hand ? [this.#for(phone)] : this.job ? [this.#work()] : []; }

  /** A phone wants the browser, or wants it in another size: it was turned, or its line is back. @returns {Promise<string|undefined>} why not */
  async take(phone, { width, height }) {
    if (!this.hand) await new Promise((done) => { const end = () => { clearTimeout(timer); this.#takes.delete(end); done(); }, timer = setTimeout(end, this.stand.late ?? LATE_MS); this.#takes.add(end); });
    const { hand, hands } = this;
    if (!hand || !hands) return 'Nothing waits for you in the browser.';
    if (hand.phone && !hand.away && hand.phone.deviceId !== phone.deviceId) return `It is open on another phone: ${this.#nameOf(hand.phone)}.`;
    if (hand.only && hand.only !== phone.deviceId && this.parts.store.device(hand.only)) return `Only ${this.#nameOf({ deviceId: hand.only })} may open it, because the yes came from there.`;
    Object.assign(hand, { phone, away: false });
    hand.taken();
    if (hand.live) { this.#tell(); return void await hand.live.resize({ width, height }); }
    const { Live } = this.code;
    hand.live = new Live(hands.browser, (picture) => { if (!hand.away) this.parts.send(hand.phone, { type: 'browserPicture', ...picture }); }, {
      width, height, ...(this.stand.quiet && { quiet: this.stand.quiet }), over: (why) => hand.end(why),
      tell: (now) => { const before = hand.now.address; hand.now = { ...hand.now, asks: undefined, ...now, site: nameOf(now.site ?? hands.host) }; if (this.hand === hand) this.#tell(); if (now.address !== before) this.#comes(hand); },
    });
    this.#tell();
    await hand.live.start();
  }
  #has(phone) { const { hand } = this; return hand?.live && hand.phone.deviceId === phone.deviceId ? hand : null; }
  async do(phone, message) {
    const hand = this.#has(phone);
    if (!hand) return; // A tap that came after the end.
    this.hands.browser.files?.belongs(this.hands.here.run.id);
    await hand.live.input(message);
    if (message.do === 'text') await this.#signs(hand);
  }
  seen(phone, { n }) { if (this.hand) this.#has(phone)?.live.shown(n); else this.watch?.shown(phone, n); }
  /** stay: whether the person stays signed in, when they were asked. */
  back(phone, { stay } = {}) { const { hand } = this; if (hand && (!hand.phone || hand.away || this.#has(phone))) { if (this.#has(phone)) hand.stay = stay; hand.end('back'); } }
  /** Notes where somebody signs in, because an address there can do something. What they type is not looked at. */
  async #signs(hand) {
    const { browser, page, host } = this.hands ?? {};
    if (!page || hand.signs.has(siteOf(host)) || browser.closed) return;
    for (const [id, session] of browser.sessions) {
      if (session.page !== page || /worker/.test(session.type)) continue;
      const { result } = await browser.ask('Runtime.evaluate', { expression: SIGNS, returnByValue: true }, id).catch(() => ({}));
      if (result?.value) { hand.signs.add(siteOf(host)); if (this.hand === hand) this.#tell(); return; }
    }
  }
  /** Many people sign in without typing anything here: with a key, a code to scan or an account elsewhere. So it counts too when they were at such a door and the site has given the browser something new since. */
  async #comes(hand) {
    const { browser, page, host } = this.hands ?? {};
    if (!page || !host || browser.closed) return;
    const site = siteOf(host), isDoor = async (id) => (await browser.ask('Runtime.evaluate', { expression: DOOR, returnByValue: true }, id)).result?.value;
    try {
      const all = [...browser.sessions].filter(([, session]) => session.page === page && !/worker/.test(session.type)), door = (await Promise.all(all.map(([id]) => isDoor(id)))).includes(true), keys = await browser.keys(this.#bare([site])[0]);
      if (door) hand.doors.set(site, hand.doors.get(site) ?? keys);
      else if (hand.doors.has(site) && hand.doors.get(site) !== keys && !hand.signs.has(site)) { hand.signs.add(site); if (this.hand === hand) this.#tell(); }
    } catch { /* The next page is asked again. */ }
  }
  /** Its line may be gone for a moment only, so the page waits for it. A phone that was removed loses it at once. */
  left(phone, removed = !this.parts.store.device(phone.deviceId)) {
    const { hand } = this;
    this.look(phone, { on: false });
    if (this.wanted === phone) this.wanted = null;
    if (hand && removed && !hand.phone && hand.only === phone.deviceId) return void hand.end('removed');
    if (hand?.phone !== phone) return;
    if (removed) return void hand.end('removed');
    hand.away = true;
    this.#tell();
  }

  // ---- The page Connections ----

  async change({ install, stop, remove, signOut }) {
    const { installer } = this;
    if (signOut) return this.#signOut(signOut);
    if (!installer) return 'The browser cannot be changed here.';
    if (stop) installer.stop();
    else if (install) installer.load().catch(() => {}).then(() => this.changed());
    else if (remove) {
      if (this.hand) return 'The browser is open. Give it back first.';
      await installer.remove();
      this.#save({ sites: [], out: [], places: [] });
    }
    this.changed();
  }
  /** What the sites keep lies in the browser itself, so a closed one is opened for it. When that does not work now, it is the first thing that the next one does. */
  async #signOut(site) {
    const { sites, out } = this.#data, name = site === '*' ? '*' : siteOf(site);
    this.#save({ sites: name === '*' ? [] : sites.filter((one) => one !== name), out: [...new Set([...out, name])] });
    this.changed();
    const now = async () => {
      const { browser } = this.hands, { places } = this.#data;
      if (name === '*') browser.once.clear(); else browser.once.delete(name);
      await browser.signOut(name.replace(/:\d+$/, ''), places);
      this.#save({ out: this.#data.out.filter((one) => one !== name), places: this.#places(browser) });
      this.changed();
    };
    await (this.hands ? now() : this.work({ signal: new AbortController().signal, run: null }, async () => {
      if (this.hands) return now();
      if (this.missing(this.parts)) return;
      await this.#open();
      await this.stop();
    })).catch((error) => console.error('Signing out waits for the next start of the browser:', error.message));
  }
}

/** @type {import('../abilities.js').Ability} */
export const ability = {
  name: 'browser', ready: () => true, parts: { browser: Keeper }, definitions,
  bodies: [searchWeb, ...[openPage, usePage, handOver].map((body) => ({ ...body, works: ({ browser }) => Boolean(browser?.possible) }))],
  drawers: [
    { name: 'browser', says: 'use a website: sign in, click, fill in forms, book, load files', tools: ['open_page', 'use_page', 'hand_over'],
      when: ['website', 'browser', 'page', 'online', 'book', 'booking', 'reserve', 'order online', 'form', 'fill in', 'register', 'ticket', 'tickets', 'sign up', 'sign in', 'log in', 'login', 'my account', 'download', 'webseite', 'formular', 'buchen', 'buche', 'anmelden', 'reservar', 'formulario', 'site web', 'formulaire', 'réserver', 'prenotare'] },
    { name: 'web', says: 'search the web: news, prices, anything that is not on this server', tools: ['search_web'],
      when: ['search', 'web', 'online', 'news', 'price', 'prices', 'cost', 'costs', 'cheapest', 'look up', 'latest', 'who won', 'opening hours', 'google', 'suche', 'internet', 'preis', 'kostet', 'buscar', 'precio', 'cuesta', 'recherche', 'chercher', 'prix', 'cerca', 'prezzo'] },
  ],
  cannot: ({ has }) => { const missing = [!has('search_web') && 'search the web', !has('open_page') && 'sign in to websites or fill in forms'].filter(Boolean); return missing.length ? { missing } : null; },
  settings: ({ browser }) => ({ webSearch: Boolean(browser.search.use) }),
  secrets: ({ store }) => [store.read('search.json', {})?.key].filter(Boolean),
  errors: { getBrowser: 'settingsError browser', setBrowser: 'settingsError browser', setSearch: 'settingsError search', browserTake: 'settingsError browser', browserWatch: 'settingsError browser' },
  actions: {
    async getBrowser({ browser, send }, phone) { await browser.installer?.look(); send(phone, browser.view()); },
    setBrowser: ({ browser }, phone, message) => browser.change(message),
    async setSearch({ browser, allow, sendAll, settings }, phone, { id, use, address, key }) {
      await browser.search.set({ use, address, key });
      browser.changed();
      sendAll({ type: 'settings', settings: settings() });
      if (id && use) allow.answer(phone, { id, text: use });
    },
    browserTake: ({ browser }, phone, message) => browser.take(phone, message),
    browserWatch: ({ browser }, phone, message) => browser.look(phone, message),
    browserDo: ({ browser }, phone, message) => browser.do(phone, message),
    browserSeen: ({ browser }, phone, message) => browser.seen(phone, message),
    browserBack: ({ browser }, phone, message) => browser.back(phone, message),
  },
  sent({ browser }, { type }) { if (type === 'cleared') browser.forget(); },
  left: ({ browser }, phone, removed) => browser.left(phone, removed),
  now: ({ browser }, phone) => browser.now(phone),
};
