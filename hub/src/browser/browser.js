// The browser: how it starts and ends, its pages, and everything that a page wants to send. read.js turns a page into text, steps.js uses it.
import { EventEmitter } from 'node:events';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PlainError } from '../checks.js';
import { called, serverName } from '../name.js';
import { Cdp } from './cdp.js';
import { freeMemory } from '../voice/free-memory.js';
import { linesOf, viewOf } from './read.js';
import { around, facts, key, picture, point, press, step } from './steps.js';

/** @typedef {{ url: string, method: string, type: string, body: string, unread: boolean, frameId: string, main: boolean, from: string }} Wish
 *  What a page wants to send. unread: there is more in it than body shows, such as a file. main: a whole new page. from: the address of the page. */

const MB = 1024 ** 2;
const NEEDS_MB = 600, KEEPS_MB = 100, PAGE_MB = 1500;       // free before the start, free at every moment, and what one page may take
const APART_MB = 1500;                                       // free, so that every site can have a program of its own
const LAST_MS = 4000, LASTS_S = 180 * 24 * 3600;              // for what is done before it closes, and so long a cookie lasts where the person stays signed in
const IDLE_MS = 5 * 60_000, OPEN_MS = 30_000, ANSWER_MS = 10_000, BEAT_MS = 2500, WINDOWS = 6;
const NO_ANSWER = 'The page did not answer. Beeko closed it.', NO_MEMORY = 'There was not enough memory for the page. Beeko closed it.', CRASHED = 'The page crashed, often for lack of memory. Beeko closed it.';

/** Each site in a program of its own, so that one which has broken into its program does not get what the others keep. That costs about 11 MB for each frame of another site,
 *  so the browsers of phones do it only where there is enough memory, and so do we. */
const APART = '--site-per-process';
/** Also in server/browser/start.sh, where the browser is a service of its own. A test compares them.
 *  A screen of double size: only so the pictures for the phone are sharp. That costs about 45 MB on a heavy page. */
export const FLAGS = ['--no-first-run', '--no-default-browser-check', '--no-pings', '--disable-gpu', '--disable-extensions', '--disable-sync', '--disable-background-networking',
  '--disable-component-update', '--disable-default-apps', '--mute-audio', '--hide-scrollbars', '--force-device-scale-factor=2', '--password-store=basic', '--disk-cache-size=20000000',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--proxy-bypass-list=<-loopback>',
  // What a page can send past every rule here: reports about itself, and pages that load before anybody opened them.
  '--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,InterestFeedContentSuggestions,Reporting,NetworkErrorLogging,Prerender2'];

// What goes over a line of its own cannot be held, so no page gets one. Taken away in every page, frame and worker before its first line of code. A window that a page opens
// is there before the browser tells us of it, so open() takes them away as well. Service workers and shared workers live on without a page.
const NO_LINES = `(() => {
  const names = ['WebSocket', 'WebSocketStream', 'WebTransport', 'RTCPeerConnection', 'webkitRTCPeerConnection', 'SharedWorker', 'fetchLater'];
  const strip = (w) => { try { for (const name of names) delete w[name]; } catch {} return w; };
  strip(globalThis);
  if (typeof Navigator === 'function') delete Navigator.prototype.serviceWorker;
  if (typeof open === 'function') { const old = open; globalThis.open = { open(...given) { const w = old.apply(this === undefined ? globalThis : this, given); return w && strip(w); } }.open; }
})()`;

const LATE = Symbol('late');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const hostOf = (url) => URL.parse(url ?? '')?.host ?? '';

/** Why there is not enough memory for a browser right now, or null. */
export function tooSmall({ free = freeMemory(), name = serverName() } = {}) {
  const has = Math.floor(free / MB);
  return has < NEEDS_MB ? `${called(name, true)} has ${has} MB of memory free, and the browser needs ${NEEDS_MB}. Searching and reading still work.` : null;
}

/** One window. A new page in it gets a new number in docs, which no other page ever had. */
class Page {
  url = 'about:blank'; status = 0; docs = 0; dialog = null; notes = [];
  refs = new Map();       // number: { page, node }, what the AI can use
  nodes = new Map();      // the same the other way round
  mine = new Set();       // the numbers of the fields that the AI has filled in itself
  steady = new Map(); said = new Map(); shown = null;
  busy = new Map(); last = performance.now();
  constructor(id, targetId, opener) { Object.assign(this, { id, targetId, opener }); }
}

