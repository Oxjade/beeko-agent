// Beeko borrows one thing from this phone for one question: its place, a photo, one contact, some days of its calendar. The server only asks.
// The yes is said here, and what leaves the phone is never more than what the sheet names. This file is loaded with the first such question.
import { after, calm, clamp, onMove, Spring } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { MAX_PHOTO } from '../../shared/protocol.js';
import { pickContact } from './apps.js';
import { has, native, openSettings, saved } from './device.js';
import { el } from './dom.js';
import { direction, factsBox, inline } from './exact.js';
import { icon } from './icons.js';
import { host } from './pages/words.js';
import { button } from './parts.js';
import { createGuard, press, watchHands } from './press.js';

const SIDES = [1600, 1280, 1024, 800, 640, 480], QUALITY = [0.8, 0.65, 0.5];

// ---- What it says. Pure ----

/** "24 to 31 December", "28 December to 2 January", "24 December". The year only when it is another one. */
export function daysOf(from, to = from, year = new Date().getFullYear()) {
  const part = (day, options) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options }), [a, b] = [from, to].map((day) => day.slice(0, 7));
  const late = Number(to.slice(0, 4)), whole = (day) => part(day, { day: 'numeric', month: 'long', ...(late !== year && { year: 'numeric' }) });
  return from === to ? whole(from) : a === b ? `${part(from, { day: 'numeric' })} to ${whole(to)}` : `${from.slice(0, 4) === to.slice(0, 4) ? part(from, { day: 'numeric', month: 'long' }) : whole(from)} to ${whole(to)}`;
}
export function titleOf({ what, name, from, to }, beeko) {
  return { place: () => `Send your place to ${beeko}, once?`, photo: () => `Take a photo for ${beeko}?`, contact: () => (name ? `Choose ${name} from your contacts?` : 'Choose one of your contacts?'), calendar: () => `Your phone's calendar for ${daysOf(from, to)}?` }[what]();
}
/** What goes, and to whom, as "Label: words" for the box of the sheet. */
export function factsOf({ what, exact }, { server, settings = {} }) {
  const goes = { place: `Where this phone is, to ${exact ? 'the metre' : 'about 100 m'}`, photo: 'One photo, which you see before it goes', contact: 'The name, numbers and mail addresses of the one you tap. Nobody else.', calendar: 'The titles, times, places and notes of these days' }[what];
  const blind = what === 'photo' && settings.images === false;
  return `What: ${goes}\nGoes to: ${blind ? `${server}. Your AI model cannot see pictures.` : settings.local ? `${server} and your own AI` : `${server} and the AI service at ${host(settings.baseUrl)}`}`;
}
/** Why it did not work, and what helps. */
export function troubleOf(what, why, beeko, own = has('Lend')) {
  const thing = { place: 'your place', photo: 'the camera', contact: 'your contacts', calendar: 'your calendar' }[what];
  if (why === 'denied') return own ? `Your phone does not let ${beeko} use ${thing}. You can allow it in the settings of your phone.` : `This page may not use ${thing}. Tap the sign next to the address at the top of your browser and allow it.`;
  if (why === 'nobody') return 'Nobody was chosen, and nothing was sent.';
  return { place: 'Your phone could not find out where it is. Try again near a window or outside.', photo: 'No camera answered. Something else may be using it.', contact: 'Your contacts did not open. Try again.', calendar: 'Your calendar could not be read. Try again.' }[what];
}

// ---- What goes. Pure, and never more than the server can take, see shared/from-phone/people.js ----

