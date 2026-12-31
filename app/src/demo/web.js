// The made-up server: searching the web, one form, and a page that the person takes over. The companies do not exist, and the page is drawn by the app.
import { after } from '../../../look/motion.js';
import { dateWords } from '../../../shared/dates.js';
import { inClock } from '../parts.js';
import { pdf } from '../demo-stories.js';

const MB = 120, IDLE = 5 * 60_000, SHARP = 2; // The size of the real browser, in MB. How long it waits for the person. Dots for each point.
const SHOP = 'greenleaf.example', HOST = 'pebblecloud.example', WHY = 'Sign in, please.';
/** Where the person signs in. page: what stands there afterwards. */
const DOORS = { [SHOP]: { name: 'Greenleaf', title: 'Greenleaf garden shop', page: 'orders', foot: 'shop' }, [HOST]: { name: 'Pebble Cloud', title: 'Pebble Cloud, sign in', page: 'bills', foot: 'company' } };
const of = (demo) => demo.world.web ??= demo.world.facts.length ? { state: 'ready', search: 'duckduckgo', sites: ['olivetree.example'] } : { state: 'none', search: '', sites: [] }; // A server that was just set up has none.
const show = (demo) => { const { state, search, sites, have } = of(demo); demo.tell({ type: 'browser', state, search, sites, ...(state === 'loading' && { have, of: MB }) }); };
const no = (demo, about, error) => demo.tell({ type: 'settingsError', about, error });

// ---- The drawn page ----