/** The words that can be read on a page, with those in its fields. */
const BARE = `(() => {
  const found = [], go = (root) => {
    found.push(root.body?.innerText ?? root.textContent, [...root.querySelectorAll('input:not([type=password]), textarea')].map((field) => field.value + (field.maxLength === 1 ? '' : '\\n')).join(''));
    for (const one of root.querySelectorAll('*')) { if (one.shadowRoot) go(one.shadowRoot); try { if (one.contentDocument) go(one.contentDocument); } catch {} }
  };
  go(document);
  return found.join('\\n').slice(0, 400000);
})()`;

export class Browser extends EventEmitter {
  /** What the person typed while they had the browser. Forgotten when it closes. */ typed = new Set(); /** Those of it that were a password, a code or a card. */ secrets = new Set();
  /** Every address that a page or a frame came from, such as https://img.shop.example. */ origins = new Set();
  /** Sites where somebody signed in only for this time. */ once = new Set();
  /** Every session of the browser: { type, page, targetId, parent, owner }. page: the window it belongs to. */ sessions = new Map();
  /** @type {Page|null} the open page */ page = null;
  /** What is done last, while the pages can still be asked. */ last = null;
  hold = null; person = null; everything = false; lost = ''; closed = false;
  #deciding = 0; #stay = 0; #docs = 0; #used = performance.now(); #next = 0; #timer; #fresh;