export const spotOf = ({ lat, lon, near = 0 }, exact) => { const fine = exact ? 1e5 : 1e3; return { lat: Math.round(lat * fine) / fine, lon: Math.round(lon * fine) / fine, near: Math.max(exact ? 1 : 100, Math.ceil(near)) }; };
const cut = (text, most) => String(text ?? '').trim().slice(0, most), list = (all, most) => [...new Set((all ?? []).map((one) => cut(one, most)).filter(Boolean))].slice(0, 10);
export function contactOf({ name, numbers, mails, notes } = {}) {
  const [tel, mail] = [list(numbers, 40), list(mails, 200)], who = cut(name, 200) || tel[0] || mail[0];
  return who ? { name: who, ...(tel.length && { numbers: tel }), ...(mail.length && { mails: mail }), ...(cut(notes, 1000) && { notes: cut(notes, 1000) }) } : null;
}
export const eventsOf = (events = []) => events.slice(0, 100).map(({ title, start, end, whole, where, notes }) => ({
  title: cut(title, 200), start: cut(start, 40), end: cut(end || start, 40), ...(whole && { whole: true }), ...(cut(where, 200) && { where: cut(where, 200) }), ...(cut(notes, 500) && { notes: cut(notes, 500) }),
}));

// ---- Getting it from the phone ----

async function place({ exact }) {
  const spot = has('Lend') ? await native('Lend', 'place', { exact: Boolean(exact) }) : await new Promise((ok, no) => {
    if (!navigator.geolocation) no({ code: 'none' });
    else navigator.geolocation.getCurrentPosition(({ coords }) => ok({ lat: coords.latitude, lon: coords.longitude, near: coords.accuracy }), ({ code }) => no({ code: code === 1 ? 'denied' : 'none' }), { enableHighAccuracy: Boolean(exact), timeout: 20_000, maximumAge: 60_000 });
  });
  return spotOf(spot, exact);
}
const calendar = async ({ from, to }) => ({ events: eventsOf((await native('Lend', 'calendar', { from, to })).events) });

/** A picture small enough for the line. Drawn anew, so nothing goes along that a camera writes into its files, such as the place. @returns {string} base64 */
function fitted(source, width, height) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
  let text = '';
  for (const side of SIDES) for (const quality of QUALITY) {
    const scale = Math.min(1, side / Math.max(width, height)), [w, h] = [width, height].map((long) => Math.max(1, Math.round(long * scale)));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; pen.drawImage(source, 0, 0, w, h); }
    text = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
    if (text && text.length <= MAX_PHOTO) return text;
  }
  throw { code: 'none' };
}
async function drawn(address) {
  const picture = Object.assign(new Image(), { src: address });
  await picture.decode().catch(() => { throw { code: 'none' }; });
  return fitted(picture, picture.naturalWidth, picture.naturalHeight);
}
/** Where a page may not show the camera itself, the phone opens its own. Resolves null when nothing came back. */
const fromPhone = () => new Promise((done) => {
  const input = el('input', { type: 'file', accept: 'image/*', capture: 'environment' });
  input.addEventListener('change', async () => {
    const [file] = input.files, address = file && URL.createObjectURL(file);
    try { done(file ? await drawn(address) : null); } catch { done(null); } finally { if (address) URL.revokeObjectURL(address); }
  });
  input.addEventListener('cancel', () => done(null));
  input.click();
});

// ---- "Always allow" for the calendar. It stays on this phone, and counts only for the server it was said to ----

export const always = {
  async get() { const [mine, hub] = await Promise.all([saved.get('calendar'), saved.get('hub')]); return Boolean(mine && hub && mine === hub.deviceId); },
  async set(on) { const hub = on && await saved.get('hub'); if (hub) await saved.set('calendar', hub.deviceId); else await saved.remove('calendar'); },
};

// ---- What is asked right now ----

const asked = new Map(); // By its id. One after the other, and never over another sheet.
let watching = false;
const next = (app) => { if (app.cards.free() && !app.closed) [...asked.values()].find((one) => !one.shown)?.show(); };