const INK = '#1d2b22', SOFT = '#5c6b61', LEAF = '#1f7a4a', EDGE = '#c4d1c8';
const text = (y, words, more) => ({ is: 'text', y, words, size: 16, color: INK, ...more });
const top = (name) => [{ is: 'band', y: 0, h: 58 }, text(36, name, { size: 21, bold: true, color: '#fff' })];
const foot = (y, what = 'shop') => text(y, `Drawn for the demo of the app. This ${what} does not exist.`, { size: 13, color: SOFT });
const ASKED = 'Can I have a second IP address for my VPS?';
/** What stands on each page, from the top down. Points are those of the page. */
const pages = {
  login: ({ mail = '', secret = '', wrong }, site = SHOP, { name, title, page, foot: what } = DOORS[site]) => [title, `https://${site}/login?next=${page}`, [
    ...top(name), text(108, 'Sign in', { size: 28, bold: true }), text(138, `to see your ${page}`, { color: SOFT }),
    text(178, 'Email', { size: 14, bold: true }), { is: 'field', id: 'mail', y: 188, value: mail },
    text(268, 'Password', { size: 14, bold: true }), { is: 'field', id: 'secret', y: 278, value: '•'.repeat([...secret].length) },
    ...(wrong ? [text(350, 'Fill in both fields.', { size: 14, color: '#b3261e' })] : []),
    { is: 'button', id: 'go', y: 368, words: 'Sign in' }, text(456, 'In this demo any name and password will do.', { size: 14, color: SOFT }), foot(482, what),
  ]],
  orders: ({ mail }) => ['Your orders', `https://${SHOP}/orders`, [
    ...top('Greenleaf'), text(108, 'Your orders', { size: 28, bold: true }), text(138, `Signed in as ${mail.slice(0, 30)}`, { color: SOFT }),
    ...[['1042', 'Watering can, 5 litres', 'Sent on Tuesday'], ['1017', 'Ten bulbs, mixed', 'Arrived in October']].flatMap(([number, what, when], i) => [{ is: 'box', y: 166 + i * 112, h: 98 }, text(200 + i * 112, what, { bold: true, x: 34 }), text(224 + i * 112, `Order ${number}`, { size: 14, color: SOFT, x: 34 }), text(246 + i * 112, when, { size: 14, color: LEAF, x: 34 })]),
    foot(424),
  ]],
  bills: ({ mail }) => ['Your bills', `https://${HOST}/bills`, [
    ...top('Pebble Cloud'), text(108, 'Your bills', { size: 28, bold: true }), text(138, `Signed in as ${mail.slice(0, 30)}`, { color: SOFT }),
    ...['November', 'October'].flatMap((month, i) => [{ is: 'box', y: 166 + i * 112, h: 98 }, text(200 + i * 112, month, { bold: true, x: 34 }), text(224 + i * 112, 'VPS with 4 GB of memory', { size: 14, color: SOFT, x: 34 }), text(246 + i * 112, 'USD 5.90, paid', { size: 14, color: LEAF, x: 34 })]),
    foot(424, 'company'),
  ]],
  contact: () => ['Contact', `https://${HOST}/contact`, [
    ...top('Pebble Cloud'), text(98, 'Contact', { size: 24, bold: true }),
    ...[['Name', 'Ada'], ['Email', 'ada@example.org'], ['Subject', 'Second IP address'], ['Message', ASKED]].flatMap(([name, value], i) => [text(130 + i * 62, name, { size: 13, bold: true }), { is: 'field', id: name, y: 136 + i * 62, h: 38, value }]),
    { is: 'button', id: 'go', y: 390, words: 'Send' }, foot(462, 'company'),
  ]],
  table: ({ day }) => ['Book a table', 'https://olivetree.example/book', [
    { is: 'band', y: 0, h: 58, color: '#5b3a29' }, text(36, 'The Olive Tree', { size: 21, bold: true, color: '#fff' }), text(98, 'Book a table', { size: 24, bold: true }),
    ...[['Day', day], ['Time', '19:00'], ['Guests', '2'], ['Name', 'Ada']].flatMap(([name, value], i) => [text(130 + i * 62, name, { size: 13, bold: true }), { is: 'field', id: name, y: 136 + i * 62, h: 38, value }]),
    { is: 'button', id: 'go', y: 390, words: 'Book the table', color: '#5b3a29' }, foot(462),
  ]],
};
const HIGH = 520; // As much of a page as there is. On a smaller phone it scrolls.
const box = (item, wide) => ({ x: 20, y: item.y, w: wide - 40, h: item.h ?? 48 });
/** A JPEG in letters, or '' where nothing can be drawn. */
function paint(items, { width, height, focus, down = 0 }) {
  const canvas = globalThis.document?.createElement?.('canvas'), ctx = canvas?.getContext?.('2d');
  if (!ctx) return '';
  canvas.width = Math.round(width * SHARP); canvas.height = Math.round(height * SHARP);
  ctx.scale(SHARP, SHARP); ctx.fillStyle = '#fbfdfb'; ctx.fillRect(0, 0, width, height); ctx.translate(0, -down);
  for (const item of items) {
    const { x, y, w, h } = box(item, width), font = (size, bold) => { ctx.font = `${bold ? 600 : 400} ${size}px system-ui, sans-serif`; };
    const round = (color, line) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, 9); ctx.fillStyle = color; ctx.fill(); if (line) { ctx.strokeStyle = line; ctx.lineWidth = line === LEAF ? 2 : 1; ctx.stroke(); } };
    if (item.is === 'band') { ctx.fillStyle = item.color ?? LEAF; ctx.fillRect(0, y, width, h); }
    if (item.is === 'box') round('#eef4f0');
    if (item.is === 'text') { font(item.size, item.bold); ctx.fillStyle = item.color; ctx.fillText(item.words, item.x ?? 20, y, width - 2 * (item.x ?? 20)); }
    if (item.is === 'button') { round(item.color ?? LEAF); font(17, true); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(item.words, x + w / 2, y + h / 2 + 6); ctx.textAlign = 'left'; }
    if (item.is === 'field') {
      round('#fff', focus === item.id ? LEAF : EDGE); font(16); ctx.fillStyle = INK; ctx.fillText(item.value, x + 14, y + h / 2 + 6, w - 28);
      if (focus === item.id) ctx.fillRect(Math.min(x + w - 12, x + 15 + ctx.measureText(item.value).width), y + 12, 1.5, h - 24);
    }
  }
  return canvas.toDataURL('image/jpeg', 0.72).split(',')[1];
}
/** The picture for a card, with the button that is pressed. */
const small = (name, data) => paint(pages[name](data)[2], { width: 390, height: 460 });

// ---- The page in the hands of the person ----

