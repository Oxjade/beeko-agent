// The person has the browser: pictures of it go to the phone, taps and letters come back. The AI gets nothing while this is open, and what is typed is only passed on.
import { CHOOSE, facts, sent } from './steps.js';
import { isSecret } from './words.js';

const SCALE = 2, QUALITY = 45, COARSE = 20, SLOW_MS = 900;   // Sharp only because the browser is started for such a screen, see FLAGS.
const BLINKS = 4;
const QUIET_MS = 5 * 60_000;     // without a touch
const LEFT_MS = 400;             // so long Chromium may take for the next picture, before we ask it for one
const LOST_MS = 4000;            // a picture that the phone never answered, because its line broke
const TAP_MS = 60;               // until the page has done what a tap does
const DOUBLE_MS = 550;           // Chromium takes two taps within 500 ms for one double tap
const LETTERS = 2000, OPTIONS = 400;
const KINDS = { alert: 'tell', confirm: 'yes', prompt: 'words' };

/** What stands in the fields of a page now, as [value, whether it is a field for a secret, its names]. Those of the open field, and every field for a password. A code can have one field for each of its signs. */
const FIELDS = `(() => {
  const found = [], go = (root) => {
    let code = '';
    for (const field of root.querySelectorAll('input, textarea')) {
      if (field.maxLength === 1) code += field.value;
      else if (field.value && (field === root.activeElement || field.type === 'password')) found.push([field.value, field.type === 'password' || /(?:^|\\s)(?:cc-|one-time-code|current-password|new-password)/.test(field.autocomplete), [field.labels?.[0]?.innerText, field.getAttribute('aria-label'), field.placeholder, field.name, field.id].filter(Boolean).map((text) => text.slice(0, 200))]);
    }
    if (code) found.push([code, true, []]);
    for (const frame of root.querySelectorAll('iframe')) try { if (frame.contentDocument) go(frame.contentDocument); } catch {}
    for (const one of root.querySelectorAll('*')) if (one.shadowRoot) go(one.shadowRoot);
  };
  go(document);
  return found;
})()`;

/** Which keyboard fits what has the focus: '' when it is not in this document. A field in a closed shadow root cannot be seen from here, only the element around it. */
const FOCUS = `(() => {
  let at = document.hasFocus() ? document.activeElement : null;
  for (let next; at && (next = at.shadowRoot?.activeElement ?? at.contentDocument?.activeElement);) at = next;
  if (!at || at.tagName === 'IFRAME') return '';
  if (at.isContentEditable || at.tagName === 'TEXTAREA' || at.tagName.includes('-')) return 'text';
  if (at.tagName !== 'INPUT' || at.readOnly || at.disabled) return 'none';
  const { type, inputMode, autocomplete } = at;
  if (type === 'password') return 'password';
  if (type === 'email' || inputMode === 'email') return 'email';
  if (type === 'tel' || inputMode === 'tel') return 'phone';
  const digits = ['number', 'date', 'time', 'month', 'week', 'datetime-local'].includes(type) || ['numeric', 'decimal'].includes(inputMode);
  if (/(?:^|\\s)one-time-code/.test(autocomplete)) return digits || at.maxLength === 1 ? 'code' : 'lettercode';
  if (digits) return 'number';
  return ['text', 'search', 'url'].includes(type) ? 'text' : 'none';
})()`;

/** A closed list for one choice. An open one is a part of the page and in the picture. */
const LIST = `function () {
  const list = (this.nodeType === 1 ? this : this.parentElement)?.closest('select');
  if (!list || list.disabled || list.multiple || list.size > 1) return null;
  const words = (text) => (text ?? '').replace(/\\s+/g, ' ').trim().slice(0, 200), label = list.labels?.[0]?.cloneNode(true);
  label?.querySelectorAll('select').forEach((one) => one.remove());
  return { title: words(list.getAttribute('aria-label') || label?.textContent), value: words(list.selectedOptions[0]?.text), options: [...new Set([...list.options].filter((one) => !one.disabled).map((one) => words(one.text)).filter(Boolean))].slice(0, ${OPTIONS}) };
}`;

