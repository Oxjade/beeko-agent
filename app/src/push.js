// Ringing on this phone while the app is closed. Loaded after the start. It asks the browser for nothing before the person said yes.
import { after } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { guideAt, pairing } from './called.js';
import { el } from './dom.js';
import { button, group, row } from './parts.js';

const CARD_MS = 5000;           // So long the first card waits before Beeko asks whether to ring.
const IDLE_MS = 3 * 60_000;     // On a computer the page stays in front while nobody is there.
const ANSWER_MS = 20_000;       // Some browsers never say that they cannot reach their push service.
const DEMO = { endpoint: 'https://push.example/demo', p256dh: 'demo', auth: 'demo' };

/** Why this phone cannot ring now, as the row on the page says it. */
export const SAYS = {
  https: 'A browser can only ring on a page with HTTPS.',
  home: 'On an iPhone, add this page to the home screen first.',
  blocked: 'Blocked in the settings of this browser',
  old: 'This browser cannot ring.',
  iphone: 'The iPhone app cannot ring yet. Use the page on the home screen.',
  shut: 'Blocked in the settings of this phone',
  service: 'This phone has no service that can wake an app. ntfy is one, for example.',
  app: 'This app cannot ring yet. Update it.',
};
const FAILED = 'This phone did not say how it can be reached. Try again.', LEFT = 'The question was closed. Turn ringing on again to see it once more.';
/** While the browser or the phone asks. Some browsers only show a small sign and never a question. */
export const ASKS = { text: 'Allow it in the question that is shown now.', help: 'No question to see? Tap the sign next to the address at the top of your browser.' };
const ASKS_MS = 1200;           // Whoever answers sooner needs no words.
/** What rings. The app also runs in the browser of a computer. */
export const thing = ({ kind }) => (kind === 'web' && matchMedia('(pointer: fine)').matches ? 'computer' : 'phone');

/** What stands in the way in a browser, or 'none'. Pure. home: the page runs from the home screen. @returns {keyof typeof SAYS|'none'} */
export function hurdle({ secure, apple, home, push, permission }) {
  if (!secure) return 'https';
  if (apple && !home) return 'home';
  return !push ? 'old' : permission === 'denied' ? 'blocked' : 'none';
}
const inBrowser = () => {
  const who = navigator.userAgent, apple = /iPhone|iPad|iPod/.test(who) || (/Macintosh/.test(who) && navigator.maxTouchPoints > 1);
  return { secure: isSecureContext, apple, home: navigator.standalone === true, push: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window, permission: window.Notification?.permission };
};
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (sign) => sign.charCodeAt(0));
const same = (one, key) => { const mine = new Uint8Array(one?.options?.applicationServerKey ?? []), wanted = bytes(key); return mine.length === wanted.length && mine.every((value, i) => value === wanted[i]); };
const inTime = (work) => Promise.race([work, new Promise((_, no) => { setTimeout(no, ANSWER_MS, new Error('It did not answer.')); })]);

// ---- The two ways to be reached: the browser, and the phone app ----