/** The next picture only after the last one was seen, as on a real server. */
function draw(demo) {
  const { live } = of(demo);
  if (!live?.width) return;
  if (live.busy) { live.again = true; return; }
  const [, , items] = pages[live.page](live.data, live.site), data = paint(items, live);
  if (!data) return;
  live.busy = true; live.again = false;
  demo.tell({ type: 'browserPicture', n: ++live.n, width: Math.round(live.width * SHARP), height: Math.round(live.height * SHARP), data });
}
const KEYBOARD = { mail: 'email', secret: 'password' };
function say(demo) {
  const { live } = of(demo);
  if (!live) return demo.tell({ type: 'browserLive', state: 'closed' });
  const { site } = live, [, address] = pages[live.page](live.data, site), at = { type: 'browserLive', site, address };
  demo.tell(live.width ? { ...at, state: 'open', field: KEYBOARD[live.focus] ?? 'none', why: WHY, ...(live.page !== 'login' && !of(demo).sites.includes(site) && { signs: site }) } : { ...at, state: 'asks', why: WHY });
}
function close(demo, why) {
  const own = of(demo);
  if (!own.live) return;
  own.live.off?.(); own.live = null;
  demo.tell({ type: 'browserLive', state: 'closed', ...(why && { why }) });
}
const waits = (demo) => { const { live } = of(demo); live.off?.(); live.off = after(IDLE, () => close(demo, 'Beeko has it back, because nothing happened for 5 minutes.')); };
function press(live) {
  const { mail, secret } = live.data;
  if (!mail || !secret) return void (live.data.wrong = true);
  Object.assign(live, { page: DOORS[live.site].page, focus: null, down: 0 }); live.data = { mail }; // The password is forgotten here too.
}

const deeds = {
  tap(live, { x, y }) {
    const hit = pages[live.page](live.data, live.site)[2].find((item) => { const at = box(item, live.width); return item.id && x >= at.x && x <= at.x + at.w && y + live.down >= at.y && y + live.down <= at.y + at.h; });
    live.focus = hit?.is === 'field' ? hit.id : null;
    if (hit?.is === 'button') press(live);
  },
  scroll(live, { dy }) { live.down = Math.min(Math.max(0, HIGH - live.height), Math.max(0, live.down + dy)); },
  text(live, { text: more }) { if (live.focus) { live.data[live.focus] = (live.data[live.focus] ?? '') + more.replaceAll('\n', ''); live.data.wrong = false; } },
  key(live, { key }) {
    if (key === 'Backspace' && live.focus) live.data[live.focus] = [...live.data[live.focus] ?? ''].slice(0, -1).join('');
    if (key === 'Tab') live.focus = live.page === 'login' ? (live.focus === 'mail' ? 'secret' : 'mail') : null;
    if (key === 'Enter' && live.page === 'login') press(live);
  },
  reload(live) { Object.assign(live, { focus: null, down: 0 }); if (live.page === 'login') live.data = {}; },
};

/** { [type]: (demo, message) => void }. demo.tell(message) sends to the phone, demo.world holds what it knows. */
export const hears = {
  getBrowser(demo) { show(demo); if (of(demo).live) say(demo); },
  setBrowser(demo, { install, stop, remove, signOut }) {
    const own = of(demo);
    if (install && own.state === 'none') {
      Object.assign(own, { state: 'loading', have: 0 });
      const load = () => { if (own.state !== 'loading') return; own.have = Math.min(MB, own.have + 6); if (own.have === MB) own.state = 'ready'; show(demo); after(400, load); };
      after(400, load);
    }
    if (stop && own.state === 'loading') own.state = 'none';
    if (remove) { close(demo); Object.assign(own, { state: 'none', sites: [] }); }
    if (signOut) own.sites = signOut === '*' ? [] : own.sites.filter((site) => site !== signOut);
    show(demo);
  },
  setSearch(demo, { use, address = '' }) {
    after(use ? 1300 : 0, () => {
      if (use === 'searxng' && address && !/^https?:\/\/[^\s/]+/.test(address)) return no(demo, 'search', 'This address does not answer like SearXNG. Turn on json under search formats in its settings.');
      of(demo).search = use;
      show(demo);
    });
  },
  browserTake(demo, { width, height }) {
    const { live } = of(demo);
    if (!live) return no(demo, 'browser', 'Nothing waits for you in the browser.');
    Object.assign(live, { width, height, n: 0, busy: false, down: 0 });
    waits(demo);
    after(live.shown ? 60 : 900, () => { if (of(demo).live !== live) return; live.shown = true; say(demo); draw(demo); });
  },
  browserDo(demo, { do: deed, ...more }) {
    const { live } = of(demo);
    if (!live?.width) return;
    waits(demo);
    const { page, focus } = live;
    deeds[deed]?.(live, more);
    if (live.page !== page || live.focus !== focus) say(demo);
    draw(demo);
  },
  browserSeen(demo) { const { live } = of(demo); if (!live) return; live.busy = false; if (live.again) draw(demo); },
  browserBack(demo, { stay } = {}) { const { live } = of(demo); if (live && stay === false) live.once = true; close(demo); },
};