/** What lies here on a page, counted from its beginning. In a frame of another site Chromium finds nothing that way, so the page is asked, which does not see into closed shadow roots. */
async function elementAt(browser, id, x, y) {
  const hit = browser.sessions.get(id).type === 'page' ? await browser.ask('DOM.getNodeForLocation', { x: Math.round(x), y: Math.round(y) }, id)
    : { objectId: (await browser.ask('Runtime.evaluate', { expression: `document.elementFromPoint(${x} - scrollX, ${y} - scrollY)` }, id)).result.objectId };
  return browser.ask('DOM.describeNode', hit.objectId ? hit : { backendNodeId: hit.backendNodeId }, id);
}
/** The list that a tap here would open, or null. Chromium draws it in a window of its own, which is in no picture.
 *  x and y: from the corner of the picture, in the units of the page.
 *  @param {import('./browser.js').Browser} browser @returns {Promise<{ target: { page: string, node: number }, title: string, value: string, options: string[] }|null>} */
async function listAt(browser, x, y, { pageX, pageY }) {
  let { id } = browser.page;
  [x, y] = [x + pageX, y + pageY];
  for (let deep = 0; deep < 5; deep++) {
    const { node: { backendNodeId: node, nodeName, frameId } } = await elementAt(browser, id, x, y), target = { page: id, node };
    // A frame that has a program of its own counts from its own corner.
    const inner = nodeName === 'IFRAME' && [...browser.sessions].find(([, { type, targetId }]) => type === 'iframe' && targetId === frameId);
    if (!inner) { const list = await facts(browser, target, LIST); return list && { target, ...list }; }
    const [left, top] = await facts(browser, target, `function () { const box = this.getBoundingClientRect(), style = getComputedStyle(this); return [box.x + scrollX + this.clientLeft + parseFloat(style.paddingLeft), box.y + scrollY + this.clientTop + parseFloat(style.paddingTop)]; }`);
    [id] = inner;
    const { result } = await browser.ask('Runtime.evaluate', { expression: '[scrollX, scrollY]', returnByValue: true }, id);
    [x, y] = [x - left + result.value[0], y - top + result.value[1]];
  }
  return null;
}

/** @typedef {{ address: string, site: string, field: 'none'|'text'|'number'|'email'|'phone'|'password'|'code'|'lettercode', asks?: { kind: 'choose'|'yes'|'words'|'tell', title: string, options?: string[], value?: string } }} Now
 *  What a picture does not show. site: the host, with xn-- for letters outside the usual ones. field: what has the focus. asks: a list or a question that waits for input({ do: 'pick', text }) */

/** Whether all of these letters were typed, in this order. Between them may stand others, which were taken back. */
const isIn = (value, letters) => { let at = 0; for (const letter of letters) if (letter === value[at]) at++; return at === value.length; };

export class Live {
  #line = Promise.resolve(); #away = 0; #n = 0; #held = []; #next = null; #sent = []; #blinks = 0; #quality = QUALITY; #began = 0; #tapped = 0; #typing = ''; #wrote = false; #page = null; #timer; #lost; #left; #list = null; #word = ''; #heard = ''; #field = 'none'; #told = ''; #secret = false; #letters = '';

  /** @param {import('./browser.js').Browser} browser
   *  @param {(picture: { n: number, width: number, height: number, data: string }) => void} send  a JPEG as base64. width and height: of the JPEG, twice what the phone asked for
   *  @param {{ width: number, height: number, tell?: (now: Now) => void, over?: (why: 'quiet'|'closed') => void, quiet?: number }} options
   *    width and height: of the picture on the phone, in its own points. tell: called when any of it has changed. over: nobody touched it for 5 minutes, or the browser closed */
  constructor(browser, send, { width, height, tell = () => {}, over = () => {}, quiet = QUIET_MS }) {
    Object.assign(this, { browser, send, tell, over, quiet });
    this.#size(width, height);
  }
  #size(width, height) { this.width = Math.min(1200, Math.max(240, Math.round(width))); this.height = Math.min(1600, Math.max(240, Math.round(height))); }

