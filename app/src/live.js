// The browser of the server under the person's own fingers: its picture, the address it is really at, and what is tapped and typed. The AI sees nothing while this is open.
// While Beeko uses the browser itself, the same page only shows it. "Take over" asks for it, and Beeko gives it as soon as its step is done.
// The server sends one picture at a time and the next one only after browserSeen, so a slow line never shows old ones.
import { after, calm, clamp, onMove } from '../../look/motion.js';
import { loader } from '../../look/signs.js';
import { fromBase64 } from '../../shared/protocol.js';
import { reasonOf } from './away.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { giveBack as giving } from './live-back.js';
import { button, field, row } from './parts.js';
import { round } from './screens.js';

// ---- Without a screen, so that the tests can look at it ----

/** The address in the pieces that are shown. name: the whole site, never a part of it. lock: null when nobody said which line it is. */
export function addressOf({ address = '', site = '' } = {}) {
  const read = (text) => { try { return new URL(text); } catch { return null; } };
  const url = read(address);
  if (!url) return { name: read(`https://${site}`)?.host ?? site, rest: '', lock: null };
  if (!/^https?:$/.test(url.protocol)) return { name: url.protocol, rest: address.slice(url.protocol.length, 300), lock: false };
  const rest = `${url.pathname}${url.search}${url.hash}`; // host and not hostname: another port is another program. Unusual letters are xn-- in it.
  return { name: url.host, rest: rest === '/' ? '' : rest, lock: url.protocol === 'https:' };
}