/** The browser. add(key) gives { endpoint, p256dh, auth }. Its first line needs the tap of the person. */
const browser = {
  look: async () => hurdle(inBrowser()),
  /** The address it has now. */
  at: async () => (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.endpoint,
  async add(key, { ask = true, fresh = false } = {}) {
    const allowed = ask ? await Notification.requestPermission() : Notification.permission;
    if (allowed !== 'granted') return { why: allowed === 'denied' ? 'blocked' : 'none' };
    const worker = await navigator.serviceWorker.register('worker.js');
    await navigator.serviceWorker.ready;
    let one = await worker.pushManager.getSubscription();
    if (one && (fresh || !same(one, key))) { await one.unsubscribe(); one = null; }
    one ??= await inTime(worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
    const { endpoint, keys: { p256dh, auth } } = one.toJSON();
    return { endpoint, p256dh, auth };
  },
  async end() {
    const worker = await navigator.serviceWorker?.getRegistration();
    await (await worker?.pushManager.getSubscription())?.unsubscribe();
  },
  /** What was looked at in the app needs no notification any more. open: ids of the cards that still wait. */
  async tidy(open) {
    const worker = Notification.permission === 'granted' && await navigator.serviceWorker.getRegistration();
    for (const note of (await worker?.getNotifications?.()) ?? []) if (!open.includes(note.data?.id)) note.close();
  },
};
/** Push.java and Push.swift, see there. An iPhone has no choice who wakes it. */
const inApp = (device) => {
  const whys = { denied: 'shut', none: device.kind === 'ios' ? 'iphone' : 'service' }, call = (method, data) => device.native('Push', method, data);
  return {
    look: async () => { if (!device.native) return 'app'; try { const { allowed, by } = await call('look'); return allowed === 'no' ? 'shut' : by ? 'none' : whys.none; } catch { return 'app'; } },
    at: () => call('at').then(({ endpoint }) => endpoint),
    async add(key, { ask = true, fresh = false } = {}) {
      const { origin = '' } = (await device.saved.get('hub')) ?? {}; // For a no from the locked screen.
      try { return { ...await call('add', { key, ask, fresh, origin }), app: true }; } catch (error) { if (whys[error?.code]) return { why: whys[error.code] }; throw error; }
    },
    end: () => call('end'),
    tidy: (open) => call('tidy', { open }),
    tapped: () => call('tapped').then(({ arrive }) => arrive, () => null),
  };
};

// ---- What the pages use ----

let made = null;
/** The one for this app. main.js starts it, the page Connections uses it. */
export const ringing = (app) => (made ??= start(app));

function start(app) {
  const { hub, device, root } = app, { saved } = device, way = device.kind === 'web' ? browser : inApp(device);
  const watchers = new Set();
  let mine = { on: false, words: false, asked: false, at: '' }, view = { why: 'none', on: false, words: false }, busy = false, asks = false;
  const keep = (more) => { mine = { ...mine, ...more }; saved.set('ring', mine); };
  const real = () => hub.state.abilities.includes('ring') && !app.demo;
  const here = () => hub.state.last.ring?.phone === 'here';

  async function look() {
    const next = { why: app.demo ? 'none' : await way.look(), on: here(), words: hub.state.last.ring?.words === true, ...(asks && { asks }) };
    if (JSON.stringify(next) !== JSON.stringify(view)) { view = next; for (const fn of [...watchers]) fn(view); }
    return view;
  }

  /** @returns {Promise<{ ok: boolean, error?: string }>} */
  async function add({ words = mine.words, ask = true, fresh = false, once = false } = {}) {
    const key = hub.state.settings?.push?.key;
    if (!key && !app.demo) return { ok: false, error: `Update ${app.brand.name} on ${app.called()}. This version cannot ring.` };
    busy = true;
    const slow = ask && !app.demo && setTimeout(() => { asks = true; look(); }, ASKS_MS);
    try {
      const given = app.demo ? DEMO : await way.add(key, { ask, fresh });
      if (given.why) { await look(); return { ok: false, error: SAYS[given.why] ?? LEFT }; }
      clearTimeout(slow); asks = false;
      const { ok, error } = await hub.change({ type: 'pushOn', ...given, ...(words && { words }), ...(once && { try: true }) }, 'ring', 'push');
      if (ok && !app.demo) keep({ on: true, asked: true, words, at: given.endpoint });
      return { ok, error };
    } catch (error) {
      console.error('This phone could not be prepared for ringing:', error?.message ?? error);
      return { ok: false, error: FAILED };
    } finally { clearTimeout(slow); busy = asks = false; look(); }
  }
  async function end() {
    if (!app.demo) { keep({ on: false }); await way.end().catch(() => {}); }
    const result = await hub.change({ type: 'pushOff' }, 'ring', 'push');
    look();
    return result;
  }

  /** The browser may have given up its address, the server may have forgotten this phone, or the person has taken the permission back. Says so to the server without a word to the person. */
  async function check() {
    if (!real() || !hub.state.last.ring || busy) return;
    const { why } = await look();
    if (busy) return;
    if (why !== 'none') { if (here()) hub.tell({ type: 'pushOff' }); return; }
    if (mine.on && (!here() || await way.at() !== mine.at)) await add({ ask: false, fresh: !here() });
  }

  // ---- The question, once: when a card has waited, or the person went away while something runs ----
  let due = false, soon = null, waits = null;
  const free = () => due && !mine.asked && real() && !here() && !document.hidden && !app.closed && hub.state.link === 'online' && !app.talk.active && !root.classList.contains('typing') && ['home', 'chat', 'work'].includes(app.places.top);
  function offer() {
    soon?.();
    soon = free() ? after(700, async () => { // The next card may be on its way.
      soon = null;
      if (!free()) return;
      const { why } = await look();
      if (!free() || !['none', 'home'].includes(why)) return;
      due = false; keep({ asked: true });
      question(why);
    }) : null;
  }
  function question(why) {
    const what = thing(device), soft = el('p.soft', { role: 'status' }, `Also while this app is closed. The locked screen shows the name of ${app.called()} and one short sentence, not what it is about.`);
    const wait = (now) => { if (now.asks) soft.textContent = `${ASKS.text}${device.kind === 'web' ? ` ${ASKS.help}` : ''}`; };
    const yes = button('Yes, ring', async () => {
      if (why === 'home') { sheet.closed.then(() => homeScreen(app)); return sheet.close('yes'); }
      watchers.add(wait); yes.wait(loader('run', { label: 'Yes, ring', size: 44 }));
      const { ok, error } = await add();
      watchers.delete(wait);
      sheet.close('yes');
      if (ok) app.toast(`This ${what} rings now. You can change that under Connections.`, { seconds: 6 }); else if (error) app.toast(error, { bad: true });
    });
    const sheet = app.sheet({ title: `Should ${what === 'phone' ? 'your phone' : 'this computer'} ring when ${app.brand.name} needs an answer?`, children: [
      soft, yes, button('Not now', () => sheet.close('no'), 'plain')] });
  }

  /** What was looked at in the app needs no notification any more. */
  function tidy() { if (mine.on && real() && !document.hidden && !app.closed && hub.state.loaded) way.tidy?.(hub.state.cards.map(({ id }) => id)).catch(() => {}); }
  /** This phone has left its server. */
  async function forget() {
    if (await saved.get('hub')) return;
    if (mine.on) await way.end().catch(() => {});
    mine = { on: false, words: false, asked: false, at: '' };
    saved.remove('ring');
  }

  // ---- What happens around it ----
  hub.follow(({ cards }) => cards[0]?.id, (id) => { clearTimeout(waits); waits = id && !mine.asked ? setTimeout(() => { due = true; offer(); }, CARD_MS) : null; });
  hub.follow(({ last }) => last.ring, () => { look(); check(); offer(); tidy(); });
  hub.follow(({ link }) => link, (link) => { if (link === 'online') { offer(); tidy(); } if (link === 'none' || link === 'denied') after(800, forget); });
  hub.follow(({ cards }) => cards, () => tidy());
  new MutationObserver(offer).observe(root, { attributes: true, attributeFilter: ['data-place'] });

  let idle = false, still = null;
  /** The server rings when no phone has the app in front. main.js says when it comes and goes, and this when nobody has touched it for a while. */
  function touched() {
    clearTimeout(still);
    if (document.hidden || app.closed) return;
    still = setTimeout(() => { if (app.talk.active || !real()) return touched(); idle = true; hub.looking(false); }, IDLE_MS);
    if (idle) { idle = false; hub.looking(true); }
  }
  for (const kind of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) addEventListener(kind, touched, { passive: true, capture: true });
  const arrive = (place) => { if (place) app.arrive(place); }, tapped = () => way.tapped?.().then(arrive);
  const back = () => { touched(); look().then(check); tidy(); offer(); tapped(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) return back(); if (hub.state.busy && !mine.asked) due = true; });
  if (device.kind === 'web') navigator.serviceWorker?.addEventListener('message', ({ data }) => arrive(data?.arrive)); else addEventListener('focus', tapped); // Somebody pulled the list of notifications over the open app.

  saved.get('ring').then((old) => { mine = { ...mine, ...old }; back(); });
  touched();

  return {
    get view() { return view; }, look,
    /** fn({ why, on, words }) now and after each change. Returns a function that ends it. */
    follow(fn) { watchers.add(fn); fn(view); look(); return () => watchers.delete(fn); },
    turnOn: () => add(), turnOff: end,
    /** Whether the locked screen says what it is about. */
    say: (words) => add({ words, ask: false }),
    /** Rings once, in five seconds. */
    test: () => add({ ask: false, once: true }),
  };
}

/** How the page gets onto the home screen of an iPhone, where it can ring. It does not share its memory with Safari. */
export function homeScreen(app) {
  const { brand, hub } = app, steps = group({},
    row({ icon: 'share', title: 'Tap the share button', text: 'It belongs to Safari' }), row({ icon: 'plus', title: 'Choose "Add to Home Screen"' }),
    row({ icon: 'phone', title: `Open ${brand.name} there`, text: 'Your iPhone will ask you to connect once more. Keep a pairing code ready.' }));
  const sheet = app.sheet({ title: 'First onto the home screen', children: [
    el('p.soft', {}, `An iPhone only lets a page ring that was opened from the home screen. Turn on ringing there, under Connections.`), steps,
    el('p.note', {}, `For a pairing code, type on ${app.called({ whole: true })}: `, el('code', {}, pairing(brand, hub.state.pair))), button('Close', () => sheet.close(), 'plain')] });
}

/** What has to be typed on the server so that Beeko knows its new address. said: its command for a pairing code, which shows how it was installed there. Pure. */
export const addressLine = (said = '', address = 'https://beeko.example.com') => (/^docker/.test(said) ? `BEEKO_URL=${address}` : /^npm/.test(said) ? `BEEKO_URL=${address} npm start` : `sudo sh server/install.sh --url ${address}`);
/** A page over plain HTTP cannot ring, whatever the person allows. So here is the way to HTTPS, in the lines that belong to this server. */
export function httpsWay(app) {
  const { brand, hub } = app, said = hub.state.pair, at = app.called({ whole: true }), guide = guideAt(app), line = (text) => {
    const copy = button('Copy', async () => {
      if (!(await app.device.copy(text))) return app.toast('Copying is not allowed here. Hold the text to select it.', { bad: true });
      app.device.buzz('done'); copy.say('Copied'); after(1600, () => copy.say('Copy'));
    }, 'small');
    return el('div.stack.fields', {}, el('code.typed', { tabindex: '0' }, text), el('div.actions', {}, copy));
  };
  const sheet = app.sheet({ title: 'This page needs HTTPS first', kind: 'leaf', children: [el('div.scroll.stack', {},
    el('p.soft', {}, 'A browser only lets a page ring that comes over HTTPS. Take one of these two ways.'),
    group({}, row({ icon: 'globe', title: 'Your own domain', text: `It leads to ${at}. There a proxy such as Caddy fetches the certificate by itself.` }), row({ icon: 'link', title: 'Tailscale, without a domain', text: `Turn on HTTPS certificates in its admin console. Then type on ${at}:` })), line(`sudo tailscale serve --bg ${globalThis.location?.port || 4747}`),
    el('p.soft', {}, `Then tell ${brand.name} the new address, yours in place of this one. ${/^docker/.test(said) ? 'Write it into the file .env next to compose.yaml, and type docker compose up -d there:' : `Type on ${at}${/^npm/.test(said) ? '' : ', in the folder you cloned'}:`}`), line(addressLine(said)),
    el('p.soft', {}, 'Open the new address on this phone, connect it once more, and turn on ringing there.', guide && ' ', guide && el('a', { href: guide, target: '_blank', rel: 'noopener noreferrer' }, 'Open the guide'))),
  button('Close', () => sheet.close(), 'plain')] });
}