// ---- Stories ----

function* looked(me, ...lines) {
  yield 300;
  me.check('open', 'Looking at what I did.', []);
  me.check('open', 'Comparing it with what you asked.', lines);
  yield 2000;
  me.check('done', 'I compared it with what you asked and found nothing missing.');
}
function* missing(me, what) { yield* me.write(`${what} You can do that in the menu, under Connections.`); }
const plain = (words) => new RegExp(`^(?!.*\\b(remind|every|each (?:hour|day|morning|evening|night|week|month|\\w+day))\\b).*(?:${words})`, 'i'); // Reminders and schedules have a story of their own.
const friday = (at) => { const day = new Date(at); day.setDate(day.getDate() + (((5 - day.getDay() + 7) % 7) || 7)); return dateWords(day); };

/** The person takes the browser over and signs in at a site. True when they are signed in there, otherwise the story has said why not. */
function* signIn(me, site, no, later) {
  const own = of(me);
  if (own.state !== 'ready') { yield* missing(me, 'For that I need a browser, and it is not installed.'); return false; }
  let end = me.step('reading', `Opening ${site}`, 'web');
  yield 1500;
  end('done', `Opened ${site}`); me.outside();
  if (own.sites.includes(site)) return true;
  yield 260;
  const { yes } = yield { about: 'browser', title: `Take over the browser at ${site}?`, said: WHY, warning: `You have not signed in at ${site} through Beeko before. Look at the address before you type a password.`, detail: 'What you type there goes through atlas to the site. The AI does not get it, and Beeko does not keep it. This page is made up, so any words will do.' };
  if (!yes) { yield* me.write(`All right. ${no}`); return false; }
  own.live = { site, page: 'login', data: {}, focus: null, down: 0, n: 0, shown: false };
  const { live } = own;
  say(me); waits(me);
  end = me.step('waiting', 'Waiting until you give the browser back', 'web');
  while (own.live === live) yield 300;
  if (live.page === 'login') { end('done', 'You gave the browser back'); yield* me.write(`I have the browser back, and you are not signed in at ${later} yet. Tell me when you want to try again.`); return false; }
  end('done', `You signed in at ${site}`);
  if (!live.once) own.sites = [...own.sites, site];
  show(me);
  return true;
}
/** More stories for demo-stories.js: [words that fit, the story]. */
export const stories = [
  [plain('\\bvps\\b|\\bvirtual server|\\brent\\b.*\\bserver'), function* (me) {
    if (!of(me).search) return yield* missing(me, 'I cannot search the web yet, because no search is chosen.');
    let end = me.step('searching', 'Searching for "VPS 4 GB memory price"', 'web');
    yield 1500;
    end('done', 'Searched for "VPS 4 GB memory price"'); me.outside();
    const sites = [['fernhost.example', 'Fernhost, prices'], ['pebblecloud.example', 'Pebble Cloud, prices'], ['northbeam.example', 'Northbeam, prices']];
    for (const [site] of sites) {
      end = me.step('reading', `Reading ${site}`, 'web');
      yield 1000;
      end('done', `Read ${site}`);
    }
    me.outside(sites.map(([site, title]) => ({ url: `https://${site}/prices`, title, how: 'read' })));
    yield* me.write('Three offers with 4 GB of memory, the cheapest first:\n\n| Company | A month | Disk |\n| --- | --- | --- |\n| Fernhost | USD 4.75 | 40 GB |\n| Pebble Cloud | USD 5.90 | 80 GB |\n| Northbeam | USD 6.40 | 60 GB |\n\nI read each price on the page of the company. Fernhost only rents by the year, so **Pebble Cloud** is the cheapest one that you can leave each month.\n\nThis is a demo: the three companies and their prices are made up.');
  }],
  [plain('\\bcontact form\\b|\\bsecond ip\\b'), function* (me) {
    if (of(me).state !== 'ready') return yield* missing(me, 'For a form I need a browser, and it is not installed.');
    let end = me.step('reading', `Opening ${HOST}`, 'web');
    yield 1600;
    end('done', `Opened the contact form at ${HOST}`); me.outside();
    yield 260;
    const picture = small('contact', {});
    const { yes } = yield { about: 'browser', title: `Fill in and press "Send" on ${HOST}?`, exact: `Name: Ada\nEmail: ada@example.org\nSubject: Second IP address\nMessage: ${ASKED}`, detail: 'The provider gets these four entries. This is a demo, so nothing is sent.', ...(picture && picture.length < 80_000 && { picture }) };
    if (!yes) return yield* me.write('All right. I did not press the button, and nothing was sent.');
    end = me.step('sending', `Filling in the form at ${HOST}`, 'web');
    yield 1700;
    end('done', 'Pressed "Send"');
    yield* me.write('The page says: "Thank you, Ada. We answer within one working day." The answer will come to ada@example.org.\n\nThis is a demo: the provider is made up, and nothing was sent.');
    yield* looked(me, 'The page says that the message arrived');
  }],
  [plain('\\bbill\\b|\\bsign ?in\\b.*\\bprovider\\b'), function* (me) {
    if (!(yield* signIn(me, HOST, 'Without signing in I cannot get the bill.', 'the provider'))) return;
    let end = me.step('reading', 'Looking for the bill for November', 'web');
    yield 1300;
    end('done', 'Found the bill for November');
    end = me.step('reading', 'Fetching bill-november.pdf', 'web');
    yield 1400;
    me.file('bill-november.pdf', 'application/pdf', pdf('Bill for November', ['Pebble Cloud', 'VPS with 4 GB of memory      USD 5.90', 'Paid on 1 December', '', 'This file was made for the demo.']));
    end('done', 'Fetched bill-november.pdf');
    yield* me.write('Here is the bill for November: **USD 5.90**, paid on 1 December.\n\nThis is a demo: the provider is made up, and its page was drawn by the app.');
  }],
  [plain('\\bbook\\b.*\\btable\\b|\\btable\\b.*\\bolive tree\\b|\\bolive tree\\b.*\\btable\\b'), function* (me) {
    if (of(me).state !== 'ready') return yield* missing(me, 'For a form I need a browser, and it is not installed.');
    const day = friday(me.at());
    let end = me.step('reading', 'Opening olivetree.example', 'web');
    yield 1600;
    end('done', 'Opened olivetree.example'); me.outside();
    end = me.step('checking', 'Looking for a free table', 'web');
    yield 1300;
    end('done', `A table for 2 is free at ${inClock('19:00')}`);
    yield 260;
    const picture = small('table', { day });
    const { yes } = yield { about: 'browser', title: 'Fill in and press "Book the table" on olivetree.example?', exact: `Day: ${day}\nTime: 19:00\nGuests: 2\nName: Ada`, detail: 'The restaurant gets these four entries. This is a demo, so nothing is booked.', ...(picture && picture.length < 80_000 && { picture }) };
    if (!yes) return yield* me.write('All right. I did not press the button, and nothing was sent.');
    end = me.step('sending', 'Filling in the form at olivetree.example', 'web');
    yield 1700;
    end('done', 'Pressed "Book the table"');
    yield* me.write(`The page says: "Thank you, Ada. Your table for 2 is booked for ${day} at 19:00."\n\nThis is a demo: the restaurant is made up, and nothing was booked.`);
    yield* looked(me, 'The page shows the booking');
  }],
  [plain('\\b(sign|log) ?in\\b|\\bgarden shop\\b|\\bgreenleaf\\b'), function* (me) {
    if (!(yield* signIn(me, SHOP, 'Without signing in I cannot see your orders.', 'the garden shop'))) return;
    const end = me.step('reading', 'Reading your orders', 'web');
    yield 1300;
    end('done', 'Read your orders');
    yield* me.write(`Your last order at the garden shop is on its way:\n\n- **Watering can, 5 litres**, order 1042, sent on Tuesday\n- **Ten bulbs, mixed**, order 1017, arrived in October\n\nThis is a demo: the shop is made up, and its page was drawn by the app.`);
  }],
];