/** One message "lend" from the server. until: 0 says that this one is over. */
export function lend(app, message) {
  const known = asked.get(message.id);
  if (!message.until) { asked.delete(message.id); return known?.over(); }
  if (!watching) {
    watching = true;
    new MutationObserver(() => next(app)).observe(app.root, { attributes: true, attributeFilter: ['data-place', 'class'] });
    // Right after "ready" the server repeats what still waits. What it does not repeat is over.
    app.hub.hear('ready', () => { const old = [...asked.values()]; for (const one of old) one.repeated = false; after(1500, () => { for (const one of old) if (!one.repeated && asked.get(one.id) === one) { asked.delete(one.id); one.over(true); } }); });
  }
  if (known) { known.repeated = true; return known.again(); }
  asked.set(message.id, question(app, message));
  return next(app);
}

function question(app, message) {
  const { hub, orb, device } = app, { id, what } = message, beeko = app.name;
  let said = null, open = null, problem = ''; // said: the answer that is on its way. problem: why the phone did not give it, for the server
  const one = { id, repeated: true, shown: false, show, again: () => { if (said) send(said); }, over };

  async function send(answer) {
    said = answer;
    const result = await hub.want({ type: 'lent', id, ...answer }, 'lend', (reply) => (reply.id === id && !reply.until ? { ok: true } : null));
    if (result.ok || hub.state.link !== 'online' || asked.get(id) !== one) return; // Without the line it goes out again when the server repeats the question.
    asked.delete(id); open?.close('over');
    if (answer.ok) app.toast(result.error, { bad: true });
  }
  const no = () => { if (!said) { send({ ok: false, why: problem || 'no' }); app.toast('Nothing was sent.'); } };

  async function show() {
    one.shown = true;
    if (what === 'calendar' && !message.warning && await always.get()) {
      try {
        const lent = await calendar(message);
        if (said || asked.get(id) !== one) return;
        send({ ok: true, ...lent });
        app.toast(`${beeko} looked at your calendar for ${daysOf(message.from, message.to)}.`, { high: true, seconds: 6 });
        return;
      } catch (error) { problem = error?.code === 'denied' ? 'denied' : 'none'; }
      if (asked.get(id) !== one || !app.cards.free()) { one.shown = false; return; }
    }
    open = sheetFor(app, message, { trouble: problem, send, onproblem: (why) => { problem = why; }, onclose(reason) {
      open = null; orb.tell();
      if (reason === 'gone' && !said && asked.get(id) === one) { one.shown = false; after(20, () => next(app)); return; } // Another page swept it away. That is no answer.
      if (['pull', 'shade', 'back', 'no'].includes(reason)) no();
      after(20, () => next(app));
    } });
  }
  function over(lost = false) {
    if (said?.ok && !lost) device.buzz('done');
    else if (said?.ok) app.toast('The connection was lost in between. The chat shows whether it arrived.');
    if (open && !said) open.end(); else open?.close('over');
  }
  return one;
}