const EMPTY = '\u200b'; // Always one thing in the field, because many keyboards say nothing about Backspace in an empty one.
/** What was done between two states of the field. The keyboards of phones do not say it, and some change a whole word at once. */
export function lettersOf(before, now) {
  const old = [...before], fresh = [...now];
  let same = 0;
  while (same < old.length && old[same] === fresh[same]) same += 1;
  return [...old.slice(same).map(() => ({ do: 'key', key: 'Backspace' })), ...fresh.slice(same).filter((letter) => letter !== EMPTY).map((text) => ({ do: 'text', text }))];
}
const PASTE = 2000; // The most that one message may hold.
export function partsOf(text) {
  const letters = [...text.replace(/\r\n?/g, '\n')], parts = [''];
  for (const letter of letters) if (parts.at(-1).length + letter.length > PASTE) parts.push(letter); else parts[parts.length - 1] += letter;
  return parts.filter(Boolean).map((part) => ({ do: 'text', text: part }));
}
const KEYS = new Set(['Backspace', 'Enter', 'Tab', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
/** The key that belongs to the page, or null. Shift and Tab leaves the field, so nobody is caught in it. */
export const keyOf = ({ key, ctrlKey, metaKey, altKey, shiftKey, isComposing }) => (!KEYS.has(key) || ctrlKey || metaKey || altKey || isComposing || (key === 'Tab' && shiftKey) ? null : key);

/** What stands in place of the picture, or over it. null: the picture is free.
 *  live: the last word of the server since this phone asked for the browser. shown: a picture is on the screen. watching: Beeko uses it, and the person looks on. */
export function saysOf({ online, live, error, shown, server, start, name, watching }) {
  if (error) return { kind: 'refused', title: error, act: 'back' };
  if (watching && live?.state === 'closed') return { kind: 'closed', title: `${name} is done with the browser.`, act: 'chat' };
  if (live?.state === 'closed') return { kind: 'closed', title: live.why || `${name} has the browser back.`, act: 'chat' };
  if (live?.by) return { kind: 'other', title: 'Open on another phone.', text: `${live.by} has it.`, act: 'back' };
  if (watching && !online) return { kind: 'away', title: `${start} is offline.` };
  if (watching && live?.state === 'asks') return { kind: 'waits', title: 'The browser waits for you.', text: live.why, act: 'take' };
  if (watching && live?.hidden) return { kind: 'hidden', title: 'No picture of this page.', text: 'Something that you typed yourself is on it.' };
  if (!online) return { kind: 'away', title: `${start} is offline.`, text: 'The browser waits 5 minutes.' };
  return shown ? null : { kind: 'opening', title: `Opening the browser on ${server}.` };
}

/** What a new size of the room for the picture means. 'keep': nothing. 'pan': the keyboard came or went, and the page keeps its size, as in every browser. 'take': another size for the page. */
export function sizing(took, { width, height, typing }) {
  if (width !== took.width) return 'take';
  return typing || Math.abs(height - took.height) < 2 ? 'pan' : 'take';
}

/** Where the picture of a whole page lies in its room while the person looks on: as high as the room, but never more than twice as wide as it, with the place that Beeko touched last in sight. Before that its left side, where a page begins.
 *  page: the size of the picture. at: that place, in points of the picture. Gives the width, the height, and how far its middle is from the middle of the room. */
export function framing({ width, height }, page, at) {
  const whole = Math.min(width / page.width, height / page.height), size = Math.min(height / page.height, whole * 2.1), wide = page.width * size, high = page.height * size;
  const side = Math.max(0, (wide - width) / 2);
  return { size, width: wide, height: high, side, x: clamp((page.width / 2 - (at?.x ?? 0)) * size, -side, side), y: (height - high) / 2 };
}

/** Draws them in the order in which they came. One that took longer to unpack than the next is left out, and still answered. The first of a new row has n 1. */
export function pictures({ unpack, draw, seen }) {
  let row_ = 0, last = 0, over = false;
  return {
    async take({ n, data }) {
      if (n === 1) row_ += 1;
      const place = row_ * 1e9 + n, picture = await unpack(data).catch(() => null);
      if (over) return void picture?.close?.();
      if (picture && place > last) { last = place; draw(picture); }
      picture?.close?.();
      seen(n);
    },
    end() { over = true; },
  };
}

// ---- The page ----

const FAR = 9, LEAST = [280, 200], SLOW = 20_000, PACE = 40; // Pixels before a tap becomes a pull. The smallest picture. Milliseconds until the opening has failed, and between two scrolls.
const HANDS = { number: 'numeric', code: 'numeric', email: 'email', phone: 'tel' };

export function live(app) {
  const { hub } = app, offs = [], asked = { live: null, error: '', shown: false };
  let running = false, waiting = false, took = null, gave = false, screen_ = null, slow = null, sheet = null; // waiting: the server has not answered browserTake yet.
  let watching = false, wants = false, spotted = null; // wants: this phone has pressed "Take over". spotted: the place that Beeko touched last.

  // ---- What stands on it ----
  const lock = el('i.live-lock', {}), name = el('b'), rest = el('span.live-rest', {}), where = el('h1.live-where', { tabindex: '-1' }, el('span.live-name', {}, lock, name), rest);
  const back = button('Return control', () => (watching ? want() : giveBack()), 'small white live-back'), again = button('Page looks broken? Reload', () => (watching ? halt() : reload()), 'plain live-again'), note = el('p.live-note', {});
  const canvas = el('canvas.live-picture', { role: 'img', 'aria-label': `This is a picture of a web page on ${app.called()}.` }), view = el('div.live-view', {}, canvas);
  const input = el('input', { type: 'text', 'aria-label': 'Type here', 'aria-describedby': 'live-how', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'enter', 'data-1p-ignore': true, 'data-lpignore': 'true' });
  const typing = el('div.live-type', {}, input, el('span', { 'aria-hidden': 'true' }, 'Type here'), el('p.said', { id: 'live-how' }, 'What you type goes to the page. Escape leaves this field.'));
  const says = el('div.live-says', { role: 'status' });
  // The button that ends it comes right after the address, for keys and screen readers. live.css puts it at the bottom.
  const page = el('section.screen.live', { 'aria-label': 'The browser' }, round('back', 'Back', () => app.back()), where, back, note, el('i.spark', { 'aria-hidden': 'true' }), view, says, typing, again);

  const tell = (message) => hub.tell(message), act = (deed) => tell({ type: 'browserDo', ...deed });

  // ---- Asking for it, and what comes ----
  /** Also when the phone was turned, and when its line is back. It goes on with the same page then. */
  function take() {
    if (watching) { watching = wants = false; Object.assign(asked, { live: null, error: '', shown: false }); back.wait(null); wipe(); }
    label();
    took = { width: Math.max(LEAST[0], view.clientWidth), height: Math.max(LEAST[1], view.clientHeight) };
    canvas.style.width = `${took.width}px`; canvas.style.height = `${took.height}px`;
    pan(0);
    waiting = tell({ type: 'browserTake', ...took });
    slow?.(); slow = waiting ? after(SLOW, () => fail('The browser did not open. Try again.')) : null;
    show();
  }
  /** Beeko uses it right now, and the person looks on. The page keeps its size there, so here only the picture is moved. */
  function look() {
    watching = true; took = null;
    label();
    tell({ type: 'browserWatch', on: true });
    show();
  }
  /** What the buttons do, and the line above the picture. It has its room before the picture is measured, or the page would get another size at once. */
  function label() {
    const why = (asked.live?.why ?? hub.state.last.browserLive?.why ?? '').trim().replace(/([^.!?])$/, '$1.');
    page.classList.toggle('is-watching', watching);
    back.say(watching ? 'Take over' : 'Return control'); again.say(watching ? 'Stop' : 'Page looks broken? Reload');
    again.hidden = watching && !hub.state.reply;
    note.replaceChildren(...(why ? [el('span.live-why', { dir: 'auto' }, why)] : []), el('span', {}, watching ? wants ? 'It is yours as soon as this step is done.' : `${app.name} works here. You are looking on.` : 'The AI cannot see this page now.'));
  }
  function want() {
    if (!tell({ type: 'browserWatch', on: true, take: true })) return show();
    wants = true; back.wait(loader('run', { label: 'One moment', size: 40 }));
    label();
  }
  function halt() { if (!hub.stop()) app.toast(reasonOf(hub.state), { bad: true }); }
  /** What the server says while the person looks on. */
  function watch(message) {
    if (message.state === 'asks' && wants) return take();
    const before = asked.live;
    asked.live = message; asked.error = '';
    if (message.state === 'closed') { wants = false; back.wait(null); }
    if (message.state === 'works') { put(message, before); if (before && before.state !== 'works') tell({ type: 'browserWatch', on: true }); } // Somebody had it, or another job begins. The pictures begin again.
    if (message.hidden) wipe();
    label(); frame(message.at); show();
  }
  let held = 0; // How far the person has pulled the picture to the side.
  /** at: a new place that Beeko touches. The picture goes there, and a ring shows it. */
  function frame(at) {
    if (!watching || !canvas.width || !asked.shown) return;
    const fresh = at && (at.x !== spotted?.x || at.y !== spotted?.y);
    if (fresh) { spotted = at; held = 0; }
    const { size, width, height, side, x, y } = framing({ width: view.clientWidth, height: view.clientHeight }, canvas, spotted), to = clamp(x + held, -side, side);
    held = to - x;
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; canvas.style.translate = `${to}px ${y}px`;
    if (fresh) after(calm ? 0 : 420, () => { if (running && watching && spotted === at) ring(view.clientWidth / 2 + (at.x - canvas.width / 2) * size + to, y + at.y * size); });
  }
  const mine = () => asked.live?.state !== 'closed' && !asked.live?.by;
  function fail(error) { if (!waiting) return; waiting = false; asked.error = error; show(); }
  function hear(message) {
    if (!running) return;
    if (watching) return void watch(message);
    if (message.state === 'asks' || message.state === 'works') return; // It waits for this phone, which has asked already. Or this phone has given it back, and says so.
    const before = asked.live, open = message.state === 'open' && !message.by;
    asked.live = message; asked.error = '';
    if (open) put(message, before); else { waiting = false; slow?.(); }
    ask(open ? message.asks : null);
    if (message.state === 'closed' && gave) return void leave();
    show();
  }
  /** The address, and which keyboard fits the field that has the focus on the page. */
  function put(message, before) {
    const { name: site, rest: more, lock: safe } = addressOf(message);
    if (name.textContent !== site) {
      name.replaceChildren(...site.split(/(?<=\.)/).flatMap((part, i) => (i ? [el('wbr'), part] : [part])));
      where.dataset.long = site.length > 38 ? '2' : site.length > 21 ? '1' : '0';
      if (before?.state === 'open') app.announce(`Now at ${site}.`);
    }
    rest.textContent = safe === false ? '' : more;
    if (safe === false) rest.append(el('em', {}, 'Not encrypted'), ` ${more}`);
    lock.replaceChildren(...(safe === null ? [] : [icon(safe ? 'lock' : 'warn', 18)]));
    lock.classList.toggle('is-bad', safe === false);
    const { field: now } = message;
    if (now === undefined || now === before?.field) return;
    input.inputMode = HANDS[now] ?? 'text';
    // A keyboard learns the words from an ordinary field and may send them to its maker. From one for a password it learns nothing. For a code the phone offers the one that has just come.
    const type = now === 'password' ? 'password' : 'text';
    if (input.type !== type) { input.type = type; empty(); }
    input.autocomplete = /code$/.test(now) ? 'one-time-code' : 'off';
    typing.classList.toggle('is-wanted', now !== 'none');
    if (now === 'none') { if (!fine()) input.blur(); } else if (fine() || (/Android/.test(navigator.userAgent) && navigator.userActivation?.isActive)) input.focus({ preventScroll: true }); // An iPhone opens no keyboard by itself. There the field shines, and a tap on it does.
  }
  const fine = () => matchMedia('(pointer: fine)').matches;

  function draw(picture) {
    if (canvas.width !== picture.width || canvas.height !== picture.height) { canvas.width = picture.width; canvas.height = picture.height; }
    canvas.getContext('2d').drawImage(picture, 0, 0);
    if (watching) { if (!asked.shown && !asked.live?.hidden) { asked.shown = true; frame(asked.live?.at); show(); } return; }
    again.wait(null); waiting = false; slow?.();
    if (asked.shown && !asked.error) return;
    asked.shown = true; asked.error = '';
    show();
  }
  /** Nobody who finds the phone later sees the page here. */
  function wipe() { canvas.width = canvas.width; asked.shown = false; spotted = null; }

  function show() {
    const { link } = hub.state, now = saysOf({ ...asked, watching, online: link === 'online' || !app.away.now, server: app.called(), start: app.called({ start: true }), name: app.name }), key = now ? `${now.kind} ${now.title} ${now.text ?? ''}` : '';
    page.dataset.is = now?.kind ?? 'open'; page.classList.toggle('is-cut', link !== 'online');
    const open = !now;
    input.disabled = again.disabled = !open; back.disabled = !open && !['opening', 'hidden'].includes(now.kind); again.disabled &&= !(watching && link === 'online');
    if (now && ['refused', 'closed', 'other', 'waits'].includes(now.kind)) { wipe(); sheet?.close('over'); }
    if (says.dataset.key === key) return;
    says.dataset.key = key;
    says.replaceChildren(...(now ? [
      now.kind === 'opening' ? loader('bee', { label: watching ? 'Loading' : 'Opening', size: 64 }) : el('p', {}, now.title), now.text && el('p.soft', { dir: 'auto' }, now.text),
      now.act && button({ chat: 'Go to the chat', take: 'Open' }[now.act] ?? 'Back', () => (now.act === 'chat' ? app.go('chat', {}, { under: 'replace' }) : now.act === 'take' ? take() : app.back()), 'small white'),
    ].filter(Boolean) : []));
  }

  // ---- Fingers on the picture ----
  let low = 0, finger = null, sent = 0, owed = 0, glide = 0, at = { x: 0, y: 0 }; // low: how far the picture is pushed up behind the keyboard. owed: pixels that the page has not scrolled yet.
  const over = () => Math.max(0, (took?.height ?? 0) - view.clientHeight);
  function pan(to) { low = clamp(to, 0, over()); canvas.style.translate = low ? `0 ${-low}px` : ''; }
  const spot = (event) => { const box = canvas.getBoundingClientRect(); return { x: clamp((event.clientX - box.left) / box.width) * took.width, y: clamp((event.clientY - box.top) / box.height) * took.height }; };
  /** First the part behind the keyboard, then the page itself. */
  function pull(by) { const before = low; pan(low + by); owed += by - (low - before); }
  const flow = (dt) => { // At the pace of the pictures. What is left over goes with the next one.
    if (glide) { pull(glide * dt); glide *= Math.exp(-3.4 * dt); if (Math.abs(glide) < 24) glide = 0; }
    const now = performance.now(), dy = Math.round(owed);
    if (!dy || now - sent < PACE) return;
    sent = now; owed -= dy;
    act({ do: 'scroll', x: Math.round(at.x), y: Math.round(at.y), dy });
  };
  view.addEventListener('pointerdown', (event) => {
    if (page.dataset.is !== 'open' || !event.isPrimary || event.button) return;
    if (watching) { finger = { id: event.pointerId, x: event.clientX }; return view.setPointerCapture(event.pointerId); }
    glide = 0; at = spot(event);
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY, last: event.clientY, when: event.timeStamp, speed: 0, pulls: false };
    view.setPointerCapture(event.pointerId);
  });
  view.addEventListener('pointermove', (event) => {
    if (!finger || event.pointerId !== finger.id) return;
    if (watching) { held += event.clientX - finger.x; finger.x = event.clientX; return frame(); }
    if (!finger.pulls && Math.hypot(event.clientX - finger.x, event.clientY - finger.y) < FAR) return;
    finger.pulls = true;
    const by = finger.last - event.clientY, time = Math.max(1, event.timeStamp - finger.when);
    finger.speed = finger.speed * 0.6 + (by / time) * 1000 * 0.4; finger.last = event.clientY; finger.when = event.timeStamp;
    pull(by);
  });
  view.addEventListener('pointerup', (event) => {
    if (!finger || event.pointerId !== finger.id) return;
    const { pulls, speed, when } = finger; finger = null;
    if (watching) return;
    if (pulls) { if (event.timeStamp - when < 60 && Math.abs(speed) > 180) glide = clamp(speed, -4000, 4000); return; }
    const { x, y } = spot(event);
    at = { x, y };
    act({ do: 'tap', x: Math.round(x), y: Math.round(y) });
    const box = view.getBoundingClientRect();
    ring(event.clientX - box.left, event.clientY - box.top);
    if (fine()) input.focus({ preventScroll: true }); // With a keyboard on the table the letters go straight to the page.
  });
  function ring(x, y) {
    const mark = el('i.live-tap', { 'aria-hidden': 'true' });
    mark.style.left = `${x}px`; mark.style.top = `${y}px`;
    view.append(mark); after(420, () => mark.remove()); // By the clock, because nothing ends for people who want no movement.
  }
  view.addEventListener('pointercancel', () => { finger = null; });
  view.addEventListener('wheel', (event) => { if (watching || page.dataset.is !== 'open') return; event.preventDefault(); at = spot(event); pull(event.deltaY * (event.deltaMode ? 24 : 1)); }, { passive: false });
  view.addEventListener('mousedown', (event) => event.preventDefault()); // Or the keyboard closes with every tap on the page.
  view.addEventListener('contextmenu', (event) => event.preventDefault());

  // ---- Letters ----
  let was = EMPTY;
  const empty = () => { was = input.value = EMPTY; };
  empty();
  input.addEventListener('focus', () => { if (input.value !== EMPTY) empty(); input.setSelectionRange(1, 1); });
  input.addEventListener('input', (event) => {
    lettersOf(was, input.value).forEach(send);
    if (event.isComposing) was = input.value; else empty(); // A word that the keyboard still changes has to stay, or it begins again.
  });
  input.addEventListener('compositionend', () => { lettersOf(was, input.value).forEach(send); empty(); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); return back.focus(); }
    const key = keyOf(event);
    if (key) { event.preventDefault(); send({ do: 'key', key }); }
  });
  input.addEventListener('paste', (event) => { event.preventDefault(); partsOf(event.clipboardData?.getData('text') ?? '').forEach(send); });
  let hinted = false;
  function send(deed) {
    act(deed);
    if (hinted || deed.do !== 'text' || asked.live?.field !== 'none') return;
    hinted = true; app.toast('Tap a field on the page first.');
  }

  // ---- What the picture cannot show: the list of a choice, and the questions of a page ----
  let question = '';
  function ask(what) {
    const next = what ? JSON.stringify(what) : '';
    if (next === question) return;
    question = next;
    sheet?.close('over'); sheet = null;
    if (!what) return;
    const { kind, title, options = [], value = '' } = what, site = addressOf(asked.live).name;
    let answered = false;
    const done = (text) => { answered = true; act({ do: 'pick', ...(text !== undefined && { text }) }); own.close('done'); };
    const words = kind === 'words' && field({ label: title || 'Your answer', value, autocomplete: 'off', maxlength: '2000', onenter: done });
    const children = kind === 'choose' ? [el('div.rows.scroll.live-options', {}, options.map((text) => { const line = row({ title: text || 'Nothing', onclick: () => done(text), more: false }); if (text === value) { line.append(el('i.live-chosen', {}, icon('check', 20))); line.querySelector('.hit').setAttribute('aria-current', 'true'); } return line; }))]
      : [words || el('p.live-question', {}, title), button('OK', () => done(kind === 'words' ? words.value : kind === 'yes' ? 'yes' : '')), kind !== 'tell' && button('Cancel', () => done(kind === 'yes' ? 'no' : undefined), 'plain')].filter(Boolean);
    const own = sheet = app.sheet({ title: kind === 'choose' ? title || 'Choose one' : kind === 'tell' ? `${site} says` : `${site} asks`, orb: false, children, onclose: (why) => { if (!answered && why !== 'over' && why !== 'gone') act({ do: 'pick', ...(kind === 'yes' && { text: 'no' }) }); if (sheet === own) sheet = null; } });
  }

  // ---- Its end ----
  function giveBack() { sheet = giving(app, asked.live, send_) ?? sheet; }
  function send_(message) {
    gave = true; // Before it is sent: a server on the same machine answers at once.
    if (!tell(message)) { gave = false; show(); return false; }
    if (!running) return true;
    back.wait(loader('run', { label: 'Returning control', size: 40 }));
    after(4000, () => { if (gave && running) leave(); }); // It is given back as soon as the server has read it. What it answers is only for the eye.
    return true;
  }
  function leave() { sheet?.close('over'); if (app.places.top === 'live') app.back(); }
  function reload() { act({ do: 'reload' }); again.wait(loader('run', { label: 'Loading', size: 34 })); after(5000, () => again.wait(null)); }

  function start() {
    if (running) return;
    running = true; gave = wants = false; back.wait(null); again.wait(null);
    Object.assign(asked, { live: null, error: '', shown: false });
    screen_ = pictures({ unpack: (data) => createImageBitmap(new Blob([fromBase64(data)], { type: 'image/jpeg' })), draw, seen: (n) => tell({ type: 'browserSeen', n }) });
    let turning = null, online = hub.state.link === 'online';
    const size = new ResizeObserver(() => {
      if (watching) return frame();
      const { clientWidth: width, clientHeight: height } = view, what = took && width && sizing(took, { width, height, typing: app.root.classList.contains('typing') });
      if (what === 'pan') pan(over() ? at.y - height * 0.45 : 0);
      if (what === 'take') { turning?.(); turning = after(260, take); }
    });
    offs.push(
      hub.hear('browserLive', hear), hub.hear('browserPicture', (message) => { if (mine()) screen_.take(message); }),
      hub.hear('settingsError', ({ about, error }) => { if (about !== 'browser') return; if (watching) { asked.error = error; wants = false; back.wait(null); show(); } else fail(error); }),
      hub.follow((state) => state.link, (link) => { const now = link === 'online', back_ = now && !online; online = now; if (back_ && watching) look(); else if (back_ && mine()) take(); else show(); }), app.away.follow(show), hub.follow((state) => state.reply, () => { if (watching) label(); }),
      onMove(flow), () => size.disconnect(), () => turning?.(), () => slow?.(),
    );
    if (hub.state.last.browserLive?.state === 'works') { asked.live = hub.state.last.browserLive; put(asked.live); look(); } else take();
    size.observe(view);
  }
  /** The server keeps the page for five minutes, and nothing asks whether that is meant. In the chat, at work and on the first page a line leads back to it. */
  function stop() {
    if (!running) return;
    running = false;
    if (watching && hub.state.link === 'online') tell({ type: 'browserWatch', on: false });
    watching = false;
    offs.splice(0).forEach((off) => off());
    screen_.end(); sheet?.close('over'); empty();
  }
  /** A yes on the card "Take over the browser" while this page is open already. */
  const again_ = () => { if (!watching) return; wants = true; if (asked.live?.state === 'asks') take(); };
  return { el: page, focus: where, show: start, taken: again_, closing: stop, gone: stop, remove() { stop(); wipe(); rest.textContent = ''; asked.live = null; } }; // An address can hold what was typed.
}