  /**
   * @param {{ program: string|import('node:net').Socket, profile?: string, proxy?: any, size?: number[], files?: import('./files.js').Files,
   *   place?: { locale: string, languages: string, zone: string }, limits?: { idle?: number, answer?: number, open?: number }, memory?: () => number, name?: string }} options
   *   program: a path, or an open socket to the service that starts it. profile: its folder, only with a path. proxy: what startGuard gave, or its port. */
  static async start({ program, profile, proxy, size = [1280, 900], files, place, limits = {}, memory = freeMemory, name }) {
    const small = tooSmall({ free: memory(), name });
    if (small) throw Object.assign(new PlainError(small), { reason: 'memory' });
    const own = new Browser();
    Object.assign(own, { size, place, files, memory, limits: { idle: IDLE_MS, answer: ANSWER_MS, open: OPEN_MS, ...limits }, guard: proxy?.name ? proxy : null });
    const flags = [];
    if (typeof program === 'string') {
      own.temporary = join(profile, 'tmp');
      rmSync(own.temporary, { recursive: true, force: true });
      mkdirSync(own.temporary, { recursive: true, mode: 0o700 });
      flags.push(...FLAGS, ...(memory() > APART_MB * MB ? [APART] : []), `--user-data-dir=${profile}`, `--window-size=${size}`, ...(proxy ? [`--proxy-server=http://127.0.0.1:${proxy.port ?? proxy}`] : []), 'about:blank');
    }
    own.cdp = new Cdp(program, flags, { HOME: profile ?? '', TMPDIR: own.temporary ?? '' });
    own.cdp.on('event', (message) => own.#event(message));
    own.cdp.gone.then(() => own.#gone());
    try {
      if (place) own.agent = (await own.cdp.call('Browser.getVersion')).userAgent;
      await own.cdp.call('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
      for (let tries = 0; !own.page && !own.closed && tries < 1500; tries++) await wait(10);
      if (!own.page) throw new Error('No page came.');
      await own.#ready(own.page);
      await files?.start(own.cdp);
    } catch (error) {
      await Promise.race([own.cdp.said, wait(300)]);
      const said = own.cdp.errors;
      own.cdp.kill();
      own.#gone();
      const reason = /No usable sandbox|sandbox (?:is not|not) /i.test(said) ? 'sandbox' : /Running as root without/.test(said) ? 'root' : 'start';
      throw Object.assign(new PlainError(reason === 'root' ? 'The browser does not run as the user root. Start Beeko as another user.' : 'The browser could not start.'), { reason, log: `${error.message} ${said}`.trim() });
    }
    own.#timer = setInterval(() => own.#beat(), Math.min(BEAT_MS, own.limits.answer / 2, own.limits.idle / 2));
    return own;
  }

  // ---- Its end ----

  /** Somebody still needs the open page, such as a card that waits for an answer. Gives the function that ends this. */
  stay() { this.#stay++; let on = true; return () => { if (on) { on = false; this.#stay--; this.touch(); } }; }
  touch() { this.#used = performance.now(); }
  /** Looks after the pages, also while nobody asks for them: one in an endless loop would keep a processor of the server busy for ever. */
  async #beat() {
    if (!this.#stay && !this.#deciding && !this.person && performance.now() - this.#used > this.limits.idle) return this.close();
    const { page } = this;
    if (this.memory() < KEEPS_MB * MB) return this.#end(page, NO_MEMORY);
    if (!page || page.dialog || page.beating || page.reading) return;
    page.beating = true;
    let sum = 0;
    for (const [id, session] of this.sessions) {
      if (session.page !== page || /worker/.test(session.type)) continue;
      const use = await this.ask('Runtime.getHeapUsage', {}, id).catch(() => null);
      if (use) sum += use.usedSize + (use.embedderHeapUsedSize ?? 0) + (use.backingStorageSize ?? 0);
    }
    page.beating = false;
    if (sum > PAGE_MB * MB) await this.#end(page, NO_MEMORY);
  }
  /** A promise that is done when the browser is gone, whoever ended it. The event 'closed' says the same. */
  get gone() { return this.cdp.gone; }
  async close() {
    if (this.closed) return this.gone;
    this.closed = true;
    if (this.last) await Promise.race([this.last().catch((error) => console.error('The browser could not tidy up:', error.message)), wait(LAST_MS)]);
    this.cdp.call('Browser.close').catch(() => {});       // It writes its cookies first.
    await Promise.race([this.cdp.gone, wait(3000)]);
    this.cdp.kill();
    await Promise.race([this.cdp.gone, wait(1000)]);
    this.#gone();
  }
  #gone() {
    if (this.over) return;
    this.over = this.closed = true;
    clearInterval(this.#timer);
    this.typed.clear();
    this.secrets.clear();
    this.files?.end();
    if (this.temporary) rmSync(this.temporary, { recursive: true, force: true, maxRetries: 3 });
    this.emit('closed');
  }

  // ---- Its pages ----

  /** The window that this session belongs to. */
  #pageOf(id) { return this.sessions.get(id)?.page; }
  /** One question to a page. A page that does not answer is ended. */
  async ask(method, params, id = this.page?.id, most = this.limits.answer) {
    let timer;
    const late = new Promise((done) => { timer = setTimeout(done, most, LATE); });
    const answer = await Promise.race([this.cdp.call(method, params, id), late]).finally(() => clearTimeout(timer));
    if (answer !== LATE) return answer;
    const page = this.#pageOf(id);
    if (page?.dialog) throw new PlainError('The page asks something first.');
    await this.#end(page);
    throw new PlainError(NO_ANSWER);
  }
  /** A window that does not answer cannot be asked to close, so its program is ended. */
  async #end(page, why = NO_ANSWER) {
    if (!page || page.ended || this.closed) return;
    page.ended = true;
    this.cdp.call('Page.crash', {}, page.id).catch(() => {});
    this.cdp.call('Target.closeTarget', { targetId: page.targetId }).catch(() => {});
    this.cdp.drop(page.id, why);
    if (this.page === page) { this.lost = why; await this.#empty(page); }
  }
  /** An empty page in place of one that is gone. Whoever opens an address meanwhile waits for it. */
  #empty(old) {
    return this.#fresh = (async () => {
      await this.cdp.call('Target.createTarget', { url: 'about:blank' }).catch(() => {});
      for (let tries = 0; this.page === old && !this.closed && tries < 500; tries++) await wait(10);
    })();
  }

  #event({ method, params, sessionId: id }) {
    if (method === 'Target.attachedToTarget') return this.#attached(params, id);
    if (method === 'Target.detachedFromTarget') return this.#detached(params.sessionId);
    if (method === 'Fetch.requestPaused') return this.#paused(id, params);
    const session = this.sessions.get(id), page = session?.page;
    if (!page) return;
    const now = performance.now();
    if (method === 'Network.requestWillBeSent') {
      if (params.type === 'Document' && params.frameId === page.targetId) page.asked = params.request.url;
      if (!['Image', 'Media', 'Font', 'Ping', 'EventSource'].includes(params.type)) { page.busy.set(params.requestId, now); page.last = now; }
    } else if (method === 'Network.responseReceived') {
      if (params.type === 'Document' && params.frameId === page.targetId) page.status = params.response.status;
    } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      if (page.busy.delete(params.requestId)) page.last = now;
    } else if (method === 'Page.frameNavigated') {
      if (/^https?:/.test(params.frame.url)) this.origins.add(new URL(params.frame.url).origin);
      if (session.type === 'page' && !params.frame.parentId) this.#arrived(page, params.frame);
      else if (params.frame.id === session.targetId) this.#forget(page, id); // Another page in a frame counts its elements from the beginning.
      page.last = now;
    } else if (method === 'Page.navigatedWithinDocument') {
      if (session.type === 'page' && params.frameId === page.targetId) { page.url = params.url; this.emit('address'); }
    } else if (method === 'DOM.documentUpdated') page.last = now;
    else if (method === 'Page.javascriptDialogOpening') this.#asks(page, id, params);
    else if (method === 'Page.javascriptDialogClosed') { page.dialog = null; this.emit('dialog'); }
    else if (method === 'Inspector.targetCrashed') { if (session.type === 'page') this.#end(page, CRASHED); }
    // A line all the same, so there is a way that nobody here knew. The page ends before the other side has answered.
    else if (['Network.webSocketCreated', 'Network.webTransportCreated'].includes(method) && !this.everything) this.#end(page, 'The page tried to send something that Beeko could not check, so Beeko closed it.');
  }
  #arrived(page, { url, loaderId }) {
    Object.assign(page, { url, loader: loaderId, docs: ++this.#docs, shown: null, dialog: null });
    for (const known of [page.refs, page.nodes, page.mine, page.said]) known.clear();
    if (page.empty) { page.empty = false; this.page = page; this.emit('page'); }
    if (page === this.page) this.emit('address');
  }
  /** A window that stayed empty would lie over the page it came from. When something comes into it, it is the open page again. */
  async #uncover() {
    const { page } = this;
    if (page.url !== 'about:blank' || page.empty || !this.sessions.has(page.opener?.id)) return;
    const { result } = await this.ask('Runtime.evaluate', { expression: 'Boolean(document.body?.innerText.trim())', returnByValue: true }, page.id).catch(() => ({}));
    if (result?.value !== false || this.page !== page || page.url !== 'about:blank') return;
    page.empty = true;
    this.page = page.opener;
    this.emit('page');
  }

  /** Chromium does not always tell of the first page in a window. */
  async #look(page) {
    const { frameTree: { frame } = {} } = await this.ask('Page.getFrameTree', {}, page.id).catch(() => ({}));
    if (frame && frame.loaderId !== page.loader) this.#arrived(page, frame);
  }
  #forget(page, id) { for (const [key, number] of page.nodes) if (key.startsWith(`${id}:`)) { page.nodes.delete(key); page.refs.delete(number); page.mine.delete(number); } }