/** The sheet. It looks and answers like a card (card-sheet.js), but the server never sees more of it than the answer. */
function sheetFor(app, message, { trouble, send, onproblem, onclose }) {
  const { hub, orb, device } = app, { what } = message, guard = createGuard(), offs = [], beeko = app.name;
  const title = titleOf(message, beeko), head = (text) => el('h2', { tabindex: '-1', dir: direction(text) }, inline(text)), tell = (text = '') => { if (problem.textContent !== text) problem.textContent = text; };
  const problem = el('p.card-problem', { role: 'alert' }), matter = el('div.card-matter'), answers = el('div.card-answers');
  const server = hub.state.hubName?.trim() || 'your server', facts = factsOf(message, { server, settings: hub.state.settings });
  const boxOf = (text) => { const facts = factsBox(text, { row: () => null }); return facts && el('div.what.exact-broad.lend-facts', {}, facts.box); };
  let over = false, stream = null, main = null;
  guard.read = true;

  const signs = { place: 'pin', photo: 'photo', contact: 'person', calendar: 'calendar' };
  const words = () => [
    message.job && el('p.card-whence', {}, el('span', {}, `From your ${hub.state.jobs.find(({ name }) => name === message.job)?.order ? 'standing order' : 'schedule'} `, el('b', {}, inline(message.job)))), head(title),
    message.warning && el('p.warning', {}, icon('warn', 22), el('span', {}, inline(message.warning))),
    boxOf(facts), el('p.card-said', {}, el('span', {}, `${beeko} says`), el('q', { dir: direction(message.why) }, inline(message.why))),
  ];
  const yes = (text, run) => { main = press(button(text, null, 'wide card-yes'), guard, run, true); return el('div.card-main', {}, main); };
  const dont = () => press(button('Deny', null, 'plain card-no'), guard, () => sheet.close('no'));
  /** Runs something that takes the phone a while, with a sign in the button. */
  async function wait(label, run, node = main) {
    guard.block('sending'); tell(); node.wait(loader('run', { label, size: 44 }));
    try { return await run(); } catch (error) { if (!over && error?.code !== 'cancelled') fail(error?.code); return undefined; } finally { node.wait(null); if (!over) { guard.block('sending', false); measure(); } }
  }
  function fail(code) {
    const why = ['denied', 'nobody'].includes(code) ? code : 'none';
    onproblem(why === 'nobody' ? '' : why); tell(troubleOf(what, why, beeko)); device.buzz('medium');
    if (why === 'denied' && openSettings && !answers.querySelector('.lend-open')) problem.after(press(button('Open the settings', null, 'small lend-open'), guard, () => openSettings()));
  }
  /** It goes out, and the sheet stays until the server has it. */
  const give = (answer) => { guard.block('sending'); tell(); sheet.el.classList.add('is-chose'); main.classList.add('is-chosen'); main.wait(loader('run', { label: 'Sending', size: 44 })); send({ ok: true, ...answer }); };

  const first = {
    place: () => [yes('Send', async () => { const spot = await wait('Finding your place', () => place(message)); if (spot && !over) give(spot); })],
    calendar: () => {
      const read = async (keep) => { const days = await wait('Reading your calendar', () => calendar(message)); if (!days || over) return; if (keep) await always.set(true).catch(() => {}); give(days); };
      return [yes('Send', () => read(false)), !message.warning && press(button('Always allow', null, 'small card-always'), guard, () => read(true), true)];
    },
    contact: () => [yes('Open my contacts', async () => { const chosen = await wait('Your contacts are open', async () => { const contact = contactOf(await pickContact() ?? {}); if (!contact) throw { code: 'nobody' }; return contact; }); if (chosen && !over) give({ contact: chosen }); })],
    photo: () => [yes('Open the camera', () => camera(main))],
  };
  const begin = () => turn(words(), [problem, ...first[what](), dont()]);

  // ---- The camera: seen first, then sent ----
  async function camera(node) {
    if (has('Lend')) { const taken = await wait('Your camera is open', async () => { const { photo } = await native('Lend', 'photo', {}); return photo ? drawn(`data:image/jpeg;base64,${photo}`) : null; }, node); return void (taken && !over && look(taken)); }
    if (!navigator.mediaDevices?.getUserMedia) { const taken = await wait('Your camera is open', fromPhone, node); return void (taken && !over && look(taken)); }
    const video = el('video', { playsinline: '', muted: '', 'aria-label': 'What the camera sees' });
    stream = await wait('Opening the camera', async () => {
      const seen = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false }).catch((error) => { throw { code: /NotAllowed|Security/.test(error?.name) ? 'denied' : 'none' }; });
      if (over) { for (const track of seen.getTracks()) track.stop(); return null; }
      Object.assign(video, { srcObject: seen, muted: true, playsInline: true });
      await video.play().catch(() => {});
      return seen;
    }, node);
    if (!stream || over) return;
    turn([head('Point the camera at it'), el('figure.lend-picture', {}, video)], [problem, yes('Take the photo', () => { if (!video.videoWidth) return; const taken = fitted(video, video.videoWidth, video.videoHeight); dark(); look(taken); }), dont()]);
  }
  function dark() { for (const track of stream?.getTracks() ?? []) track.stop(); stream = null; }
  function look(photo) {
    const more = press(button('Take another', null, 'small'), guard, () => camera(more));
    turn([head(`Send this photo to ${beeko}?`), el('figure.lend-picture', {}, el('img', { src: `data:image/jpeg;base64,${photo}`, alt: 'The photo you took', onload: () => measure() })), boxOf(facts.split('\n').at(-1))],
      [problem, yes('Send', () => give({ photo })), more, dont()]);
  }

  // ---- The sheet ----
  function turn(top, bottom) {
    guard.stir(0.6); tell();
    matter.replaceChildren(...top.filter(Boolean)); answers.replaceChildren(...bottom.filter(Boolean));
    [...matter.children, ...answers.children].forEach((node, i) => node.style.setProperty('--i', i));
    measure();
    if (sheet) matter.querySelector('h2')?.focus({ preventScroll: true });
  }
  // When its height changes, the upper edge stays where it is and then follows, as with a card.
  const slide = new Spring(0, { time: 0.42, bounce: 0.12 });
  let sheet = null, tall = 0;
  function measure() {
    if (!sheet) return;
    const now = sheet.el.offsetHeight, room = matter.scrollHeight - matter.clientHeight;
    if (tall && now !== tall) { guard.stir(); if (!calm) { slide.value += now - tall; sheet.el.style.translate = `0 ${slide.value.toFixed(1)}px`; } }
    tall = now;
    matter.classList.toggle('scroll', room > 1); matter.classList.toggle('more-down', room - matter.scrollTop > 3);
  }
  begin();
  sheet = app.sheet({ label: title, kind: 'asking', children: [matter, answers], onclose(reason) { over = true; dark(); orb.level(0); after(700, () => offs.splice(0).forEach((off) => off())); onclose(reason); } });
  app.root.querySelector('.toasts')?.classList.add('high');
  guard.block('coming'); sheet.arrived.then(() => guard.block('coming', false, 0.9));
  if (trouble) fail(trouble);
  const layer = sheet.el.closest('.place'), sizes = new ResizeObserver(measure);
  for (const node of [sheet.el, matter]) sizes.observe(node);
  matter.addEventListener('scroll', measure, { passive: true });
  let cutOff = '';
  offs.push(() => sizes.disconnect(), watchHands(guard, sheet.el), onMove((dt) => {
    guard.block('covered', layer.inert, 1.2); sheet.el.classList.toggle('is-ready', guard.can(true));
    if (slide.still) { if (sheet.el.style.translate) sheet.el.style.translate = ''; return; }
    slide.move(dt); sheet.el.style.translate = `0 ${clamp(slide.value, -900, 900).toFixed(1)}px`;
  }), hub.follow((state) => state.link, (link) => {
    const away = link !== 'online';
    guard.block('away', away); sheet.el.classList.toggle('is-cut-off', away);
    if (away) tell(cutOff = `${app.called({ start: true })} is offline. This waits until it is back.`); else if (cutOff && problem.textContent === cutOff) tell();
  }));
  if (device.kind !== 'web' || navigator.userActivation?.hasBeenActive !== false) device.buzz('medium');

  return {
    close: (reason) => sheet.close(reason),
    /** The server no longer needs it. */
    end() {
      if (over) return;
      over = true; dark(); guard.block('over'); sheet.el.classList.add('is-ended');
      turn([el('i.tile', { 'aria-hidden': 'true' }, icon(signs[what], 24)), head('This is no longer needed'), el('p.card-detail', {}, 'Nothing was sent.')], []);
      app.announce('This is no longer needed. Nothing was sent.');
      after(2200, () => sheet.close('over'));
    },
  };
}
