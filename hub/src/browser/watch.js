// The person looks on while Beeko uses the browser. The page does not notice: it keeps its size, and nothing on it can be done from here.
// Every phone gets one picture at a time, and the next one only after browserSeen. On a slow line the ones between are left out.

const WIDTH = 1280, QUALITY = 50, COARSE = 22, SLOW_MS = 1200;
const PACE_MS = 200;             // no more than five pictures a second, because they cost the server something
const LOST_MS = 5000;            // a picture that the phone never answered, because its line broke

export class Watch {
  #phones = new Map(); #page = null; #last = null; #quality = QUALITY; #line = Promise.resolve(); #timers = new Set();
  /** @param {import('./browser.js').Browser} browser @param {(phone: any, picture: { n: number, width: number, height: number, data: string }) => void} send */
  constructor(browser, send) {
    Object.assign(this, { browser, send });
    this.onEvent = ({ method, params, sessionId }) => { if (method === 'Page.screencastFrame' && sessionId === this.#page?.id) this.#frame(params); };
    this.onPage = () => this.#do(() => this.#show());
    browser.cdp.on('event', this.onEvent);
    browser.on('page', this.onPage);
  }
  get size() { return this.#phones.size; }
  has(phone) { return this.#phones.has(phone); }
  #do(work) { return this.#line = this.#line.then(work).catch(() => {}); }

  /** @returns {Promise<void>} */
  add(phone) {
    const first = !this.#phones.size;
    this.#phones.set(phone, { n: 0, away: 0, seen: null, at: 0 });
    if (!first && this.#last) this.#post(phone);
    return first || !this.#last ? this.#do(() => this.#show()) : Promise.resolve();
  }
  /** @returns {boolean} whether nobody looks on any more */
  remove(phone) { this.#phones.delete(phone); return !this.#phones.size; }
  async #show() {
    const { cdp, page, closed } = this.browser;
    await this.#leave();
    if (this.stopped || closed || !page || !this.#phones.size) return;
    this.#page = page;
    await cdp.call('Page.startScreencast', { format: 'jpeg', quality: this.#quality, maxWidth: WIDTH, maxHeight: WIDTH, everyNthFrame: 1 }, page.id);
  }
  async #leave() {
    const { sessions, cdp } = this.browser, id = this.#page?.id;
    this.#page = null;
    if (id && sessions.has(id)) await cdp.call('Page.stopScreencast', {}, id).catch(() => {});
  }
  #frame({ data, sessionId, metadata: { deviceWidth, deviceHeight } }) {
    const { id } = this.#page, { page } = this.browser, width = Math.min(WIDTH, deviceWidth);
    // What the person has typed with their own hands may stand on this page. Nobody looks on until there is another one.
    const picture = page?.bare === page?.docs ? null : { data, width, height: Math.round(width * deviceHeight / deviceWidth) };
    const shows = (one) => { this.#last = one; for (const phone of this.#phones.keys()) this.#post(phone); };
    // A later page can say a password or a code again, such as "Your password is ...".
    if (picture && this.browser.secrets?.size) this.#do(async () => shows(await this.browser.bares().catch(() => true) ? null : picture)); else shows(picture);
    const timer = setTimeout(() => { this.#timers.delete(timer); this.browser.cdp.call('Page.screencastFrameAck', { sessionId }, id).catch(() => {}); }, PACE_MS);
    this.#timers.add(timer);
  }
  #post(phone) {
    const own = this.#phones.get(phone), last = this.#last;
    if (!own || !last || own.seen === last || (own.away && performance.now() - own.at < LOST_MS)) return;
    Object.assign(own, { away: ++own.n, seen: last, at: performance.now() });
    this.send(phone, { n: own.n, ...last });
  }
  /** This phone shows picture n. */
  shown(phone, n) {
    const own = this.#phones.get(phone);
    if (!own?.away || n < own.away) return;
    own.away = 0;
    if (performance.now() - own.at > SLOW_MS && this.#quality !== COARSE) { this.#quality = COARSE; this.#do(() => this.#show()); }
    this.#post(phone);
  }
  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    for (const timer of this.#timers) clearTimeout(timer);
    this.browser.cdp.off('event', this.onEvent);
    this.browser.off('page', this.onPage);
    await this.#do(() => this.#leave());
  }
}