  async start() {
    const { browser } = this;
    browser.person = this;
    this.#touched();
    this.#timer = setInterval(() => { if (performance.now() - this.last > this.quiet) this.#end('quiet'); }, Math.min(1000, this.quiet / 2));
    this.onEvent = ({ method, params, sessionId }) => { if (method === 'Page.screencastFrame' && sessionId === this.#page?.id) this.#frame(params); };
    this.#heard = browser.lost;
    this.onPage = () => { if (browser.lost !== this.#heard) this.#word = this.#heard = browser.lost; this.#do(() => this.#show()); };
    this.onAddress = () => { this.#list = null; this.#say(); this.#do(() => this.#focus()); };
    this.onDialog = () => this.#say();
    this.onClosed = () => this.#end('closed');
    browser.cdp.on('event', this.onEvent);
    browser.on('page', this.onPage).on('address', this.onAddress).on('dialog', this.onDialog).on('closed', this.onClosed);
    await this.#do(() => this.#show());
  }
  #end(why) { if (this.over) { const { over } = this; this.over = null; over(why); } }
  #touched() { this.last = performance.now(); this.browser.touch(); }
  /** One after the other, because a letter must not overtake the tap before it. */
  #do(work) { return this.#line = this.#line.then(work).catch(() => {}); }

  // ---- What no picture shows ----

  #asks() {
    const { dialog } = this.browser.page ?? {};
    if (dialog) return { kind: KINDS[dialog.type] ?? 'tell', title: dialog.message.slice(0, LETTERS), ...(dialog.type === 'prompt' && { value: dialog.value }) };
    if (this.#word) return { kind: 'tell', title: this.#word };
    if (this.#list) { const { title, value, options } = this.#list; return { kind: 'choose', title, value, options }; }
  }
  #say() {
    const url = URL.parse(this.browser.page?.url ?? ''), asks = this.#asks();
    if (!url || this.stopped) return;
    const now = { address: url.href, site: url.host, field: this.#field, ...(asks && { asks }) }, told = JSON.stringify(now);
    if (told !== this.#told) { this.#told = told; this.tell(now); }
  }
  async #focus() {
    const { browser } = this, { page } = browser;
    if (!page || page.dialog) return;
    let field = 'none';
    for (const [id, session] of browser.sessions) {
      if (session.page !== page || /worker/.test(session.type)) continue;
      const { result } = await browser.ask('Runtime.evaluate', { expression: FOCUS, returnByValue: true }, id).catch(() => ({}));
      if (result?.value) { field = result.value; break; }
    }
    this.#field = field;
    this.#say();
  }
  async #pick(text) {
    const { browser } = this, { dialog } = browser.page, list = this.#list;
    if (dialog) {
      if (dialog.type === 'prompt' && text !== undefined) { this.#letters += text; this.#remember([[text, isSecret(dialog.message)]]); }
      return dialog.type === 'prompt' ? browser.answer(text !== undefined, text) : browser.answer(dialog.type === 'alert' || text === 'yes');
    }
    this.#word = '';
    this.#list = null;
    if (list && text !== undefined) await facts(browser, list.target, CHOOSE, text).catch(() => {}); // The page may have taken the list away meanwhile.
    this.#say();
  }

  // ---- Pictures ----

  /** Shows the open page. A site can open another window for signing in, and close it again. */
  async #show() {
    const { browser } = this, { cdp } = browser;
    if (this.stopped || browser.closed) return;
    // The same page stays in its size, because one that becomes wide and narrow again for a moment loses its place and closes its menus.
    await this.#leave(this.#page !== browser.page);
    this.#page = browser.page;
    if (!this.#page) return;
    const { id } = this.#page, { width, height } = this;
    await cdp.call('Page.bringToFront', {}, id).catch(() => {});
    await cdp.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: SCALE, mobile: true }, id);
    await cdp.call('Emulation.setTouchEmulationEnabled', { enabled: true }, id);
    [this.#away, this.#held, this.#next, this.#sent] = [0, [], null, []];
    await cdp.call('Page.startScreencast', { format: 'jpeg', quality: this.#quality, maxWidth: width * SCALE, maxHeight: height * SCALE, everyNthFrame: 1 }, id);
    this.#told = '';
    this.onAddress();
  }
  async #leave(whole = true) {
    const { cdp } = this.browser, id = this.#page?.id;
    if (!id || !this.browser.sessions.has(id)) return;
    await cdp.call('Page.stopScreencast', {}, id).catch(() => {});
    if (!whole) return;
    await cdp.call('Emulation.clearDeviceMetricsOverride', {}, id).catch(() => {});
    await cdp.call('Emulation.setTouchEmulationEnabled', { enabled: false }, id).catch(() => {});
  }
  /** Only one picture is on its way to the phone. Of those that come meanwhile the last one waits, and Chromium makes no more than two before we say that we have them. */
  #frame({ data, sessionId }) {
    clearTimeout(this.#left);
    this.#held.push(sessionId);
    this.#next = data;
    this.#post();
  }
  #post() {
    if (!this.#next || this.#away || this.stopped) return;
    const data = this.#next, [last, before] = this.#sent;
    this.#next = null;
    // A caret that blinks goes to and fro for ever, and nobody has to pay for that. After the next touch it may again.
    if (data === last || (data === before && ++this.#blinks > BLINKS)) return this.#took();
    if (data !== before) this.#blinks = 0;
    this.#sent = [data, last];
    this.#away = ++this.#n;
    clearTimeout(this.#lost);
    this.#lost = setTimeout(() => this.shown(this.#n), LOST_MS);
    this.#began = performance.now();
    this.send({ n: this.#n, width: this.width * SCALE, height: this.height * SCALE, data });
  }
  #took() { for (const sessionId of this.#held.splice(0)) this.browser.cdp.call('Page.screencastFrameAck', { sessionId }, this.#page?.id).catch(() => {}); }
  /** The phone shows picture n, so the next one may come. */
  shown(n = this.#away) {
    if (!this.#away || n < this.#away) return;
    clearTimeout(this.#lost);
    this.#away = 0;
    // A slow line gets smaller pictures from now on, because a finger wants to see what it does.
    if (performance.now() - this.#began > SLOW_MS && this.#quality !== COARSE) { this.#quality = COARSE; this.#do(() => this.#show()); }
    // With three pictures unanswered Chromium leaves out the next one, and it makes no other while the page stands still. The phone would keep the page from before.
    if (this.#held.length > 2) this.#left = setTimeout(() => this.#do(() => this.#show()), LEFT_MS);
    this.#took();
    this.#post();
  }
  /** The phone was turned, or its line is back. */
  resize({ width, height }) { this.#touched(); this.#size(width, height); return this.#do(() => this.#show()); }

  // ---- Taps and letters ----

  /** @param {{ do: string, x?: number, y?: number, dy?: number, text?: string, key?: string }} what  do: tap, scroll, text, key, pick, or reload for "Load again with everything on" */
  input({ do: what, x = 0, y = 0, dy = 0, text, key = '' }) {
    this.#touched();
    this.#blinks = 0;
    return this.#do(async () => {
      if (this.stopped || !this.#page) return;
      const { browser } = this, { id } = this.#page, send = (method, params) => sent(browser, method, params, id);
      if (what === 'pick') return this.#pick(text);
      if (browser.page.dialog) return; // The page stands still until it has its answer.
      if (what === 'reload') { await this.#keep(); return browser.reload(true); }
      if (what === 'scroll' || what === 'tap') {
        // A page that was not made for phones is drawn smaller, and Chromium counts in its units.
        const { cssVisualViewport: seen } = await browser.ask('Page.getLayoutMetrics', {}, id), [at, down] = [x / seen.scale, y / seen.scale];
        if (what === 'scroll') return browser.ask('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at, y: down, deltaX: 0, deltaY: Math.max(-4000, Math.min(4000, dy)) / seen.scale }, id);
        // Two taps with letters between them are no double tap, also when a slow line brings all of them at once.
        if (this.#wrote) await new Promise((done) => setTimeout(done, this.#tapped + DOUBLE_MS - performance.now()));
        await this.#keep();
        this.#list = await listAt(browser, at, down, seen).catch(() => null);
        if (this.#list) return this.#say();
        if (await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at, y: down }] })) return;
        if (await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })) return;
        this.#tapped = performance.now();
        await new Promise((done) => setTimeout(done, TAP_MS));
      }
      if (what === 'text') await this.#write((text ?? '').slice(0, LETTERS), send);
      if (what === 'key') {
        if (key === 'Backspace') this.#typing = [...this.#typing].slice(0, -1).join('');
        else await this.#keep();
        await browser.key(key, id);
      }
      await this.#focus();
    });
  }
  async #write(text, send) {
    this.#wrote = true;
    this.#typing += text;
    this.#letters = (this.#letters + text).slice(-LETTERS);
    if (['password', 'code', 'lettercode'].includes(this.#field)) this.#secret = true;
    // One letter comes as from a keyboard, because some fields listen to keys only. More than one was pasted.
    if (/^[\x20-\x7e]$/.test(text)) {
      const event = { key: text, text, unmodifiedText: text, windowsVirtualKeyCode: /[a-z0-9 ]/i.test(text) ? text.toUpperCase().charCodeAt(0) : 0 };
      if (await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event })) return;
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: text, windowsVirtualKeyCode: event.windowsVirtualKeyCode });
    } else if (text) await send('Input.insertText', { text });
  }
  /** Remembers what was typed, so that browser.hide() can take it out of everything the AI gets. What stands in the field counts, because Backspace, pasting and the page itself change it.
   *  The letters as they came count too, because a page can take a code away with its last letter. Every frame is asked, because a sign-in often sits in one. */
  async #keep() {
    if (!this.#wrote) return;
    this.#wrote = false;
    this.browser.page?.mine.clear(); // What the AI wrote into a field may be the person's words now.
    const { sessions, page: open } = this.browser, typing = this.#typing, found = [];
    let secret = this.#secret;
    this.#typing = '';
    this.#secret = false;
    for (const [id, { type, page }] of sessions) {
      if (page !== open || /worker/.test(type)) continue;
      const { result } = await this.browser.ask('Runtime.evaluate', { expression: FIELDS, returnByValue: true }, id).catch(() => ({}));
      if (Array.isArray(result?.value)) for (const [value, own, names] of result.value) found.push([value, own || names.some(isSecret)]);
    }
    // A page can take the field for a code away with its last letter. Some digits that stand in no field any more were one.
    if (/^\d{4,8}$/.test(typing) && !found.some(([value]) => value === typing)) secret = true;
    this.#remember([[typing, secret], ...found]);
  }
  /** One or two letters are no secret, and to hide them would eat every page. */
  #remember(all) {
    for (const [value, secret] of all) for (const one of [String(value), String(value).trim()]) {
      if (one.length < 3) continue;
      this.browser.typed.add(one);
      // A card leaves these out, and a card must not leave out what a page has put into such a field itself. So only the letters of the person count.
      if (secret && isIn(one, this.#letters)) this.browser.secrets.add(one);
    }
  }

  /** The AI may use it again. Pages that had their lines back are loaded once more without them. */
  async stop() {
    if (this.stopped) return;
    // Whoever leaves a question of the page without an answer did not say yes.
    await this.browser.answer(this.browser.page?.dialog?.type === 'alert');
    await this.#do(() => this.#keep());
    this.stopped = true;
    clearInterval(this.#timer);
    clearTimeout(this.#left);
    clearTimeout(this.#lost);
    const { browser } = this;
    browser.cdp.off('event', this.onEvent);
    browser.off('page', this.onPage).off('address', this.onAddress).off('dialog', this.onDialog).off('closed', this.onClosed);
    if (!browser.closed) {
      await this.#leave();
      if (browser.everything) await browser.reload(false);
      if (browser.page) { browser.page.bare = browser.page.docs; browser.page.notes.length = 0; }
      browser.touch();
    }
    browser.person = null;
  }
}