  #attached({ sessionId: id, targetInfo: { type, targetId, url, openerId } }, parent) {
    const { cdp } = this, said = [], say = (method, params) => said.push(cdp.call(method, params, id).catch(() => {})), isPage = type === 'page';
    const page = isPage ? new Page(id, targetId, this.#windows().find((one) => one.targetId === openerId)) : this.#pageOf(parent);
    const session = { type, page, targetId, parent };
    this.sessions.set(id, session);
    say('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    say('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0 });
    if (isPage || type === 'iframe') {
      if (!this.everything) said.push(this.#strip(id));
      for (const domain of ['Page', 'DOM', 'Accessibility', 'Inspector']) say(`${domain}.enable`);
      say('Network.setBypassServiceWorker', { bypass: true });
      if (this.place) {
        say('Emulation.setLocaleOverride', { locale: this.place.locale });
        say('Emulation.setTimezoneOverride', { timezoneId: this.place.zone });
        say('Emulation.setUserAgentOverride', { userAgent: this.agent, acceptLanguage: this.place.languages });
      }
    } else if (/worker/.test(type) && !this.everything) say('Runtime.evaluate', { expression: NO_LINES });
    if (this.hold) said.push(this.#guard(id));
    say('Runtime.runIfWaitingForDebugger');
    session.ready = Promise.all(said);
    if (!isPage) return;
    page.url = url || 'about:blank';
    page.docs = ++this.#docs;
    this.page = page;
    this.emit('page');
    const all = this.#windows();
    if (all.length > WINDOWS) this.#shut(all.find((one) => one !== page && one !== page.opener));
  }
  #windows() { return [...this.sessions.values()].filter(({ type, page }) => type === 'page' && !page.closing).map(({ page }) => page); }
  #shut(page) { if (!page) return; page.closing = true; this.cdp.call('Target.closeTarget', { targetId: page.targetId }).catch(() => {}); }
  #detached(id) {
    const session = this.sessions.get(id);
    this.sessions.delete(id);
    this.cdp.drop(id, 'The page was closed.');
    if (session?.type !== 'page' || this.page !== session.page || session.page.ended || this.closed) return;
    const left = this.#windows();
    this.page = left.includes(session.page.opener) ? session.page.opener : left.at(-1) ?? null;
    if (this.page) return this.emit('page');
    this.lost = 'The page closed itself.';
    this.#empty(null);
  }
  /** Until a page has taken all that was said to it at the beginning. An address that is opened before that comes into another program, which knows nothing of it. */
  async #ready(page) { await Promise.race([this.sessions.get(page?.id)?.ready, wait(this.limits.answer)]); }
  #strip(id) { const session = this.sessions.get(id); return session.stripped = this.cdp.call('Page.addScriptToEvaluateOnNewDocument', { source: NO_LINES, runImmediately: true }, id).catch(() => null); }

  /** Loads the open page once more, with lines of its own (true) or without (false). Only for a person who has the browser. */
  async reload(everything) {
    if (this.everything !== everything) {
      this.everything = everything;
      this.guard?.anywhere(everything);
      for (const [id, session] of this.sessions) {
        if (/worker/.test(session.type)) continue;
        this.cdp.call('Network.setBypassServiceWorker', { bypass: !everything }, id).catch(() => {});
        if (!everything) { await this.#strip(id); continue; }
        const { identifier } = await session.stripped ?? {};
        if (identifier) await this.cdp.call('Page.removeScriptToEvaluateOnNewDocument', { identifier }, id).catch(() => {});
      }
    }
    // Not a reload: that would send a form a second time. The empty page between makes sure that an address with # is loaded and not only scrolled.
    const { page } = this, { url } = page;
    if (!/^https?:/.test(url)) return;
    await this.cdp.call('Page.navigate', { url: 'about:blank' }, page.id).catch(() => {});
    await this.#within(this.cdp.call('Page.navigate', { url }, page.id).catch(() => {}), this.limits.open);
    await this.#look(page);
  }

  // ---- What a page wants to send ----

  /** Everything that a page wants to send waits until hold gives true, however late it comes. While the person has the browser, nothing waits: they do it themselves.
   *  @param {(wish: Wish) => Promise<boolean>|boolean} hold */
  async guardWith(hold) { this.hold = hold; await Promise.all([...this.sessions.keys()].map((id) => this.#guard(id))); }
  #guard(id) { return this.cdp.call('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] }, id).catch(() => {}); }
  async #paused(id, { requestId, request, resourceType, frameId }) {
    const { url, method } = request, page = this.#pageOf(id), main = frameId === page?.targetId && resourceType === 'Document';
    let yes = Boolean(this.person);
    if (!yes) {
      this.#deciding++;
      const body = request.postData ?? (request.postDataEntries ?? []).map(({ bytes }) => Buffer.from(bytes ?? '', 'base64').toString()).join('');
      const unread = Boolean(request.hasPostData && !body) || (request.postDataEntries ?? []).some(({ bytes }) => bytes === undefined);
      try { yes = await this.hold({ url, method, type: resourceType, body, unread, frameId, main, from: page?.url ?? '' }) === true; } catch { yes = false; }
      this.#deciding--;
      this.touch();
    }
    if (yes) this.guard?.name(URL.parse(url)?.hostname ?? '');
    // An error would put a page of Chromium's own in the place of the open one. "There is nothing to show" leaves it as it was.
    const [say, more] = yes ? ['continueRequest'] : resourceType === 'Document' ? ['fulfillRequest', { responseCode: 204 }] : ['failRequest', { errorReason: 'BlockedByClient' }];
    if (!yes && main) page.refused = url;
    this.cdp.call(`Fetch.${say}`, { requestId, ...more }, id).catch(() => {});
    // A new window whose first address was refused is an empty one that would lie over the page it came from.
    if (!yes && main && page.opener && page.url === 'about:blank' && this.sessions.has(page.opener.id)) this.#shut(page);
  }

  // ---- What a page asks ----

  #asks(page, id, { type, message, defaultPrompt: value = '' }) {
    if (type === 'beforeunload') return this.cdp.call('Page.handleJavaScriptDialog', { accept: true }, id).catch(() => {});
    page.dialog = { type, message, value, id };
    if (type === 'alert' && !this.person) { page.notes.push(message); return this.answer(true); }
    this.emit('dialog');
  }
  /** The answer to page.dialog. */
  async answer(yes, text) {
    const { dialog } = this.page ?? {};
    if (!dialog) return;
    this.page.dialog = null;
    await this.cdp.call('Page.handleJavaScriptDialog', { accept: yes, ...(text !== undefined && { promptText: text }) }, dialog.id).catch(() => {});
    this.emit('dialog');
  }

  // ---- Waiting and opening ----

  /** Waits, but the time counts only while nobody has to decide about something. Gives undefined when it was not enough. */
  async #within(promise, most) {
    for (let spent = 0; spent < most; spent += this.#deciding ? 0 : 100) {
      const answer = await Promise.race([promise.then((value) => ({ value })), wait(100)]);
      if (answer) return answer.value ?? {};
    }
  }
  /** Until nothing was loaded for `quiet` ms, or the time is over. What a page does after a click may begin only a moment later. */
  async settle({ quiet = 350, most = 8000 } = {}) {
    const began = performance.now();
    for (let spent = 0; spent < most && !this.closed; spent += this.#deciding ? 0 : 40) {
      const { page } = this, now = performance.now();
      if (!page || page.dialog || page.ended) return;
      const open = [...page.busy.values()].some((at) => now - at < 5000);
      if (!open && !this.#deciding && now - Math.max(page.last, began) > quiet) break;
      await wait(40);
    }
    if (!this.page || this.page.dialog || this.closed) return;
    await this.#look(this.page);
    await this.#uncover();
  }
  /** @returns {Promise<{ error?: string, status?: number, download?: boolean }>} error is a sentence. status: what the site answered, such as 403 */
  async open(address) {
    const url = URL.parse(String(address).trim());
    if (!/^https?:$/.test(url?.protocol ?? '')) return { error: 'That is not a web address.' };
    if (this.closed) return { error: 'The browser is closed.' };
    this.touch();
    await this.#fresh;
    for (const one of this.#windows()) if (one !== this.page) this.#shut(one);
    if (this.page.dialog) await this.answer(false);
    await this.#ready(this.page);
    const { page } = this;
    this.lost = '';
    this.guard?.forget();
    Object.assign(page, { asked: url.href, status: 0, notes: [], refused: '' });
    let answer;
    const { begun } = this.files ?? {};
    try { answer = await this.#within(this.cdp.call('Page.navigate', { url: url.href }, page.id), this.limits.open); } catch { return { error: this.lost || 'The page was closed.' }; }
    if (!answer) { await this.cdp.call('Page.stopLoading', {}, page.id).catch(() => {}); return { error: `${hostOf(page.asked)} did not answer in time.` }; }
    if (answer.isDownload) { await this.files?.came(begun); return { download: true }; }
    if (page.refused) return { error: 'It was not allowed.' };
    const why = this.guard?.why(page.asked);
    if (why || answer.errorText) return { error: why ?? this.#explain(answer.errorText, hostOf(page.asked)) };
    await this.#look(page);
    await this.settle();
    return this.lost ? { error: this.lost } : { status: this.page?.status };
  }
  #explain(error, host) {
    if (/CERT|SSL/.test(error)) return `${host} has no valid certificate, so Beeko did not open it.`;
    if (/NAME_NOT_RESOLVED/.test(error)) return `Could not find ${host}. The name may be wrong.`;
    if (/ABORTED/.test(error)) return 'It was stopped.';
    return `Could not reach ${host}.`;
  }

  // ---- Reading and using the open page ----

  /** A new number for something on a page. None is ever given twice. */
  number() { return ++this.#next; }
  lines() { return linesOf(this); }
  /** The text for the AI. changes: only what is different from the last text. words: only the lines that hold them. @param {{ budget?: number, words?: string, from?: number, changes?: boolean }} [options] */
  view(options) { this.touch(); return viewOf(this, options); }
  /** @param {{ do: string, on?: number, text?: string }} what */
  step(what) { this.touch(); return step(this, what); }
  key(name, id) { return key(this, name, id); }
  press(x, y) { return press(this, x, y); }
  point(target) { return point(this, target); }
  facts(target, code) { return facts(this, target, code); }
  around(target) { return around(this, target); }
  picture(options) { return picture(this, options); }

  /** Takes out what the person typed, in every way in which a page can give it back: as it is, in an address, in small letters, a long number in groups. */
  hide(text) { return this.#without(text, this.typed, '[hidden]'); }
  /** The same for a card: all phones get it, and so may the locked screen. What is no secret stays, because the person has to read what they allow. */
  cover(text) { return this.#without(text, this.secrets, '(filled)'); }
  #without(text, words, instead) {
    // The longest first: a part of a password would leave the rest of it standing.
    for (const secret of [...words].sort((a, b) => b.length - a.length)) {
      const coded = encodeURIComponent(secret), plain = (form) => form.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), digits = secret.replace(/[\s-]/g, '');
      const forms = [secret, secret.replace(/\s+/g, ' '), coded, coded.replaceAll('%20', '+'), new URLSearchParams({ a: secret }).toString().slice(2), encodeURIComponent(coded), JSON.stringify(secret).slice(1, -1)].map(plain);
      if (/^\d{4,}$/.test(digits)) forms.push([...digits].join('[\\s-]?'));
      const any = [...new Set(forms)].join('|');
      // Three letters are only hidden where they stand alone.
      text = text.replace(new RegExp(secret.length > 3 ? any : `(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, 'giu'), instead);
    }
    return text;
  }

  /** Whether a secret can be read on the open page now, such as a password with "show" switched on. A picture would hold it. */
  async bares() {
    if (!this.secrets.size) return false;
    const { page } = this;
    for (const [id, session] of this.sessions) {
      if (session.page !== page || /worker/.test(session.type)) continue;
      const { result } = await this.ask('Runtime.evaluate', { expression: BARE, returnByValue: true }, id);
      if (typeof result?.value !== 'string' || this.cover(result.value) !== result.value) return true;
    }
    return false;
  }

  // ---- Where somebody is signed in ----

  /** The sites that keep something in this browser. */
  async sites() { const { cookies } = await this.cdp.call('Storage.getCookies'); return [...new Set(cookies.map(({ domain }) => domain.replace(/^\./, '')))].sort(); }
  /** What a site has given the browser to know it again, as one text to compare. Only what its pages cannot read themselves, because the rest changes all the time. @param {string} site */
  async keys(site) {
    const { cookies } = await this.cdp.call('Storage.getCookies');
    return cookies.filter(({ httpOnly, domain }) => httpOnly && `.${domain.replace(/^\./, '')}`.endsWith(`.${site}`)).map(({ name, value }) => `${name}=${value}`).sort().join('\n');
  }
  /** Forgets one site with everything below its name, or all of them. @param {string} site such as 'shop.example', or '*' @param {Iterable<string>} [known] more addresses that belong to it */
  async signOut(site, known = []) {
    const fits = (host) => site === '*' || host === site || host.endsWith(`.${site}`), bare = (origin) => URL.parse(origin)?.hostname ?? '';
    // An open page of that site would write down again who is signed in.
    for (const { id, url } of this.#windows()) if (fits(bare(url))) await this.cdp.call('Page.navigate', { url: 'about:blank' }, id).catch(() => {});
    const { cookies } = await this.cdp.call('Storage.getCookies');
    for (const { name, domain, path } of cookies) if (fits(domain.replace(/^\./, ''))) await this.ask('Network.deleteCookies', { name, domain, path }).catch(() => {});
    const hosts = site === '*' ? [...new Set(cookies.map(({ domain }) => domain.replace(/^\./, '')))] : [site];
    const origins = new Set([...hosts.flatMap((host) => [`https://${host}`, `http://${host}`]), ...[...this.origins, ...known].filter((origin) => fits(bare(origin)))]);
    for (const origin of origins) await this.ask('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }).catch(() => {});
  }
  /** Many sites end a sign-in with the browser, and this one closes whenever nobody needs it. Where the person stays signed in, such a cookie gets a date and lasts. @param {string[]} sites */
  async lasts(sites) {
    const { cookies } = await this.cdp.call('Storage.getCookies'), expires = Math.floor(Date.now() / 1000) + LASTS_S;
    const theirs = cookies.filter(({ session, domain }) => session && sites.some((site) => { const host = domain.replace(/^\./, ''); return host === site || host.endsWith(`.${site}`); }));
    for (const { session, size, ...cookie } of theirs) await this.cdp.call('Storage.setCookies', { cookies: [{ ...cookie, expires }] }).catch(() => {});
  }
}
